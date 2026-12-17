// Правка №34 — строки продажи-чека в форме: площадь, сумма, что уходит на
// сервер, чего не хватает. Чистые функции (без React): их проверяют тесты.

import type { LinkedQty } from "@/lib/slab-qty";
import { parseAreaM2, parseSlabCount, submittedQty } from "@/lib/slab-qty";
import type { PayCurrency, PayMethod } from "@/lib/payment-rows";
import {
  applyDiscount,
  convertPayment,
  leftoverNeed,
  roundCents,
  splitCents,
  centsStep,
  type CartLineWire,
} from "@/lib/sale-cart";
import { normalizeMoneyForSubmit } from "./money-input";
import type {
  MyVolumeReservation,
  PieceOption,
  SlabOption,
  SourceLocationOption,
  StoneTypeGroup,
} from "./SaleForm";

interface LineBase {
  key: string;
  stone: StoneTypeGroup;
  /** Цена за м² (как набрано, с пробелами). */
  price: string;
  /** Цену правили руками — смена валюты её не трогает. */
  priceTouched: boolean;
  /** Сумма строки руками (площадь неизвестна); "" — считается по площади. */
  sumManual: string;
}

export interface SlabsLine extends LineBase {
  kind: "SLABS";
  slabs: SlabOption[];
}

export interface PieceLine extends LineBase {
  kind: "PIECE";
  piece: PieceOption;
}

export interface VolumeLine extends LineBase {
  kind: "VOLUME";
  mode: "BATCH_VOLUME" | "PATTERN_VOLUME";
  targetId: string;
  batchId: string;
  title: string;
  subtitle: string;
  unitAreaM2: number | null;
  thicknessCm: number | null;
  qty: LinkedQty;
  locations: SourceLocationOption[];
  locationId: string;
  myReservations: MyVolumeReservation[];
  consumeId: string;
  consumeTouched: boolean;
  /** Правка №32 (этап 2) — обломок вместо последней неполной плиты. */
  leftover: PieceOption | null;
  /** «Нет» на предложение обломка для этих м² (другие м² — спросим снова). */
  leftoverDeclinedFor: string;
}

export interface WholeLine extends LineBase {
  kind: "WHOLE";
  batchId: string;
  title: string;
  subtitle: string;
  freeAreaM2: number | null;
  myReservations: MyVolumeReservation[];
  consumeId: string;
  consumeTouched: boolean;
}

export type CartLine = SlabsLine | PieceLine | VolumeLine | WholeLine;

