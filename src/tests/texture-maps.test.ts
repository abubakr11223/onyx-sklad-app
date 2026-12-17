// «Скачать для 3D»: бесшовная плитка и карты материала (roughness / bump /
// normal) + состав архива и кэш (подпись zipSignature), оба драйвера хранилища.
import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";

const S = vi.hoisted(() => ({
  files: new Map<string, Buffer>(),
  blob: false,
  puts: [] as string[],
}));

vi.mock("@/lib/storage/photo-storage", () => ({
  putStorageFile: vi.fn(async (a: { path: string; bytes: Buffer }) => {
    S.puts.push(a.path);
    if (S.blob) {
      const url = `https://blob.example/${a.path}`;
      S.files.set(url, a.bytes);
      return { storageKey: url, downloadUrl: `${url}?download=1` };
    }
    S.files.set(`local:${a.path}`, a.bytes);
    return { storageKey: `local:${a.path}`, downloadUrl: null };
  }),
  readStorageBytes: vi.fn(async (key: string) => S.files.get(key) ?? null),
}));
vi.mock("@/lib/stone-code", () => ({
  findByCode: vi.fn(async () => ({ kind: "BATCH", code: "ONX-BATCH", stoneTypeId: "st1", ids: { batchId: "b1" } })),
}));

import {
  ROUGHNESS_BASE,
  SEAMLESS_OVERLAP,
  SEAMLESS_PX,
  buildTextureMaps,
  crossBlendTile,
  normalFromHeight,
  roughnessFromDetail,
  bumpFromDetail,
  seamlessTileCm,
  seamlessTileSize,
  wrapPad,
} from "@/lib/texture-maps";
import { loadTextureZip } from "@/lib/texture-store";
import { textureInfoTxt, textureZipSignature } from "@/lib/textures";

/** «Плита»: плавный градиент + диагональная жила — края заведомо не сходятся. */
async function slabJpeg(w: number, h: number): Promise<Buffer> {
  const data = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const vein = Math.abs(x - y * 1.3 - w * 0.2) < w * 0.01 ? -90 : 0;
      const v = 120 + (x / w) * 100 + vein;
      const p = (y * w + x) * 3;
      data[p] = v;
      data[p + 1] = v - 10;
      data[p + 2] = v - 25;
    }
  }
  return sharp(data, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 90 }).toBuffer();
}

/** Средняя разница между левым и правым (верхним и нижним) краем — «шов». */
function seam(d: Uint8Array, w: number, h: number, c: number): { x: number; y: number } {
  let sx = 0;
  let sy = 0;
  for (let y = 0; y < h; y++) sx += Math.abs(d[y * w * c] - d[(y * w + w - 1) * c]);
  for (let x = 0; x < w; x++) sy += Math.abs(d[x * c] - d[((h - 1) * w + x) * c]);
  return { x: sx / h, y: sy / w };
}

describe("бесшовная плитка — перекрытие краёв", () => {
  it("левый край продолжает правый, верх — низ; середина не тронута", () => {
    const w = 100;
    const h = 60;
    const data = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = Math.round((x / w) * 200 + y);
    const before = seam(data, w, h, 1);
    const t = crossBlendTile({ data, width: w, height: h, channels: 1 }, 12, 8);
    expect([t.width, t.height]).toEqual([88, 52]);
    const after = seam(t.data, t.width, t.height, 1);
    expect(before.x).toBeGreaterThan(150);
    expect(after.x).toBeLessThan(4);
    expect(after.y).toBeLessThan(4);
    // Вне полосы перекрытия пиксели исходные.
    expect(t.data[30 * 88 + 50]).toBe(data[30 * w + 50]);
  });
  it("слишком большое перекрытие — ошибка, а не мусор", () => {
    expect(() => crossBlendTile({ data: new Uint8Array(100), width: 10, height: 10, channels: 1 }, 6, 1)).toThrow();
  });
  it("размер плитки в жизни: плита минус перекрытие; длинная сторона первой", () => {
    expect(seamlessTileCm(274, 176)).toEqual({ longCm: 241, shortCm: 155 });
    expect(seamlessTileCm(160, 280)).toEqual({ longCm: 246, shortCm: 141 });
    expect(seamlessTileCm(null, 176)).toBeNull();
    expect(SEAMLESS_OVERLAP).toBeGreaterThan(0.05);
  });
});

