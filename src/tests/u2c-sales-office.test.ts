// U2-C — чистая логика упрощённых экранов «Продажа», «Сводка».
//  • matchingReservationId — «Закрыть мою бронь» отмечается сама для брони
//    выбранного клиента (по clientId; у старых броней — по имени).
//  • saleViewFromParams / saleHistoryHref — вкладки «Продажа» | «История»;
//    старые ссылки с фильтрами истории открывают историю.
//  • ratingSortOption / ratingSortParams — один список «Сортировка» вместо
//    чипов сортировки и валюты; URL-параметры прежние.
import { describe, expect, it } from "vitest";
import { matchingReservationId } from "@/app/prodazha/auto-consume";
import { saleHistoryHref, saleViewFromParams } from "@/app/prodazha/sale-view";
import {
  RATING_SORT_OPTIONS,
  ratingSortOption,
  ratingSortParams,
} from "@/app/svodka/rating-sort";
import { parseRatingCurrency, parseRatingSort } from "@/lib/svodka-ratings";

describe("matchingReservationId", () => {
  const res = [
    { id: "r1", clientId: "c1", customerName: "Ahmad" },
    { id: "r2", clientId: null, customerName: "  Бобур   Каримов " },
    { id: "r3", clientId: "c3", customerName: "Бобур Каримов" },
  ];

  it("без клиента — ничего", () => {
    expect(matchingReservationId(res, null)).toBe("");
  });

  it("по clientId", () => {
    expect(matchingReservationId(res, { id: "c1", name: "другое имя" })).toBe("r1");
    expect(matchingReservationId(res, { id: "c3", name: "Бобур Каримов" })).toBe("r3");
  });

  it("старая бронь без clientId — по имени (регистр и пробелы не важны)", () => {
    expect(matchingReservationId(res, { id: "c9", name: "бобур каримов" })).toBe("r2");
  });

  it("бронь другого клиента по имени не берётся, если у неё есть clientId", () => {
    expect(matchingReservationId(res, { id: "c9", name: "Ahmad" })).toBe("");
  });

  it("нет брони — пусто", () => {
    expect(matchingReservationId([], { id: "c1", name: "Ahmad" })).toBe("");
  });
});

describe("saleViewFromParams", () => {
  it("по умолчанию — «Продажа»", () => {
    expect(saleViewFromParams({})).toBe("sell");
    expect(saleViewFromParams({ slab: "s1" })).toBe("sell");
    expect(saleViewFromParams({ ok: "1", what: "x" })).toBe("sell");
  });

  it("явный view", () => {
    expect(saleViewFromParams({ view: "history" })).toBe("history");
    expect(saleViewFromParams({ view: "sell", q: "Ahmad" })).toBe("sell");
  });

  it("старые ссылки с фильтрами истории открывают историю", () => {
    expect(saleViewFromParams({ q: "Ahmad" })).toBe("history");
    expect(saleViewFromParams({ from: "2026-12-01", to: "2026-12-31" })).toBe("history");
    expect(saleViewFromParams({ retOk: "1" })).toBe("history");
    expect(saleViewFromParams({ after: "abc" })).toBe("history");
    expect(saleViewFromParams({ q: ["", "x"] })).toBe("sell");
    expect(saleViewFromParams({ q: "   " })).toBe("sell");
  });
});

describe("saleHistoryHref", () => {
  it("view=history + только заданные фильтры", () => {
    expect(saleHistoryHref({})).toBe("/prodazha?view=history");
    expect(saleHistoryHref({ q: "Ahmad", from: "", after: "c1" })).toBe(
      "/prodazha?view=history&q=Ahmad&after=c1",
    );
  });
});

describe("сортировка рейтинга — один список", () => {
  it("значение списка по sort/cur", () => {
    expect(ratingSortOption("amount", "UZS")).toBe("amount-UZS");
    expect(ratingSortOption("amount", "USD")).toBe("amount-USD");
    expect(ratingSortOption("area", "USD")).toBe("area");
    expect(ratingSortOption("count", "UZS")).toBe("count");
  });

  it("URL-параметры: значения по умолчанию не пишутся, валюта для м²/числа не трогается", () => {
    expect(ratingSortParams("amount-UZS")).toEqual({ sort: null, cur: null });
    expect(ratingSortParams("amount-USD")).toEqual({ sort: null, cur: "USD" });
    expect(ratingSortParams("area")).toEqual({ sort: "area" });
    expect(ratingSortParams("count")).toEqual({ sort: "count" });
  });

  it("туда-обратно через прежние парсеры", () => {
    for (const o of RATING_SORT_OPTIONS) {
      const p = ratingSortParams(o);
      const sort = parseRatingSort(p.sort ?? undefined);
      const cur = parseRatingCurrency(p.cur ?? undefined);
      expect(ratingSortOption(sort, cur)).toBe(o);
    }
  });
});
