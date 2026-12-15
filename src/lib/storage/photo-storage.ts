// Rasm ombori — DRAYVER ortida. Loyiha oxirida EGANING O'Z SERVERIGA ko'chadi,
// shuning uchun hech bir modul to'g'ridan-to'g'ri Vercel Blob'ga bog'lanmaydi:
// ombor bitta muhit o'zgaruvchisi bilan almashadi.
//
//   PHOTO_STORAGE=vercel-blob   → hozirgi vaqtinchalik holat (Vercel Blob)
//   PHOTO_STORAGE=local         → o'z serveri: fayl diskda (Docker volume)
//   PHOTO_STORAGE berilmagan    → BLOB_READ_WRITE_TOKEN bor bo'lsa vercel-blob,
//                                 aks holda local (VPS'da o'zi to'g'ri tanlaydi)
//
// ── storageKey'ning UCH shakli (Photo.storageKey) ──
//   1) `https://…`      — Vercel Blob (yoki boshqa tashqi URL). Eski yozuvlar.
//   2) `local:sub/dir/x.jpg` — o'z diskimiz, PHOTO_STORAGE_DIR ichida.
//   3) boshqa hamma narsa — Telegram file_id (bot orqali kelgan rasmlar).
//
// Uchalasi BIR VAQTDA yashaydi: ombor almashtirilganda ESKI yozuvlar buzilmaydi,
// chunki har bir kalit o'z shaklini o'zi aytib turadi. Ko'chirishda faqat yangi
// rasmlar yangi omborga tushadi; eskilarini ko'chirish — alohida skript ishi.
//
// ⚠️ Telegram file_id — bu bizning ombor EMAS: baytlar Telegram serverida.
// Yangi bot rasmlari qabul paytida o'z omborimizga ko'chiriladi, eskilari —
// /api/cron/telegram-photos orqali (lib/telegram-photo-copy.ts). file_id kalit
// faqat ko'chirish yiqilgan holda qoladi.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

export type StorageDriver = "vercel-blob" | "local";

/**
 * Muhit o'zgaruvchilari — `StorageEnv` emas, sodda xarita. Sabab: loyiha
 * tipida NODE_ENV majburiy, testda esa bitta kalitli obyekt berish qulay
 * (muhitni butunlay o'zgartirmasdan). process.env shu tipga to'g'ri tushadi.
 */
export type StorageEnv = Record<string, string | undefined>;

/** `local:` prefiksi — kalit o'z diskimizdagi faylni ko'rsatadi. */
export const LOCAL_PREFIX = "local:";

/** Standart papka: Docker'da volume shu yerga ulanadi (docker-compose.prod.yml). */
export const DEFAULT_LOCAL_DIR = "/data/photos";

/**
 * Qaysi drayver ishlaydi. Sof funksiya (env argument bilan) — testda muhitni
 * o'zgartirmasdan tekshiriladi.
 */
export function resolveDriver(
  env: StorageEnv = process.env,
): StorageDriver {
  const explicit = (env.PHOTO_STORAGE ?? "").trim().toLowerCase();
  if (explicit === "local") return "local";
  if (explicit === "vercel-blob" || explicit === "vercel") return "vercel-blob";
  // Aniq ko'rsatilmagan: token bor bo'lsa Blob, yo'q bo'lsa disk. Shu tufayli
  // VPS'da hech narsa sozlamasa ham to'g'ri ishlaydi.
  return env.BLOB_READ_WRITE_TOKEN ? "vercel-blob" : "local";
}

/** Disk ildizi (PHOTO_STORAGE_DIR yoki standart). */
export function localRoot(env: StorageEnv = process.env): string {
  const dir = (env.PHOTO_STORAGE_DIR ?? "").trim();
  return dir.length > 0 ? dir : DEFAULT_LOCAL_DIR;
}

/** MIME → fayl kengaytmasi (photo-blob.ts dagi bilan bir xil qoida). */
export function extFromMime(mime: string): "png" | "webp" | "jpg" {
  if (mime.includes("png")) return "png";
  if (mime.includes("webp")) return "webp";
  return "jpg";
}

