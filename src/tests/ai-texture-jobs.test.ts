// п.25/26 — ИИ-текстура и ИИ-интерьеры: модель мокается (никаких реальных
// генераций и денег в тестах), хранилище и БД — подделки в памяти.
import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const M = vi.hoisted(() => ({
  generateText: vi.fn(),
  storage: new Map<string, Buffer>(),
  storePhotoBlob: vi.fn(),
  saveTexture: vi.fn(),
  resolveTextureTarget: vi.fn(),
}));
vi.mock("ai", () => ({ generateText: M.generateText }));
vi.mock("@/lib/storage/photo-storage", () => ({
  readStorageBytes: async (k: string) => M.storage.get(k) ?? null,
  putStorageFile: async (p: { path: string; bytes: Buffer }) => {
    M.storage.set(`local:${p.path}`, Buffer.from(p.bytes));
    return { storageKey: `local:${p.path}`, downloadUrl: null };
  },
}));
vi.mock("@/lib/photo-blob", () => ({ storePhotoBlob: M.storePhotoBlob }));
vi.mock("@/lib/texture-store", () => ({
  resolveTextureTarget: M.resolveTextureTarget,
  saveTexture: M.saveTexture,
  TextureError: class TextureError extends Error {
    constructor(public code: string) {
      super(code);
    }
  },
}));

import { aiErrorReason, aiImageModel, nearestAspect, DEFAULT_AI_IMAGE_MODEL } from "@/lib/ai-image";
import {
  aiSourceKeyOf,
  aiTextureSize,
  cleanTextureFromPhoto,
  finishTexture,
  isAiTextureKey,
  AI_TEXTURE_LONG_PX,
} from "@/lib/texture-ai";
import { claimAiJob, effectiveAiJob, finishAiJob, readAiJob, AI_JOB_STALE_MS } from "@/lib/ai-jobs";
import { interiorSceneOf, sortInteriors } from "@/lib/ai-interiors";
import { pickTextureSourceKeys, runInteriorsJob, runTextureJob } from "@/lib/ai-runners";

async function png(w: number, h: number): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 190, b: 170 } } })
      .png()
      .toBuffer(),
  );
}
const ok = (bytes: Uint8Array) => ({ files: [{ mediaType: "image/png", uint8Array: bytes }] });

beforeEach(() => {
  M.generateText.mockReset();
  M.storage.clear();
  M.storePhotoBlob.mockReset();
  M.saveTexture.mockReset();
  M.resolveTextureTarget.mockReset();
});

describe("ai-image", () => {
  it("модель: Gemini 3 Pro Image, AI_IMAGE_MODEL переопределяет", () => {
    expect(DEFAULT_AI_IMAGE_MODEL).toBe("google/gemini-3-pro-image");
    expect(aiImageModel({})).toBe("google/gemini-3-pro-image");
    expect(aiImageModel({ AI_IMAGE_MODEL: " google/gemini-3.1-flash-image " })).toBe(
      "google/gemini-3.1-flash-image",
    );
  });
  it("ближайшая пропорция Gemini к размеру плиты", () => {
    expect(nearestAspect(300, 180)).toBe("16:9"); // 1.667: ближе к 16:9 (1.778), чем к 3:2 (1.5)
    expect(nearestAspect(320, 160)).toBe("16:9");
    expect(nearestAspect(100, 100)).toBe("1:1");
    expect(nearestAspect(0, 10)).toBe("1:1");
  });
});

describe("ai-image — причина ошибки для UI", () => {
  it("нет ключа / нет кредитов / прочее без ANSI", () => {
    expect(
      aiErrorReason("\u001b[1m\u001b[31mUnauthenticated request to AI Gateway.\u001b[0m\n\nTo authenticate, set AI_GATEWAY_API_KEY"),
    ).toBe("nokey");
    expect(aiErrorReason("Insufficient funds. Top up your balance.")).toBe("nocredits");
    expect(aiErrorReason("Model is overloaded. Retry later.")).toBe("Model is overloaded.");
    expect(aiErrorReason("")).toBe("failed");
  });
});

