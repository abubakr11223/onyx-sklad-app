// «Скачать для 3D» — карты материала из фото плиты.
//
//   texture_seamless_2048.jpg — бесшовная плитка: противоположные края фото
//       плавно перекрываются полосой SEAMLESS_OVERLAP (жилы сохраняют ход и
//       направление; зеркалить нельзя — на камне с прожилками выходит «бабочка»);
//   roughness.jpg — шероховатость: полированный камень = низкая и ровная,
//       матовые только поры и трещины (жилы глянец не меняют);
//   bump.jpg — рельеф (высоты) из яркости без крупных пятен, слабый;
//   normal.jpg — нормали из bump (OpenGL, Y+).
//
// Карты считаются от бесшовной плитки и сами бесшовны. Это честная
// приближённая оценка по одному фото, а не замер поверхности.
//
// Пиксельные функции чистые (буфер → буфер), sharp — только кодек и размытие.

/** Доля стороны, уходящая в перекрытие краёв. */
export const SEAMLESS_OVERLAP = 0.12;
export const SEAMLESS_PX = 2048;
/** Полировка: 0 = зеркало, 1 = мел. */
export const ROUGHNESS_BASE = 0.14;
const ROUGHNESS_GAIN = 0.6;
/** Насколько точка темнее окружения, чтобы считаться порой/трещиной (0…255). */
export const PORE_THRESHOLD = 40;
const ROUGHNESS_MAX = 0.4;
const BUMP_GAIN = 0.7;
const NORMAL_STRENGTH = 1.5;
/** Радиус «крупных пятен», которые не считаем рельефом (px при 2048). */
const DETAIL_SIGMA = 6;

export interface RawImage {
  data: Uint8Array;
  width: number;
  height: number;
  channels: number;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * Бесшовная плитка: полоса шириной bx у левого края смешивается с полосой за
 * правым краем (то же по вертикали), результат — (w − bx) × (h − by).
 */
export function crossBlendTile(src: RawImage, bx: number, by: number): RawImage {
  const { width: w, height: h, channels: c } = src;
  const ow = w - bx;
  const oh = h - by;
  if (bx < 0 || by < 0 || ow <= bx || oh <= by) throw new Error("overlap too large");
  // По горизонтали.
  const mid = new Uint8Array(ow * h * c);
  for (let y = 0; y < h; y++) {
    const row = y * w * c;
    const out = y * ow * c;
    for (let x = 0; x < ow; x++) {
      if (x >= bx) {
        for (let k = 0; k < c; k++) mid[out + x * c + k] = src.data[row + x * c + k];
        continue;
      }
      const a = smooth(x / bx);
      for (let k = 0; k < c; k++) {
        mid[out + x * c + k] = Math.round(
          src.data[row + x * c + k] * a + src.data[row + (x + ow) * c + k] * (1 - a),
        );
      }
    }
  }
  // По вертикали.
  const data = new Uint8Array(ow * oh * c);
  const line = ow * c;
  for (let y = 0; y < oh; y++) {
    if (y >= by) {
      data.set(mid.subarray(y * line, (y + 1) * line), y * line);
      continue;
    }
    const a = smooth(y / by);
    const top = y * line;
    const bottom = (y + oh) * line;
    for (let i = 0; i < line; i++) {
      data[top + i] = Math.round(mid[top + i] * a + mid[bottom + i] * (1 - a));
    }
  }
  return { data, width: ow, height: oh, channels: c };
}

/** Серый (1 канал) из RGB. */
export function toGray(src: RawImage): Uint8Array {
  const { data, width, height, channels: c } = src;
  const out = new Uint8Array(width * height);
  if (c < 3) {
    for (let i = 0; i < out.length; i++) out[i] = data[i * c];
    return out;
  }
  for (let i = 0; i < out.length; i++) {
    const p = i * c;
    out[i] = Math.round(0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]);
  }
  return out;
}

/** Поля с повтором по кругу: размытие у края видит соседнюю плитку. */
export function wrapPad(gray: Uint8Array, w: number, h: number, pad: number): Uint8Array {
  const pw = w + pad * 2;
  const ph = h + pad * 2;
  const out = new Uint8Array(pw * ph);
  for (let y = 0; y < ph; y++) {
    const sy = (((y - pad) % h) + h) % h;
    for (let x = 0; x < pw; x++) {
      const sx = (((x - pad) % w) + w) % w;
      out[y * pw + x] = gray[sy * w + sx];
    }
  }
  return out;
}

function clamp8(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/** Рельеф: мелкая деталь (серый − размытый) вокруг 128. */
export function bumpFromDetail(gray: Uint8Array, blurred: Uint8Array): Uint8Array {
  const out = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) out[i] = clamp8(128 + (gray[i] - blurred[i]) * BUMP_GAIN);
  return out;
}

/**
 * Шероховатость (глянец G = 1 − R): полировка ровная по всей плите — жилы и
 * рисунок на глянец НЕ влияют (п.25: иначе карта глянца — «другой камень»).
 * Матовые только поры и трещины: резкий локальный провал яркости глубже
 * PORE_THRESHOLD.
 */
