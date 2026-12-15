"use server";

// TG-B1 — fotozapros: server action (TZ §5.3). Logika — src/lib/photo-requests.ts
// (kelajakdagi bot ham qayta ishlatadi); bu yerda faqat forma razbor,
// stub-avtorizatsiya va xatoni UI ga yo'naltirish.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { sendMessage } from "@/lib/telegram";
import {
  PhotoRequestError,
  createAndDispatchPhotoRequest,
} from "@/lib/photo-requests";
import { AI_PHOTO_MAX_BYTES, aiPhotoSearch, aiTextSearch } from "@/lib/ai-search";
import { poiskDescribeHref, poiskSearchHref } from "@/lib/poisk-describe";
import { safeLocalPath } from "@/lib/safe-path";
import { notifyPhotoRequestSafe } from "@/lib/notify-events";

/**
 * Куда вернуться после запроса фото. По умолчанию /poisk (поведение как было).
 * Защита от open-redirect — общий `safeLocalPath` (только локальный путь).
 */
function safeNext(raw: unknown): string {
  return safeLocalPath(raw, "/poisk");
}

export async function requestPhoto(formData: FormData): Promise<void> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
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
    // В приложение — всему складу, с Telegram или без (не бросает).
    await notifyPhotoRequestSafe(db, result.request.id);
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

// ── U1-B — «Поиск по описанию» и «Найти по фото» на /poisk ──────────────────
// Раньше результат открывался в «Каталоге» (/katalog) — сотрудник терял свою
// страницу поиска. Теперь тот же разбор запроса (ai-search.ts: фраза/фото →
// фильтры), но ответ — /poisk с этими фильтрами; список рисует сама /poisk.
// Только сотрудник (как и сама /poisk): партнёр ищет в каталоге.

async function staffOnly(): Promise<void> {
  const caps = await getCapabilities();
  if (caps.requestsRouteToManager || !caps.canSeeExactRemainder) redirect("/katalog");
}

export async function poiskTextSearch(formData: FormData): Promise<void> {
  await staffOnly();
  const text = String(formData.get("ai") ?? "").trim();
  if (!text) redirect("/poisk");
  const res = await aiTextSearch(db, { text, viewer: "staff", channel: "STAFF" });
  redirect(poiskDescribeHref(res.params));
}

export async function poiskPhotoSearch(formData: FormData): Promise<void> {
  await staffOnly();
  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0 || !file.type.startsWith("image/")) {
    redirect("/poisk?aiPhoto=bad#results");
  }
  if (file.size > AI_PHOTO_MAX_BYTES) redirect("/poisk?aiPhoto=big#results");
  const res = await aiPhotoSearch(db, {
    bytes: Buffer.from(await file.arrayBuffer()),
    viewer: "staff",
    channel: "STAFF",
  });
  redirect(poiskDescribeHref(res.params));
}

/**
 * Обычный поиск (название / размер). Раньше — GET-форма без признака
 * отправки: на медленной сети кнопка «Найти» выглядела мёртвой, люди жали
 * второй раз. Через action кнопка (SubmitButton) показывает спиннер, пока
 * открывается ответ. Адрес результата тот же: /poisk?q=…&l=…&w=…
 */
export async function poiskSearch(formData: FormData): Promise<void> {
  redirect(poiskSearchHref(formData));
}