describe("п.25 — очищенная текстура", () => {
  it("ключи ИИ-текстуры и её исходника", () => {
    const k = "local:textures/ONX-1/abc-ai-original.jpg";
    expect(isAiTextureKey(k)).toBe(true);
    expect(aiSourceKeyOf(k)).toBe("local:textures/ONX-1/abc-ai-source.jpg");
    expect(isAiTextureKey("local:textures/ONX-1/abc-original.jpg")).toBe(false);
    expect(aiSourceKeyOf("local:textures/ONX-1/abc-original.jpg")).toBeNull();
  });
  it("размер: пропорции плиты, длинная сторона горизонтально, ≥ 4000 px", () => {
    expect(aiTextureSize({ lengthCm: 180, widthCm: 300 }, { widthPx: 1, heightPx: 1 })).toEqual({
      widthPx: AI_TEXTURE_LONG_PX,
      heightPx: Math.round(AI_TEXTURE_LONG_PX / (300 / 180)),
    });
    expect(aiTextureSize(null, { widthPx: 2000, heightPx: 1000 })).toEqual({ widthPx: 4096, heightPx: 2048 });
  });
  it("ответ модели (портрет 1K) → JPEG 4096 × по плите", async () => {
    const out = await finishTexture(await png(600, 1000), { lengthCm: 300, widthCm: 150 });
    const meta = await sharp(out).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 4096, 2048]);
  });
  it("cleanTextureFromPhoto: фото + промпт уходят модели, 4K и пропорция плиты", async () => {
    M.generateText.mockResolvedValue(ok(await png(1600, 900)));
    const res = await cleanTextureFromPhoto({
      photo: Buffer.from(await png(800, 600)),
      stoneDesc: "Care Ice Jet, оникс",
      slab: { lengthCm: 280, widthCm: 160 },
    });
    expect(res.ok).toBe(true);
    const arg = M.generateText.mock.calls[0][0];
    expect(arg.model).toBe("google/gemini-3-pro-image");
    expect(arg.providerOptions.google.imageConfig.imageSize).toBe("4K");
    expect(arg.providerOptions.google.imageConfig.aspectRatio).toBe(nearestAspect(280, 160));
    const text = arg.messages[0].content[0].text as string;
    expect(text).toMatch(/reflections/);
    expect(text).toMatch(/280 × 160 cm/);
    expect(arg.messages[0].content[1]).toMatchObject({ type: "image", mediaType: "image/jpeg" });
  });
  it("ошибка модели → ok:false с причиной (не бросает)", async () => {
    M.generateText.mockRejectedValue(new Error("Insufficient credits"));
    const res = await cleanTextureFromPhoto({ photo: Buffer.from(await png(50, 50)), stoneDesc: "x", slab: null });
    expect(res).toEqual({ ok: false, error: "nocredits" });
  });
  it("битое фото → ok:false, модель не вызывается", async () => {
    const res = await cleanTextureFromPhoto({ photo: Buffer.from("nope"), stoneDesc: "x", slab: null });
    expect(res.ok).toBe(false);
    expect(M.generateText).not.toHaveBeenCalled();
  });
});

// ── ai-jobs: AppConfig в памяти ──
function fakeAppConfig() {
  const rows = new Map<string, { value: string; updatedAt: Date }>();
  let tick = 0;
  const appConfig = {
    findUnique: async ({ where }: { where: { key: string } }) => {
      const r = rows.get(where.key);
      return r ? { ...r } : null;
    },
    create: async ({ data }: { data: { key: string; value: string } }) => {
      if (rows.has(data.key)) throw new Error("P2002");
      rows.set(data.key, { value: data.value, updatedAt: new Date(++tick) });
      return data;
    },
    updateMany: async ({ where, data }: { where: { key: string; updatedAt: Date }; data: { value: string } }) => {
      const r = rows.get(where.key);
      if (!r || r.updatedAt.getTime() !== where.updatedAt.getTime()) return { count: 0 };
      rows.set(where.key, { value: data.value, updatedAt: new Date(++tick) });
      return { count: 1 };
    },
    upsert: async ({ where, create, update }: { where: { key: string }; create: { value: string }; update: { value: string } }) => {
      rows.set(where.key, { value: (rows.has(where.key) ? update : create).value, updatedAt: new Date(++tick) });
      return {};
    },
  };
  return { appConfig } as never;
}

describe("ai-jobs — одна задача за раз", () => {
  it("второй запуск, пока идёт первый, не проходит; после завершения — можно", async () => {
    const db = fakeAppConfig();
    const t0 = new Date("2026-12-17T10:00:00Z");
    expect(await claimAiJob(db, "texture", "ONX-1", t0)).toBe(true);
    expect(await claimAiJob(db, "texture", "ONX-1", t0)).toBe(false);
    expect(await claimAiJob(db, "texture", "ONX-2", t0)).toBe(true); // другая цель — независимо
    expect((await readAiJob(db, "texture", "ONX-1", t0))?.status).toBe("running");
    await finishAiJob(db, "texture", "ONX-1", { ok: false, error: "nosource" }, t0, t0);
    expect(await readAiJob(db, "texture", "ONX-1", t0)).toMatchObject({ status: "failed", error: "nosource" });
    expect(await claimAiJob(db, "texture", "ONX-1", t0)).toBe(true);
    await finishAiJob(db, "texture", "ONX-1", { ok: true, count: 1 }, t0, t0);
    expect(await readAiJob(db, "texture", "ONX-1", t0)).toMatchObject({ status: "done", count: 1 });
  });
  it("зависшая задача (старше 10 мин) считается упавшей и перезапускается", async () => {
    const db = fakeAppConfig();
    const t0 = new Date("2026-12-17T10:00:00Z");
    const late = new Date(t0.getTime() + AI_JOB_STALE_MS + 1);
    await claimAiJob(db, "interiors", "st1", t0);
    expect(await readAiJob(db, "interiors", "st1", late)).toMatchObject({ status: "failed", error: "timeout" });
    expect(await claimAiJob(db, "interiors", "st1", late)).toBe(true);
    expect(effectiveAiJob(null)).toBeNull();
  });
});

