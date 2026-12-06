// W10-A — фото ужимаются в браузере ДО отправки формы.
//
// Телефонный снимок — 3–8 МБ, в приёмке их до 4 + фото узоров. Server action
// несёт всё одним запросом, а Vercel режет тело запроса больше 4,5 МБ (и сам
// Next проксирует без настройки только первые 10 МБ) — приёмка с фото падала.
// Здесь: длинная сторона ≤ 1600 px, JPEG ~0.82, поворот по EXIF
// (imageOrientation: "from-image" — иначе фото «лёжа» сохранится боком).
// Только браузер (canvas); на сервере не импортировать.

import { useCallback, useState, type ChangeEvent } from "react";

/** Длинная сторона после ужатия, px. */
export const CLIENT_IMAGE_MAX_EDGE = 1600;
/** Качество JPEG. */
export const CLIENT_IMAGE_QUALITY = 0.82;
/** Все фото одной отправки вместе — с запасом под лимит запроса 4,5 МБ. */
export const MAX_REQUEST_PHOTO_BYTES = 4 * 1024 * 1024;

/** Размер после вписывания в квадрат maxEdge × maxEdge (не увеличиваем). */
export function fitWithin(
  width: number,
  height: number,
  maxEdge: number = CLIENT_IMAGE_MAX_EDGE,
): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Сумма размеров файлов, байт. */
export function totalBytes(files: readonly { size: number }[]): number {
  return files.reduce((s, f) => s + (f.size > 0 ? f.size : 0), 0);
}

/** Влезают ли фото одной отправки в лимит запроса. */
export function photosFitRequest(
  files: readonly { size: number }[],
  limit: number = MAX_REQUEST_PHOTO_BYTES,
): boolean {
  return totalBytes(files) <= limit;
}

/** «4,6» — мегабайты для текста ошибки (1 знак, запятая). */
export function formatMegabytes(bytes: number): string {
  return (Math.ceil((bytes / (1024 * 1024)) * 10) / 10).toFixed(1).replace(".", ",");
}

function jpegName(name: string): string {
  const base = name.replace(/\.[^./\\]+$/, "") || "photo";
  return `${base}.jpg`;
}

/**
 * Ужать одно фото: ≤ maxEdge px по длинной стороне, JPEG quality, с учётом
 * EXIF-поворота. Не картинка или браузер не смог декодировать (HEIC на
 * компьютере) — возвращаем исходный файл: сервер ответит своей ошибкой, а
 * лимит запроса проверит photosFitRequest. Маленький JPEG, который при
 * перекодировании только вырос бы, — тоже как есть.
 */
export async function shrinkImageFile(
  file: File,
  opts: { maxEdge?: number; quality?: number } = {},
): Promise<File> {
  const maxEdge = opts.maxEdge ?? CLIENT_IMAGE_MAX_EDGE;
  const quality = opts.quality ?? CLIENT_IMAGE_QUALITY;
  if (!file.type.startsWith("image/")) return file;
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") {
    return file;
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file;
  }
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, maxEdge);
    if (width === 0) return file;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality),
    );
    if (!blob) return file;
    const unchangedSize = width === bitmap.width && height === bitmap.height;
    if (unchangedSize && file.type === "image/jpeg" && file.size <= blob.size) {
      return file;
    }
    return new File([blob], jpegName(file.name), {
      type: "image/jpeg",
      lastModified: file.lastModified,
    });
  } finally {
    bitmap.close?.();
  }
}

/**
 * Ужать все фото в file-input и подменить ими выбранные файлы — форма дальше
 * уходит как обычно (action={...}), уже с маленькими файлами. Без DataTransfer
 * (очень старый браузер) подменить нельзя — файлы остаются как были.
 */
export async function shrinkFileInput(input: HTMLInputElement): Promise<void> {
  const files = input.files ? [...input.files] : [];
  if (files.length === 0) return;
  const shrunk = await Promise.all(files.map((f) => shrinkImageFile(f)));
  if (shrunk.every((f, i) => f === files[i])) return;
  if (typeof DataTransfer === "undefined") return;
  // Пока ужимали, человек мог выбрать другие файлы — их не перетираем.
  const now = input.files ? [...input.files] : [];
  if (now.length !== files.length || now.some((f, i) => f !== files[i])) return;
  const dt = new DataTransfer();
  for (const f of shrunk) dt.items.add(f);
  input.files = dt.files;
}

/**
 * Проверка формы перед отправкой: null — можно отправлять; иначе причина
 * («busy» — фото ещё ужимаются, «tooBig» — вместе больше лимита запроса).
 */
export function photoSubmitBlock(
  form: HTMLFormElement,
  shrinking: number,
  limit: number = MAX_REQUEST_PHOTO_BYTES,
): { kind: "busy" } | { kind: "tooBig"; bytes: number } | null {
  if (shrinking > 0) return { kind: "busy" };
  const files = formFiles(form);
  return photosFitRequest(files, limit) ? null : { kind: "tooBig", bytes: totalBytes(files) };
}

/** Все файлы из file-input'ов формы (для проверки лимита перед отправкой). */
export function formFiles(form: HTMLFormElement): File[] {
  const out: File[] = [];
  form.querySelectorAll<HTMLInputElement>('input[type="file"]').forEach((el) => {
    if (el.disabled || !el.name || !el.files) return;
    for (const f of el.files) out.push(f);
  });
  return out;
}

/**
 * Для формы с file-input'ами: onChange={onPhotoChange} ужимает выбранные фото
 * на месте; shrinking > 0 — ещё идёт (кнопку отправки придержать).
 */
export function usePhotoShrink(): {
  shrinking: number;
  onPhotoChange: (ev: ChangeEvent<HTMLInputElement>) => Promise<void>;
} {
  const [shrinking, setShrinking] = useState(0);
  const onPhotoChange = useCallback(async (ev: ChangeEvent<HTMLInputElement>) => {
    const input = ev.currentTarget;
    setShrinking((n) => n + 1);
    try {
      await shrinkFileInput(input);
    } finally {
      setShrinking((n) => n - 1);
    }
  }, []);
  return { shrinking, onPhotoChange };
}