describe("карты материала", () => {
  it("ровный камень: шероховатость = база полировки, рельеф и нормаль плоские", () => {
    const flat = new Uint8Array(16).fill(140);
    expect([...roughnessFromDetail(flat, flat)]).toEqual(new Array(16).fill(Math.round(ROUGHNESS_BASE * 255)));
    expect([...bumpFromDetail(flat, flat)]).toEqual(new Array(16).fill(128));
    const n = normalFromHeight(bumpFromDetail(flat, flat), 4, 4);
    expect([n[0], n[1], n[2]]).toEqual([128, 128, 255]);
  });
  it("п.25 — глянец ровный: жилы не матовые; матовые только поры/трещины; светлое не поднимает", () => {
    const blurred = new Uint8Array([100, 100, 100, 100]);
    const gray = new Uint8Array([60, 100, 140, 75]); // пора (−40+), фон, светлая жила, тёмная жила (−25)
    const r = roughnessFromDetail(gray, blurred);
    expect(r[3]).toBe(r[1]); // тёмная жила — та же полировка
    expect(r[2]).toBe(r[1]);
    const pore = roughnessFromDetail(new Uint8Array([20]), new Uint8Array([100]));
    expect(pore[0]).toBeGreaterThan(r[1]);
    expect(pore[0]).toBeLessThanOrEqual(Math.round(0.4 * 255));
    const b = bumpFromDetail(gray, blurred);
    expect(b[0]).toBeLessThan(128);
    expect(b[2]).toBeGreaterThan(128);
  });
  it("нормаль OpenGL (Y+): подъём вправо → R < 128, подъём вверх → G < 128", () => {
    const w = 4;
    const right = new Uint8Array(16);
    const up = new Uint8Array(16);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      right[y * w + x] = x * 40;
      up[y * w + x] = (3 - y) * 40;
    }
    const nr = normalFromHeight(right, 4, 4, 2);
    const nu = normalFromHeight(up, 4, 4, 2);
    const mid = (1 * w + 1) * 3;
    expect(nr[mid]).toBeLessThan(128);
    expect(nr[mid + 1]).toBe(128);
    expect(nu[mid + 1]).toBeLessThan(128);
    expect(nu[mid]).toBe(128);
    expect(nr[mid + 2]).toBeGreaterThan(128);
  });
  it("поля по кругу: размытие у края видит соседнюю плитку", () => {
    const g = new Uint8Array([1, 2, 3, 4]); // 2 × 2
    expect([...wrapPad(g, 2, 2, 1)]).toEqual([4, 3, 4, 3, 2, 1, 2, 1, 4, 3, 4, 3, 2, 1, 2, 1]);
  });
  it("из фото: плитка 2048 px, все карты одного размера, швов нет", async () => {
    const original = await slabJpeg(4200, 2700);
    const m = await buildTextureMaps(original);
    expect(m.widthPx).toBe(SEAMLESS_PX);
    expect({ widthPx: m.widthPx, heightPx: m.heightPx }).toEqual(seamlessTileSize(4200, 2700));
    for (const k of ["seamless", "roughness", "bump", "normal"] as const) {
      const meta = await sharp(m[k]).metadata();
      expect([k, meta.format, meta.width, meta.height]).toEqual([k, "jpeg", m.widthPx, m.heightPx]);
    }
    const tile = await sharp(m.seamless).raw().toBuffer({ resolveWithObject: true });
    const s = seam(tile.data, tile.info.width, tile.info.height, tile.info.channels);
    expect(s.x).toBeLessThan(8);
    expect(s.y).toBeLessThan(8);
    // Полированный камень: шероховатость низкая и почти ровная.
    const st = await sharp(m.roughness).stats();
    expect(st.channels[0].mean / 255).toBeLessThan(0.25);
    expect(st.channels[0].stdev).toBeLessThan(12);
  }, 30_000);
});

describe("info.txt и подпись архива", () => {
  const info = {
    name: "Calacatta",
    code: "ONX-BATCH",
    rockType: "мрамор",
    color: "белый",
    detail: null,
    lengthCm: 274,
    widthCm: 176,
    thicknessCm: 2,
    widthPx: 4200,
    heightPx: 2698,
  };
  it("что за файл и какой масштаб у бесшовной плитки", () => {
    const txt = textureInfoTxt(info, { widthPx: 2048, heightPx: 1316, longCm: 241, shortCm: 155 });
    expect(txt).toContain("Размер плиты: 274 × 176 см");
    expect(txt).toContain("texture.jpg — оригинал, 4200 × 2698 px");
    expect(txt).toContain("texture_seamless_2048.jpg");
    expect(txt).toContain("2048 × 1316 px");
    expect(txt).toContain("roughness.jpg");
    expect(txt).toContain("bump.jpg");
    expect(txt).toContain("normal.jpg");
    expect(txt).toContain("OpenGL");
    expect(txt).toContain("одна плитка = 241 × 155 см");
  });
  it("размер плиты не указан — масштаб честно «подберите»", () => {
    const txt = textureInfoTxt({ ...info, lengthCm: null, widthCm: null }, { widthPx: 2048, heightPx: 1316, longCm: null, shortCm: null });
    expect(txt).toContain("Размер плиты: не указан");
    expect(txt).toContain("размер плиты не указан");
  });
  it("подпись v2: архивы старого состава пересобираются", async () => {
    const { createHash } = await import("node:crypto");
    const parts = { fileName: "a.zip", info: "x", originalKey: "o", previewKey: "p" };
    const old = createHash("sha256").update(["a.zip", "x", "o", "p"].join("\n")).digest("hex").slice(0, 32);
    expect(textureZipSignature(parts)).not.toBe(old);
    expect(textureZipSignature(parts)).toBe(textureZipSignature({ ...parts }));
  });
});

