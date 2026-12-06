/**
 * ТЗ №12 — единая единица размеров: **сантиметры (см)**.
 *
 * ## Naming debt (intentional)
 * Prisma columns remain `lengthMm`, `widthMm`, `boundingLengthMm`,
 * `boundingAreaMm2`, `sidesMm`, etc. — **legacy names**. After migration
 * `20260807120000_tz12_cm_and_batch_dims` (prod 2026-08-07) **stored values
 * are centimetres**, not millimetres. Renaming columns on live data is a
 * separate, risky migration; code and comments must tell the truth instead.
 *
 * UI and all seed/generators must write **cm**. Never apply a second ÷10.
 * Площадь — м², количество — плиты.
 */

import type { Locale } from "@/lib/i18n/locale";
import stockLabels from "@/i18n/stock-labels";

export const DIM_UNIT = "см" as const;

/**
 * Cutting allowance for size search (TZ §5.2).
 * Historical: 20 mm. Now **2 cm** (same physical 20 mm, unit is cm).
 */
export const CUTTING_MARGIN_CM = 2;

/**
 * @deprecated Alias of {@link CUTTING_MARGIN_CM}. Name says Mm but value is **cm**.
 * Prefer `CUTTING_MARGIN_CM` in new code.
 */
export const CUTTING_MARGIN_MM = CUTTING_MARGIN_CM;

export function formatDim(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return String(Math.round(n));
}

/**
 * ТЗ №12 + решение владельца 2026-08-10 — ТОЛЩИНА показывается дробной.
 *
 * Длина и ширина остаются целыми (`formatDim`): 275×185 см. Толщина — нет:
 * на складе есть 18 мм, то есть 1,8 см, и округление до 2 теряет реальный
 * размер камня. Отдельная функция, а не «сделать formatDim дробным», чтобы
 * длина/ширина случайно не начали показывать 275,0.
 *
 * Хвостовые нули убираем (2,0 → «2»), разделитель — запятая (ru).
 */
export function formatThickness(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const rounded = Math.round(n * 10) / 10;
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(1).replace(".", ",");
}

/** Максимум для толщины: NUMERIC(5,1) в БД. */
export const MAX_THICKNESS_CM = 9999.9;

/**
 * Разбор поля «Толщина, см» из формы. Принимает «2», «1,8», «1.8».
 *
 * Возвращает (тот же контракт, что у parsePositiveInt в приёмке):
 *   null      — пусто (толщина необязательна);
 *   undefined — ошибка ввода (не число, ноль, минус, слишком много знаков);
 *   number    — значение в см, округлённое до 0,1 (в БД NUMERIC(5,1)).
 *
 * Округляем ЗДЕСЬ, а не в БД: иначе «1,84» молча превратится в 1,8 уже после
 * сохранения, и пользователь увидит не то, что ввёл, без объяснения.
 */
export function parseThicknessCm(raw: string): number | null | undefined {
  const s = (raw ?? "").trim().replace(",", ".");
  if (s === "") return null;
  if (!/^\d+(\.\d+)?$/.test(s)) return undefined;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_THICKNESS_CM) return undefined;
  return Math.round(n * 10) / 10;
}

/** Prisma Decimal | number | null → number | null (толщина). */
export function thicknessToNumber(
  v: { toString(): string } | number | null | undefined,
): number | null {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const n = Number(v.toString());
  return Number.isFinite(n) ? n : null;
}

/** ТЗ №22 B4 — пометка для узора/партии, принятых без толщины. */
export const THICKNESS_UNKNOWN_LABEL = "толщина не указана";

/** «толщина не указана» на языке интерфейса. */
export function thicknessUnknownLabel(locale: Locale = "ru"): string {
  return stockLabels[locale].thicknessUnknown;
}

/** «118×64 см» или «118×64×1,8 см» (uz — «sm»). */
export function formatGabarit(
  length: number | null | undefined,
  width: number | null | undefined,
  thickness?: number | null,
  locale: Locale = "ru",
): string {
  if (length == null || width == null) return "—";
  const unit = stockLabels[locale].dimUnit;
  if (thickness != null) {
    return `${formatDim(length)}×${formatDim(width)}×${formatThickness(thickness)} ${unit}`;
  }
  return `${formatDim(length)}×${formatDim(width)} ${unit}`;
}

