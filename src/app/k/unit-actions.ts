"use server";

// T-17 — карточка плиты / куска (/k/<код>): дефекты и «Списать».
// Гейт — первым делом, на сервере: дефекты — склад (canManageWarehouse),
// списание — владелец / зав. складом (canEditBatchQuantity). Запись и
// AuditLog — src/lib/slab-units.ts (одна транзакция; списание — под batch-lock).

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { currentActorId, getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import slabsDict from "@/i18n/slabs";
import { normalizeStoneCode } from "@/lib/stone-code";
import {
  addDefectInTx,
  isDefectKind,
  parseUnitKind,
  removeDefectInTx,
  SlabUnitError,
  validateDefect,
  validateWriteOffReason,
  writeOffUnitInTx,
} from "@/lib/slab-units";

const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

export interface UnitFormState {
  error: string | null;
  /** Поле, к которому относится ошибка (показывается под ним); нет — ошибка формы. */
  field?: "defectKind" | "note" | "photo" | "reason";
  /** Счётчик успешных отправок — форма по нему очищает поля (решение из ответа сервера). */
  okSeq: number;
}

function backOf(formData: FormData): string {
  const code = normalizeStoneCode(String(formData.get("code") ?? ""));
  return code ? `/k/${code}` : "/poisk";
}

export async function addDefect(prev: UnitFormState, formData: FormData): Promise<UnitFormState> {
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const t = slabsDict[locale].err;
  if (!caps.canManageWarehouse) return { okSeq: prev.okSeq, error: t.denied };
  const kind = parseUnitKind(formData.get("unitKind"));
  const unitId = String(formData.get("unitId") ?? "").trim();
  const defectKind = String(formData.get("defectKind") ?? "");
  const note = String(formData.get("note") ?? "");
  if (!kind || !unitId) return { okSeq: prev.okSeq, error: t.stale };
  const bad = validateDefect({ defectKind, note }, locale);
  if (bad) return { okSeq: prev.okSeq, error: bad, field: isDefectKind(defectKind) ? "note" : "defectKind" };
  const actorId = await currentActorId();
  if (!actorId) return { okSeq: prev.okSeq, error: t.noActor };

  // Фото (необязательно): обычный Photo плиты/куска через общий helper, ссылка
  // /api/photo/<id> — в дефекте. Вне транзакции (сетевая загрузка); сбой — ошибка
  // формы, дефект не пишем (введённое остаётся в форме).
  let photoUrl: string | null = null;
  const file = formData.get("photo");
  if (file instanceof File && file.size > 0) {
    if (!file.type.startsWith("image/") || file.size > MAX_PHOTO_BYTES) {
      return { okSeq: prev.okSeq, error: t.photoBad, field: "photo" };
    }
    const unit =
      kind === "SLAB"
        ? await db.slab.findUnique({ where: { id: unitId }, select: { stoneTypeId: true } })
        : await db.piece.findUnique({ where: { id: unitId }, select: { stoneTypeId: true } });
    if (!unit) return { okSeq: prev.okSeq, error: t.unitNotFound };
    try {
      const { storePhotoBlob } = await import("@/lib/photo-blob");
      const now = new Date();
      const photo = await storePhotoBlob({
        pathPrefix: `defects/${unitId}-${now.getTime()}`,
        bytes: Buffer.from(await file.arrayBuffer()),
        mediaType: file.type,
        kind: kind === "SLAB" ? "SLAB" : "PIECE",
        takenAt: now,
        takenById: actorId,
        stoneTypeId: unit.stoneTypeId,
        ...(kind === "SLAB" ? { slabId: unitId } : { pieceId: unitId }),
      });
      photoUrl = `/api/photo/${photo.id}`;
    } catch (err) {
      console.error("[defect] фото не загрузилось:", err);
      return { okSeq: prev.okSeq, error: t.failed };
    }
  }

  try {
    await db.$transaction((tx) =>
      addDefectInTx(tx, { kind, unitId, defectKind, note, photoUrl, actorId, locale }),
    );
  } catch (e) {
    if (e instanceof SlabUnitError) return { okSeq: prev.okSeq, error: e.message };
    throw e;
  }
  revalidatePath(backOf(formData));
  return { error: null, okSeq: prev.okSeq + 1 };
}

export async function removeDefect(formData: FormData): Promise<void> {
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const t = slabsDict[locale];
  const back = backOf(formData);
  if (!caps.canManageWarehouse) redirect(`${back}?defErr=${encodeURIComponent(t.err.denied)}#defects`);
  const defectId = String(formData.get("defectId") ?? "").trim();
  const actorId = await currentActorId();
  if (!actorId) redirect(`${back}?defErr=${encodeURIComponent(t.err.noActor)}#defects`);
  try {
    await db.$transaction((tx) => removeDefectInTx(tx, { defectId, actorId, locale }));
  } catch (e) {
    if (e instanceof SlabUnitError) redirect(`${back}?defErr=${encodeURIComponent(e.message)}#defects`);
    throw e;
  }
  revalidatePath(back);
  redirect(`${back}?def=removed#defects`);
}

export async function writeOffUnit(prev: UnitFormState, formData: FormData): Promise<UnitFormState> {
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const t = slabsDict[locale].err;
  if (!caps.canEditBatchQuantity && !caps.canWriteOffStock) return { okSeq: prev.okSeq, error: t.deniedLead };
  const kind = parseUnitKind(formData.get("unitKind"));
  const unitId = String(formData.get("unitId") ?? "").trim();
  const reason = String(formData.get("reason") ?? "");
  if (!kind || !unitId) return { okSeq: prev.okSeq, error: t.stale };
  const bad = validateWriteOffReason(reason, locale);
  if (bad) return { okSeq: prev.okSeq, error: bad, field: "reason" };
  const actorId = await currentActorId();
  if (!actorId) return { okSeq: prev.okSeq, error: t.noActor };
  try {
    await db.$transaction((tx) => writeOffUnitInTx(tx, { kind, unitId, reason, actorId, locale }));
  } catch (e) {
    if (e instanceof SlabUnitError) return { okSeq: prev.okSeq, error: e.message };
    throw e;
  }
  revalidatePath(backOf(formData));
  return { error: null, okSeq: prev.okSeq + 1 };
}
