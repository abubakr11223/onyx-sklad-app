// Экран «Продажа оформлена»: реальная раскладка оплаты в адресе
// (?paid=CASH:500;TRANSFER:234.56) — только показ, данные продажи уже в БД.
// Чистый модуль: кодирует submitSale, читает страница.

import { PAY_METHODS, type PayMethod } from "@/lib/payment-rows";

export interface PaidSplitRow {
  method: PayMethod;
  /** Сумма в валюте продажи (не центы). */
  amount: number;
}

const isMethod = (m: string): m is PayMethod => (PAY_METHODS as readonly string[]).includes(m);

/** Строки оплаты → «CASH:500;TRANSFER:234.56» (способы складываются, порядок PAY_METHODS). */
export function encodeSalePaidSplit(
  rows: ReadonlyArray<{ method: string; amount: number }>,
): string {
  const cents = new Map<PayMethod, number>();
  for (const r of rows) {
    if (!isMethod(r.method) || !Number.isFinite(r.amount) || r.amount <= 0) continue;
    cents.set(r.method, (cents.get(r.method) ?? 0) + Math.round(r.amount * 100));
  }
  return PAY_METHODS.filter((m) => cents.has(m))
    .map((m) => `${m}:${(cents.get(m)! / 100).toFixed(2).replace(/\.00$/, "")}`)
    .join(";");
}

/** Обратно; мусор в адресе пропускается (ничего не выдумываем). */
export function parseSalePaidSplit(raw: string | null | undefined): PaidSplitRow[] {
  const out: PaidSplitRow[] = [];
  for (const part of (raw ?? "").split(";")) {
    const [method, amountRaw] = part.split(":");
    const amount = Number(amountRaw);
    if (!method || !isMethod(method) || !Number.isFinite(amount) || amount <= 0) continue;
    if (out.some((r) => r.method === method)) continue;
    out.push({ method, amount });
  }
  return out;
}
