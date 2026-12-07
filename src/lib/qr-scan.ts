// G2 — распознавание QR из кадра камеры без BarcodeDetector.
//
// BarcodeDetector есть в Android Chrome и на macOS, но НЕ в Safari на iPhone и
// не во всех WebView приложения. Там кадр видео рисуется в canvas (уменьшенный
// до SCAN_MAX_SIDE — быстрее и надёжнее на телефоне) и разбирается jsQR
// (npm `jsqr`, Apache-2.0, чистый JS). Библиотека грузится лениво — только
// когда BarcodeDetector нет, обычному Android её код не нужен.

import type { QRCode } from "jsqr";

/** Длинная сторона кадра для разбора (px). */
export const SCAN_MAX_SIDE = 640;

type JsQr = (data: Uint8ClampedArray, width: number, height: number, opts?: {
  inversionAttempts?: "dontInvert" | "onlyInvert" | "attemptBoth" | "invertFirst";
}) => QRCode | null;

let jsQrPromise: Promise<JsQr> | null = null;

/** Ленивая загрузка jsQR (один раз на вкладку). */
export function loadJsQr(): Promise<JsQr> {
  jsQrPromise ??= import("jsqr").then((m) => m.default as JsQr);
  return jsQrPromise;
}

/** Размер кадра для разбора: длинная сторона ≤ maxSide, пропорции те же. */
export function scanSize(
  width: number,
  height: number,
  maxSide: number = SCAN_MAX_SIDE,
): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const k = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** Текст QR из RGBA-пикселей или null. Тёмный код на светлом и наоборот. */
export function decodeQrPixels(
  jsQr: JsQr,
  data: Uint8ClampedArray,
  width: number,
  height: number,
): string | null {
  if (width <= 0 || height <= 0 || data.length < width * height * 4) return null;
  const found = jsQr(data, width, height, { inversionAttempts: "attemptBoth" });
  return found && found.data ? found.data : null;
}

/**
 * Один кадр видео → текст QR или null (кадр ещё не готов / кода нет).
 * canvas переиспользуется между кадрами.
 */
export function decodeVideoFrame(
  jsQr: JsQr,
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
): string | null {
  const { width, height } = scanSize(video.videoWidth, video.videoHeight);
  if (width === 0) return null;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, width, height);
  const img = ctx.getImageData(0, 0, width, height);
  return decodeQrPixels(jsQr, img.data, width, height);
}
