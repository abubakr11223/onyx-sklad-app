// W3-T7 — /karta-sklada tahrir rejimi placeholder'lari LOTIN misollar bilan
// (ТЗ №17 §3.1: kod faqat latinitsa — «Буква (А, Б…)» kabi kirill misollar
// validatsiya bilan zid edi va har kuni chalg'itardi).
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// W3 i18n: тексты страницы живут в словаре src/i18n/karta.ts (RU — без
// изменений), страница берёт их через m.*. Проверяем страницу + словарь.
const pageSrc = readFileSync(
  path.resolve(__dirname, "../app/karta-sklada/page.tsx"),
  "utf8",
);
const dictSrc = readFileSync(path.resolve(__dirname, "../i18n/karta.ts"), "utf8");
const src = pageSrc + "\n" + dictSrc;

describe("karta-sklada placeholders (ТЗ №17 — латиница)", () => {
  it("blok harfi placeholder'ida LOTIN misollar", () => {
    expect(dictSrc).toContain('codePlaceholder: "Код (A1)"');
    expect(pageSrc).toContain("placeholder={m.codePlaceholder}");
    // Eski kirill misol qaytib kelmasin.
    expect(src).not.toContain("(А, Б…)");
  });

  it("hech bir placeholder'da kirill A–Я harfli misol qavslari yo'q", () => {
    const placeholders = src.match(/placeholder="[^"]*"/g) ?? [];
    for (const p of placeholders) {
      // Qavs ichidagi misollar (harflar) — kirill bosh harflari bo'lmasin.
      const example = p.match(/\(([^)]*)\)/);
      if (example) {
        expect(example[1]).not.toMatch(/[А-Я]\s*,/);
      }
    }
  });

  it("validatsiya xabari lotin misollari bilan mos", () => {
    expect(src).toContain("Введите код блока латиницей и цифрами, например A1.");
  });

  it("blok qo'shish formasi tagida izoh matni yo'q (placeholder yetarli)", () => {
    expect(src).not.toContain(
      "Код блока — только латиницей и цифрами, например A1, D3.",
    );
  });

  it("nomini o'zgartirish input'ida ham lotin misolli placeholder", () => {
    const occurrences = pageSrc.match(/placeholder=\{m\.codePlaceholder\}/g) ?? [];
    expect(occurrences.length).toBeGreaterThanOrEqual(2);
  });
});
