// Поиск, заявки, партнёры и QR-карточка на узбекском: помощники lib берут
// подписи из src/i18n/{poisk,leads,partners,q-page}.ts по параметру locale,
// без него — прежний русский (тексты уведомлений бота не меняются).
import { describe, expect, it } from "vitest";
import { formatTypeLocations } from "@/app/poisk/page";
import { formatHitQty, formatSizeHitLine, type SizeSearchHit } from "@/lib/poisk-search";
import { formatTypeFormatsLine } from "@/lib/poisk-query";
import { formatLowStockShort } from "@/lib/min-stock";
import {
  LEAD_KIND_RU,
  LEAD_STATUS_RU,
  leadKindLabel,
  leadSourceLabel,
  leadStatusLabel,
} from "@/lib/leads";
import {
  VOLUME_REQUEST_ERROR_RU,
  freeStockText,
  loadMyLeads,
  volumeRequestErrorText,
  volumeText,
} from "@/lib/partners";
import poisk from "@/i18n/poisk";
import partners from "@/i18n/partners";
import qPage from "@/i18n/q-page";

const CYRILLIC = /[А-Яа-яЁё]/;

describe("poisk — uz", () => {
  it("количество в выдаче по размеру", () => {
    expect(formatHitQty({ slabs: 3, areaM2: null }, "uz")).toBe("3 plita");
    expect(formatHitQty({ slabs: 0, areaM2: null }, "uz")).toBe("bo‘sh yo‘q");
    expect(formatHitQty({ slabs: null, areaM2: 12.5 }, "uz")).toBe("≈12,5 m²");
    expect(formatHitQty({ slabs: 3, areaM2: null })).toBe("3 плиты");
  });

  it("строка находки по размеру без кириллицы (кроме данных)", () => {
    const hit = {
      stoneName: "Onyx Honey",
      description: "A",
      lengthMm: 2800,
      widthMm: 1600,
      thicknessMm: null,
      free: { slabs: 2, areaM2: null },
      locationText: "Блок A1",
      locationMissing: true,
    } as unknown as SizeSearchHit;
    const line = formatSizeHitLine(hit, { includeStone: false, locale: "uz" });
    expect(line).toContain("2 plita");
    expect(line).toContain(poisk.uz.thicknessUnknown);
    expect(line).not.toMatch(CYRILLIC);
  });

  it("форматы вида и точки хранения", () => {
    expect(
      formatTypeFormatsLine([{ lengthMm: null, widthMm: null, thicknessMm: null, slabs: 4 }] as never, "uz"),
    ).toBe("format ko‘rsatilmagan — 4 plita");
    const locs = ["1", "2", "3", "4", "5"].map((l) => ({ block: "A", landmark: l }));
    expect(formatTypeLocations(locs, 3, "uz")).toMatch(/· yana 2 ta$/);
    expect(formatTypeLocations(locs)).toMatch(/· и ещё 2$/);
  });

  it("ниже минимума: «3 plita / 5»", () => {
    const item = { free: 3, threshold: { qty: 5, unit: "SLABS" as const } };
    expect(formatLowStockShort(item as never, "uz")).toBe("3 plita / 5");
  });

  it("словарь: заголовок и подпись ИИ", () => {
    expect(poisk.uz.title).toBe("Tosh qidiruvi");
    expect(poisk.uz.ai.submit).toBe("Topish");
  });
});

describe("leads — uz", () => {
  it("статусы, виды, источник", () => {
    expect(leadStatusLabel("NEW", "uz")).toBe("Yangi");
    expect(leadStatusLabel("NEW")).toBe(LEAD_STATUS_RU.NEW);
    expect(leadKindLabel("REQUEST", "uz")).toBe("Ariza");
    expect(leadKindLabel("VIEW")).toBe(LEAD_KIND_RU.VIEW);
    expect(leadSourceLabel("PARTNER", "uz")).toBe("Hamkor");
    // Русские подписи не изменились.
    expect(LEAD_STATUS_RU).toEqual({ NEW: "Новая", CONTACTED: "Менеджер связался", CLOSED: "Закрыта" });
  });

  it("объём и свободный остаток", () => {
    expect(volumeText(10, 25.5, "uz")).toBe("10 plita · 25,5 m²");
    expect(volumeText(null, null, "uz")).toBe("hajm ko‘rsatilmagan");
    expect(volumeText(10, 25.5)).toBe("10 плит · 25,5 м²");
    expect(freeStockText({ slabs: 2.9, areaM2: 9.25 }, "uz")).toBe("2 plita · 9,3 m²");
  });

  it("ошибки заявки на объём", () => {
    expect(volumeRequestErrorText("site", "uz")).toContain("200");
    expect(volumeRequestErrorText("site", "uz")).not.toMatch(CYRILLIC);
    expect(volumeRequestErrorText("note")).toBe(VOLUME_REQUEST_ERROR_RU.note);
    expect(VOLUME_REQUEST_ERROR_RU.site).toBe("Объект — не длиннее 200 символов.");
    expect(volumeRequestErrorText("bogus", "uz")).toBeNull();
  });

  it("«Мои заявки» партнёра: объём по языку", async () => {
    const db = {
      lead: {
        findMany: async () => [
          {
            id: "l1",
            status: "NEW",
            createdAt: new Date("2026-01-01T00:00:00Z"),
            requestedSlabs: 4,
            requestedAreaM2: null,
            siteText: null,
            dueDate: null,
            note: null,
            stoneCode: "ONX-1",
            stoneType: null,
            assignedManager: null,
          },
        ],
      },
    };
    const rows = await loadMyLeads(db as never, "p1", "uz");
    expect(rows[0].volume).toBe("4 plita");
  });
});

describe("partners и /q — uz", () => {
  it("партнёры: заголовок, ошибка пароля, отключён", () => {
    expect(partners.uz.title).toBe("Hamkorlar");
    expect(partners.uz.errPassword(8)).toBe("Parol — kamida 8 belgi.");
    expect(partners.ru.errPassword(8)).toBe("Пароль — не короче 8 символов.");
    expect(partners.uz.disabledSuffix).not.toMatch(CYRILLIC);
  });

  it("QR-карточка шоу-рума", () => {
    expect(qPage.uz.inStock).toBe("mavjud");
    expect(qPage.uz.photoKind.SAMPLE).toBe("Namuna");
    expect(qPage.ru.photoKind.INTERIOR_AI).toBe("В интерьере");
  });
});
