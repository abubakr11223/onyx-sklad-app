// Правка №34/№35/№32 (этап 2) — продажа-чек: несколько камней в одной
// продаже. Чистая математика без React и БД (её же зовут форма и сервер):
//   • раскладка суммы по строкам (скидка, плиты одной строки);
//   • оплата в другой валюте → в валюту продажи по курсу;
//   • раскладка оплаты по строкам продажи (каждая строка — свой SaleRecord,
//     свой долг на остаток — как у одиночной продажи);
//   • предложение обломка вместо последней неполной плиты.

import type { PayCurrency, PayMethod } from "@/lib/payment-rows";

/** Сколько строк в одной продаже-чеке (защита сервера от мусора). */
export const MAX_CART_LINES = 30;

/** Шаг округления суммы в копейках: сум — целые, $ — центы. */
export function centsStep(currency: PayCurrency): number {
  return currency === "UZS" ? 100 : 1;
}

/** Округлить копейки до шага валюты. */
export function roundCents(cents: number, currency: PayCurrency): number {
  const step = centsStep(currency);
  return Math.round(cents / step) * step;
}

/**
 * Разложить `total` (целое, копейки) по весам методом наибольшего остатка,
 * кратно `step`. Σ результата = total (если total кратен step). Нулевые /
 * неизвестные веса — поровну.
 */
export function splitCents(total: number, weights: readonly number[], step = 1): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const w = weights.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const sumW = w.reduce((s, x) => s + x, 0);
  const ws = sumW > 0 ? w : w.map(() => 1);
  const sum = sumW > 0 ? sumW : n;
  const units = Math.round(total / step);
  const raw = ws.map((x) => (units * x) / sum);
  const base = raw.map((x) => Math.floor(x));
  let left = units - base.reduce((s, x) => s + x, 0);
  const order = raw
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; left > 0 && k < order.length; k++, left--) base[order[k].i] += 1;
  return base.map((u) => u * step);
}

/**
 * Скидка в процентах на всю продажу: итог = округлённое (Σ × (1 − p/100)),
 * разложенное по строкам пропорционально их сумме. Без скидки — как есть.
 */
export function applyDiscount(
  linesCents: readonly number[],
  pct: number,
  currency: PayCurrency,
): { lines: number[]; totalCents: number; discountCents: number } {
  const gross = linesCents.reduce((s, x) => s + x, 0);
  if (!(pct > 0)) return { lines: [...linesCents], totalCents: gross, discountCents: 0 };
  const p = Math.min(pct, 100);
  const total = roundCents(gross * (1 - p / 100), currency);
  const lines = splitCents(total, linesCents, centsStep(currency));
  return { lines, totalCents: total, discountCents: gross - total };
}

/** Скидка «15» / «7,5» → число процентов (0–99,99) или null (пусто / мусор). */
export function parseDiscountPct(raw: string): number | null {
  const s = raw.trim().replace(",", ".").replace(/%$/, "").trim();
  if (s === "") return 0;
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return n >= 0 && n < 100 ? n : null;
}

/** Строка оплаты в форме: сумма в своей валюте (+ курс, если валюта другая). */
export interface CartPaymentInput {
  /** Сумма в валюте строки (число, не копейки). */
  amount: number;
  method: PayMethod;
  currency: PayCurrency;
  /** Курс: сколько сумов за 1 $ (нужен, если валюта строки ≠ валюте продажи). */
  rate?: number | null;
}

/** Оплата, пересчитанная в валюту продажи. */
export interface ConvertedPayment {
  cents: number;
  method: PayMethod;
  /** «Получено 1 250 000 сум по курсу 12 500» — в примечание платежа. */
  comment: string | null;
}

const grouped = (n: number, frac: number) =>
  new Intl.NumberFormat("ru-RU", { maximumFractionDigits: frac, minimumFractionDigits: 0 })
    .format(n)
    .replace(/\u00A0|\u202F/g, " ");

