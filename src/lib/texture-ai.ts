// п.25 правок — текстура для 3D/интерьеров только через ИИ-обработку.
//
// Фото плиты (как сняли на складе: под углом, с небом и крышей в полировке)
// → image edit (Gemini 3 Pro Image, src/lib/ai-image.ts): вырезать плиту,
// выпрямить в прямоугольник, убрать отражения/блики/синеву неба, сохранив
// рисунок → D (цветовая текстура). Глянец G считается из D уже при сборке ZIP
// (texture-maps.ts: ровная полировка, матовые только поры и трещины).
//
// Результат доводим sharp'ом до точных пропорций плиты и ≥ 4096 px по длинной
// стороне — дальше он идёт обычным saveTexture (те же проверки, превью, ZIP).
import { editImage, nearestAspect, type AiRefImage } from "./ai-image";
import { TEXTURE_MIN_LONG_PX } from "./textures";

/** Длинная сторона готовой ИИ-текстуры (не меньше порога загрузки 4000 px). */
export const AI_TEXTURE_LONG_PX = 4096;
/** Сколько отправляем модели (длинная сторона исходника), px. */
export const AI_SOURCE_LONG_PX = 3072;

/** Признак ИИ-текстуры в storageKey оригинала (без отдельной колонки в БД). */
export const AI_TEXTURE_MARK = "-ai-original.";
export const AI_SOURCE_MARK = "-ai-source.";

export function isAiTextureKey(originalKey: string): boolean {
  return originalKey.includes(AI_TEXTURE_MARK);
}

/** Где лежит исходное фото, из которого сделана ИИ-текстура. */
export function aiSourceKeyOf(originalKey: string): string | null {
  return isAiTextureKey(originalKey) ? originalKey.replace(AI_TEXTURE_MARK, AI_SOURCE_MARK) : null;
}

export function cleanTexturePrompt(stoneDesc: string, slab: { lengthCm: number; widthCm: number } | null): string {
  const size = slab
    ? ` The real slab is ${slab.lengthCm} × ${slab.widthCm} cm; output it in exactly these proportions, long side horizontal.`
    : " Output it as a rectangle in its natural proportions, long side horizontal.";
  return [
    `This is a photo of a polished natural stone slab (${stoneDesc}) taken in a warehouse.`,
    "Produce a clean flat texture scan of this slab for 3D rendering:",
    "cut out only the slab surface (no background, no edges, no stand, no ground), correct perspective so it is perfectly straight-on and rectangular, filling the whole frame edge to edge;",
    "remove all reflections, glare, highlights, sky and roof reflections and any blue or colour cast from the sky — even, neutral, diffuse studio lighting;",
    "keep the stone's own colour, veins, pattern, pores and cracks exactly where they are — do not invent, move, mirror, smooth away or repeat any veining; no stickers, labels, chalk marks or tape.",
    size.trim(),
    "Photographic, high detail, no text.",
  ].join(" ");
}

/** Целевой размер (px) ИИ-текстуры: пропорции плиты (иначе — исходника), длинная сторона горизонтальна. */
export function aiTextureSize(
  slab: { lengthCm: number; widthCm: number } | null,
  got: { widthPx: number; heightPx: number },
): { widthPx: number; heightPx: number } {
  const long = Math.max(AI_TEXTURE_LONG_PX, TEXTURE_MIN_LONG_PX);
  const ratio = slab
    ? Math.max(slab.lengthCm, slab.widthCm) / Math.min(slab.lengthCm, slab.widthCm)
    : Math.max(got.widthPx, got.heightPx) / Math.max(1, Math.min(got.widthPx, got.heightPx));
  return { widthPx: long, heightPx: Math.max(1, Math.round(long / ratio)) };
}

/** Исходное фото → JPEG ≤ AI_SOURCE_LONG_PX (EXIF-поворот учтён). */
export async function prepareSource(bytes: Buffer): Promise<AiRefImage> {
  const sharp = (await import("sharp")).default;
  const out = await sharp(bytes)
    .rotate()
    .resize({ width: AI_SOURCE_LONG_PX, height: AI_SOURCE_LONG_PX, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toBuffer();
  return { bytes: new Uint8Array(out), mediaType: "image/jpeg" };
}

/** Ответ модели → JPEG точных пропорций плиты, длинная сторона AI_TEXTURE_LONG_PX. */
export async function finishTexture(
  bytes: Uint8Array,
  slab: { lengthCm: number; widthCm: number } | null,
): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  const meta = await sharp(bytes).metadata();
  const w0 = meta.width ?? 0;
  const h0 = meta.height ?? 0;
  if (!w0 || !h0) throw new Error("модель вернула пустую картинку");
  let img = sharp(bytes).rotate();
  // Модель могла отдать «портрет» — плиту кладём длинной стороной горизонтально.
  if (h0 > w0) img = sharp(await img.rotate(90).toBuffer());
  const size = aiTextureSize(slab, { widthPx: Math.max(w0, h0), heightPx: Math.min(w0, h0) });
  return img
    .resize({ width: size.widthPx, height: size.heightPx, fit: "fill", kernel: "lanczos3" })
    .removeAlpha()
    .toColourspace("srgb")
    .jpeg({ quality: 92, mozjpeg: true })
    .toBuffer();
}

export type CleanTextureResult = { ok: true; bytes: Buffer } | { ok: false; error: string };

/** Фото плиты → очищенная текстура (JPEG ≥ 4096 px). Fail-closed. */
export async function cleanTextureFromPhoto(args: {
  photo: Buffer;
  stoneDesc: string;
  slab: { lengthCm: number; widthCm: number } | null;
}): Promise<CleanTextureResult> {
  let ref: AiRefImage;
  try {
    ref = await prepareSource(args.photo);
  } catch {
    return { ok: false, error: "исходное фото не читается" };
  }
  const aspect = args.slab
    ? nearestAspect(Math.max(args.slab.lengthCm, args.slab.widthCm), Math.min(args.slab.lengthCm, args.slab.widthCm))
    : undefined;
  const res = await editImage({
    prompt: cleanTexturePrompt(args.stoneDesc, args.slab),
    ref,
    aspectRatio: aspect,
    imageSize: "4K",
  });
  if (!res.ok) return res;
  try {
    return { ok: true, bytes: await finishTexture(res.bytes, args.slab) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
