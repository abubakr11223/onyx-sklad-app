// QA продаж: единый вид денег, естественный порядок плит, имя плиты в списках,
// раскладка оплаты на экране «Продажа оформлена», даты долга, роль в шапке,
// подпись «Отгрузка создана» в Истории. Чистые функции — без БД.

import { describe, expect, it } from "vitest";
import {
  formatMoney,
  formatMoneyCents,
  formatMoneyNumber,
  formatMoneyShort,
  moneyInputValue,
} from "@/lib/money";
import { compareNatural, sortByLabelNatural } from "@/lib/natural-sort";
import { orderSlabsForPicking } from "@/lib/stone-picker";
import { slabName, stoneSlabName } from "@/lib/slab-name";
import { encodeSalePaidSplit, parseSalePaidSplit } from "@/app/prodazha/sale-paid-split";
import { isBeforeSaleDay } from "@/lib/payments";
import { validateSalePayment } from "@/lib/validators/sale-payment";
import { firstMissingSaleStep, type SaleStepInput } from "@/app/prodazha/sale-step-missing";
import { customRoleName } from "@/lib/permissions";
import { historyActionLabel, historyActionVariant } from "@/lib/history-labels";
import { formatDebtPurchase } from "@/lib/debts-ui";
import type { DebtListItem } from "@/lib/debts";

/** NBSP / узкий NBSP из Intl → обычный пробел. */
const sp = (s: string) => s.replace(/[  ]/g, " ");

describe("formatMoney — один вид денег", () => {
  it("USD: «$» впереди; целое без центов, иначе ровно 2 знака", () => {
    expect(sp(formatMoney(1234.5, "USD"))).toBe("$1 234,50");
    expect(sp(formatMoney(1234, "USD"))).toBe("$1 234");
    expect(sp(formatMoney("35.5", "USD"))).toBe("$35,50");
    expect(sp(formatMoney(0.05, "USD"))).toBe("$0,05");
    expect(sp(formatMoney(999.999, "USD"))).toBe("$1 000");
  });
  it("UZS: без копеек, «сум» / «so‘m» после суммы", () => {
    expect(sp(formatMoney(1234567.89, "UZS"))).toBe("1 234 568 сум");
    expect(sp(formatMoney("1500000", "UZS", "uz"))).toBe("1 500 000 so‘m");
  });
  it("минус — перед всей суммой и перед «$»; «−0» не бывает", () => {
    expect(sp(formatMoney(-1384, "USD"))).toBe("−$1 384");
    expect(sp(formatMoney(-500, "UZS"))).toBe("−500 сум");
    expect(formatMoney(-0.001, "USD")).toBe("$0");
  });
  it("центы и число без валюты", () => {
    expect(sp(formatMoneyCents(123450, "USD"))).toBe("$1 234,50");
    expect(sp(formatMoneyNumber(1234.5, "USD"))).toBe("1 234,50");
    expect(sp(formatMoneyNumber(1234.5, "UZS"))).toBe("1 235");
  });
  it("не число → исходная строка, ничего не выдумываем", () => {
    expect(formatMoney("abc", "USD")).toBe("abc");
  });
  it("короткая запись для кнопки: длинная сумма сокращается, короткая — как есть", () => {
    expect(sp(formatMoneyShort(1234.5, "USD"))).toBe("$1 234,50");
    const long = sp(formatMoneyShort(1_234_567_890, "UZS"));
    expect(long.length).toBeLessThanOrEqual(14);
    expect(long).toMatch(/сум$/);
    expect(long).not.toBe("1 234 567 890 сум");
  });
  it("значение поля ввода: десятичная запятая, без группировки", () => {
    expect(moneyInputValue(734.56)).toBe("734,56");
    expect(moneyInputValue("1500.00")).toBe("1500");
    expect(moneyInputValue("0.5")).toBe("0,50");
    expect(moneyInputValue(null)).toBe("");
    expect(moneyInputValue("x")).toBe("");
  });
});

describe("естественный порядок плит", () => {
  it("«Плита №2» раньше «Плита №10»", () => {
    expect(compareNatural("Плита №2", "Плита №10")).toBeLessThan(0);
    const rows = ["Плита №10", "Плита №1", "Плита №11", "Плита №2"].map((label) => ({ label }));
    expect(sortByLabelNatural(rows).map((r) => r.label)).toEqual([
      "Плита №1",
      "Плита №2",
      "Плита №10",
      "Плита №11",
    ]);
    // Исходный массив не меняется.
    expect(rows[0].label).toBe("Плита №10");
  });
  it("в выборе плит: «на проверке» в конце, дальше по номеру, затем по id", () => {
    const rows = [
      { id: "c", label: "Плита №10", needsCheck: false },
      { id: "a", label: "Плита №1", needsCheck: true },
      { id: "b", label: "Плита №2", needsCheck: false },
      { id: "e", label: "Плита №3", needsCheck: false },
      { id: "d", label: "Плита №3", needsCheck: false },
    ];
    expect(orderSlabsForPicking(rows).map((r) => r.id)).toEqual(["b", "d", "e", "c", "a"]);
  });
});

