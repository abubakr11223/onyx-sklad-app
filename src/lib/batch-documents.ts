// Тендер ТЗ §4.3.1 (T-21) — сопроводительные документы поставки (BatchDocument).
//
// PDF и фото (накладная, инвойс, сертификат) прикладываются к партии со
// страницы правки партии. Файл кладётся тем же слоем хранения, что и фото
// (src/lib/storage/photo-storage.ts: Vercel Blob или диск своего сервера,
// PHOTO_STORAGE), а отдаётся ТОЛЬКО сотрудникам через /api/batch-doc/[id]
// (документы поставки — не для клиента: там цены закупки).
//
// Здесь — чистые правила: какие файлы принимаем, предел размера, безопасное имя
// и путь в хранилище.

/** Предел одного файла. На Vercel запрос server action дополнительно ограничен ~4,5 МБ. */
export const BATCH_DOC_MAX_BYTES = 10 * 1024 * 1024;

/** Сколько документов можно приложить за один раз. */
export const BATCH_DOC_MAX_FILES = 5;

/** MIME → расширение. Только PDF и обычные фото. */
const ALLOWED: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};

const EXT_TO_MIME: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
};

/** Строка accept для <input type="file">. */
export const BATCH_DOC_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.pdf";

export type BatchDocError = "empty" | "type" | "tooBig";

/**
 * MIME файла: из File.type, а если браузер его не дал (бывает у PDF на
 * Android) — по расширению имени. Неизвестный тип → null.
 */
export function batchDocMime(fileName: string, type: string): string | null {
  const t = type.trim().toLowerCase();
  if (t && ALLOWED[t]) return t === "image/jpg" ? "image/jpeg" : t;
  if (t && t !== "application/octet-stream") return null;
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TO_MIME[ext] ?? null;
}

export function validateBatchDocument(file: {
  name: string;
  type: string;
  size: number;
}): { ok: true; mimeType: string; ext: string } | { ok: false; error: BatchDocError } {
  if (!file || file.size <= 0) return { ok: false, error: "empty" };
  const mime = batchDocMime(file.name, file.type);
  if (!mime) return { ok: false, error: "type" };
  if (file.size > BATCH_DOC_MAX_BYTES) return { ok: false, error: "tooBig" };
  return { ok: true, mimeType: mime, ext: ALLOWED[mime] };
}

/**
 * Набор файлов одной загрузки: первая ошибка (empty / tooMany / type /
 * tooBig) или null. Та же проверка в браузере (до отправки) и на сервере.
 */
export function checkDocFiles(
  files: ReadonlyArray<{ name: string; type: string; size: number }>,
): BatchDocError | "tooMany" | null {
  const real = files.filter((f) => f.size > 0);
  if (real.length === 0) return "empty";
  if (real.length > BATCH_DOC_MAX_FILES) return "tooMany";
  for (const f of real) {
    const v = validateBatchDocument(f);
    if (!v.ok) return v.error;
  }
  return null;
}

/**
 * Имя файла для показа и Content-Disposition: без пути, без управляющих
 * символов и кавычек, не длиннее 120 символов. Пустое → «document.<ext>».
 */
export function safeDocFileName(raw: string, ext: string): string {
  const base = (raw.split(/[\\/]/).pop() ?? "")
    .replace(/[\u0000-\u001f\u007f"<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const name = base.slice(0, 120);
  return name || `document.${ext}`;
}

/** Путь в хранилище: batch-docs/<batchId>/<ts>-<rand>.<ext> (имя файла — только в БД). */
export function batchDocStoragePath(batchId: string, ext: string, now: number, rand: string): string {
  const safeId = batchId.replace(/[^A-Za-z0-9_-]/g, "");
  const safeRand = rand.replace(/[^A-Za-z0-9]/g, "").slice(0, 16) || "x";
  return `batch-docs/${safeId}/${now}-${safeRand}.${ext}`;
}

/** «1,2 МБ» / «340 КБ» — размер для списка документов. */
export function formatDocSize(bytes: number | null, units: { kb: string; mb: string }): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} ${units.kb}`;
  return `${(Math.round((bytes / (1024 * 1024)) * 10) / 10).toString().replace(".", ",")} ${units.mb}`;
}

/** RFC 5987 Content-Disposition (кириллица в имени). */
export function contentDisposition(fileName: string, inline: boolean): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