describe("ai-interiors — сцены из пути хранилища", () => {
  it("сцена и порядок", () => {
    expect(interiorSceneOf("https://x.blob/interiors/st1/kitchen-1765000000000.png")).toBe("kitchen");
    expect(interiorSceneOf("local:interiors/st1/reception-1.jpg")).toBe("reception");
    expect(interiorSceneOf("local:interiors/st1/hall-1.jpg")).toBeNull();
    expect(interiorSceneOf("AgADBAAD")).toBeNull();
    const sorted = sortInteriors([
      { id: "a", scene: "reception" },
      { id: "b", scene: null },
      { id: "c", scene: "kitchen" },
      { id: "d", scene: "living" },
    ]);
    expect(sorted.map((x) => x.id)).toEqual(["c", "d", "a", "b"]);
  });
});

// ── runners ──
const TARGET = {
  code: "ONX-P1",
  stoneTypeId: "st1",
  batchId: null,
  batchPatternId: "p1",
  name: "Care Ice Jet",
  rockType: "Оникс",
  color: "белый",
  detail: "узор «A»",
  lengthCm: 280,
  widthCm: 160,
  thicknessCm: 2,
};

function sourceDb(opts: { textureKey?: string; photos?: Record<string, string[]> }) {
  return {
    stoneTexture: {
      findUnique: async () => (opts.textureKey ? { originalKey: opts.textureKey } : null),
    },
    photo: {
      findMany: async ({ where }: { where: Record<string, unknown> }) => {
        const scope = JSON.stringify({ ...where, kind: undefined });
        return (opts.photos?.[scope] ?? []).map((storageKey) => ({ storageKey }));
      },
    },
  };
}

describe("п.25 — откуда берём фото плиты", () => {
  it("исходник прошлой ИИ-текстуры → фото узора → фото плит → вид", async () => {
    const db = sourceDb({
      textureKey: "local:textures/ONX-P1/x-ai-original.jpg",
      photos: {
        [JSON.stringify({ batchPatternId: "p1" })]: ["local:pat.jpg"],
        [JSON.stringify({ slab: { batchPatternId: "p1" } })]: ["local:slab.jpg", "local:pat.jpg"],
        [JSON.stringify({ stoneTypeId: "st1" })]: ["local:type.jpg"],
      },
    });
    expect(await pickTextureSourceKeys(db as never, TARGET)).toEqual([
      "local:textures/ONX-P1/x-ai-source.jpg",
      "local:pat.jpg",
      "local:slab.jpg",
      "local:type.jpg",
    ]);
  });
  it("ручная загрузка (не ИИ) — сама и есть фото плиты", async () => {
    const db = sourceDb({ textureKey: "local:textures/ONX-P1/x-original.jpg" });
    expect(await pickTextureSourceKeys(db as never, TARGET)).toEqual(["local:textures/ONX-P1/x-original.jpg"]);
  });
});

