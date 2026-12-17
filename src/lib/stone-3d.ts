// Правка 8 (ИТОГ) — «Скачать для 3D»: ZIP из того, что уже есть.
//
//   <Камень>_D.jpg   — фото камня в полном размере (цвет / Diffuse). Источник:
//                      загруженная текстура узора/партии, иначе лучшее фото
//                      (плита → образец → партия → кусок), новые первыми;
//   <Камень>_G.jpg   — карта глянца (Glossiness), считается из D: серый,
//                      полировка ровная и светлая, поры и трещины темнее;
//   <Камень>_info.txt — размеры плит (от–до, толщина). БЕЗ остатков и цен:
//                      архив скачивает и дизайнер (партнёр).
//
// Без .max/FBX — потом, если попросят. Готовый архив лежит в хранилище по
// подписи (источник + текст) и пересобирается, только когда она меняется.

import { createHash } from "node:crypto";
import type { PrismaClient, Prisma } from "@prisma/client";
import { findByCode, type StoneCodeHit } from "./stone-code";
import { buildStoredZip, latinSlug } from "./textures";
import { slabSizesFromJson } from "./slab-sizes";
import { formatDim, formatThickness } from "./dimensions";
import {
  LOCAL_PREFIX,
  isLocalKey,
  isRemoteUrl,
  putStorageFile,
  readStorageBytes,
  resolveDriver,
} from "./storage/photo-storage";

/** Версия формата архива: поменяли состав/формулу — старые архивы не отдаём. */
const STONE_3D_VERSION = "1";
/** Длинная сторона карты глянца (D остаётся в полном размере). */
export const GLOSS_MAX_PX = 4096;
/** Полировка: базовый глянец (0…255, светлее = глянцевее). */
const GLOSS_BASE = 205;
/** Насколько общий рисунок (светлое/тёмное) влияет на глянец. */
const GLOSS_CONTRAST = 0.3;
/** Насколько поры и трещины (темнее соседей) гасят глянец. */
const GLOSS_PORE_GAIN = 2.6;
const GLOSS_MIN = 24;

export type Stone3DViewer = "staff" | "partner";

// ───────────────────────────── Чистые правила ─────────────────────────────