describe("архив: состав, кэш, оба хранилища", () => {
  const FILES = [
    "texture.jpg",
    "texture_2048.jpg",
    "texture_seamless_2048.jpg",
    "roughness.jpg",
    "bump.jpg",
    "normal.jpg",
    "info.txt",
  ];
  /** Имена файлов из ZIP (store): локальные заголовки PK\x03\x04. */
  function zipNames(zip: Buffer): string[] {
    const names: string[] = [];
    let off = 0;
    while (off + 30 <= zip.length && zip.readUInt32LE(off) === 0x04034b50) {
      const size = zip.readUInt32LE(off + 18);
      const nameLen = zip.readUInt16LE(off + 26);
      const extraLen = zip.readUInt16LE(off + 28);
      names.push(zip.subarray(off + 30, off + 30 + nameLen).toString("utf8"));
      off += 30 + nameLen + extraLen + size;
    }
    return names;
  }
  async function mkDb(prefix: string) {
    const original = await slabJpeg(4200, 2700);
    const preview = await sharp(original).resize(2048).jpeg().toBuffer();
    S.files.set(`${prefix}orig`, original);
    S.files.set(`${prefix}prev`, preview);
    const tex: Record<string, unknown> = {
      id: "t1",
      originalKey: `${prefix}orig`,
      previewKey: `${prefix}prev`,
      widthPx: 4200,
      heightPx: 2700,
      zipKey: null,
      zipSignature: null,
    };
    const update = vi.fn(async (a: { data: Record<string, unknown> }) => Object.assign(tex, a.data));
    const db = {
      batch: {
        findUnique: vi.fn(async () => ({
          id: "b1",
          code: "ONX-BATCH",
          arrivedAt: new Date("2026-11-01T00:00:00Z"),
          lengthMm: 280,
          widthMm: 180,
          thicknessMm: 2,
          _count: { patterns: 0 },
          stoneType: { id: "st1", name: "Calacatta", rockType: "мрамор", color: "белый" },
        })),
      },
      stoneTexture: { findUnique: vi.fn(async () => tex), update },
    };
    return { db, tex, update, original };
  }

  beforeEach(() => {
    S.files.clear();
    S.puts.length = 0;
    S.blob = false;
  });

  it("свой сервер: 7 файлов, прежние имена на месте; второй раз — из кэша", async () => {
    const { db, tex, update, original } = await mkDb("local:");
    const first = await loadTextureZip(db as never, "ONX-BATCH");
    expect(first?.downloadUrl).toBeNull();
    expect(zipNames(first!.bytes!)).toEqual(FILES);
    expect(first!.bytes!.includes(original.subarray(0, 64))).toBe(true);
    expect(update).toHaveBeenCalledTimes(1);
    expect(String(tex.zipKey)).toMatch(/^local:textures\/ONX-BATCH\/zip-/);

    const second = await loadTextureZip(db as never, "ONX-BATCH");
    expect(second!.bytes!.equals(first!.bytes!)).toBe(true);
    expect(S.puts).toHaveLength(1); // пересборки не было
    expect(update).toHaveBeenCalledTimes(1);
  }, 30_000);

  it("архив прежнего состава (старая подпись) пересобирается", async () => {
    const { db, tex } = await mkDb("local:");
    S.files.set("local:old.zip", Buffer.from("old"));
    tex.zipKey = "local:old.zip";
    tex.zipSignature = "0123456789abcdef0123456789abcdef";
    const z = await loadTextureZip(db as never, "ONX-BATCH");
    expect(zipNames(z!.bytes!)).toEqual(FILES);
    expect(tex.zipKey).not.toBe("local:old.zip");
  }, 30_000);

  it("Vercel Blob: отдаём ссылку «скачать», и из кэша — тоже ссылку", async () => {
    S.blob = true;
    const { db, tex } = await mkDb("https://blob.example/");
    const first = await loadTextureZip(db as never, "ONX-BATCH");
    expect(first?.bytes).toBeNull();
    expect(first?.downloadUrl).toMatch(/^https:\/\/blob\.example\/textures\/ONX-BATCH\/zip-.*download=1$/);
    expect(zipNames(S.files.get(String(tex.zipKey))!)).toEqual(FILES);
    const second = await loadTextureZip(db as never, "ONX-BATCH");
    expect(second?.downloadUrl).toContain("download=1");
    expect(S.puts).toHaveLength(1);
  }, 30_000);

  it("оригинал пропал из хранилища — null (страница скажет «файла нет»)", async () => {
    const { db } = await mkDb("local:");
    S.files.clear();
    expect(await loadTextureZip(db as never, "ONX-BATCH")).toBeNull();
  });
});