/** Площадь прямоугольника, м², из см. */
export function areaM2FromCm(lengthCm: number, widthCm: number): number {
  return (lengthCm * widthCm) / 10_000;
}

/** Расхождение %: L×W×count vs введённая площадь. */
export function areaDiscrepancyPct(
  lengthCm: number,
  widthCm: number,
  plateCount: number,
  enteredAreaM2: number,
): number | null {
  if (!lengthCm || !widthCm || !plateCount || !enteredAreaM2) return null;
  const expected = areaM2FromCm(lengthCm, widthCm) * plateCount;
  if (expected <= 0) return null;
  return (Math.abs(expected - enteredAreaM2) / expected) * 100;
}

/**
 * ТЗ №22 A1 — площадь из размеров: плит × длина × ширина (см) / 10 000, м².
 * null — пока ВСЕ три не заданы положительными ЦЕЛЫМИ числами (поле площади
 * пустое). W7-A B9: плиты — штуки, длина и ширина — целые см (как в
 * parsePositiveInt приёмки); «2,5» плиты или «280,5» см → null, а не площадь
 * из дроби. Внутри не округляет (округление — только при показе и
 * сохранении, roundArea2).
 */
export function computeAreaM2(
  lengthCm: string | number | null | undefined,
  widthCm: string | number | null | undefined,
  slabs: string | number | null | undefined,
): number | null {
  const nums = [lengthCm, widthCm, slabs].map((raw) => {
    if (typeof raw === "number") return Number.isInteger(raw) ? raw : NaN;
    const s = (raw ?? "").trim();
    return /^\d+$/.test(s) ? Number(s) : NaN;
  });
  if (nums.some((n) => !Number.isSafeInteger(n) || n <= 0)) return null;
  const [L, W, N] = nums;
  return areaM2FromCm(L, W) * N;
}

/**
 * W7-A B6/B8 — м² в одной локации: доля площади партии/узора по числу плит
 * (area × slabsHere / slabs), 3 знака (Decimal(12,3)). Доля, а не
 * «плит × L × W»: для авто-площади это то же число (площадь = плит × L × W),
 * а для ручной — ровно площадь/плит; и сумма по локациям сходится с итогом
 * без накопления округлений. null — посчитать не из чего.
 */
export function shareAreaM2(
  areaM2: number | null | undefined,
  slabs: number | null | undefined,
  slabsHere: number | null | undefined,
): number | null {
  if (
    typeof areaM2 !== "number" ||
    typeof slabs !== "number" ||
    typeof slabsHere !== "number" ||
    !Number.isFinite(areaM2) ||
    !(areaM2 > 0) ||
    !(slabs > 0) ||
    !(slabsHere >= 0)
  ) {
    return null;
  }
  return Math.round(((areaM2 * slabsHere) / slabs) * 1000) / 1000;
}

/** ТЗ №22 — округление площади до 2 знаков (показ и сохранение). */
export function roundArea2(v: number): number {
  return Math.round(v * 100) / 100;
}

/** Площадь для поля/подсказки: «179,20» (2 знака, запятая). */
export function formatArea2(v: number): string {
  return roundArea2(v).toFixed(2).replace(".", ",");
}

/**
 * ТЗ №22 — авто-площадь для поля формы: «179,20» или "" (не всё введено).
 * undefined — поле из старого офлайн-черновика, которого тогда не было.
 */
export function autoAreaM2Text(
  lengthCm: string | undefined,
  widthCm: string | undefined,
  slabs: string | undefined,
): string {
  const a = computeAreaM2(lengthCm, widthCm, slabs);
  return a === null ? "" : formatArea2(a);
}

/** Одинаковые ли две записи площади («179,2» = «179.20»). */
export function sameAreaText(a: string, b: string): boolean {
  const x = Number(a.trim().replace(",", "."));
  const y = Number(b.trim().replace(",", "."));
  return a.trim() !== "" && b.trim() !== "" && Number.isFinite(x) && Math.abs(x - y) < 0.005;
}
