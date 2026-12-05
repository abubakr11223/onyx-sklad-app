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
import { getLocale } from "@/lib/i18n/server";
import poisk from "@/i18n/poisk";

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
  // Текст ошибки — на языке сотрудника (?photoErr показывается как есть).
  const pe = poisk[await getLocale()].photoErr;

  // R2 — DEFENSE-IN-DEPTH: запрос фото — canRequestPhoto (OWNER/MANAGER). Склад
  // видит наличие, но не шлёт фотозапросы. Прямой POST блокируется на сервере.
  if (!(await getCapabilities()).canRequestPhoto) {
    redirect(`${next}?photoErr=${encodeURIComponent(pe.denied)}`);
  }

  if (!batchId) {
    redirect(`${next}?photoErr=${encodeURIComponent(pe.noBatch)}`);
  }

  const managerId = await currentActorId();
  if (!managerId) {
    redirect(
      `${next}?photoErr=${encodeURIComponent(pe.noUser)}`,
    );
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
      redirect(`${next}?photoErr=${encodeURIComponent(e.message)}`);
    }
    throw e;
  }

  // So'rov yaratildi va saqlandi; yetkazilish alohida bayroq bilan.
  redirect(`${next}?photo=${noDelivery ? "nodelivery" : "ok"}`);
}
