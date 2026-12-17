// п.25/26 — исполнители фоновых ИИ-задач (вызываются из /api/ai/* через
// after(): ответ кнопке уходит сразу, генерация идёт после него).
//
//   runTextureJob   — фото плиты узора/партии → очищенная текстура (D) →
//                     saveTexture (тот же StoneTexture, что у ручной загрузки:
//                     скачивание ZIP, «букматч», интерьеры берут её).
//   runInteriorsJob — очищенная текстура вида → ИИ-интерьеры (Photo INTERIOR_AI);
//                     старые интерьеры заменяются только после успеха.
//
// Деньги тратятся только здесь; в тестах модель мокается.
import type { PrismaClient } from "@prisma/client";
import { readStorageBytes, putStorageFile } from "./storage/photo-storage";
import { resolveTextureTarget, saveTexture, TextureError, type TextureTarget } from "./texture-store";
import {
  AI_SOURCE_MARK,
  AI_TEXTURE_MARK,
  aiSourceKeyOf,
  cleanTextureFromPhoto,
  isAiTextureKey,
} from "./texture-ai";
import { generateInteriors } from "./interior-ai";

export type JobResult = { ok: true; count?: number } | { ok: false; error: string };

/** Байты фото по storageKey: Blob-URL / `local:` / Telegram file_id. */
export async function readPhotoBytes(storageKey: string): Promise<Buffer | null> {
  const direct = await readStorageBytes(storageKey).catch(() => null);
  if (direct) return direct;
  if (/^https?:\/\//.test(storageKey) || storageKey.startsWith("local:")) return null;
  try {
    const { getFile, downloadFile } = await import("./telegram");
    const file = await getFile(storageKey);
    if (!file?.file_path) return null;
    const b = await downloadFile(file.file_path);
    return b ? Buffer.from(b) : null;
  } catch {
    return null;
  }
}

function slabOf(t: { lengthCm: number | null; widthCm: number | null }) {
  return t.lengthCm && t.widthCm ? { lengthCm: t.lengthCm, widthCm: t.widthCm } : null;
}

type SourceDb = Pick<PrismaClient, "stoneTexture" | "photo">;

/**
 * Откуда взять фото плиты для ИИ (по убыванию точности):
 *  1) фото, загруженное как текстура (или исходник прошлой ИИ-текстуры);
 *  2) фото узора; 3) фото плит этого узора/партии; 4) образец/плита вида.
 */
export async function pickTextureSourceKeys(db: SourceDb, target: TextureTarget): Promise<string[]> {
  const keys: string[] = [];
  const tex = await db.stoneTexture.findUnique({
    where: target.batchPatternId ? { batchPatternId: target.batchPatternId } : { batchId: target.batchId! },
    select: { originalKey: true },
  });
  if (tex) keys.push(aiSourceKeyOf(tex.originalKey) ?? tex.originalKey);
  const kinds = { in: ["SLAB", "SAMPLE", "PIECE"] as ("SLAB" | "SAMPLE" | "PIECE")[] };
  const scopes = [
    ...(target.batchPatternId
      ? [{ batchPatternId: target.batchPatternId }, { slab: { batchPatternId: target.batchPatternId } }]
      : [{ batchId: target.batchId! }, { slab: { batchId: target.batchId! } }]),
    { stoneTypeId: target.stoneTypeId },
  ];
  for (const where of scopes) {
    const rows = await db.photo.findMany({
      where: { ...where, kind: kinds },
      orderBy: { createdAt: "desc" },
      take: 3,
      select: { storageKey: true },
    });
    for (const r of rows) if (!keys.includes(r.storageKey)) keys.push(r.storageKey);
  }
  return keys;
}

type TextureJobDb = Pick<
  PrismaClient,
  "stoneType" | "batch" | "batchPattern" | "slab" | "piece" | "stoneTexture" | "photo" | "$transaction"
>;

export async function runTextureJob(
  db: TextureJobDb,
  args: { code: string; actorId: string; now?: Date },
): Promise<JobResult> {
  let target: TextureTarget;
  try {
    target = await resolveTextureTarget(db, args.code);
  } catch (err) {
    return { ok: false, error: err instanceof TextureError ? err.code : "noTarget" };
  }
  let photo: Buffer | null = null;
  for (const key of await pickTextureSourceKeys(db, target)) {
    photo = await readPhotoBytes(key);
    if (photo) break;
  }
  if (!photo) return { ok: false, error: "nosource" };

  const slab = slabOf(target);
  const desc = [target.name, target.rockType, target.color].filter(Boolean).join(", ");
  const res = await cleanTextureFromPhoto({ photo, stoneDesc: desc, slab });
  if (!res.ok) return res;

  const now = args.now ?? new Date();
  const base = `textures/${target.code}/${now.getTime().toString(36)}`;
  try {
    // Исходник храним рядом: «Сделать заново» снова чистит настоящее фото,
    // а не уже очищенную картинку.
    await putStorageFile({ path: `${base}${AI_SOURCE_MARK}jpg`, bytes: photo, contentType: "image/jpeg" });
    const put = await putStorageFile({
      path: `${base}${AI_TEXTURE_MARK}jpg`,
      bytes: res.bytes,
      contentType: "image/jpeg",
    });
    await saveTexture(db, {
      target,
      bytes: res.bytes,
      originalKey: put.storageKey,
      actorId: args.actorId,
      now,
      ai: true,
    });
  } catch (err) {
    console.error("[ai-runners] texture save:", err);
    return { ok: false, error: err instanceof TextureError ? err.code : "save" };
  }
  return { ok: true, count: 1 };
}

type InteriorsJobDb = Pick<PrismaClient, "stoneType" | "stoneTexture" | "photo">;

export async function runInteriorsJob(
  db: InteriorsJobDb,
  args: { stoneTypeId: string; now?: Date },
): Promise<JobResult> {
  const stone = await db.stoneType.findUnique({
    where: { id: args.stoneTypeId },
    select: { id: true, name: true, rockType: true, color: true },
  });
  if (!stone) return { ok: false, error: "notfound" };
  const textures = await db.stoneTexture.findMany({
    where: { stoneTypeId: stone.id },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    select: {
      originalKey: true,
      previewKey: true,
      batch: { select: { lengthMm: true, widthMm: true } },
      batchPattern: {
        select: { lengthMm: true, widthMm: true, batch: { select: { lengthMm: true, widthMm: true } } },
      },
    },
  });
  // Очищенная (ИИ) текстура — в приоритете; ручная — если ИИ ещё не делали.
  const tex = textures.find((t) => isAiTextureKey(t.originalKey)) ?? textures[0];
  if (!tex) return { ok: false, error: "notexture" };
  const ref = await readStorageBytes(tex.previewKey).catch(() => null);
  if (!ref) return { ok: false, error: "notexture" };

  const p = tex.batchPattern;
  const lengthCm = Number(p?.lengthMm ?? p?.batch.lengthMm ?? tex.batch?.lengthMm) || null;
  const widthCm = Number(p?.widthMm ?? p?.batch.widthMm ?? tex.batch?.widthMm) || null;
  const desc = [stone.name, stone.rockType, stone.color].filter(Boolean).join(", ");
  const { images, error } = await generateInteriors(
    { bytes: new Uint8Array(ref), mediaType: "image/jpeg" },
    desc,
    { slabCm: lengthCm && widthCm ? { lengthCm, widthCm } : null },
  );
  if (images.length === 0) return { ok: false, error: error ?? "failed" };

  const { storePhotoBlob } = await import("./photo-blob");
  const now = args.now ?? new Date();
  const old = await db.photo.findMany({
    where: { stoneTypeId: stone.id, kind: "INTERIOR_AI" },
    select: { id: true },
  });
  const created: string[] = [];
  try {
    for (const it of images) {
      const ph = await storePhotoBlob({
        pathPrefix: `interiors/${stone.id}/${it.scene}-${now.getTime()}`,
        bytes: Buffer.from(it.bytes),
        mediaType: it.mediaType,
        kind: "INTERIOR_AI",
        takenAt: now,
        stoneTypeId: stone.id,
      });
      created.push(ph.id);
    }
  } catch (err) {
    console.error("[ai-runners] interiors save:", err);
    if (created.length > 0) await db.photo.deleteMany({ where: { id: { in: created } } }).catch(() => {});
    return { ok: false, error: "save" };
  }
  // Старые убираем только когда новые на месте — страница не остаётся пустой.
  if (old.length > 0) await db.photo.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  return { ok: true, count: images.length };
}
