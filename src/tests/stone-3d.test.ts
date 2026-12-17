// Правка 8 (ИТОГ) — «Скачать для 3D»: карта глянца, размеры плит «от–до»,
// info.txt без остатков, сборка D/G из фото.
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import {
  GLOSS_MAX_PX,
  buildStone3dMaps,
  glossFromGray,
  slabSizeRange,
  slabSizeRangeText,
  stone3dInfoTxt,
  stone3dNames,
  thicknessRangeText,
} from "@/lib/stone-3d";

describe("карта глянца", () => {
  it("ровный камень — ровный светлый глянец", () => {
    const g = new Uint8Array(100).fill(150);
    const out = glossFromGray(g, g);
    expect(new Set(out).size).toBe(1);
    expect(out[0]).toBeGreaterThan(180);
  });
  it("пора (темнее соседей) — матовее полировки, светлое рядом — не темнее базы", () => {
    const gray = new Uint8Array([150, 150, 90, 150]);
    const blurred = new Uint8Array([140, 140, 140, 140]);
    const out = glossFromGray(gray, blurred);
    expect(out[2]).toBeLessThan(out[0] - 80);
    expect(out[2]).toBeGreaterThanOrEqual(24);
  });
});

describe("размеры плит", () => {
  it("от–до по площади, толщина диапазоном, пустые — пропущены", () => {
    const r = slabSizeRange([
      { lengthCm: 160, widthCm: 280, thicknessCm: 2 },
      { lengthCm: 320, widthCm: 190, thicknessCm: 3 },
      { lengthCm: null, widthCm: 100, thicknessCm: null },
      { lengthCm: 240, widthCm: 120, thicknessCm: 2 },
    ]);
    expect(slabSizeRangeText(r)).toBe("от 240 × 120 до 320 × 190 см");
    expect(thicknessRangeText(r)).toBe("2–3 см");
  });
  it("одна плита — один размер; нет данных — null", () => {
    const one = slabSizeRange([{ lengthCm: 280, widthCm: 160, thicknessCm: 1.8 }]);
    expect(slabSizeRangeText(one)).toBe("280 × 160 см");
    expect(thicknessRangeText(one)).toBe("1,8 см");
    const none = slabSizeRange([]);
    expect(slabSizeRangeText(none)).toBeNull();
    expect(thicknessRangeText(none)).toBeNull();
  });
});

describe("info.txt и имена", () => {
  it("имена латиницей, без остатков и цен", () => {
    const n = stone3dNames("ONX-7K3QD", "Калакатта Голд");
    expect(n.base).toBe("Kalakatta-Gold");
    expect(n.zip).toBe("ONX-7K3QD_Kalakatta-Gold_3D.zip");
    const txt = stone3dInfoTxt({
      name: "Калакатта Голд",
      code: "ONX-7K3QD",
      rockType: "Мрамор",
      color: null,
      base: n.base,
      range: slabSizeRange([{ lengthCm: 280, widthCm: 160, thicknessCm: 2 }]),
      dWidthPx: 4000,
      dHeightPx: 2300,
      gWidthPx: 4000,
      gHeightPx: 2300,
    });
    expect(txt).toContain("Размер плит: 280 × 160 см");
    expect(txt).toContain("Толщина: 2 см");
    expect(txt).toContain("Kalakatta-Gold_D.jpg");
    expect(txt).toContain("Kalakatta-Gold_G.jpg");
    expect(txt).not.toMatch(/свободн|остат|в наличии|плит:\s*\d+\s*шт|цена|\$|сум/i);
  });
});

describe("сборка D и G", () => {
  it("JPG без поворота — D те же байты, G серый того же размера", async () => {
    const src = await sharp({
      create: { width: 300, height: 200, channels: 3, background: { r: 200, g: 190, b: 180 } },
    })
      .jpeg()
      .toBuffer();
    const maps = await buildStone3dMaps(src);
    expect(maps.d).toBe(src);
    expect([maps.dWidthPx, maps.dHeightPx]).toEqual([300, 200]);
    const g = await sharp(maps.g).metadata();
    expect(g.format).toBe("jpeg");
    expect([g.width, g.height]).toEqual([300, 200]);
    expect(g.channels).toBe(1);
  });
  it("PNG и EXIF-поворот → JPG «как на экране»; G не больше GLOSS_MAX_PX", async () => {
    const png = await sharp({
      create: { width: 120, height: 80, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const a = await buildStone3dMaps(png);
    expect((await sharp(a.d).metadata()).format).toBe("jpeg");
    const rotated = await sharp({
      create: { width: 120, height: 80, channels: 3, background: { r: 90, g: 90, b: 90 } },
    })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const b = await buildStone3dMaps(rotated);
    expect([b.dWidthPx, b.dHeightPx]).toEqual([80, 120]);
    expect(Math.max(b.gWidthPx, b.gHeightPx)).toBeLessThanOrEqual(GLOSS_MAX_PX);
  });
});
