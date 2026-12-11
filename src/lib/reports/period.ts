// Тендер ТЗ T-08/T-10 — период отчёта и разбивка по дням/неделям/месяцам/
// кварталам/годам (Asia/Tashkent, UTC+5 без перехода на летнее время).
// Чистый модуль: без БД и next — тестируется отдельно.

import { todayTashkentISO } from "@/lib/datetime";

export type Granularity = "day" | "week" | "month" | "quarter" | "year";
export const GRANULARITIES: readonly Granularity[] = ["day", "week", "month", "quarter", "year"];

export function parseGranularity(raw: string | null | undefined, fallback: Granularity = "month"): Granularity {
  const v = (raw ?? "").trim();
  return (GRANULARITIES as readonly string[]).includes(v) ? (v as Granularity) : fallback;
}

/** Период [fromISO, toExclISO) в днях Ташкента + границы как Date. */
export type ReportPeriod = {
  gran: Granularity;
  fromISO: string;
  /** Последний день периода (включительно) — для подписи и полей формы. */
  toISO: string;
  toExclISO: string;
  from: Date;
  toExclusive: Date;
};

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(v: string): boolean {
  const m = ISO_RE.exec(v);
  if (!m) return false;
  const d = new Date(`${v}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Полночь дня Ташкента как момент UTC. */
export function tashkentDayStart(iso: string): Date {
  return new Date(`${iso}T00:00:00.000+05:00`);
}

export function addDaysISO(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function addMonthsISO(iso: string, months: number): string {
  const [y, m] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + months, 1));
  return d.toISOString().slice(0, 10);
}

export function daysBetween(fromISO: string, toExclISO: string): number {
  return Math.round(
    (Date.parse(`${toExclISO}T00:00:00Z`) - Date.parse(`${fromISO}T00:00:00Z`)) / 86400000,
  );
}

/** Начало «корзины» (дня/недели с понедельника/месяца/квартала/года) для даты. */
export function bucketStart(iso: string, gran: Granularity): string {
  const [y, m] = iso.split("-").map(Number);
  switch (gran) {
    case "day":
      return iso;
    case "week": {
      const dow = new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 = вс
      return addDaysISO(iso, -((dow + 6) % 7));
    }
    case "month":
      return `${y}-${String(m).padStart(2, "0")}-01`;
    case "quarter": {
      const qm = Math.floor((m - 1) / 3) * 3 + 1;
      return `${y}-${String(qm).padStart(2, "0")}-01`;
    }
    case "year":
      return `${y}-01-01`;
  }
}

export function nextBucket(startISO: string, gran: Granularity): string {
  switch (gran) {
    case "day":
      return addDaysISO(startISO, 1);
    case "week":
      return addDaysISO(startISO, 7);
    case "month":
      return addMonthsISO(startISO, 1);
    case "quarter":
      return addMonthsISO(startISO, 3);
    case "year":
      return addMonthsISO(startISO, 12);
  }
}

/** Все корзины, пересекающие [fromISO, toExclISO), по порядку. */
export function bucketsInRange(fromISO: string, toExclISO: string, gran: Granularity): string[] {
  const out: string[] = [];
  let cur = bucketStart(fromISO, gran);
  // Предохранитель: не больше 400 точек на графике.
  while (cur < toExclISO && out.length < 400) {
    out.push(cur);
    cur = nextBucket(cur, gran);
  }
  return out;
}

/** Диапазон по умолчанию: последние N корзин, включая текущую. */
export function defaultRange(gran: Granularity, now: Date = new Date()): { fromISO: string; toExclISO: string } {
  const today = todayTashkentISO(now);
  const toExclISO = addDaysISO(today, 1);
  const cur = bucketStart(today, gran);
  let fromISO: string;
  switch (gran) {
    case "day":
      fromISO = addDaysISO(today, -29);
      break;
    case "week":
      fromISO = addDaysISO(cur, -7 * 11);
      break;
    case "month":
      fromISO = addMonthsISO(cur, -11);
      break;
    case "quarter":
      fromISO = addMonthsISO(cur, -3 * 7);
      break;
    case "year":
      fromISO = addMonthsISO(cur, -12 * 4);
      break;
  }
  return { fromISO, toExclISO };
}

function makePeriod(gran: Granularity, fromISO: string, toExclISO: string): ReportPeriod {
  return {
    gran,
    fromISO,
    toISO: addDaysISO(toExclISO, -1),
    toExclISO,
    from: tashkentDayStart(fromISO),
    toExclusive: tashkentDayStart(toExclISO),
  };
}

/** Максимальная длина периода — 10 лет (защита от «всё время» на день). */
const MAX_DAYS = 3660;

/**
 * ?from=&to=&g= → период. Пустые/неверные даты — диапазон по умолчанию для
 * разбивки. to включительно.
 */
export function parseReportPeriod(
  sp: { from?: string | null; to?: string | null; g?: string | null },
  now: Date = new Date(),
  fallbackGran: Granularity = "month",
): ReportPeriod {
  const gran = parseGranularity(sp.g, fallbackGran);
  const from = (sp.from ?? "").trim();
  const to = (sp.to ?? "").trim();
  if (isIsoDate(from) && isIsoDate(to) && from <= to) {
    const toExcl = addDaysISO(to, 1);
    if (daysBetween(from, toExcl) <= MAX_DAYS) return makePeriod(gran, from, toExcl);
  }
  const d = defaultRange(gran, now);
  return makePeriod(gran, d.fromISO, d.toExclISO);
}

/** Сдвиг даты на N месяцев назад; день обрезается по длине месяца (31 марта → 28 февраля). */
function shiftMonthsClamped(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/**
 * Период для сравнения. Календарный период «с начала года / квартала / месяца»
 * сравнивается с теми же датами прошлого года / квартала / месяца (1–11 декабря
 * против 1–11 ноября). Произвольный диапазон — с таким же по длине вплотную перед ним.
 */
export function previousPeriod(p: ReportPeriod): ReportPeriod {
  const [fy, fm, fd] = p.fromISO.split("-").map(Number);
  const [ty, tm] = p.toISO.split("-").map(Number);
  if (fd === 1 && fy === ty) {
    const back =
      fm === 1 && tm > 3
        ? 12
        : (fm - 1) % 3 === 0 && tm !== fm && Math.floor((tm - 1) / 3) === Math.floor((fm - 1) / 3)
          ? 3
          : tm === fm
            ? 1
            : 0;
    if (back) {
      return makePeriod(p.gran, shiftMonthsClamped(p.fromISO, -back), addDaysISO(shiftMonthsClamped(p.toISO, -back), 1));
    }
  }
  const len = daysBetween(p.fromISO, p.toExclISO);
  return makePeriod(p.gran, addDaysISO(p.fromISO, -len), p.fromISO);
}

// ───────────────────────── Пресеты периода ─────────────────────────

export type PeriodPreset = "today" | "7d" | "month" | "quarter" | "year" | "custom";
export const PERIOD_PRESETS: readonly PeriodPreset[] = ["today", "7d", "month", "quarter", "year", "custom"];

export function parsePreset(raw: string | null | undefined, fallback: PeriodPreset): PeriodPreset {
  const v = (raw ?? "").trim();
  return (PERIOD_PRESETS as readonly string[]).includes(v) ? (v as PeriodPreset) : fallback;
}

/** Разбивка по умолчанию для длины периода: до 31 дня — дни, до 120 — недели, иначе месяцы. */
export function autoGranularity(fromISO: string, toExclISO: string): Granularity {
  const n = daysBetween(fromISO, toExclISO);
  if (n <= 31) return "day";
  if (n <= 120) return "week";
  if (n <= 3 * 366) return "month";
  return "quarter";
}

/**
 * ?p=&from=&to=&g= → пресет и период. Пресеты — «по сегодня включительно»:
 * месяц/квартал/год — с начала текущего календарного месяца/квартала/года.
 * «Свой период» без корректных дат — откат к пресету по умолчанию.
 */
export function resolvePeriod(
  sp: { p?: string | null; from?: string | null; to?: string | null; g?: string | null },
  now: Date = new Date(),
  fallback: Exclude<PeriodPreset, "custom"> = "year",
): { preset: PeriodPreset; period: ReportPeriod } {
  let preset = parsePreset(sp.p, fallback);
  const today = todayTashkentISO(now);
  const toExcl = addDaysISO(today, 1);
  let fromISO: string;
  let toExclISO = toExcl;
  const from = (sp.from ?? "").trim();
  const to = (sp.to ?? "").trim();
  if (preset === "custom") {
    if (isIsoDate(from) && isIsoDate(to) && from <= to && daysBetween(from, addDaysISO(to, 1)) <= MAX_DAYS) {
      fromISO = from;
      toExclISO = addDaysISO(to, 1);
    } else {
      preset = fallback;
    }
  }
  switch (preset) {
    case "today":
      fromISO = today;
      break;
    case "7d":
      fromISO = addDaysISO(today, -6);
      break;
    case "month":
      fromISO = bucketStart(today, "month");
      break;
    case "quarter":
      fromISO = bucketStart(today, "quarter");
      break;
    case "year":
      fromISO = bucketStart(today, "year");
      break;
    case "custom":
      break;
  }
  const f = fromISO!;
  const gran = parseGranularity(sp.g, autoGranularity(f, toExclISO));
  return { preset, period: makePeriod(gran, f, toExclISO) };
}
