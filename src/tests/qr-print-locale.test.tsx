// @vitest-environment jsdom
//
// Решение владельца: напечатанные QR-этикетки / таблички — всегда по-русски,
// а экран вокруг (заголовок, кнопки, выбор формата) — на языке сотрудника.
// Страница /qr/print рендерится целиком (server component → HTML) с
// подменённой БД и сессией; язык сотрудника — uz.
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Locale } from "@/lib/i18n/locale";

let locale: Locale = "uz";
vi.mock("@/lib/i18n/server", () => ({ getLocale: async () => locale }));
vi.mock("@/lib/session", () => ({
  getCapabilities: async () => ({ canPrintQr: true }),
}));

const st = { name: "Оникс Белый", rockType: "Оникс", color: "белый" };
vi.mock("@/lib/db", () => ({
  db: {
    stoneType: { findMany: async () => [] },
    batch: { findMany: async () => [] },
    batchPattern: { findMany: async () => [] },
    slab: {
      findMany: async () => [
        {
          code: "ONX-SSSSS",
          label: "Плита №2",
          lengthMm: 280,
          widthMm: 160,
          thicknessMm: 1.8,
          stoneType: st,
          batchPattern: null,
          batch: { lengthMm: null, widthMm: null, thicknessMm: null },
        },
      ],
    },
    piece: {
      findMany: async () => [
        {
          code: "ONX-PPPPP",
          kind: "BROKEN",
          boundingLengthMm: 118,
          boundingWidthMm: 64,
          thicknessMm: 2,
          stoneType: st,
          batchPattern: null,
          batch: null,
        },
      ],
    },
  },
}));

import QrPrintPage from "@/app/qr/print/page";
import { LocaleProvider } from "@/lib/i18n/client";
import qrPrint from "@/i18n/qr-print";
import common from "@/i18n/common";

afterEach(() => {
  locale = "uz";
});

async function renderPage(format: string, ui: Locale): Promise<Document> {
  locale = ui;
  const el = await QrPrintPage({
    searchParams: Promise.resolve({ codes: "ONX-PPPPP,ONX-SSSSS", format }),
  });
  const html = renderToStaticMarkup(<LocaleProvider locale={ui}>{el}</LocaleProvider>);
  return new DOMParser().parseFromString(html, "text/html");
}

const labelsText = (doc: Document) =>
  [...doc.querySelectorAll("section.qr-label")].map((n) => n.textContent ?? "");

describe("/qr/print — этикетка всегда RU, экран на языке сотрудника", () => {
  it("UZ-интерфейс: этикетки 60×40 и A4 — по-русски, заголовок и кнопки — по-узбекски", async () => {
    for (const format of ["label", "a4"]) {
      const doc = await renderPage(format, "uz");
      const [piece, slab] = labelsText(doc);
      // Напечатанное — RU: единицы «см», «Бой».
      expect(piece).toContain("Бой");
      expect(piece).toContain("118 × 64 см");
      expect(piece).toContain("2 см");
      expect(piece).not.toContain("Siniq");
      expect(piece).not.toMatch(/\bsm\b/);
      expect(slab).toContain("280 × 160 см");
      expect(slab).toContain("1,8 см");
      // Экран вокруг — UZ.
      expect(doc.querySelector("h1")?.textContent).toBe(qrPrint.uz.title);
      const buttons = [...doc.querySelectorAll("button")].map((b) => b.textContent);
      expect(buttons).toContain(common.uz.print);
      const formats = [...doc.querySelectorAll("a")].map((a) => a.textContent);
      expect(formats).toEqual(
        expect.arrayContaining([qrPrint.uz.format.a4, qrPrint.uz.format.stand, qrPrint.uz.format.label]),
      );
      // Подсказка таблички есть только в формате stand.
      expect(doc.body.textContent).not.toContain(qrPrint.uz.standHint);
    }
  });

  it("UZ-интерфейс: табличка шоу-рума — подсказка по-русски", async () => {
    const doc = await renderPage("stand", "uz");
    const [piece] = labelsText(doc);
    expect(piece).toContain(qrPrint.ru.standHint);
    expect(piece).toContain("Наведите камеру телефона на QR");
    expect(doc.body.textContent).not.toContain(qrPrint.uz.standHint);
    expect(doc.querySelector("h1")?.textContent).toBe("QR chop etish");
  });

  it("RU-интерфейс — как раньше", async () => {
    const doc = await renderPage("stand", "ru");
    const [piece] = labelsText(doc);
    expect(piece).toContain("Бой");
    expect(piece).toContain("118 × 64 см");
    expect(piece).toContain("Наведите камеру телефона на QR");
    expect(doc.querySelector("h1")?.textContent).toBe("Печать QR");
  });
});