describe("имя плиты в списках", () => {
  it("номер · размер · код; без размера / кода — только то, что есть", () => {
    expect(slabName({ label: "Плита №3", code: "ONX-QWAUQ", lengthMm: 276, widthMm: 148 })).toBe(
      "Плита №3 · 276×148 см · ONX-QWAUQ",
    );
    expect(slabName({ label: "Плита №3", code: null })).toBe("Плита №3");
    expect(slabName({ label: "Plita №3", code: " ONX-1 ", lengthMm: 200, widthMm: null })).toBe(
      "Plita №3 · ONX-1",
    );
    expect(stoneSlabName("Оникс", { label: "Плита №1", code: "ONX-A" })).toBe(
      "Оникс — Плита №1 · ONX-A",
    );
  });
  it("долг: «Покупка» называет камень и единицу, а не просто «Плита»", () => {
    const sale = (over: Partial<DebtListItem["sale"]>): DebtListItem["sale"] => ({
      customerName: "A",
      customerContact: null,
      soldAt: new Date("2026-01-01T00:00:00Z"),
      price: "100",
      targetType: "SLAB",
      qtySlabs: null,
      qtyAreaM2: null,
      managerId: "m",
      managerName: "M",
      ...over,
    });
    expect(
      formatDebtPurchase(
        sale({
          stoneName: "Травертин Classic",
          slab: { label: "Плита №21", code: "ONX-LSGZ3", lengthMm: 240, widthMm: 136 },
        }),
      ),
    ).toBe("Травертин Classic — Плита №21 · 240×136 см · ONX-LSGZ3");
    const pattern = formatDebtPurchase(
      sale({
        targetType: "PATTERN_VOLUME",
        stoneName: "Оникс",
        patternName: "Узор А",
        qtySlabs: 2,
      }),
    );
    expect(pattern.startsWith("Оникс — Узор А · ")).toBe(true);
    // Legacy без связей — как раньше, строка не пустая.
    expect(formatDebtPurchase(sale({}))).not.toBe("");
  });
});

describe("раскладка оплаты в адресе экрана «Продажа оформлена»", () => {
  it("кодирует по способам и читает обратно", () => {
    const raw = encodeSalePaidSplit([
      { method: "TRANSFER", amount: 500 },
      { method: "CASH", amount: 200.5 },
      { method: "CASH", amount: 0.25 },
      { method: "CREDIT", amount: 10 },
      { method: "CARD", amount: 0 },
    ]);
    expect(raw).toBe("CASH:200.75;TRANSFER:500");
    expect(parseSalePaidSplit(raw)).toEqual([
      { method: "CASH", amount: 200.75 },
      { method: "TRANSFER", amount: 500 },
    ]);
  });
  it("мусор в адресе пропускается", () => {
    expect(parseSalePaidSplit("HACK:5;CASH:abc;CARD:-1;CASH:7;CASH:9")).toEqual([
      { method: "CASH", amount: 7 },
    ]);
    expect(parseSalePaidSplit(null)).toEqual([]);
  });
});

describe("даты долга", () => {
  it("платёж раньше дня продажи (Ташкент) — нельзя; в тот же день — можно", () => {
    // Продажа 10.12 в 01:00 Ташкента = 09.12 20:00 UTC.
    const soldAt = new Date("2026-12-09T20:00:00Z");
    expect(isBeforeSaleDay(new Date("2026-12-09T18:00:00Z"), soldAt)).toBe(true);
    expect(isBeforeSaleDay(new Date("2026-12-09T19:30:00Z"), soldAt)).toBe(false);
    expect(isBeforeSaleDay(new Date("2026-12-11T00:00:00Z"), soldAt)).toBe(false);
  });
  it("срок долга в прошлом — отказ с понятным текстом (ru / uz); сегодня — можно", () => {
    const input = {
      paymentMethod: "CREDIT",
      currency: "USD",
      price: "100",
      customerContact: "901234567",
      debtDueDate: "2026-12-10",
      debtComment: "",
    };
    const past = validateSalePayment(input, "ru", "2026-12-11");
    expect(past.ok).toBe(false);
    if (!past.ok) {
      expect(past.errors.debtDueDate).toBe("Срок долга уже прошёл — укажите сегодня или позже");
    }
    const uz = validateSalePayment(input, "uz", "2026-12-11");
    if (!uz.ok) expect(uz.errors.debtDueDate).toMatch(/^Qarz muddati/);
    expect(validateSalePayment({ ...input, debtDueDate: "2026-12-11" }, "ru", "2026-12-11").ok).toBe(
      true,
    );
  });
});

