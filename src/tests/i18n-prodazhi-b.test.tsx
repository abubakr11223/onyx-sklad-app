// @vitest-environment jsdom
//
// Узбекский для «Отгрузок», «Шоу-рума», «Должников», «Подборок» и «Сводки»:
// словари src/i18n/{otgruzki,shourum,dolzhniki,podborki,svodka}.ts, подписи
// библиотек с locale = "ru" по умолчанию (русский — как раньше) и знак минуса
// перед валютой («−$1 384», а не «$-1 384»).
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { LocaleProvider } from "@/lib/i18n/client";
import SendSourceSwitch from "@/app/shourum/SendSourceSwitch";
import { collectionErrorText, collectionOkText, COLLECTION_ERROR_RU } from "@/app/podborki/messages";
import {
  MONEY_MINUS,
  formatCurrencySummaryLine,
  formatDebtMoney,
  formatDebtPurchase,
  formatRevenueByMethod,
} from "@/lib/debts-ui";
import { formatShipmentPlan, shipmentStatusLabel, shipmentStatusLabelRu } from "@/lib/shipments";
import { RATING_PERIODS, ratingPeriodLabel } from "@/lib/svodka-ratings";
import { photoKindLabel, photoKindLabelRu, qrStockLabelText } from "@/lib/qr-showroom";
import { otgruzkiMessage } from "@/i18n/otgruzki";
import { shourumMessage } from "@/i18n/shourum";
import { dolzhnikiMessage } from "@/i18n/dolzhniki";
import svodka from "@/i18n/svodka";

afterEach(cleanup);

/** ru-RU группирует разряды неразрывным пробелом — сравниваем по обычному. */
const plain = (s: string) => s.replace(/[  ]/g, " ");

describe("деньги: минус перед валютой", () => {
  it("USD: «−$1 384» на обоих языках", () => {
    expect(plain(formatDebtMoney("-1384", "USD"))).toBe(`${MONEY_MINUS}$1 384`);
    expect(plain(formatDebtMoney("-1384", "USD", "uz"))).toBe(`${MONEY_MINUS}$1 384`);
    expect(formatDebtMoney("-1384", "USD")).not.toContain("$-");
  });

  it("UZS: минус перед числом, валюта по языку", () => {
    expect(plain(formatDebtMoney("-1384", "UZS"))).toBe(`${MONEY_MINUS}1 384 сум`);
    expect(plain(formatDebtMoney("-1384", "UZS", "uz"))).toBe(`${MONEY_MINUS}1 384 so‘m`);
  });

  it("положительные суммы — как раньше", () => {
    expect(plain(formatDebtMoney("1384", "USD"))).toBe("$1 384");
    expect(plain(formatDebtMoney("2500000", "UZS"))).toBe("2 500 000 сум");
  });

  it("сводная строка по валютам на uz", () => {
    const line = formatCurrencySummaryLine(
      [
        { currency: "UZS", amount: "1000", count: 1 },
        { currency: "USD", amount: "-5", count: 1 },
      ],
      "uz",
    );
    expect(plain(line ?? "")).toBe(`1 000 so‘m  ·  ${MONEY_MINUS}$5`);
  });
});

describe("dolzhniki — uz", () => {
  it("покупка и способы оплаты", () => {
    const sale = { targetType: "SLAB", qtySlabs: 2, qtyAreaM2: "3.5" } as unknown as Parameters<
      typeof formatDebtPurchase
    >[0];
    expect(formatDebtPurchase(sale, "uz")).toMatch(/plita/i);
    expect(formatDebtPurchase(sale)).toMatch(/Плита/);
    const rows = formatRevenueByMethod(
      [{ method: "CASH", currency: "UZS", amount: "100", count: 1 }],
      "uz",
    );
    expect(rows[0].methodRu).toBe("Наличные");
    expect(rows[0].label).toBe("Naqd");
  });

  it("тексты ошибок платежей переводятся, незнакомые — как есть", () => {
    expect(dolzhnikiMessage("Сумма платежа — положительное число", "uz")).toBe(
      "To‘lov summasi — musbat son",
    );
    expect(dolzhnikiMessage("Сумма платежа — положительное число", "ru")).toBe(
      "Сумма платежа — положительное число",
    );
    expect(dolzhnikiMessage("что-то новое", "uz")).toBe("что-то новое");
  });
});