export function roughnessFromDetail(gray: Uint8Array, blurred: Uint8Array): Uint8Array {
  const base = ROUGHNESS_BASE * 255;
  const max = ROUGHNESS_MAX * 255;
  const out = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) {
    const pore = blurred[i] - gray[i] - PORE_THRESHOLD;
    out[i] = clamp8(Math.min(max, base + (pore > 0 ? pore * ROUGHNESS_GAIN : 0)));
  }
  return out;
}

/** Нормали (RGB, OpenGL: Y+ вверх) из карты высот; соседи берутся по кругу. */
export function normalFromHeight(
  height: Uint8Array,
  w: number,
  h: number,
  strength: number = NORMAL_STRENGTH,
): Uint8Array {
  const out = new Uint8Array(w * h * 3);
  const k = strength / 255;
  for (let y = 0; y < h; y++) {
    const up = ((y - 1 + h) % h) * w;
    const down = ((y + 1) % h) * w;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const l = (x - 1 + w) % w;
      const r = (x + 1) % w;
      const dx = (height[row + r] - height[row + l]) * k;
      // Строка 0 — верх картинки: «вверх» по Y = к меньшему y.
      const dy = (height[up + x] - height[down + x]) * k;
      const len = Math.sqrt(dx * dx + dy * dy + 1);
      const p = (row + x) * 3;
      out[p] = clamp8((-dx / len) * 127.5 + 127.5);
      out[p + 1] = clamp8((-dy / len) * 127.5 + 127.5);
      out[p + 2] = clamp8((1 / len) * 127.5 + 127.5);
    }
  }
  return out;
}

/** Размер бесшовной плитки в жизни: плита минус перекрытие. */
export function seamlessTileCm(
  lengthCm: number | null,
  widthCm: number | null,
): { longCm: number; shortCm: number } | null {
  if (!lengthCm || !widthCm || lengthCm <= 0 || widthCm <= 0) return null;
  const f = 1 - SEAMLESS_OVERLAP;
  const round = (v: number) => Math.round(v * f);
  return { longCm: round(Math.max(lengthCm, widthCm)), shortCm: round(Math.min(lengthCm, widthCm)) };
}

/** Размер плитки в px по размеру оригинала — тот же расчёт, что в buildTextureMaps. */
export function seamlessTileSize(
  widthPx: number,
  heightPx: number,
): { widthPx: number; heightPx: number } {
  const source = Math.round(SEAMLESS_PX / (1 - SEAMLESS_OVERLAP));
  const scale = Math.min(1, source / Math.max(widthPx, heightPx));
  const w = Math.round(widthPx * scale);
  const h = Math.round(heightPx * scale);
  return {
    widthPx: w - Math.round(w * SEAMLESS_OVERLAP),
    heightPx: h - Math.round(h * SEAMLESS_OVERLAP),
  };
}

export interface TextureMaps {
  seamless: Buffer;
  roughness: Buffer;
  bump: Buffer;
  normal: Buffer;
  widthPx: number;
  heightPx: number;
}

/** Все карты из оригинала (JPG). Длинная сторона плитки — SEAMLESS_PX. */
export async function buildTextureMaps(original: Buffer): Promise<TextureMaps> {
  const sharp = (await import("sharp")).default;
  // Берём с запасом на перекрытие, чтобы плитка вышла ровно 2048 px.
  const source = Math.round(SEAMLESS_PX / (1 - SEAMLESS_OVERLAP));
  const { data, info } = await sharp(original)
    .rotate()
    .resize({ width: source, height: source, fit: "inside", withoutEnlargement: true })
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const tile = crossBlendTile(
    { data, width: info.width, height: info.height, channels: info.channels },
    Math.round(info.width * SEAMLESS_OVERLAP),
    Math.round(info.height * SEAMLESS_OVERLAP),
  );
  const { width: w, height: h } = tile;

  const gray = toGray(tile);
  const pad = DETAIL_SIGMA * 3;
  const pw = w + pad * 2;
  const wide = await sharp(Buffer.from(wrapPad(gray, w, h, pad)), {
    raw: { width: pw, height: h + pad * 2, channels: 1 },
  })
    .blur(DETAIL_SIGMA)
    .extractChannel(0)
    .raw()
    .toBuffer();
  // Поля срезаем сами: sharp вырезает до размытия, а нам нужно после.
  const blurred = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const from = (y + pad) * pw + pad;
    blurred.set(wide.subarray(from, from + w), y * w);
  }
  const bump = bumpFromDetail(gray, blurred);
  const rough = roughnessFromDetail(gray, blurred);
  const normal = normalFromHeight(bump, w, h);

  const gray1 = (buf: Uint8Array) =>
    sharp(Buffer.from(buf), { raw: { width: w, height: h, channels: 1 } })
      .toColourspace("b-w")
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer();
  const [seamlessJpg, roughJpg, bumpJpg, normalJpg] = await Promise.all([
    sharp(Buffer.from(tile.data), { raw: { width: w, height: h, channels: tile.channels as 3 } })
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer(),
    gray1(rough),
    gray1(bump),
    sharp(Buffer.from(normal), { raw: { width: w, height: h, channels: 3 } })
      .jpeg({ quality: 88, chromaSubsampling: "4:4:4" })
      .toBuffer(),
  ]);
  return {
    seamless: seamlessJpg,
    roughness: roughJpg,
    bump: bumpJpg,
    normal: normalJpg,
    widthPx: w,
    heightPx: h,
  };
}