function clamp8(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Глянец из серого и его размытия: ровная светлая база; рисунок камня даёт
 * лёгкий контраст; места темнее окружения (поры, трещины, каверны) — матовые.
 */
export function glossFromGray(gray: Uint8Array, blurred: Uint8Array): Uint8Array {
  let sum = 0;
  for (let i = 0; i < gray.length; i++) sum += gray[i];
  const mean = gray.length > 0 ? sum / gray.length : 128;
  const out = new Uint8Array(gray.length);
  for (let i = 0; i < gray.length; i++) {
    const pore = blurred[i] - gray[i];
    const v =
      GLOSS_BASE + (gray[i] - mean) * GLOSS_CONTRAST - (pore > 0 ? pore * GLOSS_PORE_GAIN : 0);
    out[i] = v < GLOSS_MIN ? GLOSS_MIN : clamp8(v);
  }
  return out;
}

export interface SlabDims {
  lengthCm: number | null;
  widthCm: number | null;
  thicknessCm: number | null;
}

export interface SlabSizeRange {
  /** Самая маленькая и самая большая плита по площади (длинная × короткая). */
  min: { longCm: number; shortCm: number } | null;
  max: { longCm: number; shortCm: number } | null;
  thicknessMinCm: number | null;
  thicknessMaxCm: number | null;
}

/** Размеры плит → «от–до» (без количеств). */
export function slabSizeRange(rows: readonly SlabDims[]): SlabSizeRange {
  let min: SlabSizeRange["min"] = null;
  let max: SlabSizeRange["max"] = null;
  let tMin: number | null = null;
  let tMax: number | null = null;
  for (const r of rows) {
    if (r.lengthCm && r.widthCm && r.lengthCm > 0 && r.widthCm > 0) {
      const s = {
        longCm: Math.max(r.lengthCm, r.widthCm),
        shortCm: Math.min(r.lengthCm, r.widthCm),
      };
      const area = s.longCm * s.shortCm;
      if (!min || area < min.longCm * min.shortCm) min = s;
      if (!max || area > max.longCm * max.shortCm) max = s;
    }
    if (r.thicknessCm && r.thicknessCm > 0) {
      tMin = tMin === null ? r.thicknessCm : Math.min(tMin, r.thicknessCm);
      tMax = tMax === null ? r.thicknessCm : Math.max(tMax, r.thicknessCm);
    }
  }
  return { min, max, thicknessMinCm: tMin, thicknessMaxCm: tMax };
}

function sizeText(s: { longCm: number; shortCm: number }): string {
  return `${formatDim(s.longCm)} × ${formatDim(s.shortCm)}`;
}

/** «280 × 160 см» или «от 240 × 120 до 320 × 190 см»; нет данных — null. */
export function slabSizeRangeText(r: SlabSizeRange): string | null {
  if (!r.min || !r.max) return null;
  const a = sizeText(r.min);
  const b = sizeText(r.max);
  return a === b ? `${a} см` : `от ${a} до ${b} см`;
}

/** «2 см» или «2–3 см»; нет данных — null. */
export function thicknessRangeText(r: SlabSizeRange): string | null {
  if (r.thicknessMinCm === null || r.thicknessMaxCm === null) return null;
  const a = formatThickness(r.thicknessMinCm);
  const b = formatThickness(r.thicknessMaxCm);
  return a === b ? `${a} см` : `${a}–${b} см`;
}

export interface Stone3DInfo {
  name: string;
  code: string;
  rockType: string;
  color: string | null;
  base: string;
  range: SlabSizeRange;
  dWidthPx: number;
  dHeightPx: number;
  gWidthPx: number;
  gHeightPx: number;
}

/** info.txt архива. Только описание и размеры — ни остатков, ни цен. */
export function stone3dInfoTxt(i: Stone3DInfo): string {
  const size = slabSizeRangeText(i.range);
  const thick = thicknessRangeText(i.range);
  return [
    `Название: ${i.name}`,
    `Код: ${i.code}`,
    `Порода: ${i.rockType}`,
    `Цвет: ${i.color ?? "—"}`,
    `Размер плит: ${size ?? "не указан"}`,
    `Толщина: ${thick ?? "не указана"}`,
    "",
    `${i.base}_D.jpg — цвет (Diffuse / Base Color), фото камня ${i.dWidthPx} × ${i.dHeightPx} px`,
    `${i.base}_G.jpg — глянец (Glossiness), ${i.gWidthPx} × ${i.gHeightPx} px: светлое — полировка, тёмное — поры и трещины.`,
    "Для Roughness инвертируйте G.",
    "Масштаб: всё фото = одна плита (длинная сторона фото — длинная сторона плиты).",
    "",
  ].join("\r\n");
}

/** Имя файлов внутри и архива: `Calacatta-Gold_D.jpg`, `ONX-7K3QD_Calacatta-Gold_3D.zip`. */
export function stone3dNames(code: string, name: string): { base: string; zip: string } {
  const base = latinSlug(name);
  return { base, zip: `${code}_${base}_3D.zip` };
}

// ───────────────────────────── Источник фото ─────────────────────────────

const STAFF_KINDS = ["SLAB", "SAMPLE", "BATCH", "PIECE"] as const;
/** Партнёр — те же фото, что видит на карточке /k (фото партии — складское). */
const PARTNER_KINDS = ["SLAB", "SAMPLE", "PIECE"] as const;
const KIND_RANK: Record<string, number> = { SLAB: 0, SAMPLE: 1, BATCH: 2, PIECE: 3 };

function photoScope(hit: StoneCodeHit): Prisma.PhotoWhereInput[] {
  const { stoneTypeId, batchId, batchPatternId, slabId, pieceId } = hit.ids;
  switch (hit.kind) {
    case "SLAB":
      return [{ slabId: slabId! }, ...(batchPatternId ? [{ batchPatternId }] : []), ...(batchId ? [{ batchId }] : [])];
    case "PIECE":
      return [{ pieceId: pieceId! }, ...(batchPatternId ? [{ batchPatternId }] : []), ...(batchId ? [{ batchId }] : [])];
    case "PATTERN":
      return [{ batchPatternId: batchPatternId! }, { slab: { batchPatternId: batchPatternId! } }];
    case "BATCH":
      return [
        { batchId: batchId! },
        { batchPattern: { batchId: batchId! } },
        { slab: { batchId: batchId! } },
      ];
    default:
      return [
        { stoneTypeId },
        { batchPattern: { batch: { stoneTypeId } } },
        { batch: { stoneTypeId } },
        { slab: { stoneTypeId } },
      ];
  }
}

function textureScope(hit: StoneCodeHit): Prisma.StoneTextureWhereInput {
  const { stoneTypeId, batchId, batchPatternId } = hit.ids;
  if (hit.kind === "STONE_TYPE") return { stoneTypeId };
  if (hit.kind === "BATCH") return { OR: [{ batchId: batchId! }, { batchPattern: { batchId: batchId! } }] };
  if (batchPatternId) return { batchPatternId };
  if (batchId) return { batchId };
  return { stoneTypeId };
}

type Stone3DDb = Pick<
  PrismaClient,
  "stoneType" | "batch" | "batchPattern" | "slab" | "piece" | "photo" | "stoneTexture"
>;

interface SourceRef {
  key: string;
  /** Telegram file_id (бот-фото) — читается через Bot API. */
  telegram: boolean;
}

/** Кандидаты в D по порядку: текстура, затем фото (плита → образец → партия → кусок). */
async function sourceCandidates(db: Stone3DDb, hit: StoneCodeHit, viewer: Stone3DViewer): Promise<SourceRef[]> {
  const [textures, photos] = await Promise.all([
    db.stoneTexture.findMany({
      where: textureScope(hit),
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: 3,
      select: { originalKey: true },
    }),
    db.photo.findMany({
      where: {
        kind: { in: [...(viewer === "staff" ? STAFF_KINDS : PARTNER_KINDS)] },
        OR: photoScope(hit),
      },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: 30,
      select: { storageKey: true, kind: true },
    }),
  ]);
  const ranked = [...photos].sort((a, b) => (KIND_RANK[a.kind] ?? 9) - (KIND_RANK[b.kind] ?? 9));
  return [
    ...textures.map((t) => ({ key: t.originalKey, telegram: false })),
    ...ranked.map((p) => ({
      key: p.storageKey,
      telegram: !isLocalKey(p.storageKey) && !isRemoteUrl(p.storageKey),
    })),
  ];
}

async function readSource(ref: SourceRef): Promise<Buffer | null> {
  try {
    if (!ref.telegram) return await readStorageBytes(ref.key);
    const { getFile, downloadFile } = await import("./telegram");
    const file = await getFile(ref.key);
    if (!file?.file_path) return null;
    const bytes = await downloadFile(file.file_path);
    return bytes ? Buffer.from(bytes) : null;
  } catch {
    return null;
  }
}

// ───────────────────────────── Размеры плит ─────────────────────────────

const toNum = (v: unknown): number | null => {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

async function loadSlabDims(db: Stone3DDb, hit: StoneCodeHit): Promise<SlabDims[]> {
  const { stoneTypeId, batchId, batchPatternId, slabId, pieceId } = hit.ids;
  if (hit.kind === "SLAB" && slabId) {
    const s = await db.slab.findUnique({
      where: { id: slabId },
      select: { lengthMm: true, widthMm: true, thicknessMm: true },
    });
    return s ? [{ lengthCm: toNum(s.lengthMm), widthCm: toNum(s.widthMm), thicknessCm: toNum(s.thicknessMm) }] : [];
  }
  if (hit.kind === "PIECE" && pieceId) {
    const p = await db.piece.findUnique({
      where: { id: pieceId },
      select: { boundingLengthMm: true, boundingWidthMm: true, thicknessMm: true },
    });
    return p
      ? [{ lengthCm: toNum(p.boundingLengthMm), widthCm: toNum(p.boundingWidthMm), thicknessCm: toNum(p.thicknessMm) }]
      : [];
  }
  // Вид / партия / узор: размеры партий, узоров (в т.ч. «плиты разных
  // размеров») и выделенных плит в наличии. Размеры одинаковы в мм-полях: см.
  const batchWhere: Prisma.BatchWhereInput =
    hit.kind === "STONE_TYPE" ? { stoneTypeId } : { id: batchId! };
  const batches = await db.batch.findMany({
    where: batchWhere,
    select: {
      lengthMm: true,
      widthMm: true,
      thicknessMm: true,
      patterns: {
        where: hit.kind === "PATTERN" ? { id: batchPatternId! } : undefined,
        select: { lengthMm: true, widthMm: true, thicknessMm: true, slabSizes: true },
      },
      slabs: {
        where: {
          status: "AVAILABLE",
          ...(hit.kind === "PATTERN" ? { batchPatternId: batchPatternId! } : {}),
        },
        select: { lengthMm: true, widthMm: true, thicknessMm: true },
        take: 200,
      },
    },
  });
  const out: SlabDims[] = [];
  for (const b of batches) {
    const bt = toNum(b.thicknessMm);
    if (hit.kind !== "PATTERN") {
      out.push({ lengthCm: toNum(b.lengthMm), widthCm: toNum(b.widthMm), thicknessCm: bt });
    }
    for (const p of b.patterns) {
      const pt = toNum(p.thicknessMm) ?? bt;
      const sizes = slabSizesFromJson(p.slabSizes);
      if (sizes && sizes.length > 0) {
        for (const s of sizes) out.push({ lengthCm: toNum(s.lengthMm), widthCm: toNum(s.widthMm), thicknessCm: pt });
      } else {
        out.push({
          lengthCm: toNum(p.lengthMm) ?? toNum(b.lengthMm),
          widthCm: toNum(p.widthMm) ?? toNum(b.widthMm),
          thicknessCm: pt,
        });
      }
    }
    for (const s of b.slabs) {
      out.push({ lengthCm: toNum(s.lengthMm), widthCm: toNum(s.widthMm), thicknessCm: toNum(s.thicknessMm) ?? bt });
    }
  }
  return out;
}

// ───────────────────────────── Сборка ─────────────────────────────

export interface Stone3DMaps {
  d: Buffer;
  g: Buffer;
  dWidthPx: number;
  dHeightPx: number;
  gWidthPx: number;
  gHeightPx: number;
}

/** D (полный размер, «как на экране») и G из исходного фото. */
export async function buildStone3dMaps(source: Buffer): Promise<Stone3DMaps> {
  const sharp = (await import("sharp")).default;
  const meta = await sharp(source).metadata();
  const upright = !meta.orientation || meta.orientation === 1;
  // JPG без поворота отдаём как есть (полный размер, без пережатия);
  // иначе — повернуть по EXIF (3D-программы EXIF не читают) и сохранить JPG.
  const d =
    upright && meta.format === "jpeg"
      ? source
      : await sharp(source).rotate().removeAlpha().jpeg({ quality: 92, mozjpeg: true }).toBuffer();
  const dMeta = d === source ? meta : await sharp(d).metadata();
  const dW = dMeta.width ?? 0;
  const dH = dMeta.height ?? 0;

  const { data, info } = await sharp(d)
    .resize({ width: GLOSS_MAX_PX, height: GLOSS_MAX_PX, fit: "inside", withoutEnlargement: true })
    .greyscale()
    .extractChannel(0)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  // Радиус «соседства» для пор: ~0,15% длинной стороны (6 px на 4096).
  const sigma = Math.max(1.5, Math.max(w, h) / 680);
  const blurred = await sharp(data, { raw: { width: w, height: h, channels: 1 } })
    .blur(sigma)
    .extractChannel(0)
    .raw()
    .toBuffer();
  const gloss = glossFromGray(new Uint8Array(data), new Uint8Array(blurred));
  const g = await sharp(Buffer.from(gloss), { raw: { width: w, height: h, channels: 1 } })
    .toColourspace("b-w")
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
  return { d, g, dWidthPx: dW, dHeightPx: dH, gWidthPx: w, gHeightPx: h };
}

export interface Stone3DZip {
  fileName: string;
  /** Vercel Blob: ссылка «скачать». Свой сервер — null, отдаём bytes. */
  downloadUrl: string | null;
  bytes: Buffer | null;
  stoneTypeId: string;
  code: string;
}

export type Stone3DResult =
  | { ok: true; zip: Stone3DZip }
  | { ok: false; reason: "notFound" | "noPhoto" };

/** Готовый архив в хранилище по пути (Blob — head, диск — чтение). */
async function cachedZip(path: string): Promise<{ downloadUrl: string | null; bytes: Buffer | null } | null> {
  try {
    if (resolveDriver() === "local") {
      const bytes = await readStorageBytes(LOCAL_PREFIX + path);
      return bytes ? { downloadUrl: null, bytes } : null;
    }
    const { head } = await import("@vercel/blob");
    const h = await head(path);
    return { downloadUrl: h.downloadUrl, bytes: null };
  } catch {
    return null;
  }
}

/** ZIP «для 3D» по любому коду (вид / партия / узор / плита / бой). */
export async function loadStone3dZip(
  db: Stone3DDb,
  code: string,
  viewer: Stone3DViewer,
): Promise<Stone3DResult> {
  const hit = await findByCode(db, code);
  if (!hit) return { ok: false, reason: "notFound" };
  const st = await db.stoneType.findUnique({
    where: { id: hit.stoneTypeId },
    select: { name: true, rockType: true, color: true, isArchived: true },
  });
  // Архивный вид партнёру не показываем (как карточка /k и каталог).
  if (!st || (st.isArchived && viewer !== "staff")) return { ok: false, reason: "notFound" };

  const [candidates, dims] = await Promise.all([
    sourceCandidates(db, hit, viewer),
    loadSlabDims(db, hit),
  ]);
  const names = stone3dNames(hit.code, st.name);
  const range = slabSizeRange(dims);

  for (const ref of candidates) {
    // Подпись без байтов: тот же источник и те же размеры → тот же архив.
    const sig = createHash("sha256")
      .update([STONE_3D_VERSION, ref.key, names.zip, st.name, st.rockType, st.color ?? "", JSON.stringify(range)].join("\n"))
      .digest("hex")
      .slice(0, 16);
    const path = `textures/3d/${hit.code}/${sig}/${names.zip}`;
    const cached = await cachedZip(path);
    if (cached) {
      return { ok: true, zip: { fileName: names.zip, ...cached, stoneTypeId: hit.stoneTypeId, code: hit.code } };
    }
    const bytes = await readSource(ref);
    if (!bytes) continue;
    let maps: Stone3DMaps;
    try {
      maps = await buildStone3dMaps(bytes);
    } catch {
      continue; // нечитаемое фото — следующее
    }
    const info = stone3dInfoTxt({
      name: st.name,
      code: hit.code,
      rockType: st.rockType,
      color: st.color,
      base: names.base,
      range,
      dWidthPx: maps.dWidthPx,
      dHeightPx: maps.dHeightPx,
      gWidthPx: maps.gWidthPx,
      gHeightPx: maps.gHeightPx,
    });
    const zip = buildStoredZip([
      { name: `${names.base}_D.jpg`, data: maps.d },
      { name: `${names.base}_G.jpg`, data: maps.g },
      { name: `${names.base}_info.txt`, data: Buffer.from(info, "utf8") },
    ]);
    const put = await putStorageFile({ path, bytes: zip, contentType: "application/zip" });
    return {
      ok: true,
      zip: {
        fileName: names.zip,
        downloadUrl: put.downloadUrl,
        bytes: put.downloadUrl ? null : zip,
        stoneTypeId: hit.stoneTypeId,
        code: hit.code,
      },
    };
  }
  return { ok: false, reason: "noPhoto" };
}