/** Kengaytmadan MIME — diskdan yoki Telegram'dan berishda ishlatiladi. */
export function contentTypeFromPath(filePath: string): string {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  return "image/jpeg";
}

/** Tashqi URL (Vercel Blob va h.k.)? */
export function isRemoteUrl(storageKey: string): boolean {
  return /^https?:\/\//.test(storageKey);
}

/** O'z diskimizdagi fayl? */
export function isLocalKey(storageKey: string): boolean {
  return storageKey.startsWith(LOCAL_PREFIX);
}

/**
 * `local:` kalitidan XAVFSIZ nisbiy yo'l. null — kalit yaroqsiz.
 *
 * Nega qattiq tekshiruv: kalit bazadan keladi, ya'ni bir kun noto'g'ri yozuv
 * (yoki qo'lda tahrir) `local:../../etc/passwd` bo'lib qolishi mumkin. Bunday
 * yo'l ildizdan chiqmasligi kerak — path traversal'ni shu yerda yopamiz.
 */
export function localKeyToRelPath(storageKey: string): string | null {
  if (!isLocalKey(storageKey)) return null;
  const raw = storageKey.slice(LOCAL_PREFIX.length).trim();
  if (raw.length === 0) return null;
  if (raw.startsWith("/") || raw.startsWith("\\")) return null;
  if (/^[a-zA-Z]:/.test(raw)) return null; // Windows disk harfi
  if (raw.includes("\0")) return null;
  const parts = raw.split(/[\\/]+/);
  if (parts.some((p) => p === "" || p === "." || p === "..")) return null;
  return parts.join("/");
}

/**
 * Kalitdan to'liq disk yo'li. Ildizdan chiqib ketgan yo'l → null (ikki qatlamli
 * himoya: yuqoridagi tekshiruvdan tashqari, natijani ildiz bilan solishtiramiz).
 */
export function localKeyToAbsPath(
  storageKey: string,
  env: StorageEnv = process.env,
): string | null {
  const rel = localKeyToRelPath(storageKey);
  if (rel === null) return null;
  const root = resolve(localRoot(env));
  const abs = resolve(join(root, rel));
  if (abs !== root && !abs.startsWith(root + sep)) return null;
  return abs;
}

/** `patterns/b1/p1-123` + `image/png` → `patterns/b1/p1-123.png`. */
export function objectPath(pathPrefix: string, mediaType: string): string {
  return `${pathPrefix}.${extFromMime(mediaType)}`;
}

export interface PutObjectParams {
  /** Ombor ichidagi yo'l prefiksi (kengaytmasiz). */
  pathPrefix: string;
  bytes: Buffer;
  mediaType: string;
}

export interface PutObjectResult {
  /** Photo.storageKey sifatida yoziladigan qiymat. */
  storageKey: string;
  mediaType: string;
}

/**
 * Diskka yozish. Papkalar avtomatik yaratiladi. Kalit — `local:...` shaklida,
 * ya'ni o'qish paytida qayerdan olishni kalitning o'zi aytadi.
 */
export async function putLocalObject(
  params: PutObjectParams,
  env: StorageEnv = process.env,
): Promise<PutObjectResult> {
  const rel = objectPath(params.pathPrefix, params.mediaType);
  const key = LOCAL_PREFIX + rel;
  const abs = localKeyToAbsPath(key, env);
  if (abs === null) {
    throw new Error(`Yaroqsiz rasm yo'li: ${params.pathPrefix}`);
  }
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, params.bytes);
  return { storageKey: key, mediaType: params.mediaType };
}

/** Diskdan o'qish. Fayl yo'q/o'qilmasa — null (route 404 beradi). */
export async function readLocalObject(
  storageKey: string,
  env: StorageEnv = process.env,
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  const abs = localKeyToAbsPath(storageKey, env);
  if (abs === null) return null;
  try {
    const buf = await readFile(abs);
    return { bytes: new Uint8Array(buf), contentType: contentTypeFromPath(abs) };
  } catch {
    return null;
  }
}

