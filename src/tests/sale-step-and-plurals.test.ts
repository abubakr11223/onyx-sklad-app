// U1-C — тексты и «первое пустое поле».
//  • «1 плит» → «1 плита» (countRu) в словарях продаж/долгов/заявок;
//  • баннер успеха продажи: «5,2 м²», а не «5.2 м²»;
//  • «Далее — подтверждение»: какое поле подсветить первым.
import { describe, expect, it } from "vitest";
import salesLabels from "@/i18n/sales-labels";
import dolzhniki from "@/i18n/dolzhniki";
import leads from "@/i18n/leads";
import stockLabels from "@/i18n/stock-labels";
import { formatVolumeQtyDisplay } from "@/lib/validators/volume-qty";
import { formatSaleArea } from "@/app/prodazha/format-sale-price";
import {
  firstMissingSaleStep,
  type SaleStepInput,
} from "@/app/prodazha/sale-step-missing";
import { firstMissingReserveField } from "@/app/bron/reserve-form-values";

describe("плиты — правильное число", () => {
  const ru = salesLabels.ru;
  it("sample.slabs: 1 плита · 3 плиты · 5 плит · 11 плит · 21 плита", () => {
    expect(ru.sample.slabs(1)).toBe("1 плита");
    expect(ru.sample.slabs(3)).toBe("3 плиты");
    expect(ru.sample.slabs(5)).toBe("5 плит");
    expect(ru.sample.slabs(11)).toBe("11 плит");
    expect(ru.sample.slabs(21)).toBe("21 плита");
  });
  it("slabsTyped (как ввёл менеджер) и строка подтверждения объёма", () => {
    expect(ru.slabsTyped("1")).toBe("1 плита");
    expect(ru.slabsTyped("4")).toBe("4 плиты");
    expect(ru.slabsTyped("12")).toBe("12 плит");
    expect(formatVolumeQtyDisplay("1", "5,2")).toBe("1 плита · 5,2 м²");
  });
  it("сообщения об остатке и возврате", () => {
    expect(ru.sale.patternShortSlabs(1)).toBe("В узоре столько нет: осталось 1 плита");
    expect(ru.sale.batchShortSlabs(2, 0, "")).toBe("В партии столько нет: свободно 2 плиты");
    expect(ru.sample.shortSlabs(1, 0)).toBe("В партии столько нет для образца: свободно 1 плита");
    expect(ru.ret.slabsMax(1, 3, 2)).toBe(
      "Вернуть можно не больше 1 плиты (продано 3, уже возвращено 2)",
    );
    expect(stockLabels.ru.patternShortSlabs(1)).toBe("В узоре столько нет: свободно 1 плита");
  });
  it("долги и заявки", () => {
    expect(dolzhniki.ru.purchase.slabs(1)).toBe("1 плита");
    expect(dolzhniki.ru.purchase.slabs(2)).toBe("2 плиты");
    expect(leads.ru.volSlabs(1)).toBe("1 плита");
    expect(leads.ru.volSlabs(25)).toBe("25 плит");
  });
  it("узбекский не склоняется", () => {
    expect(salesLabels.uz.sample.slabs(1)).toBe("1 plita");
    expect(salesLabels.uz.slabsTyped("5")).toBe("5 plita");
  });
});

describe("formatSaleArea — запятая, как везде", () => {
  it("5.2 → «5,2 м²», 12.345 → «12,345 м²», 3 → «3 м²»", () => {
    expect(formatSaleArea(5.2)).toBe("5,2 м²");
    expect(formatSaleArea(12.345)).toBe("12,345 м²");
    expect(formatSaleArea(3)).toBe("3 м²");
    expect(formatSaleArea(5.2, "uz")).toBe("5,2 m²");
  });
});

describe("firstMissingSaleStep — первое пустое поле шага «Клиент и оплата»", () => {
  const full: SaleStepInput = {
    asSample: false,
    isVolume: true,
    qtySlabs: "2",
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
  };
  it("всё заполнено → можно дальше", () => {
    expect(firstMissingSaleStep(full)).toBeNull();
  });
  it("порядок экрана: количество → клиент → объект → цена → оплата → телефон", () => {
    const empty: SaleStepInput = {
      ...full,
      qtySlabs: "",
      hasClient: false,
      clientPhone: "",
      siteModeExisting: true,
      price: "",
      priceNum: 0,
    };
    expect(firstMissingSaleStep(empty)?.fieldId).toBe("f-qtySlabs");
    expect(firstMissingSaleStep({ ...empty, qtySlabs: "1" })?.fieldId).toBe("f-client-search");
    expect(
      firstMissingSaleStep({ ...empty, qtySlabs: "1", hasClient: true, clientPhone: "1" })
        ?.fieldId,
    ).toBe("f-site");
    const noPrice = { ...full, price: "", priceNum: 0 };
    expect(firstMissingSaleStep(noPrice)).toEqual({
      key: "price",
      fieldId: "f-price",
      message: "Укажите цену продажи",
    });
    expect(firstMissingSaleStep({ ...full, price: "0", priceNum: 0 })?.message).toBe(
      "Цена должна быть больше нуля",
    );
    expect(firstMissingSaleStep({ ...full, overpaid: true })?.fieldId).toBe("f-pay-amount-0");
    expect(
      firstMissingSaleStep({ ...full, isCredit: true, clientPhone: "" })?.key,
    ).toBe("clientPhone");
  });
  it("образец: количество → клиент → срок возврата (цена не нужна)", () => {
    const s = { ...full, asSample: true, price: "", priceNum: 0 };
    expect(firstMissingSaleStep({ ...s, qtySlabs: "" })?.message).toBe(
      "Укажите объём образца (плиты или м²)",
    );
    expect(firstMissingSaleStep({ ...s, hasClient: false })?.message).toBe("Выберите клиента");
    expect(firstMissingSaleStep(s)?.fieldId).toBe("f-sample-due");
    expect(firstMissingSaleStep({ ...s, sampleDueDate: "2026-12-20", today: "2026-12-01" })).toBeNull();
  });
  it("uz — сообщения из словаря", () => {
    expect(firstMissingSaleStep({ ...full, price: "", priceNum: 0 }, "uz")?.message).toBe(
      "Sotuv narxini kiriting",
    );
  });
});

describe("firstMissingReserveField — бронь, тот же порядок экрана", () => {
  const msg = { stone: "S", target: "T", qtySlabs: "Q", customerName: "C" };
  const base = { stoneId: "st", target: "BATCH:b", isBatch: true, qtySlabs: "3", hasClient: true };
  it("вид → что бронируем → сколько плит → клиент", () => {
    expect(firstMissingReserveField({ ...base, stoneId: "", target: "" }, msg)?.fieldId).toBe(
      "bron-stone",
    );
    expect(firstMissingReserveField({ ...base, target: "" }, msg)?.fieldId).toBe("bron-target");
    expect(firstMissingReserveField({ ...base, qtySlabs: " " }, msg)?.fieldId).toBe(
      "bron-qty-slabs",
    );
    expect(firstMissingReserveField({ ...base, hasClient: false }, msg)?.fieldId).toBe(
      "bron-client-search",
    );
    expect(firstMissingReserveField(base, msg)).toBeNull();
    // Плите количество не нужно.
    expect(
      firstMissingReserveField({ ...base, target: "SLAB:s", isBatch: false, qtySlabs: "" }, msg),
    ).toBeNull();
  });
});
