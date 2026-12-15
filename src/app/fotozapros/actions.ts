"use server";

// TG-B / §6.1 — fotozaprosni «Готово» bilan yopish (server action).
// §6.1 bo'yicha bir zapros N plita to'playdi: foto tushganda zapros DONE
// BO'LMAYDI (PENDING qolib ketma-ket plitalarni qabul qiladi). Menejer plitalar
// yetarli deb hisoblaganda shu amal bilan zaprosni yopadi (PENDING → DONE).
//
// Logika sodda (§9): faqat status yangilash. Avtorizatsiya — canRequestPhoto
// (OWNER/MANAGER), poisk/actions.ts uslubidagi defense-in-depth.
//
// Bulk close: bir nechta PENDING → DONE (o‘chirish EMAS). Bot FIFO qoidasiga
// tegmaydi — faqat ochiq navbatni qisqartiradi (owner tanlovi: tugma, auto-expiry yo‘q).
//
// Pure helpers: ./bulk-close.ts (NOT re-exported from this file — "use server"
// modules may only export async actions).

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCapabilities, getCurrentUser } from "@/lib/session";
import { putPhotoBlob } from "@/lib/photo-blob";
import { notifyPhotoReadySafe } from "@/lib/notify-events";
import { separateSlabWithPhoto } from "@/lib/slab-separation";
import { sendMessage } from "@/lib/telegram";
import {
  attachRequestPhoto,
  canAttach,
  loadAttachRequest,
  type AttachPhotoDeps,
} from "@/lib/photo-request-attach";
import { bulkCloseWhere, parseBulkCloseForm } from "./bulk-close";
import { getLocale } from "@/lib/i18n/server";
import fotozapros from "@/i18n/fotozapros";

export async function closePhotoRequest(formData: FormData): Promise<void> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const id = String(formData.get("id") ?? "").trim();
  const m = fotozapros[await getLocale()];

  // Defense-in-depth: zaprosni yopish — canRequestPhoto (OWNER/MANAGER). Skladchi
  // fotolaydi, ammo zaprosni menejer yopadi. To'g'ridan-to'g'ri POST bloklanadi.
  if (!(await getCapabilities()).canRequestPhoto) {
    redirect(
      `/fotozapros?closeErr=${encodeURIComponent(m.errDenied)}`,
    );
  }

  if (!id) {
    redirect(`/fotozapros?closeErr=${encodeURIComponent(m.errNotFound)}`);
  }

  // Faqat PENDING → DONE (idempotent: allaqachon DONE/CANCELLED bo'lsa updateMany
  // count=0 — xatosiz, redirect baribir bo'ladi). completedAt yopilgan paytni yozadi.
  await db.photoRequest.updateMany({
    where: { id, status: "PENDING" },
    data: { status: "DONE", completedAt: new Date() },
  });

  redirect("/fotozapros?closed=ok");
}

/**
 * Bulk: all matching PENDING → DONE + completedAt (same semantics as single close).
 * Requires confirm token + ack. Scope default «older» is safer than «all».
 */
export async function bulkClosePhotoRequests(
  formData: FormData,
): Promise<void> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const locale = await getLocale();
  const m = fotozapros[locale];
  if (!(await getCapabilities()).canRequestPhoto) {
    redirect(
      `/fotozapros?closeErr=${encodeURIComponent(m.errDenied)}`,
    );
  }

  const parsed = parseBulkCloseForm(formData, locale);
  if (!parsed.ok) {
    redirect(`/fotozapros?closeErr=${encodeURIComponent(parsed.error)}`);
  }

  const where = bulkCloseWhere(parsed.scope, parsed.olderThanDays);
  const result = await db.photoRequest.updateMany({
    where,
    data: { status: "DONE", completedAt: new Date() },
  });

  redirect(
    `/fotozapros?closed=bulk&n=${result.count}&scope=${parsed.scope}`,
  );
}

/** Фото из приложения — до ужатия в браузере (client-image) с запасом. */
const MAX_REQUEST_PHOTO_UPLOAD_BYTES = 15 * 1024 * 1024;

/**
 * Складчик присылает фото по запросу прямо из приложения (камера/галерея) —
 * так же, как в Telegram-бот: src/lib/photo-request-attach.ts.
 */
export async function uploadRequestPhoto(formData: FormData): Promise<void> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const m = fotozapros[await getLocale()];
  const fail = (msg: string): never => redirect(`/fotozapros?shotErr=${encodeURIComponent(msg)}`);

  const [caps, user] = await Promise.all([getCapabilities(), getCurrentUser()]);
  if (!user || !caps.canManageWarehouse) fail(m.photoErrDenied);

  const id = String(formData.get("id") ?? "").trim();
  // В форме два input'а «photo» (камера и галерея) — берём непустой.
  const file = formData.getAll("photo").find((f) => f instanceof File && f.size > 0);
  if (!id) fail(m.errNotFound);
  if (!(file instanceof File) || file.size === 0) fail(m.photoErrEmpty);
  const photo = file as File;
  if (!photo.type.startsWith("image/")) fail(m.photoErrType);
  if (photo.size > MAX_REQUEST_PHOTO_UPLOAD_BYTES) fail(m.photoErrTooBig);

  const deps: AttachPhotoDeps = {
    db: db as unknown as AttachPhotoDeps["db"],
    separateSlabWithPhoto: (input, p) => separateSlabWithPhoto(input, p),
    sendMessage: (chatId, text) => sendMessage(chatId, text),
  };

  // Сначала проверка запроса — не грузить файл зря.
  const pre = canAttach(await loadAttachRequest(deps, id), user!.id);
  if (pre !== "ok") fail(m.photoResult[pre]);

  let storageKey: string;
  try {
    ({ storageKey } = await putPhotoBlob({
      pathPrefix: `photo-requests/${id}/${Date.now()}`,
      bytes: Buffer.from(await photo.arrayBuffer()),
      mediaType: photo.type || "image/jpeg",
    }));
  } catch (err) {
    console.error("[fotozapros] фото не загрузилось:", err);
    fail(m.photoErrUpload);
  }

  const result = await attachRequestPhoto(deps, {
    requestId: id,
    userId: user!.id,
    storageKey: storageKey!,
  });
  if (result !== "saved") fail(m.photoResult[result]);
  // Менеджеру — в приложение (Telegram ему уже ушёл из attachRequestPhoto).
  await notifyPhotoReadySafe(db, id);
  redirect("/fotozapros?shot=ok");
}
