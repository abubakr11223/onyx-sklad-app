"use server";

// Тендер ТЗ §4.1 (T-03) — характеристики, теги и архив вида камня.
// Только владелец, по РЕАЛЬНОЙ сессии (как editStoneType). Изменение +
// AuditLog(STONE_EDIT) — одной транзакцией. Характеристики — форма на
// useActionState (ошибка у поля); архив — redirect с ?archOk / ?archErr.

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { safeLocalPath } from "@/lib/safe-path";
import { validateStoneSpecs } from "@/lib/stone-specs";
import { formError, formOk, type ActionFormState } from "@/lib/action-form-state";

function backOf(formData: FormData, stoneTypeId: string): string {
  return safeLocalPath(formData.get("next"), stoneTypeId ? `/kamen/${stoneTypeId}` : "/poisk");
}

/**
 * Сохранить характеристики и набор тегов вида (useActionState). Ошибка —
 * код поля (country/density/water/frost) или denied/notfound/failed;
 * значения формы держит клиент (StoneSpecsForm), ничего не теряется.
 */
export async function saveStoneSpecs(_prev: ActionFormState, formData: FormData): Promise<ActionFormState> {
  const stoneTypeId = String(formData.get("stoneTypeId") ?? "").trim();
  const next = backOf(formData, stoneTypeId);
  const me = await getRealSessionUser();
  if (!me || me.role !== "OWNER") return formError("denied");
  if (!stoneTypeId) return formError("notfound");

  const parsed = validateStoneSpecs({
    originCountry: String(formData.get("originCountry") ?? ""),
    densityGcm3: String(formData.get("densityGcm3") ?? ""),
    waterAbsorptionPct: String(formData.get("waterAbsorptionPct") ?? ""),
    frostResistanceCycles: String(formData.get("frostResistanceCycles") ?? ""),
    leadTimeDays: String(formData.get("leadTimeDays") ?? ""),
    applications: formData.getAll("applications").map(String),
    tagIds: formData.getAll("tagIds").map(String),
  });
  if (!parsed.ok) return formError(parsed.error);
  const v = parsed.value;

  const found = await db.stoneType.findUnique({
    where: { id: stoneTypeId },
    select: { id: true, name: true, tags: { select: { tagId: true } } },
  });
  if (!found) return formError("notfound");

  // Только существующие теги (форма шлёт id из справочника; удалённый — пропуск).
  const tags =
    v.tagIds.length > 0
      ? await db.tag.findMany({ where: { id: { in: v.tagIds } }, select: { id: true, name: true } })
      : [];
  const wanted = new Set(tags.map((t) => t.id));
  const had = new Set(found.tags.map((t) => t.tagId));
  const add = [...wanted].filter((id) => !had.has(id));
  const remove = [...had].filter((id) => !wanted.has(id));

  try {
    await db.$transaction(async (tx) => {
      await tx.stoneType.update({
        where: { id: stoneTypeId },
        data: {
          originCountry: v.originCountry,
          densityGcm3: v.densityGcm3 === null ? null : v.densityGcm3.toFixed(3),
          waterAbsorptionPct: v.waterAbsorptionPct === null ? null : v.waterAbsorptionPct.toFixed(3),
          frostResistanceCycles: v.frostResistanceCycles,
          leadTimeDays: v.leadTimeDays,
          applications: { set: v.applications },
        },
      });
      if (remove.length > 0) {
        await tx.stoneTypeTag.deleteMany({ where: { stoneTypeId, tagId: { in: remove } } });
      }
      if (add.length > 0) {
        await tx.stoneTypeTag.createMany({
          data: add.map((tagId) => ({ stoneTypeId, tagId })),
          skipDuplicates: true,
        });
      }
      await tx.auditLog.create({
        data: {
          userId: me.id,
          action: "STONE_EDIT",
          entityType: "StoneType",
          entityId: stoneTypeId,
          payload: {
            kind: "stonetype.specs",
            name: found.name,
            originCountry: v.originCountry,
            densityGcm3: v.densityGcm3,
            waterAbsorptionPct: v.waterAbsorptionPct,
            frostResistanceCycles: v.frostResistanceCycles,
            leadTimeDays: v.leadTimeDays,
            applications: v.applications,
            tags: tags.map((t) => t.name).sort(),
          },
        },
      });
    });
  } catch (e) {
    console.error("[kamen] specs save:", e);
    return formError("failed");
  }

  revalidatePath(next);
  revalidatePath("/katalog");
  return formOk("saved");
}

/** «Архивировать / Вернуть из архива» (archived = "1" / "0"). */
export async function setStoneArchived(formData: FormData): Promise<void> {
  const stoneTypeId = String(formData.get("stoneTypeId") ?? "").trim();
  const next = backOf(formData, stoneTypeId);
  const me = await getRealSessionUser();
  if (!me || me.role !== "OWNER") redirect(`${next}?archErr=denied#archive`);
  const archived = String(formData.get("archived") ?? "") === "1";

  const found = stoneTypeId
    ? await db.stoneType.findUnique({
        where: { id: stoneTypeId },
        select: { id: true, name: true, isArchived: true },
      })
    : null;
  if (!found) redirect(`${next}?archErr=notfound#archive`);

  if (found!.isArchived !== archived) {
    await db.$transaction(async (tx) => {
      await tx.stoneType.update({ where: { id: stoneTypeId }, data: { isArchived: archived } });
      await tx.auditLog.create({
        data: {
          userId: me!.id,
          action: "STONE_EDIT",
          entityType: "StoneType",
          entityId: stoneTypeId,
          payload: {
            kind: archived ? "stonetype.archive" : "stonetype.unarchive",
            name: found!.name,
            from: found!.isArchived,
            to: archived,
          },
        },
      });
    });
  }

  revalidatePath(next);
  revalidatePath("/katalog");
  revalidatePath("/poisk");
  revalidatePath("/tegi");
  redirect(`${next}?archOk=${archived ? "1" : "0"}#archive`);
}
