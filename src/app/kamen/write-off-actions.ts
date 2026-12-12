"use server";

// «Списать» на карточке камня: уменьшить остаток партии (или узора) с
// причиной. Право — capabilitiesForUser(user).canWriteOffStock: владелец
// всегда, сотрудник — если владелец включил ему «Может списывать со склада»
// (или настраиваемая роль даёт это право). Логика — src/lib/write-off.ts.
//
// Форма на useActionState: при ошибке введённое остаётся (onyx-ui §4.1),
// двойной тап гасит квитанция mutationId (§4.4).

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { capabilitiesForUser } from "@/lib/permissions";
import { getLocale } from "@/lib/i18n/server";
import { cleanMutationId, createOnce } from "@/lib/mutation-once";
import { parseVolumeQtyFields } from "@/lib/validators/volume-qty";
import {
  parseWriteOffReason,
  validateWriteOffReason,
  writeOffBatchInTx,
  WriteOffError,
  WRITE_OFF_MUTATION_KIND,
} from "@/lib/write-off";
import writeOffDict from "@/i18n/write-off";

export interface WriteOffFormState {
  /** Растёт на каждый успех — форма по нему очищает поля. */
  okSeq: number;
  ok?: string;
  error?: string;
  fieldErrors?: Partial<Record<"qty" | "reason" | "comment" | "pattern", string>>;
}

function fmtArea(n: number, locale: "ru" | "uz"): string {
  return n.toLocaleString(locale === "uz" ? "uz-Latn-UZ" : "ru-RU", {
    maximumFractionDigits: 3,
  });
}

export async function writeOffBatch(
  prev: WriteOffFormState,
  formData: FormData,
): Promise<WriteOffFormState> {
  const locale = await getLocale();
  const t = writeOffDict[locale];
  const user = await getCurrentUser();
  if (!user) return { okSeq: prev.okSeq, error: t.err.noActor };
  if (!capabilitiesForUser(user).canWriteOffStock) {
    return { okSeq: prev.okSeq, error: t.err.denied };
  }

  const str = (k: string) => String(formData.get(k) ?? "");
  const stoneTypeId = str("stoneTypeId").trim();
  const batchId = str("batchId").trim();
  const batchPatternId = str("batchPatternId").trim() || null;
  const unit = str("unit") === "m2" ? "m2" : "slabs";
  const rawQty = str("qty");
  const reason = parseWriteOffReason(formData.get("reason"));
  const comment = str("comment").trim();

  const fieldErrors: WriteOffFormState["fieldErrors"] = {};
  const vol = parseVolumeQtyFields(
    unit === "slabs" ? rawQty : "",
    unit === "m2" ? rawQty : "",
    locale,
  );
  if (!vol.ok) fieldErrors.qty = Object.values(vol.errors)[0];
  const bad = validateWriteOffReason(reason, comment, locale);
  if (bad) fieldErrors[bad.field] = bad.message;
  if (Object.keys(fieldErrors).length > 0 || !vol.ok || !reason) {
    return { okSeq: prev.okSeq, fieldErrors };
  }

  const batch = await db.batch.findFirst({
    where: { id: batchId, stoneTypeId },
    select: { id: true },
  });
  if (!batch) return { okSeq: prev.okSeq, error: t.err.notFound };

  let done: { qtySlabs: number | null; qtyAreaM2: number | null } = {
    qtySlabs: vol.qtySlabs,
    qtyAreaM2: vol.qtyAreaM2,
  };
  try {
    await createOnce(
      db,
      {
        mutationId: cleanMutationId(formData.get("mutationId")),
        kind: WRITE_OFF_MUTATION_KIND,
        entityType: "AuditLog",
        userId: user.id,
      },
      async (tx) => {
        const r = await writeOffBatchInTx(tx, {
          batchId: batch.id,
          batchPatternId,
          qtySlabs: vol.qtySlabs,
          qtyAreaM2: vol.qtyAreaM2,
          reason,
          comment,
          actorId: user.id,
          locale,
        });
        done = { qtySlabs: r.qtySlabs, qtyAreaM2: r.qtyAreaM2 };
        return r.auditId;
      },
    );
  } catch (e) {
    if (e instanceof WriteOffError) return { okSeq: prev.okSeq, error: e.message };
    throw e;
  }

  revalidatePath(`/kamen/${stoneTypeId}`);
  const what = [
    done.qtySlabs !== null ? t.slabs(done.qtySlabs) : null,
    done.qtyAreaM2 !== null ? t.area(fmtArea(done.qtyAreaM2, locale)) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return { okSeq: prev.okSeq + 1, ok: t.done(what) };
}
