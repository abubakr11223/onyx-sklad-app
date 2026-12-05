"use server";

// TG-B1 — fotozapros: server action (TZ §5.3). Logika — src/lib/photo-requests.ts
// (kelajakdagi bot ham qayta ishlatadi); bu yerda faqat forma razbor,
// stub-avtorizatsiya va xatoni UI ga yo'naltirish.

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { sendMessage } from "@/lib/telegram";
import {
  PhotoRequestError,
  createAndDispatchPhotoRequest,
} from "@/lib/photo-requests";

/**
 * Куда вернуться после запроса фото. По умолчанию /poisk (поведение как было).
 * Защита от open-redirect: путь должен быть локальным (начинаться с «/», но не
 * «//» и не «/\» — иначе браузер трактует как внешний хост).
 */
function safeNext(raw: unknown): string {
  const s = String(raw ?? "").trim();
  if (!s.startsWith("/") || s.startsWith("//") || s.startsWith("/\\")) {
    return "/poisk";
  }
  return s;
}

export async function requestPhoto(formData: FormData): Promise<void> {
  const batchId = String(formData.get("batchId") ?? "").trim();
  const batchLocationId = String(formData.get("batchLocationId") ?? "").trim() || null;
  const comment = String(formData.get("comment") ?? "").trim() || null;
  const next = safeNext(formData.get("next"));
  // ?photoErr=<код> — текст по языку выбирает страница/FlashToaster
  // (src/lib/flash-errors.ts → common.flashPhotoErr).

  // R2 — DEFENSE-IN-DEPTH: запрос фото — canRequestPhoto (OWNER/MANAGER). Склад
  // видит наличие, но не шлёт фотозапросы. Прямой POST блокируется на сервере.
  if (!(await getCapabilities()).canRequestPhoto) {
    redirect(`${next}?photoErr=denied`);
  }

  if (!batchId) {
    redirect(`${next}?photoErr=noBatch`);
  }

  const managerId = await currentActorId();
  if (!managerId) {
    redirect(`${next}?photoErr=noUser`);
  }

  // BUG-04: yaratish OK bo'lsa ham, hech kimga yetmasligi mumkin (telegramId'li
  // skladchi yo'q yoki hammasiga send FAILED). Bu holni menejerga ko'rsatamiz.
  let noDelivery = false;
  try {
    const result = await createAndDispatchPhotoRequest(
      { managerId, batchId, batchLocationId, comment },
      { db, sendMessage },
    );
    noDelivery = result.noWorkers || result.dispatchedTo === 0;
  } catch (e) {
    if (e instanceof PhotoRequestError) {
      // batchId уже проверен выше: VALIDATION здесь — только чужая локация.
      redirect(`${next}?photoErr=${e.code === "NOT_FOUND" ? "notFound" : "badLocation"}`);
    }
    throw e;
  }

  // So'rov yaratildi va saqlandi; yetkazilish alohida bayroq bilan.
  redirect(`${next}?photo=${noDelivery ? "nodelivery" : "ok"}`);
}
