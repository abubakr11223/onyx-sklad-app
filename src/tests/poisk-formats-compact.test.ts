import { describe, expect, it } from "vitest";
import { formatSizeRange, formatTypeFormatsCompact } from "@/lib/poisk-query";

const f = (lengthMm: number, widthMm: number, slabs: number, thicknessMm: number | null = 1.8) => ({
  lengthMm,
  widthMm,
  thicknessMm,
  slabs,
});

describe("форматы вида — коротко, когда их много", () => {
  it("до 4 форматов — полный список, без строки диапазона", () => {
    const r = formatTypeFormatsCompact([f(220, 160, 49, 2), f(280, 160, 2, 2)]);
    expect(r).toEqual({ range: null, top: "220×160×2 — 49 пл. · 280×160×2 — 2 пл." });
  });

  it("много форматов — диапазон + 3 самых частых + «и ещё N»", () => {
    const entries = [f(275, 160, 4), f(250, 160, 25), f(210, 145, 1), f(225, 170, 11), f(290, 125, 1), f(240, 160, 10)];
    const r = formatTypeFormatsCompact(entries);
    expect(r?.range).toBe("Размеры 210–290 × 125–170 см · 6 форматов");
    expect(r?.top).toBe("250×160×1,8 — 25 пл. · 225×170×1,8 — 11 пл. · 240×160×1,8 — 10 пл. · и ещё 3");
  });

  it("UZ и склонение RU", () => {
    const entries = [f(200, 100, 1), f(210, 100, 1), f(220, 100, 1), f(230, 100, 1), f(240, 100, 1)];
    expect(formatTypeFormatsCompact(entries, "uz")?.range).toBe("O‘lchamlar 200–240 × 100 sm · 5 ta format");
    const two = Array.from({ length: 22 }, (_, i) => f(200 + i, 100, 1));
    expect(formatTypeFormatsCompact(two)?.range).toContain("22 формата");
    expect(formatSizeRange([f(280, 160, 1)])).toBe("280 × 160");
    expect(formatSizeRange([{ lengthMm: null, widthMm: null, thicknessMm: null, slabs: 1 }])).toBeNull();
  });
});
