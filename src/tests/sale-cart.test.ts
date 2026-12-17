// Правка №34/№35/№32 (этап 2) — продажа-чек: чистая математика строк,
// скидки, оплаты в другой валюте, раскладки оплаты по строкам и подбора обломка.
import { describe, expect, it } from "vitest";
import {
  allocatePayments,
  applyDiscount,
  convertPayment,
  leftoverNeed,
  parseCartLines,
  parseDiscountPct,
  pickLeftoverPiece,
  splitCents,
} from "@/lib/sale-cart";
import {
  checkTotals,
  hintPrice,
  lineArea,
  paymentsWire,
  toWire,
  type CartLine,
  type PayRow,
  type VolumeLine,
} from "@/app/prodazha/sale-check-lines";
import type { StoneTypeGroup } from "@/app/prodazha/SaleForm";

const stone: StoneTypeGroup = {
  id: "st1",
  name: "Care Ice Jet",
  rockType: "мрамор",
  slabs: [],
  pieces: [],
  batches: [],
  priceUzsM2: 2_600_000,
  priceUsdM2: 210,
};

function volume(over: Partial<VolumeLine> = {}): VolumeLine {
  return {
    key: "v",
    stone,
    price: "210",
    priceTouched: false,
    sumManual: "",
    kind: "VOLUME",
    mode: "BATCH_VOLUME",
    targetId: "b1",
    batchId: "b1",
    title: "",
    subtitle: "",
    unitAreaM2: 3,
    thicknessCm: 2,
    qty: { qtySlabs: "17", qtyAreaM2: "51", source: "area" },
    locations: [],
    locationId: "",
    myReservations: [],
    consumeId: "",
    consumeTouched: false,
    leftover: null,
    leftoverDeclinedFor: "",
    ...over,
  };
}

describe("splitCents / applyDiscount", () => {
  it("раскладывает без потери копеек, кратно шагу", () => {
    expect(splitCents(1000, [1, 1, 1])).toEqual([334, 333, 333]);
    expect(splitCents(100_000, [2, 1], 100)).toEqual([66_700, 33_300]);
    expect(splitCents(500, [0, 0])).toEqual([250, 250]);
  });
  it("скидка: итог округлён до сумов, Σ строк = итог", () => {
    const d = applyDiscount([1_000_000_00, 500_000_00], 10, "UZS");
    expect(d.totalCents).toBe(1_350_000_00);
    expect(d.lines.reduce((s, x) => s + x, 0)).toBe(d.totalCents);
    expect(d.discountCents).toBe(150_000_00);
    expect(applyDiscount([123], 0, "USD")).toEqual({ lines: [123], totalCents: 123, discountCents: 0 });
  });
  it("разбор скидки", () => {
    expect(parseDiscountPct("")).toBe(0);
    expect(parseDiscountPct("7,5")).toBe(7.5);
    expect(parseDiscountPct("15%")).toBe(15);
    expect(parseDiscountPct("100")).toBeNull();
    expect(parseDiscountPct("abc")).toBeNull();
  });
});

describe("оплата в другой валюте", () => {
  it("сум → $ по курсу, с примечанием", () => {
    const r = convertPayment({ amount: 1_250_000, method: "CASH", currency: "UZS", rate: 12_500 }, "USD");
    expect(r?.cents).toBe(10_000);
    expect(r?.comment).toContain("1 250 000 сум");
  });
  it("$ → сум, округление до целых сумов", () => {
    const r = convertPayment({ amount: 100.5, method: "CARD", currency: "USD", rate: 12_345 }, "UZS");
    expect(r?.cents).toBe(124_067_300);
  });
  it("без курса — ошибка; та же валюта — без примечания", () => {
    expect(convertPayment({ amount: 5, method: "CASH", currency: "UZS", rate: null }, "USD")).toBeNull();
    expect(convertPayment({ amount: 5, method: "CASH", currency: "USD" }, "USD")).toEqual({
      cents: 500,
      method: "CASH",
      comment: null,
    });
  });
});

describe("раскладка оплаты по строкам", () => {
  it("первая строка оплачивается первой, остаток — долг последних", () => {
    const out = allocatePayments(
      [1071000, 172800],
      [
        { cents: 600000, method: "CASH", comment: null },
        { cents: 200000, method: "TRANSFER", comment: "x" },
      ],
    );
    expect(out[0]).toEqual([
      { cents: 600000, method: "CASH", comment: null },
      { cents: 200000, method: "TRANSFER", comment: "x" },
    ]);
    expect(out[1]).toEqual([]);
  });
  it("платёж делится между строками", () => {
    const out = allocatePayments([100, 200], [{ cents: 250, method: "CASH", comment: null }]);
    expect(out).toEqual([[{ cents: 100, method: "CASH", comment: null }], [{ cents: 150, method: "CASH", comment: null }]]);
  });
});