/**
 * Пересчитать строку оплаты в валюту продажи. Та же валюта — как есть.
 * Другая — нужен курс (сум за 1 $): $→сум ×курс, сум→$ ÷курс, затем
 * округление до шага валюты продажи. Ошибка — null (нет курса / мусор).
 */
export function convertPayment(
  row: CartPaymentInput,
  saleCurrency: PayCurrency,
  comment: (amountText: string, rateText: string) => string = (a, r) => `${a} · ${r}`,
  uzsLabel = "сум",
): ConvertedPayment | null {
  if (!Number.isFinite(row.amount) || row.amount < 0) return null;
  if (row.currency === saleCurrency) {
    return { cents: Math.round(row.amount * 100), method: row.method, comment: null };
  }
  const rate = row.rate ?? null;
  if (rate === null || !Number.isFinite(rate) || rate <= 0) return null;
  const value = saleCurrency === "UZS" ? row.amount * rate : row.amount / rate;
  const cents = roundCents(Math.round(value * 100), saleCurrency);
  const amountText =
    row.currency === "USD" ? `$${grouped(row.amount, 2)}` : `${grouped(row.amount, 0)} ${uzsLabel}`;
  return { cents, method: row.method, comment: comment(amountText, grouped(rate, 2)) };
}

/** Платёж, приписанный строке продажи. */
export interface AllocatedPayment {
  cents: number;
  method: PayMethod;
  comment: string | null;
}

/**
 * Разложить оплату по строкам продажи: платежи заполняют строки по порядку
 * (первая строка оплачивается первой), остаток каждой строки — её долг.
 * Переплату не раскладываем: Σ оплат > Σ строк — ошибка выше по течению.
 */
export function allocatePayments(
  linePricesCents: readonly number[],
  payments: readonly AllocatedPayment[],
): AllocatedPayment[][] {
  const out: AllocatedPayment[][] = linePricesCents.map(() => []);
  const left = [...linePricesCents];
  let li = 0;
  for (const p of payments) {
    let rest = p.cents;
    while (rest > 0 && li < left.length) {
      if (left[li] <= 0) {
        li++;
        continue;
      }
      const take = Math.min(rest, left[li]);
      out[li].push({ cents: take, method: p.method, comment: p.comment });
      left[li] -= take;
      rest -= take;
      if (left[li] <= 0) li++;
    }
  }
  return out;
}

/** Обломок (Piece), который можно предложить вместо последней плиты. */
export interface LeftoverPieceOption {
  id: string;
  batchId: string | null;
  areaM2: number | null;
  thicknessCm: number | null;
  available: boolean;
  needsCheck: boolean;
}

/**
 * Правка №32 (этап 2): человек ввёл м², плит вышло с округлением вверх
 * (51 м² / 3,09 = 16,5 → 17). Сколько целых плит хватает и сколько м² не
 * добирают — их может закрыть обломок. Целое число плит / пусто → null.
 */
export function leftoverNeed(
  areaM2: number | null,
  unitAreaM2: number | null | undefined,
): { fullSlabs: number; missingM2: number; roundedSlabs: number } | null {
  if (areaM2 === null || !(areaM2 > 0)) return null;
  if (typeof unitAreaM2 !== "number" || !(unitAreaM2 > 0)) return null;
  const exact = areaM2 / unitAreaM2;
  const full = Math.floor(exact + 1e-6);
  const missing = Math.round((areaM2 - full * unitAreaM2) * 1000) / 1000;
  if (missing <= 0.0005) return null;
  return { fullSlabs: full, missingM2: missing, roundedSlabs: full + 1 };
}

/**
 * Подобрать обломок: тот же вид камня (список уже по виду), свободный, без
 * «требует проверки», площадь ≥ недостающей. Та же партия — подходит всегда;
 * другая партия — только при той же известной толщине. Из подходящих —
 * самый маленький (продаём обломок, целые плиты не трогаем).
 */
