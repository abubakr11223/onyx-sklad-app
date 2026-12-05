// W1-B — одна строка-сводка над свёрнутым списком («3 узора · толщина 2 и
// 3 см · 41,5 м²»). Чистые функции: страница передаёт то, что у неё уже есть
// (свободно — на карточке камня, принято — в приёмке), сводка ничего не считает
// заново (остатки — только pattern-stock / batch-remainders).
import { formatThickness } from "@/lib/dimensions";
import type { Locale } from "@/lib/i18n/locale";
import stockLabels from "@/i18n/stock-labels";

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

/** Русское множественное число: 1 узор · 2 узора · 5 узоров (11–14 — «много»). */
export function pluralRu(n: number, one: string, few: string, many: string): string {
  const m10 = Math.abs(n) % 10;
  const m100 = Math.abs(n) % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** «5 узоров», «1 место», «4 плиты» — число и слово. */
export function countRu(n: number, one: string, few: string, many: string): string {
  return `${n} ${pluralRu(n, one, few, many)}`;
}

/** Больше стольких разных толщин — пишем «4 толщины», а не перечень. */
const MAX_LISTED_THICKNESSES = 3;

/**
 * Толщины списка: «толщина 2 см», «толщина 2 и 3 см», «толщина 1,8; 2 и 3 см»,
 * «4 толщины». Неизвестные (null) не считаются; все неизвестны → «толщина не
 * указана». Пустой список → null.
 */
export function formatThicknessSet(
  values: ReadonlyArray<number | null>,
  locale: Locale = "ru",
): string | null {
  const t = stockLabels[locale];
  if (values.length === 0) return null;
  // Округление до 0,1 — один ключ на отображаемое значение (1,80 = 1,8).
  const known = values
    .filter((v): v is number => v !== null && Number.isFinite(v))
    .map((v) => Math.round(v * 10) / 10);
  const uniq = [...new Set(known)].sort((a, b) => a - b);
  if (uniq.length === 0) return t.thicknessUnknown;
  if (uniq.length > MAX_LISTED_THICKNESSES) {
    return t.thicknessCount(uniq.length);
  }
  const labels = uniq.map((v) => formatThickness(v));
  const list =
    labels.length === 1
      ? labels[0]
      : `${labels.slice(0, -1).join("; ")} ${t.and} ${labels[labels.length - 1]}`;
  return t.thicknessList(list);
}

/** «41 пл.» / «58,2 м²» / «41 пл. · 58,2 м²»; оба null → null. Нули показываем. */
export function formatQtyParts(
  slabs: number | null,
  areaM2: number | null,
  locale: Locale = "ru",
): string | null {
  const parts: string[] = [];
  if (slabs !== null) parts.push(stockLabels[locale].slabsShort(slabs));
  if (areaM2 !== null) parts.push(`${m2Fmt.format(areaM2)} ${stockLabels[locale].m2}`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export interface PatternSummaryItem {
  thicknessCm: number | null;
  slabs: number | null;
  areaM2: number | null;
}

/**
 * Сводка узоров партии: «5 узоров · толщина 1,8; 2 и 3 см · свободно 31 пл. ·
 * 139,5 м²». `qtyPrefix` — что значат числа («свободно», «принято»); пусто —
 * без слова. Кол-во суммируется только по известным значениям; если ни у кого
 * нет числа — этой части нет.
 */
export function patternSummaryLine(
  items: ReadonlyArray<PatternSummaryItem>,
  opts: { qtyPrefix?: string } = {},
  locale: Locale = "ru",
): string {
  const sum = (pick: (i: PatternSummaryItem) => number | null): number | null =>
    items.reduce<number | null>((acc, i) => {
      const v = pick(i);
      return v === null ? acc : (acc ?? 0) + v;
    }, null);
  const qty = formatQtyParts(
    sum((i) => i.slabs),
    sum((i) => i.areaM2),
    locale,
  );
  return [
    stockLabels[locale].patterns(items.length),
    formatThicknessSet(items.map((i) => i.thicknessCm), locale),
    qty ? (opts.qtyPrefix ? `${opts.qtyPrefix} ${qty}` : qty) : null,
  ]
    .filter((x): x is string => !!x)
    .join(" · ");
}

function approxQty(
  slabs: number | null,
  areaM2: number | null,
  locale: Locale,
): string | null {
  const parts: string[] = [];
  if (slabs !== null) parts.push(`~${stockLabels[locale].slabsShort(slabs)}`);
  if (areaM2 !== null) parts.push(`≈${m2Fmt.format(areaM2)} ${stockLabels[locale].m2}`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export interface LocationSummaryItem {
  block: string;
  slabs: number | null;
  areaM2: number | null;
}

/**
 * Сводка мест партии: «5 мест · блоки A1, B2 · ~33 пл. · ≈148,5 м²». Блоки — в
 * порядке появления, без повторов; количество — сумма известных «здесь».
 */
export function locationsSummaryLine(
  locs: ReadonlyArray<LocationSummaryItem>,
  locale: Locale = "ru",
): string {
  const t = stockLabels[locale];
  const blocks = [...new Set(locs.map((l) => l.block.trim()).filter(Boolean))];
  const sum = (pick: (l: LocationSummaryItem) => number | null): number | null =>
    locs.reduce<number | null>((acc, l) => {
      const v = pick(l);
      return v === null ? acc : (acc ?? 0) + v;
    }, null);
  return [
    t.places(locs.length),
    blocks.length === 0 ? null : `${blocks.length === 1 ? t.blockOne : t.blockMany} ${blocks.join(", ")}`,
    // «~» / «≈» — как в строках мест: количество «здесь» ориентировочное.
    approxQty(
      sum((l) => l.slabs),
      sum((l) => l.areaM2),
      locale,
    ),
  ]
    .filter((x): x is string => !!x)
    .join(" · ");
}