describe("обломок вместо последней плиты (№32 этап 2)", () => {
  it("51 м² при 3 м²/пл — ровно 17, обломок не нужен; 50 м² — 16 + 2 м²", () => {
    expect(leftoverNeed(51, 3)).toBeNull();
    expect(leftoverNeed(50, 3)).toEqual({ fullSlabs: 16, missingM2: 2, roundedSlabs: 17 });
    expect(leftoverNeed(null, 3)).toBeNull();
    expect(leftoverNeed(10, null)).toBeNull();
  });
  it("подбирает самый маленький подходящий: та же партия, площадь ≥ недостающей", () => {
    const pieces = [
      { id: "big", batchId: "b1", areaM2: 2.9, thicknessCm: 2, available: true, needsCheck: false },
      { id: "small", batchId: "b1", areaM2: 1.5, thicknessCm: 2, available: true, needsCheck: false },
      { id: "tiny", batchId: "b1", areaM2: 0.4, thicknessCm: 2, available: true, needsCheck: false },
      { id: "res", batchId: "b1", areaM2: 1.45, thicknessCm: 2, available: false, needsCheck: false },
    ];
    expect(pickLeftoverPiece(pieces, { missingM2: 1.4 }, { batchId: "b1", thicknessCm: 2 })?.id).toBe("small");
    expect(
      pickLeftoverPiece(pieces, { missingM2: 1.4 }, { batchId: "b1", thicknessCm: 2 }, new Set(["small"]))?.id,
    ).toBe("big");
  });
  it("другая партия — только при той же толщине", () => {
    const other = [{ id: "o", batchId: "b2", areaM2: 2, thicknessCm: 3, available: true, needsCheck: false }];
    expect(pickLeftoverPiece(other, { missingM2: 1 }, { batchId: "b1", thicknessCm: 2 })).toBeNull();
    expect(pickLeftoverPiece(other, { missingM2: 1 }, { batchId: "b1", thicknessCm: 3 })?.id).toBe("o");
  });
});

describe("строки чека → сервер", () => {
  it("объём + обломок: 16 плит и кусок, сумма делится по площади", () => {
    const piece = { id: "p1", kindRu: "бой", needsCheck: false, detail: "", place: "", areaM2: 2, available: true };
    const l = volume({ qty: { qtySlabs: "17", qtyAreaM2: "50", source: "area" }, leftover: piece });
    expect(lineArea(l)).toBe(50); // 16 × 3 + 2
    const wire = toWire([l], [1_050_000], "USD", () => "");
    expect(wire).toHaveLength(2);
    expect(wire[0]).toMatchObject({ mode: "BATCH_VOLUME", qtySlabs: "16", qtyAreaM2: "", price: "10080.00", ui: 0 });
    expect(wire[1]).toMatchObject({ mode: "PIECE", id: "p1", price: "420.00", ui: 0 });
  });
  it("конкретные плиты — по записи на плиту", () => {
    const l: CartLine = {
      key: "s",
      stone,
      price: "180",
      priceTouched: false,
      sumManual: "",
      kind: "SLABS",
      slabs: [
        { id: "a", label: "№14", status: "AVAILABLE", needsCheck: false, detail: "", place: "", reservedBy: null, areaM2: 4.8 },
        { id: "b", label: "№15", status: "AVAILABLE", needsCheck: false, detail: "", place: "", reservedBy: null, areaM2: 4.8 },
      ],
    };
    const tot = checkTotals([l], "USD", 0, []);
    expect(tot.totalCents).toBe(172_800);
    const wire = toWire([l], tot.netCents, "USD", () => "");
    expect(wire.map((w) => [w.mode, w.id, w.price])).toEqual([
      ["SLAB", "a", "864.00"],
      ["SLAB", "b", "864.00"],
    ]);
  });
  it("итог: оплата в сумах по курсу уменьшает долг в $", () => {
    const pays: PayRow[] = [
      { id: 0, amount: "8 000", method: "CASH", currency: "USD", rate: "", auto: false },
      { id: 1, amount: "1 250 000", method: "TRANSFER", currency: "UZS", rate: "12 500", auto: false },
    ];
    const tot = checkTotals([volume()], "USD", 0, pays);
    expect(tot.totalCents).toBe(1_071_000);
    expect(tot.paidCents).toBe(810_000);
    expect(tot.debtCents).toBe(261_000);
    expect(JSON.parse(paymentsWire(pays, tot.totalCents))).toEqual([
      { amount: 8000, method: "CASH", currency: "USD", rate: null },
      { amount: 1_250_000, method: "TRANSFER", currency: "UZS", rate: 12500 },
    ]);
    const noRate = checkTotals([volume()], "USD", 0, [{ ...pays[1], rate: "" }]);
    expect(noRate.missingRate).toBe(true);
  });
  it("цена из ориентира в валюте продажи", () => {
    expect(hintPrice(stone, "USD")).toBe("210");
    expect(hintPrice(stone, "UZS")).toBe("2 600 000");
    expect(hintPrice({ ...stone, priceUsdM2: null }, "USD")).toBe("");
  });
  it("сервер не доверяет форме: пусто / дубль плиты / мусор", () => {
    expect(parseCartLines("[]")).toEqual({ ok: false, reason: "empty" });
    expect(parseCartLines("{")).toEqual({ ok: false, reason: "invalid" });
    expect(
      parseCartLines(JSON.stringify([{ mode: "SLAB", id: "a" }, { mode: "SLAB", id: "a" }])),
    ).toEqual({ ok: false, reason: "invalid" });
    const ok = parseCartLines(JSON.stringify([{ mode: "BATCH_VOLUME", id: "b", qtySlabs: "3", price: "10" }]));
    expect(ok.ok && ok.lines[0]).toMatchObject({ mode: "BATCH_VOLUME", id: "b", qtySlabs: "3", price: "10" });
  });
});