/** Цена из ориентира владельца в валюте продажи («» — ориентира нет). */
export function hintPrice(stone: StoneTypeGroup, currency: PayCurrency): string {
  const v = currency === "USD" ? stone.priceUsdM2 : stone.priceUzsM2;
  if (v === null || v === undefined || !(v > 0)) return "";
  const s = currency === "USD" ? String(Math.round(v * 100) / 100) : String(Math.round(v));
  return s.replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

/** Деньги из поля («1 500,50») → число или 0. */
export function moneyNum(display: string): number {
  return Number(normalizeMoneyForSubmit(display)) || 0;
}

/** Сколько плит в строке (для подписи); null — не указано. */
export function lineSlabs(line: CartLine): number | null {
  if (line.kind === "SLABS") return line.slabs.length;
  if (line.kind === "VOLUME") {
    const n = parseSlabCount(line.qty.qtySlabs);
    if (n === null) return null;
    const need = line.leftover ? leftoverNeed(parseAreaM2(line.qty.qtyAreaM2), line.unitAreaM2) : null;
    return need ? need.fullSlabs : n;
  }
  return null;
}

/** Площадь строки, м² (для суммы); null — неизвестна. */
export function lineArea(line: CartLine): number | null {
  switch (line.kind) {
    case "SLABS": {
      if (line.slabs.some((s) => s.areaM2 === null || s.areaM2 === undefined)) return null;
      return Math.round(line.slabs.reduce((s, x) => s + (x.areaM2 ?? 0), 0) * 1000) / 1000;
    }
    case "PIECE":
      return line.piece.areaM2 ?? null;
    case "WHOLE":
      return line.freeAreaM2;
    case "VOLUME": {
      const typed = parseAreaM2(line.qty.qtyAreaM2);
      let area = typed;
      if (area === null && line.unitAreaM2) {
        const n = parseSlabCount(line.qty.qtySlabs);
        area = n === null ? null : Math.round(n * line.unitAreaM2 * 100) / 100;
      }
      if (line.leftover && area !== null) {
        const need = leftoverNeed(area, line.unitAreaM2);
        if (need && line.unitAreaM2 && line.leftover.areaM2) {
          return Math.round((need.fullSlabs * line.unitAreaM2 + line.leftover.areaM2) * 1000) / 1000;
        }
      }
      return area;
    }
  }
}

/** Сумма строки до скидки, копейки (0 — не посчитать). */
export function lineGrossCents(line: CartLine, currency: PayCurrency): number {
  if (line.sumManual.trim()) return roundCents(Math.round(moneyNum(line.sumManual) * 100), currency);
  const area = lineArea(line);
  const price = moneyNum(line.price);
  if (area === null || !(price > 0)) return 0;
  return roundCents(Math.round(area * price * 100), currency);
}

/** Количество в строке задано (объём: плиты или м²). */
export function lineQtyOk(line: CartLine): boolean {
  if (line.kind !== "VOLUME") return true;
  return parseSlabCount(line.qty.qtySlabs) !== null || parseAreaM2(line.qty.qtyAreaM2) !== null;
}

/** Своя бронь, которую закрывает строка (галочка или бронь этого клиента). */
export function lineConsumeId(line: CartLine, autoId: (l: VolumeLine | WholeLine) => string): string {
  if (line.kind !== "VOLUME" && line.kind !== "WHOLE") return "";
  return line.consumeTouched ? line.consumeId : autoId(line);
}

/**
 * Строки на сервер. Одна строка чека может дать несколько записей: плиты по
 * одной (своя цена — доля по площади), объём + обломок. `prices` — итог строк
 * после скидки (копейки) или null для брони.
 */
export function toWire(
  lines: readonly CartLine[],
  prices: readonly number[] | null,
  currency: PayCurrency,
  autoConsume: (l: VolumeLine | WholeLine) => string,
): (CartLineWire & { ui: number })[] {
  const out: (CartLineWire & { ui: number })[] = [];
  const step = centsStep(currency);
  const money = (c: number | undefined) => (c === undefined ? "" : (c / 100).toFixed(2));
  lines.forEach((line, ui) => {
    const base = { qtySlabs: "", qtyAreaM2: "", batchLocationId: "", consumeReservationId: "", ui };
    const total = prices ? prices[ui] : null;
    if (line.kind === "SLABS") {
      const parts = total === null ? null : splitCents(total, line.slabs.map((s) => s.areaM2 ?? 0), step);
      line.slabs.forEach((s, i) => out.push({ ...base, mode: "SLAB", id: s.id, price: money(parts?.[i]) }));
      return;
    }
    if (line.kind === "PIECE") {
      out.push({ ...base, mode: "PIECE", id: line.piece.id, price: money(total ?? undefined) });
      return;
    }
    const consume = lineConsumeId(line, autoConsume);
    if (line.kind === "WHOLE") {
      out.push({ ...base, mode: "WHOLE_BATCH", id: line.batchId, consumeReservationId: consume, price: money(total ?? undefined) });
      return;
    }
    const need =
      line.leftover && line.unitAreaM2 ? leftoverNeed(parseAreaM2(line.qty.qtyAreaM2), line.unitAreaM2) : null;
    const vol = { ...base, mode: line.mode, id: line.targetId, batchLocationId: line.locationId, consumeReservationId: consume };
    if (need && line.leftover && line.unitAreaM2) {
      const volArea = need.fullSlabs * line.unitAreaM2;
      const parts = total === null ? null : splitCents(total, [volArea, line.leftover.areaM2 ?? 0], step);
      if (need.fullSlabs > 0) out.push({ ...vol, qtySlabs: String(need.fullSlabs), qtyAreaM2: "", price: money(parts?.[0]) });
      // Без объёма (меньше одной плиты) — вся сумма на обломок.
      const piecePrice = parts ? (need.fullSlabs > 0 ? parts[1] : total ?? undefined) : undefined;
      out.push({ ...base, mode: "PIECE", id: line.leftover.id, price: money(piecePrice ?? undefined) });
      return;
    }
    const q = submittedQty(line.qty);
    out.push({ ...vol, qtySlabs: q.qtySlabs.trim(), qtyAreaM2: q.qtyAreaM2.trim(), price: money(total ?? undefined) });
  });
  return out;
}

/** Строка оплаты в форме. */
export interface PayRow {
  id: number;
  amount: string;
  method: PayMethod;
  currency: PayCurrency;
  rate: string;
  /** Первая строка: сумма = «к оплате», пока её не правили. */
  auto: boolean;
}

export interface CheckTotals {
  grossCents: number[];
  netCents: number[];
  totalCents: number;
  discountCents: number;
  paidCents: number;
  debtCents: number;
  /** У строки оплаты в другой валюте нет курса. */
  missingRate: boolean;
}

/** Итоги чека: строки, скидка, оплачено, долг. */
export function checkTotals(
  lines: readonly CartLine[],
  currency: PayCurrency,
  discountPct: number,
  pays: readonly PayRow[],
): CheckTotals {
  const grossCents = lines.map((l) => lineGrossCents(l, currency));
  const d = applyDiscount(grossCents, discountPct, currency);
  let paid = 0;
  let missingRate = false;
  for (const p of pays) {
    const amount = p.auto ? d.totalCents / 100 : moneyNum(p.amount);
    if (!(amount > 0)) continue;
    const conv = convertPayment(
      { amount, method: p.method, currency: p.currency, rate: moneyNum(p.rate) || null },
      currency,
    );
    if (!conv) {
      missingRate = true;
      continue;
    }
    paid += conv.cents;
  }
  return {
    grossCents,
    netCents: d.lines,
    totalCents: d.totalCents,
    discountCents: d.discountCents,
    paidCents: paid,
    debtCents: d.totalCents - paid,
    missingRate,
  };
}

/** Оплаты на сервер: [{amount, method, currency, rate}] (auto — «к оплате»). */
export function paymentsWire(pays: readonly PayRow[], totalCents: number): string {
  return JSON.stringify(
    pays
      .map((p) => ({
        amount: p.auto ? totalCents / 100 : moneyNum(p.amount),
        method: p.method,
        currency: p.currency,
        rate: moneyNum(p.rate) || null,
      }))
      .filter((p) => p.amount > 0),
  );
}
