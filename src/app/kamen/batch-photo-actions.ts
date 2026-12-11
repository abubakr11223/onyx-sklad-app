"use server";

// Фото партии на карточке камня (видео зав. склада, 2026-12): после приёмки
// фото было не добавить и не поменять. Теперь весь персонал (canEditBatchPhotos)
// добавляет снимки с камеры/галереи и убирает плохие.
//
// Удаление НЕ теряет данные: строка Photo уходит с сайта, файл в хранилище
// остаётся, а в журнал (PHOTO_UPLOAD, deleted: true) пишется всё, что нужно,
// чтобы вернуть фото: storageKey, takenAt, кто снял, партия. Так же устроено
// удаление «В интерьере» (texture-actions.ts).
//
// Обе формы — обычный <form action>, результат — redirect с ?bph=… к партии.

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { capabilitiesForUser } from "@/lib/permissions";
import { MAX_BATCH_PHOTOS, MAX_BATCH_PHOTOS_TOTAL } from "@/lib/photos";
import { scheduleTraitsRefresh } from "@/lib/traits-hook";

/** Один файл после ужатия в браузере ~0,5 МБ; 15 МБ — как у приёмки (без ужатия). */
const MAX_FILE_BYTES = 15 * 1024 * 1024;

export type BatchPhotoError = "denied" | "nofile" | "badfile" | "limit" | "failed";

function back(stoneTypeId: string, batchId: string, q: string): never {
  // b= — к какой партии относится сообщение (хэш до сервера не доходит).
  const target = batchId ? `&b=${encodeURIComponent(batchId)}#batch-${encodeURIComponent(batchId)}` : "#locations";
  redirect(`/kamen/${encodeURIComponent(stoneTypeId)}?${q}${target}`);
}

/** Сотрудник с правом на фото партии; иначе null (deny by default). */
async function photoActor(): Promise<string | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  // T-14: с учётом настраиваемой роли (как texture-actions).
  return capabilitiesForUser(user).canEditBatchPhotos ? user.id : null;
}

/** Партия существует и принадлежит этому виду камня. */
async function batchOf(stoneTypeId: string, batchId: string): Promise<boolean> {
  if (!stoneTypeId || !batchId) return false;
  const b = await db.batch.findFirst({
    where: { id: batchId, stoneTypeId },
    select: { id: true },
  });
  return b !== null;
}

export async function uploadBatchPhotos(formData: FormData): Promise<void> {
  const stoneTypeId = String(formData.get("stoneTypeId") ?? "");
  const batchId = String(formData.get("batchId") ?? "");
  const actorId = await photoActor();
  if (!actorId) back(stoneTypeId, batchId, "bphErr=denied");
  if (!(await batchOf(stoneTypeId, batchId))) back(stoneTypeId, batchId, "bphErr=failed");

  // Камера и галерея — два input'а с одним именем; пустой (не выбранный) пропускаем.
  const files = formData
    .getAll("photo")
    .filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) back(stoneTypeId, batchId, "bphErr=nofile");
  if (files.some((f) => !f.type.startsWith("image/") || f.size > MAX_FILE_BYTES)) {
    back(stoneTypeId, batchId, "bphErr=badfile");
  }
  if (files.length > MAX_BATCH_PHOTOS) back(stoneTypeId, batchId, "bphErr=limit");
  const have = await db.photo.count({ where: { batchId, kind: "BATCH" } });
  if (have + files.length > MAX_BATCH_PHOTOS_TOTAL) back(stoneTypeId, batchId, "bphErr=limit");

  const { putPhotoBlob, createPhotoRecord } = await import("@/lib/photo-blob");
  const now = new Date();
  let saved = 0;
  try {
    for (const [i, f] of files.entries()) {
      // Файл кладём до транзакции (хранилище не транзакционно), строку Photo
      // и запись журнала — вместе.
      const { storageKey } = await putPhotoBlob({
        pathPrefix: `batches/${batchId}/${now.getTime()}-c${i}`,
        bytes: Buffer.from(await f.arrayBuffer()),
        mediaType: f.type,
      });
      await db.$transaction(async (tx) => {
        const photo = await createPhotoRecord(tx, {
          storageKey,
          kind: "BATCH",
          takenAt: now,
          takenById: actorId,
          batchId,
        });
        await tx.auditLog.create({
          data: {
            userId: actorId,
            action: "PHOTO_UPLOAD",
            entityType: "Batch",
            entityId: batchId,
            payload: { kind: "BATCH", photoId: photo.id, storageKey, stoneTypeId },
          },
        });
      });
      saved++;
    }
  } catch (err) {
    console.error("[batch-photo] upload:", err);
    if (saved > 0) scheduleTraitsRefresh([batchId]);
    revalidatePath(`/kamen/${stoneTypeId}`);
    back(stoneTypeId, batchId, `bphErr=failed&n=${saved}`);
  }
  // Фото партии — источник цвета/узора для каталога: пересчитать признаки.
  scheduleTraitsRefresh([batchId]);
  revalidatePath(`/kamen/${stoneTypeId}`);
  back(stoneTypeId, batchId, `bph=ok&n=${saved}`);
}

export async function deleteBatchPhoto(formData: FormData): Promise<void> {
  const stoneTypeId = String(formData.get("stoneTypeId") ?? "");
  const batchId = String(formData.get("batchId") ?? "");
  const photoId = String(formData.get("photoId") ?? "");
  const actorId = await photoActor();
  if (!actorId) back(stoneTypeId, batchId, "bphErr=denied");
  // Подтверждение — на сервере тоже: без него ничего не удаляем.
  if (formData.get("confirm") !== "yes") back(stoneTypeId, batchId, "bphErr=failed");
  if (!photoId || !(await batchOf(stoneTypeId, batchId))) {
    back(stoneTypeId, batchId, "bphErr=failed");
  }

  let deleted = 0;
  try {
    deleted = await db.$transaction(async (tx) => {
      // Только общее фото ЭТОЙ партии — не узор, не плиту, не интерьер.
      const photo = await tx.photo.findFirst({
        where: { id: photoId, batchId, kind: "BATCH" },
        select: { id: true, storageKey: true, takenAt: true, takenById: true, createdAt: true },
      });
      if (!photo) return 0;
      const res = await tx.photo.deleteMany({ where: { id: photo.id, batchId, kind: "BATCH" } });
      if (res.count === 0) return 0;
      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: "PHOTO_UPLOAD",
          entityType: "Batch",
          entityId: batchId,
          // Всё для восстановления: файл не удалён, лежит по storageKey.
          payload: {
            kind: "BATCH",
            photoId: photo.id,
            deleted: true,
            storageKey: photo.storageKey,
            takenAt: photo.takenAt.toISOString(),
            takenById: photo.takenById,
            createdAt: photo.createdAt.toISOString(),
            batchId,
            stoneTypeId,
          },
        },
      });
      return res.count;
    });
  } catch (err) {
    console.error("[batch-photo] delete:", err);
    back(stoneTypeId, batchId, "bphErr=failed");
  }
  if (deleted > 0) scheduleTraitsRefresh([batchId]);
  revalidatePath(`/kamen/${stoneTypeId}`);
  back(stoneTypeId, batchId, deleted > 0 ? "bph=del" : "bphErr=failed");
}