describe("otgruzki — uz", () => {
  it("статус и план отгрузки", () => {
    expect(shipmentStatusLabelRu("OPEN")).toBe("К отгрузке");
    expect(shipmentStatusLabel("OPEN", "uz")).toBe("Jo‘natishga");
    expect(shipmentStatusLabel("DONE", "uz")).toBe("Jo‘natildi");
    const plan = { plannedAt: null, plannedHasTime: false, deliveryMode: "PICKUP" as const };
    expect(formatShipmentPlan(plan)).toBe("самовывоз");
    expect(formatShipmentPlan(plan, "uz")).toBe("olib ketish");
  });

  it("ошибки ShipmentError переводятся", () => {
    expect(otgruzkiMessage("Отгрузка не найдена", "uz")).toBe("Jo‘natma topilmadi");
    expect(otgruzkiMessage("Отгрузка не найдена", "ru")).toBe("Отгрузка не найдена");
  });
});

describe("shourum — uz", () => {
  it("переключатель источника на узбекском", () => {
    render(
      <LocaleProvider locale="uz">
        <SendSourceSwitch batchForm={<p>b</p>} slabForm={<p>s</p>} pieceForm={<p>p</p>} />
      </LocaleProvider>,
    );
    expect(screen.getByText("Partiyadan")).toBeTruthy();
    expect(screen.getByText("Tayyor plita")).toBeTruthy();
    expect(screen.queryByText("Из партии")).toBeNull();
  });

  it("без провайдера — русский", () => {
    render(<SendSourceSwitch batchForm={<p>b</p>} slabForm={<p>s</p>} pieceForm={<p>p</p>} />);
    expect(screen.getByText("Из партии")).toBeTruthy();
  });

  it("ошибки шоу-рума переводятся", () => {
    expect(shourumMessage("Камень уже в шоу-руме", "uz")).toBe("Tosh allaqachon shourumda");
  });

  it("QR-витрина: вид фото и наличие", () => {
    expect(photoKindLabel("SAMPLE")).toBe(photoKindLabelRu("SAMPLE"));
    expect(photoKindLabel("SAMPLE", "uz")).toBe("Namuna");
    expect(qrStockLabelText("в наличии")).toBe("в наличии");
    expect(qrStockLabelText("под заказ", "uz")).toBe("buyurtma asosida");
  });
});

describe("podborki — uz", () => {
  it("коды ?err= / ?ok= на узбекском, ru-карта прежняя", () => {
    expect(collectionErrorText("stone", "uz")).toBe("Bu kodli tosh topilmadi.");
    expect(collectionErrorText("stone", "ru")).toBe(COLLECTION_ERROR_RU.stone);
    expect(collectionErrorText("nope", "uz")).toBeNull();
    expect(collectionOkText("nope", "uz")).toBeNull();
  });
});

describe("svodka — uz", () => {
  it("подписи периодов: ru как в RATING_PERIODS, uz — по словарю", () => {
    for (const p of RATING_PERIODS) expect(ratingPeriodLabel(p.key)).toBe(p.label);
    expect(ratingPeriodLabel("month", "uz")).toBe("Shu oy");
    expect(ratingPeriodLabel("all", "uz")).toBe("Butun davr");
  });

  it("заголовки и счётчики", () => {
    expect(svodka.uz.ownerTitle).toBe("Egasi hisoboti");
    expect(svodka.ru.salesCount(2)).toBe("2 продажи");
    expect(svodka.uz.salesCount(2)).toBe("2 sotuv");
    expect(svodka.uz.period("01.11.2026 — 30.11.2026")).toBe("Davr: 01.11.2026 — 30.11.2026.");
  });
});