/**
 * Drayverga qarab yozadi. `@vercel/blob` faqat KERAK BO'LGANDA import qilinadi
 * (dinamik import): o'z serverida bu paket umuman chaqirilmaydi va uning tokeni
 * ham talab qilinmaydi.
 */
export async function putPhotoObject(
  params: PutObjectParams,
  env: StorageEnv = process.env,
): Promise<PutObjectResult> {
  if (resolveDriver(env) === "local") {
    return putLocalObject(params, env);
  }
  const { put } = await import("@vercel/blob");
  const blob = await put(objectPath(params.pathPrefix, params.mediaType), params.bytes, {
    access: "public",
    contentType: params.mediaType,
  });
  return { storageKey: blob.url, mediaType: params.mediaType };
}

// ───────────── ТЗ №20 J — произвольные файлы (текстуры, ZIP) ─────────────

export interface PutFileParams {
  /** Полный путь в хранилище, С расширением (`textures/ONX-…/x-2048.jpg`). */
  path: string;
  bytes: Buffer | Uint8Array;
  contentType: string;
}

export interface PutFileResult {
  storageKey: string;
  /** Vercel Blob: ссылка «скачать» (Content-Disposition: attachment). Диск — null. */
  downloadUrl: string | null;
}

/**
 * Запись файла по точному пути (в отличие от putPhotoObject, где расширение
 * выводится из MIME). Путь перезаписывается — ZIP текстуры пересобирается под
 * тем же именем, когда меняются данные info.txt.
 */
export async function putStorageFile(
  params: PutFileParams,
  env: StorageEnv = process.env,
): Promise<PutFileResult> {
  const bytes = Buffer.isBuffer(params.bytes) ? params.bytes : Buffer.from(params.bytes);
  if (resolveDriver(env) === "local") {
    const key = LOCAL_PREFIX + params.path;
    const abs = localKeyToAbsPath(key, env);
    if (abs === null) throw new Error(`Yaroqsiz fayl yo'li: ${params.path}`);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, bytes);
    return { storageKey: key, downloadUrl: null };
  }
  const { put } = await import("@vercel/blob");
  const blob = await put(params.path, bytes, {
    access: "public",
    contentType: params.contentType,
    addRandomSuffix: false,
    allowOverwrite: true,
  });
  return { storageKey: blob.url, downloadUrl: blob.downloadUrl };
}

/** Байты файла по storageKey (Blob-URL или `local:`). Нет файла → null. */
export async function readStorageBytes(
  storageKey: string,
  env: StorageEnv = process.env,
): Promise<Buffer | null> {
  if (isLocalKey(storageKey)) {
    const obj = await readLocalObject(storageKey, env);
    return obj ? Buffer.from(obj.bytes) : null;
  }
  if (isRemoteUrl(storageKey)) {
    const res = await fetch(storageKey, { cache: "no-store" });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  }
  return null;
}

/**
 * URL нашего Vercel Blob-хранилища (загрузка прямо из браузера)? Сервер
 * скачивает файл по присланной ссылке — без этой проверки action можно было бы
 * заставить ходить на произвольный адрес (SSRF).
 */
export function isOwnBlobUrl(
  url: string,
  pathPrefix: string,
  env: StorageEnv = process.env,
): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:") return false;
  if (!u.hostname.endsWith(".public.blob.vercel-storage.com")) return false;
  // Хранилище — именно наше: id стора зашит в токене (vercel_blob_rw_<id>_…).
  const storeId = /^vercel_blob_rw_([A-Za-z0-9]+)_/.exec(env.BLOB_READ_WRITE_TOKEN ?? "")?.[1];
  if (storeId && u.hostname.split(".")[0] !== storeId.toLowerCase()) return false;
  if (u.search || u.hash || u.username || u.password) return false;
  return u.pathname.startsWith("/" + pathPrefix);
}