describe("шаг формы продажи — ошибки там, где их вводят", () => {
  const full: SaleStepInput = {
    asSample: false,
    isVolume: false,
    qtySlabs: "",
    qtyAreaM2: "",
    hasClient: true,
    clientPhone: "+998901112233",
    siteModeExisting: false,
    siteId: "",
    price: "1500",
    priceNum: 1500,
    overpaid: false,
    isCredit: false,
    sampleDueDate: "",
    today: "2026-12-11",
  };
  it("образец: прошедший срок возврата и залог «-5abc»", () => {
    const s = { ...full, asSample: true, sampleDueDate: "2026-12-11" };
    expect(firstMissingSaleStep(s)).toBeNull();
    expect(firstMissingSaleStep({ ...s, sampleDueDate: "2026-12-10" })).toEqual({
      key: "returnDueDate",
      fieldId: "f-sample-due",
      message: "Срок возврата образца уже прошёл — укажите сегодня или позже",
    });
    expect(firstMissingSaleStep({ ...s, sampleDeposit: "-5abc" })).toEqual({
      key: "depositAmount",
      fieldId: "f-deposit",
      message: "Залог — положительное число (или пусто)",
    });
    expect(firstMissingSaleStep({ ...s, sampleDeposit: "0" })?.key).toBe("depositAmount");
    expect(firstMissingSaleStep({ ...s, sampleDeposit: "1 500,50" })).toBeNull();
    expect(firstMissingSaleStep({ ...s, sampleDeposit: "-5abc" }, "uz")?.message).toBe(
      "Garov — musbat son (yoki bo‘sh)",
    );
  });
  it("в долг: прошедший срок долга", () => {
    const c = { ...full, isCredit: true };
    expect(firstMissingSaleStep({ ...c, debtDueDate: "" })).toBeNull();
    expect(firstMissingSaleStep({ ...c, debtDueDate: "2026-12-11" })).toBeNull();
    expect(firstMissingSaleStep({ ...c, debtDueDate: "2020-01-01" })?.key).toBe("debtDueDate");
    // Без долга срок не проверяется (поле не показано).
    expect(firstMissingSaleStep({ ...full, debtDueDate: "2020-01-01" })).toBeNull();
  });
});

describe("название настраиваемой роли в шапке", () => {
  const def = { name: " Старший менеджер ", baseRole: "MANAGER", overrides: {}, isArchived: false };
  it("показывается, когда роль действует", () => {
    expect(customRoleName("MANAGER", def)).toBe("Старший менеджер");
  });
  it("архив, владелец, чужая база, без роли → обычное название", () => {
    expect(customRoleName("MANAGER", { ...def, isArchived: true })).toBeNull();
    expect(customRoleName("OWNER", def)).toBeNull();
    expect(customRoleName("WAREHOUSE", def)).toBeNull();
    expect(customRoleName("MANAGER", null)).toBeNull();
    expect(customRoleName("MANAGER", { ...def, name: "  " })).toBeNull();
  });
});

describe("История: запись о создании отгрузки при продаже", () => {
  const created = { action: "SHIPMENT_CONFIRM", payload: { event: "telegram_task_dispatch" } };
  const confirmed = { action: "SHIPMENT_CONFIRM", payload: { qtySlabs: 1 } };
  it("«Отгрузка создана», а не «подтверждена»", () => {
    expect(historyActionLabel(created as never)).toBe("Отгрузка создана");
    expect(historyActionLabel(created as never, "uz")).toBe("Jo‘natish yaratildi");
    expect(historyActionVariant(created as never)).toBe("neutral");
  });
  it("настоящее подтверждение — прежняя подпись", () => {
    expect(historyActionLabel(confirmed as never)).not.toBe("Отгрузка создана");
    expect(historyActionLabel({ action: "SHIPMENT_CONFIRM", payload: null } as never)).toBe(
      historyActionLabel(confirmed as never),
    );
  });
});

describe("остаток партии без шума double", () => {
  it("партия продана целиком → остаток м² ровно 0, а не −9.8e-15 («ушёл в минус»)", async () => {
    const { computeFreeRemainder } = await import("@/lib/inventory");
    const { freeRemainderFromAggregate, EMPTY_AGGREGATE } = await import("@/lib/batch-remainders");
    const batch = {
      slabsTotal: 39,
      areaTotalM2: 214.5,
      slabsAdjusted: 0,
      areaAdjustedM2: 0,
      slabsSoldDirect: 15,
      areaSoldDirectM2: 137.514,
    };
    // Сырой double: 214.5 − 137.514 − 70.491 − 6.495 < 0.
    expect(214.5 - 137.514 - 70.491 - 6.495).toBeLessThan(0);
    const a = computeFreeRemainder(batch, [{ areaM2: 70.491 }], [{ areaM2: 6.495 }]);
    expect(a.areaFreeM2).toBe(0);
    const b = freeRemainderFromAggregate(batch, {
      ...EMPTY_AGGREGATE,
      slabCount: 20,
      slabAreaSum: 70.491,
      pieceCount: 4,
      pieceAreaSum: 6.495,
    });
    expect(b.areaFreeM2).toBe(0);
    expect(b.slabsFree).toBe(0);
    // Настоящий минус остаётся минусом.
    expect(computeFreeRemainder(batch, [{ areaM2: 80 }], []).areaFreeM2).toBeCloseTo(-3.014, 6);
  });
});
