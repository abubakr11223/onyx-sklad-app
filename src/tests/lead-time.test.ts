// Срок под заказ: поле владельца (1–365, пусто = неизвестен) и одна
// формулировка «Под заказ · около N дней» для каталога, карточек и списков.
import { describe, expect, it } from "vitest";
import {
  knownLeadTimeDays,
  leadTimeAbout,
  leadTimeLabel,
  parseLeadTimeDays,
  toOrderLabel,
} from "@/lib/lead-time";
import { validateStoneSpecs } from "@/lib/stone-specs";
import { buildCatalogItem } from "@/lib/catalog";
import leads from "@/i18n/leads";

describe("поле «Срок под заказ, дней»", () => {
  it("пусто → неизвестен; целое 1–365 → срок", () => {
    expect(parseLeadTimeDays("")).toBeNull();
    expect(parseLeadTimeDays("  ")).toBeNull();
    expect(parseLeadTimeDays(null)).toBeNull();
    expect(parseLeadTimeDays("1")).toBe(1);
    expect(parseLeadTimeDays(" 14 ")).toBe(14);
    expect(parseLeadTimeDays("365")).toBe(365);
  });
  it.each(["0", "366", "1000", "-5", "1,5", "1.5", "14 дней", "abc"])("%s — ошибка", (raw) => {
    expect(parseLeadTimeDays(raw)).toBeUndefined();
  });
  it("значение из БД вне диапазона считаем «неизвестен»", () => {
    expect(knownLeadTimeDays(14)).toBe(14);
    for (const v of [null, undefined, 0, 366, 1.5, Number.NaN]) expect(knownLeadTimeDays(v)).toBeNull();
  });
  it("форма характеристик: срок сохраняется, мусор — ошибка поля", () => {
    const base = {
      originCountry: "",
      densityGcm3: "",
      waterAbsorptionPct: "",
      frostResistanceCycles: "",
      applications: [],
      tagIds: [],
    };
    const ok = validateStoneSpecs({ ...base, leadTimeDays: "21" });
    expect(ok.ok && ok.value.leadTimeDays).toBe(21);
    expect(validateStoneSpecs({ ...base, leadTimeDays: "400" })).toEqual({ ok: false, error: "leadTime" });
  });
});

describe("формулировка", () => {
  it.each([
    [1, "около 1 дня"],
    [2, "около 2 дней"],
    [5, "около 5 дней"],
    [11, "около 11 дней"],
    [14, "около 14 дней"],
    [21, "около 21 дня"],
    [45, "около 45 дней"],
    [101, "около 101 дня"],
    [111, "около 111 дней"],
  ])("ru: %d → %s", (n, text) => {
    expect(leadTimeAbout(n, "ru")).toBe(text);
  });
  it("uz — без склонений", () => {
    expect(leadTimeAbout(1, "uz")).toBe("taxminan 1 kun");
    expect(leadTimeAbout(21, "uz")).toBe("taxminan 21 kun");
  });
  it("«Под заказ · около N дней», срок неизвестен — просто «Под заказ»", () => {
    expect(leadTimeLabel(14, "ru")).toBe("Под заказ · около 14 дней");
    expect(leadTimeLabel(null, "ru")).toBe("Под заказ");
    expect(leadTimeLabel(0, "ru")).toBe("Под заказ");
    expect(leadTimeLabel(14, "uz")).toBe("Buyurtma asosida · taxminan 14 kun");
    expect(leadTimeLabel(undefined, "uz")).toBe("Buyurtma asosida");
    expect(toOrderLabel("ru")).toBe("Под заказ");
    expect(leadTimeAbout(null)).toBeNull();
  });
});

describe("каталог и «Заявки»", () => {
  const facts = {
    stoneTypeId: "st1",
    code: "ONX-AAAAA",
    name: "Calacatta",
    rockType: "мрамор",
    color: "белый",
    showInCatalog: true,
    photoId: "ph1",
    hasPhoto: true,
    formats: [],
    free: { slabs: 0, areaM2: 0 },
    freePieces: 0,
    inShowroom: false,
    leadTimeDays: 30,
  };
  it("срок виден клиенту, партнёру и сотруднику; мусор из БД → null", () => {
    for (const v of ["client", "partner", "staff"] as const) {
      expect(buildCatalogItem(facts, v).leadTimeDays).toBe(30);
    }
    expect(buildCatalogItem({ ...facts, leadTimeDays: 999 }, "client").leadTimeDays).toBeNull();
  });
  it("новые виды заявок названы на обоих языках", () => {
    expect(leads.ru.kind.RESERVE).toBe("Запрос брони");
    expect(leads.ru.kind.LEAD_TIME).toBe("Срок поставки");
    for (const k of ["RESERVE", "LEAD_TIME"] as const) {
      expect(leads.uz.kind[k]).not.toBe(leads.ru.kind[k]);
      expect(leads.uz.kind[k]).not.toMatch(/[а-яё]/i);
    }
    expect(Object.keys(leads.uz.rb).sort()).toEqual(Object.keys(leads.ru.rb).sort());
  });
});