describe("runTextureJob", () => {
  it("нет ни одного фото → nosource, модель не вызывается", async () => {
    M.resolveTextureTarget.mockResolvedValue(TARGET);
    const res = await runTextureJob(sourceDb({}) as never, { code: "ONX-P1", actorId: "u1" });
    expect(res).toEqual({ ok: false, error: "nosource" });
    expect(M.generateText).not.toHaveBeenCalled();
  });
  it("фото есть → модель → исходник и ИИ-оригинал в хранилище → saveTexture(ai)", async () => {
    M.resolveTextureTarget.mockResolvedValue(TARGET);
    M.storage.set("local:pat.jpg", Buffer.from(await png(400, 300)));
    M.generateText.mockResolvedValue(ok(await png(1600, 900)));
    M.saveTexture.mockResolvedValue({ textureId: "t1", aspectMismatch: false, widthPx: 4096, heightPx: 2341 });
    const now = new Date("2026-12-17T10:00:00Z");
    const db = sourceDb({ photos: { [JSON.stringify({ batchPatternId: "p1" })]: ["local:pat.jpg"] } });
    const res = await runTextureJob(db as never, { code: "ONX-P1", actorId: "u1", now });
    expect(res).toEqual({ ok: true, count: 1 });
    const stamp = now.getTime().toString(36);
    expect(M.storage.has(`local:textures/ONX-P1/${stamp}-ai-source.jpg`)).toBe(true);
    const args = M.saveTexture.mock.calls[0][1];
    expect(args.originalKey).toBe(`local:textures/ONX-P1/${stamp}-ai-original.jpg`);
    expect(args.ai).toBe(true);
    expect(args.actorId).toBe("u1");
    const meta = await sharp(args.bytes).metadata();
    expect(meta.width).toBe(4096);
    expect(meta.height).toBe(Math.round(4096 / (280 / 160)));
  });
  it("модель упала → ok:false, текстура не трогается", async () => {
    M.resolveTextureTarget.mockResolvedValue(TARGET);
    M.storage.set("local:pat.jpg", Buffer.from(await png(400, 300)));
    M.generateText.mockRejectedValue(new Error("no key"));
    const db = sourceDb({ photos: { [JSON.stringify({ batchPatternId: "p1" })]: ["local:pat.jpg"] } });
    expect(await runTextureJob(db as never, { code: "ONX-P1", actorId: "u1" })).toEqual({ ok: false, error: "no key" });
    expect(M.saveTexture).not.toHaveBeenCalled();
  });
});

function interiorsDb(textures: Array<{ originalKey: string; previewKey: string }>, oldIds: string[]) {
  const deleted: string[][] = [];
  return {
    deleted,
    db: {
      stoneType: {
        findUnique: async () => ({ id: "st1", name: "Emperador Dark", rockType: "Мрамор", color: "коричневый" }),
      },
      stoneTexture: {
        findMany: async () =>
          textures.map((t) => ({ ...t, batch: { lengthMm: 300, widthMm: 180 }, batchPattern: null })),
      },
      photo: {
        findMany: async () => oldIds.map((id) => ({ id })),
        deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => {
          deleted.push(where.id.in);
          return { count: where.id.in.length };
        },
      },
    },
  };
}

describe("runInteriorsJob", () => {
  it("берёт ИИ-текстуру (не ручную), 4 сцены, старые удаляет только после сохранения новых", async () => {
    M.storage.set("local:ai-2048.jpg", Buffer.from(await png(64, 40)));
    M.storage.set("local:up-2048.jpg", Buffer.from(await png(64, 40)));
    M.generateText.mockResolvedValue(ok(await png(32, 24)));
    let n = 0;
    M.storePhotoBlob.mockImplementation(async () => ({ id: `new${++n}`, url: "x" }));
    const { db, deleted } = interiorsDb(
      [
        { originalKey: "local:up-original.jpg", previewKey: "local:up-2048.jpg" },
        { originalKey: "local:t/x-ai-original.jpg", previewKey: "local:ai-2048.jpg" },
      ],
      ["old1", "old2"],
    );
    const now = new Date(1_765_000_000_000);
    const res = await runInteriorsJob(db as never, { stoneTypeId: "st1", now });
    expect(res).toEqual({ ok: true, count: 4 });
    expect(M.storePhotoBlob.mock.calls.map((c) => c[0].pathPrefix)).toEqual([
      "interiors/st1/kitchen-1765000000000",
      "interiors/st1/bathroom-1765000000000",
      "interiors/st1/living-1765000000000",
      "interiors/st1/reception-1765000000000",
    ]);
    expect(M.storePhotoBlob.mock.calls[0][0]).toMatchObject({ kind: "INTERIOR_AI", stoneTypeId: "st1" });
    expect(deleted).toEqual([["old1", "old2"]]);
    const text = M.generateText.mock.calls[0][0].messages[0].content[0].text as string;
    expect(text).toContain("300 × 180 cm");
  });
  it("нет текстуры → notexture, модель не вызывается", async () => {
    const { db } = interiorsDb([], ["old1"]);
    expect(await runInteriorsJob(db as never, { stoneTypeId: "st1" })).toEqual({ ok: false, error: "notexture" });
    expect(M.generateText).not.toHaveBeenCalled();
  });
  it("все сцены упали → старые интерьеры остаются", async () => {
    M.storage.set("local:up-2048.jpg", Buffer.from(await png(64, 40)));
    M.generateText.mockRejectedValue(new Error("rate limit"));
    const { db, deleted } = interiorsDb([{ originalKey: "local:up-original.jpg", previewKey: "local:up-2048.jpg" }], ["old1"]);
    expect(await runInteriorsJob(db as never, { stoneTypeId: "st1" })).toEqual({ ok: false, error: "rate limit" });
    expect(deleted).toEqual([]);
    expect(M.storePhotoBlob).not.toHaveBeenCalled();
  });
});
