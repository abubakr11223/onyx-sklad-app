// Bot orqali kelgan rasmlarni O'Z omborimizga ko'chirish.
//
// Muammo: bot rasmi bilan Photo.storageKey = Telegram file_id yozilardi —
// baytlar Telegram serverida, bizda faqat havola. Bot o'chirilsa (yoki tokeni
// almashsa) bu rasmlar ochilmay qoladi. Endi:
//
//   1) Qabul paytida (webhook): getFile → downloadFile → putPhotoBlob, Photo'ga
//      O'Z kalitimiz (Blob URL yoki `local:`) yoziladi. Ko'chirish yiqilsa —
//      eskicha file_id yoziladi: rasm YO'QOLMAYDI, skladchining oqimi buzilmaydi.
//   2) Eski yozuvlar uchun — backfillTelegramPhotos (cron-xavfsiz endpoint,
//      /api/cron/telegram-photos): porsiyalab ko'chiradi, qayta ishga tushirish
//      xavfsiz (ko'chirilgan kalit endi file_id emas — so'rovga tushmaydi).
//
// Telegram file_id saqlaydigan YAGONA ustun — Photo.storageKey (boshqa
// jadvallar — StoneTexture, Sample.photoUrl, SlabDefect.photoUrl — faqat
// ilovadan yuklangan fayl yoki /api/photo havolasini saqlaydi).
//
// Modul SOF: Telegram va ombor inyeksiya qilinadi (testda mock).

import { contentTypeFromPath, isLocalKey, isRemoteUrl } from "@/lib/storage/photo-storage";

export interface TelegramPhotoCopyIo {
  getFile(fileId: string): Promise<{ file_path?: string } | null>;
  downloadFile(filePath: string): Promise<Uint8Array | null>;
  putPhotoBlob(params: {
    pathPrefix: string;
    bytes: Buffer;
    mediaType: string;
  }): Promise<{ storageKey: string }>;
}

/** Kalit Telegram file_id'mi (ya'ni bizning omborda EMAS)? */
export function isTelegramFileKey(storageKey: string): boolean {
  const k = storageKey.trim();
  return k.length > 0 && !isRemoteUrl(k) && !isLocalKey(k);
}

/**
 * Telegram faylini omborga ko'chiradi. Muvaffaqiyat → yangi storageKey;
 * Telegram fayl bermasa yoki ombor yiqilsa → null. HECH QACHON throw qilmaydi.
 */
export async function copyTelegramPhoto(
  fileId: string,
  pathPrefix: string,
  io: TelegramPhotoCopyIo,
): Promise<string | null> {
  try {
    const file = await io.getFile(fileId);
    if (!file?.file_path) return null;
    const bytes = await io.downloadFile(file.file_path);
    if (!bytes || bytes.byteLength === 0) return null;
    const { storageKey } = await io.putPhotoBlob({
      pathPrefix,
      bytes: Buffer.from(bytes),
      mediaType: contentTypeFromPath(file.file_path),
    });
    return storageKey || null;
  } catch (err) {
    console.error("[telegram-photo-copy] ko'chirib bo'lmadi:", err);
    return null;
  }
}

/** Webhook kutishi chegarasi: Telegram sekin bo'lsa skladchi javobsiz qolmasin. */
export const BOT_PHOTO_COPY_TIMEOUT_MS = 15_000;

/**
 * Bot rasmi uchun Photo.storageKey: imkon bo'lsa o'z omborimiz, aks holda
 * file_id (eskicha). Throw QILMAYDI va timeoutMs'dan ortiq kutmaydi.
 */
export async function persistBotPhoto(
  fileId: string,
  pathPrefix: string,
  io: TelegramPhotoCopyIo,
  timeoutMs: number = BOT_PHOTO_COPY_TIMEOUT_MS,
): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    const key = await Promise.race([copyTelegramPhoto(fileId, pathPrefix, io), timeout]);
    if (key) return key;
    console.warn("[telegram-photo-copy] ombor nusxasi yo'q — file_id saqlanadi.");
    return fileId;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ───────────────────────── Backfill ─────────────────────────

export const BACKFILL_DEFAULT_LIMIT = 50;
export const BACKFILL_MAX_LIMIT = 100;

export interface BackfillDb {
  photo: {
    findMany(args: {
      where: {
        AND: Array<{ NOT: { storageKey: { startsWith: string } } }>;
        id?: { gt: string };
      };
      orderBy: { id: "asc" };
      take: number;
      select: { id: true; storageKey: true };
    }): Promise<Array<{ id: string; storageKey: string }>>;
    updateMany(args: {
      where: { id: string; storageKey: string };
      data: { storageKey: string };
    }): Promise<{ count: number }>;
  };
}

export interface BackfillResult {
  scanned: number;
  copied: number;
  failed: number;
  /** Keyingi chaqiruv uchun `after`; null — oxiriga yetildi. */
  nextCursor: string | null;
}

/**
 * Eski bot rasmlarini omborga ko'chiradi — bitta porsiya (limit ta).
 *
 *  • Idempotent: ko'chirilgan yozuv kaliti `https://`/`local:` bo'ladi va
 *    so'rovga qayta tushmaydi. Qayta ishga tushirish xavfsiz.
 *  • `after` (id kursori): ko'chirib bo'lmagan yozuvlar (Telegram faylni
 *    bermadi) keyingi porsiyani to'sib qo'ymasin — ulardan o'tib ketamiz.
 *  • Yangilash shartli (id + eski kalit): parallel o'zgarish ustidan yozmaymiz.
 */
export async function backfillTelegramPhotos(
  db: BackfillDb,
  io: TelegramPhotoCopyIo,
  opts: { limit?: number; after?: string | null; now?: () => number } = {},
): Promise<BackfillResult> {
  const limit = Math.min(
    Math.max(1, Math.floor(opts.limit ?? BACKFILL_DEFAULT_LIMIT)),
    BACKFILL_MAX_LIMIT,
  );
  const now = opts.now ?? Date.now;
  const rows = await db.photo.findMany({
    where: {
      AND: [
        { NOT: { storageKey: { startsWith: "http" } } },
        { NOT: { storageKey: { startsWith: "local:" } } },
      ],
      ...(opts.after ? { id: { gt: opts.after } } : {}),
    },
    orderBy: { id: "asc" },
    take: limit,
    select: { id: true, storageKey: true },
  });

  let copied = 0;
  let failed = 0;
  for (const row of rows) {
    // So'rov prefiks bo'yicha; bo'sh/g'alati kalitni bu yerda ham chetlaymiz.
    if (!isTelegramFileKey(row.storageKey)) continue;
    const key = await copyTelegramPhoto(
      row.storageKey,
      `telegram/${row.id}-${now()}`,
      io,
    );
    if (!key) {
      failed++;
      continue;
    }
    const res = await db.photo.updateMany({
      where: { id: row.id, storageKey: row.storageKey },
      data: { storageKey: key },
    });
    if (res.count > 0) copied++;
  }

  return {
    scanned: rows.length,
    copied,
    failed,
    nextCursor: rows.length === limit ? rows[rows.length - 1]!.id : null,
  };
}