export function pickLeftoverPiece(
  pieces: readonly LeftoverPieceOption[],
  need: { missingM2: number },
  source: { batchId: string | null; thicknessCm: number | null },
  excludeIds: ReadonlySet<string> = new Set(),
): LeftoverPieceOption | null {
  const ok = pieces.filter((p) => {
    if (!p.available || p.needsCheck || excludeIds.has(p.id)) return false;
    if (p.areaM2 === null || p.areaM2 + 1e-6 < need.missingM2) return false;
    if (source.batchId && p.batchId === source.batchId) {
      return (
        p.thicknessCm === null ||
        source.thicknessCm === null ||
        Math.abs(p.thicknessCm - source.thicknessCm) < 0.05
      );
    }
    return (
      p.thicknessCm !== null &&
      source.thicknessCm !== null &&
      Math.abs(p.thicknessCm - source.thicknessCm) < 0.05
    );
  });
  ok.sort(
    (a, b) =>
      (a.areaM2 ?? 0) - (b.areaM2 ?? 0) ||
      Number(b.batchId === source.batchId) - Number(a.batchId === source.batchId) ||
      a.id.localeCompare(b.id),
  );
  return ok[0] ?? null;
}

// ─────────────────────────── строки на сервер ───────────────────────────

export type CartLineMode = "SLAB" | "PIECE" | "BATCH_VOLUME" | "PATTERN_VOLUME" | "WHOLE_BATCH";

/** Одна строка продажи-чека в том виде, как уходит на сервер (одна запись). */
export interface CartLineWire {
  mode: CartLineMode;
  /** SLAB/PIECE — id единицы; BATCH_VOLUME/WHOLE_BATCH — партия; PATTERN_VOLUME — узор. */
  id: string;
  qtySlabs: string;
  qtyAreaM2: string;
  /** Итог строки после скидки, «1500.50» (продажа); для брони — пусто. */
  price: string;
  batchLocationId: string;
  consumeReservationId: string;
}

export type ParsedCartLines =
  | { ok: true; lines: CartLineWire[] }
  | { ok: false; reason: "empty" | "invalid" | "tooMany" };

const MODES: readonly CartLineMode[] = ["SLAB", "PIECE", "BATCH_VOLUME", "PATTERN_VOLUME", "WHOLE_BATCH"];

/** Разбор JSON строк с формы (сервер не доверяет форме: только строки ≤ 64). */
export function parseCartLines(raw: string): ParsedCartLines {
  let arr: unknown;
  try {
    arr = JSON.parse(raw || "[]");
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (!Array.isArray(arr)) return { ok: false, reason: "invalid" };
  if (arr.length === 0) return { ok: false, reason: "empty" };
  if (arr.length > MAX_CART_LINES * 4) return { ok: false, reason: "tooMany" };
  const s = (v: unknown, max = 64) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const lines: CartLineWire[] = [];
  const seenUnits = new Set<string>();
  for (const r of arr) {
    if (!r || typeof r !== "object") return { ok: false, reason: "invalid" };
    const o = r as Record<string, unknown>;
    const mode = s(o.mode) as CartLineMode;
    const id = s(o.id);
    if (!MODES.includes(mode) || !id) return { ok: false, reason: "invalid" };
    // Одна и та же плита / кусок дважды — ошибка формы, не двойная продажа.
    if (mode === "SLAB" || mode === "PIECE" || mode === "WHOLE_BATCH") {
      const k = `${mode}:${id}`;
      if (seenUnits.has(k)) return { ok: false, reason: "invalid" };
      seenUnits.add(k);
    }
    lines.push({
      mode,
      id,
      qtySlabs: s(o.qtySlabs, 16),
      qtyAreaM2: s(o.qtyAreaM2, 16),
      price: s(o.price, 24),
      batchLocationId: s(o.batchLocationId),
      consumeReservationId: s(o.consumeReservationId),
    });
  }
  return { ok: true, lines };
}
