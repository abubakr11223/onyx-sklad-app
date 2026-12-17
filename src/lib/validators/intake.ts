// Приёмка партии — чистая валидация формы (TZ §5.1, §6.3; ADR-002, ADR-004).
// Без БД и внешних зависимостей: принимает «сырые» строки формы,
// возвращает типизированный результат { ok, ... } с русскими сообщениями.

import { normalizeBlockLetter } from "@/lib/block-letter";
import { MAX_DECIMAL_12_3, parseBoundedDecimal } from "@/lib/decimal";
import { parseMoneyField } from "@/lib/stone-edit";
import { STONE_APPLICATIONS, type StoneApplicationCode } from "@/lib/stone-specs";
import {
  computeAreaM2,
  formatArea2,
  parseThicknessCm,
  roundArea2,
  shareAreaM2,
} from "@/lib/dimensions";
import type { Locale } from "@/lib/i18n/locale";
import priemka from "@/i18n/priemka";
import {
  MAX_SLAB_SIZE_ROWS,
  normalizeSlabSizes,
  slabSizesAreaM2,
  type SlabSize,
  type SlabSizeRaw,
} from "@/lib/slab-sizes";

export interface IntakeLocationInput {
  block: string;
  landmark: string;
  slabsHere: string;
  areaHereM2: string;
  /**
   * ТЗ №18 §3 — «Что здесь»: индекс узора в patterns ("0", "1"…) или ""
   * (= «весь приход»). Отсутствие поля (старые вызовы) == "".
   */
  pattern?: string;
}

/**
 * ТЗ №3 — узор-подгруппа: описание + толщина + плиты + м² (сырые строки).
 *
 * ТЗ №19 A5 — ЕДИНИЦА: САНТИМЕТРЫ. Суффикс `Mm` в lengthMm/widthMm/thicknessMm
 * — историческое имя (ТЗ №12 перевёл значения в см, столбцы БД не
 * переименовывались). Ничего на 10 не умножать и не делить.
 */
export interface IntakePatternInput {
  description: string;
  thicknessMm: string;
  /** ТЗ №12: габарит плиты узора, см (если размеры в партии разные). */
  lengthMm: string;
  widthMm: string;
  slabs: string;
  areaM2: string;
  /**
   * ТЗ №22 — false: м² посчитаны формой (сервер пересчитает из L×W×плит);
   * true / нет поля: введены руками — сохраняем как есть. Пустые м² всегда
   * считаются из размера.
   */
  areaManual?: boolean;
  /**
   * W11-A — «Размер у каждой плиты свой»: по строке на плиту (сырые строки,
   * см). Нет поля — один размер (lengthMm/widthMm) на все плиты, как было.
   * Строк должно быть ровно столько, сколько плит.
   */
  slabSizes?: SlabSizeRaw[];
}

/**
 * G3 — «Отдельная плита»: дорогая / нестандартная плита, заведённая на
 * приёмке поштучно (свой размер, толщина, заметка о цене). Сырые строки, см.
 */
export interface IntakeSeparateSlabInput {
  lengthMm: string;
  widthMm: string;
  /** Пусто — толщина партии (однородная) или не указана (с узорами). */
  thicknessMm: string;
  /** Заметка о цене; сохраняется только при canSeePrices. */
  priceNote?: string;
}

export interface IntakeInput {
  /** id существующего вида; игнорируется при newStoneType = true */
  stoneTypeId: string;
  /** Переключатель «Новый вид» (TZ §5.1 — вид заводится на месте) */
  newStoneType: boolean;
  newName: string;
  newRockType: string;
  newColor: string;
  /**
   * W6-C / TZ §5.1 — опциональные «базовые свойства» нового вида.
   * Пусто → null (не блокируют приёмку). Не спрашиваем purchasePrice/texture
   * на складе (роль/скорость — §9).
   */
  newDescription: string;
  /** Базовая цена продажи за м² (сырая); пусто = не задана. Decimal(12,2). */
  newBasePrice: string;
  /**
   * Правка 9 — «Применение» нового вида (коды StoneApplication, галочки
   * подставлены по породе). Нет поля (старый клиент) — пусто.
   */
  newApplications?: readonly string[];
  /** Число плит, сырая строка («40»); пусто = не указано */
  slabsTotal: string;
  /** Площадь м², сырая строка («220» или «12,5»); пусто = не указано */
  areaTotalM2: string;
  /** ТЗ №22 — как у узора: false = авто (пересчёт), true/нет = ручная. */
  areaManual?: boolean;
  supplierNote: string;
  /** «ГГГГ-ММ-ДД»; пусто = сегодня */
  arrivedAt: string;
  /**
   * ТЗ №12: габарит плиты партии, см (обязателен без узоров).
   * ТЗ №19 A5 — суффикс `Mm` исторический, единица — САНТИМЕТРЫ.
   */
  lengthMm: string;
  widthMm: string;
  thicknessMm: string;
  locations: IntakeLocationInput[];
  /** ТЗ №3 — «в партии несколько узоров/толщин». Снят → однородная партия. */
  patternsEnabled: boolean;
  patterns: IntakePatternInput[];
  /** G3 — отдельные плиты (нет поля — их нет, как раньше). */
  separateSlabs?: IntakeSeparateSlabInput[];
}

/** G3 — проверенная отдельная плита (см; м² = длина × ширина, 2 знака). */
export interface ValidSeparateSlab {
  lengthMm: number;
  widthMm: number;
  /** null — взять толщину партии (однородная) / не указана. */
  thicknessMm: number | null;
  areaM2: number;
  priceNote: string | null;
}

/** G3 — сколько отдельных плит можно завести в одной приёмке. */
export const MAX_SEPARATE_SLABS = 50;
/** G3 — длина заметки о цене. */
export const MAX_PRICE_NOTE = 120;

export interface ValidIntakeLocation {
  block: string;
  landmark: string;
  /**
   * ТЗ №18 §4.1 — обязательное, когда у партии задано число плит (или узоры).
   * null возможен ТОЛЬКО в «партии без плит» (задана одна площадь) — там
   * раскладка сверяется по м².
   */
  slabsHere: number | null;
  areaHereM2: number | null;
  /** ТЗ №18 §3 — индекс узора в data.patterns; null = «весь приход». */
  patternIdx: number | null;
}

/** Проверенная узор-подгруппа: плиты И м² обязательны (ТЗ №3, §6). */
export interface ValidIntakePattern {
  description: string;
  thicknessMm: number | null;
  lengthMm: number | null;
  widthMm: number | null;
  slabs: number;
  areaM2: number;
  /** ТЗ №22 — м² введены руками (не из размера). */
  areaManual: boolean;
  /**
   * W11-A — размеры плит, если они разные (иначе null). lengthMm/widthMm
   * выше — размер первой плиты.
   */
  slabSizes?: SlabSize[] | null;
}

export interface ValidIntake {
  stoneType:
    | { kind: "existing"; id: string }
    | {
        kind: "new";
        name: string;
        rockType: string;
        color: string | null;
        description: string | null;
        basePrice: number | null;
        /** Правка 9 — применение нового вида (порядок чипов, без повторов). */
        applications?: StoneApplicationCode[];
      };
  slabsTotal: number | null;
  areaTotalM2: number | null;
  /** ТЗ №22 — площадь партии введена руками (false = из плит × размера). */
  areaManual: boolean;
  /** ТЗ №12: см (ТЗ №19 A5 — суффикс `Mm` исторический, не миллиметры). */
  lengthMm: number | null;
  widthMm: number | null;
  thicknessMm: number | null;
  supplierNote: string | null;
  arrivedAt: Date;
  locations: ValidIntakeLocation[];
  /** Узоры партии (пусто, если однородная / галочка снята). */
  patterns: ValidIntakePattern[];
  /**
   * G3 — отдельные плиты. slabsTotal/areaTotalM2/locations выше — только
   * остальная (смешанная) часть партии; итог для БД — planIntakeStorage.
   */
  separateSlabs?: ValidSeparateSlab[];
}

/** Ключ — имя поля («slabsTotal», «loc-0-block»…), значение — русское сообщение. */
export type IntakeErrors = Record<string, string>;

export type IntakeResult =
  | { ok: true; data: ValidIntake }
  | { ok: false; errors: IntakeErrors };

// A1: верхние пределы под типы столбцов Postgres. Значения выше — не 500 из-за
// переполнения Int4 / Decimal(12,3), а обычная ошибка валидации (undefined →
// «Слишком большое значение» в вызывающем слое). Общая точка для приёмки,
// продажи, брони, разбить и singan (все идут через эти парсеры).
/** Целые (штуки, см, количества) — столбцы Int4 (макс 2 147 483 647). */
export const MAX_INT_FIELD = 1_000_000;
/** Площадь и объёмы — Decimal(12,3) (макс 999 999 999.999). Оставлен для
 *  обратной совместимости — новый код берёт MAX_DECIMAL_12_3 из lib/decimal.ts. */
export const MAX_DECIMAL_FIELD = MAX_DECIMAL_12_3;

/**
 * «12,5» → 12.5. Возвращает:
 *  - null — поле пустое (не заполнено);
 *  - undefined — не число, ноль, отрицательное ИЛИ больше MAX_DECIMAL_FIELD;
 *  - number — корректное положительное число в пределах Decimal(12,3).
 *
 * Аудит ТЗ №7 #7 — реализация делегирована parseBoundedDecimal, но контракт
 * (null | undefined | number, strogo pozitiv) СОХРАНЁН, чтобы существующие
 * вызывающие сайты (validators/intake.ts, breaking.ts, locations.ts) не менялись.
 */
export function parsePositiveDecimal(raw: string): number | null | undefined {
  const res = parseBoundedDecimal(raw, {
    max: MAX_DECIMAL_12_3,
    allowZero: false,
  });
  if (!res.ok) return undefined;
  return res.value;
}

/**
 * То же для целых («40»). Дробное, ноль, отрицательное ИЛИ больше
 * MAX_INT_FIELD → undefined (защита от переполнения Int4, A1).
 */
export function parsePositiveInt(raw: string): number | null | undefined {
  const s = raw.trim();
  if (s === "") return null;
  if (!/^\d+$/.test(s)) return undefined;
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n <= 0 || n > MAX_INT_FIELD) return undefined;
  return n;
}

/**
 * Поле «количество» именно для ПРИЁМКИ (slabsTotal, areaTotalM2): ноль
 * трактуется КАК ПУСТО («не заполнено») — TZ §5.1, правило «минимум одно из
 * двух». Партия принимается, если задано хотя бы одно реальное положительное
 * значение (плиты ИЛИ м²); ноль в любом из полей не мешает.
 *
 * ВАЖНО: отдельный хелпер, а НЕ правка parsePositiveInt/parsePositiveDecimal —
 * те общие и используются в продаже/броне/разбить/singan/локациях, где 0 обязан
 * оставаться ошибкой. Здесь же 0 == пусто только для двух полей приёмки.
 *
 * Возвращает:
 *  - null      — пусто, пробелы ИЛИ ноль в любой записи («0», «00», «0,0», «0.0»);
 *  - undefined — отрицательное, не число, дробь в целом поле или переполнение;
 *  - number    — корректное положительное число (в пределах Int4 / Decimal(12,3)).
 */
export function parseQuantityField(
  raw: string,
  kind: "int" | "decimal",
): number | null | undefined {
  const s = raw.trim().replace(",", ".");
  if (s === "") return null;
  // Ноль в любой форме = не заполнено (0 ⇔ пусто).
  if (/^\d+(\.\d+)?$/.test(s) && Number(s) === 0) return null;
  // Ненулевое значение — обычные правила (целое/дробь, знак, предел).
  return kind === "int" ? parsePositiveInt(raw) : parsePositiveDecimal(raw);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** ТЗ №19 A3 — общее сообщение «толщина обязательна» (партия и узор). */
export const THICKNESS_REQUIRED_MSG = priemka.ru.val.thicknessRequired;

/**
 * ТЗ №19 A1 — ИТОГО по узорам: количество партии с узорами вычисляется, а не
 * вводится. м² округляем до 3 знаков (Decimal(12,3)) — без float-хвостов
 * вида 24.690000000000001.
 */
export function patternTotals(
  patterns: readonly { slabs: number; areaM2: number }[],
): { slabs: number; areaM2: number } {
  let slabs = 0;
  let area = 0;
  for (const p of patterns) {
    slabs += p.slabs;
    area += p.areaM2;
  }
  return { slabs, areaM2: Math.round(area * 1000) / 1000 };
}

/**
 * ТЗ №19 A2 — «Плит здесь» по умолчанию для строки локации с конкретным
 * узором: если этот узор выбран ровно в ОДНОЙ строке — весь узор лежит здесь
 * (его число плит). Иначе null: узор разложен по нескольким местам, делёж
 * вводится руками. «Весь приход» ("") — тоже null.
 *
 * `rowPatterns` — ключ узора каждой строки ("" = весь приход). Ключ любой
 * (индекс в валидаторе, id строки в форме) — сравнивается только на равенство.
 */
export function soleLocationPatternSlabs(
  rowPatterns: readonly string[],
  rowIdx: number,
  slabsOfPattern: (key: string) => number | null,
): number | null {
  const key = rowPatterns[rowIdx] ?? "";
  if (key === "") return null;
  const sameRows = rowPatterns.filter((k) => k === key).length;
  if (sameRows !== 1) return null;
  const n = slabsOfPattern(key);
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Вид камня приёмки (TZ §5.1): существующий ИЛИ новый. Ошибки — в `errors`
 * (newName/newRockType/newBasePrice/stoneTypeId); null — вид не годится.
 * Общая часть приёмки плит и приёмки боя (правка 43).
 */
export function validateIntakeStone(
  input: Pick<
    IntakeInput,
    | "stoneTypeId"
    | "newStoneType"
    | "newName"
    | "newRockType"
    | "newColor"
    | "newDescription"
    | "newBasePrice"
    | "newApplications"
  >,
  errors: IntakeErrors,
  locale: Locale = "ru",
): ValidIntake["stoneType"] | null {
  const v = priemka[locale].val;
  let stoneType: ValidIntake["stoneType"] | null = null;
  if (input.newStoneType) {
    const name = input.newName.trim();
    const rockType = input.newRockType.trim();
    const color = input.newColor.trim();
    if (!name) errors.newName = v.newName;
    if (!rockType) errors.newRockType = v.newRockType;
    // basePrice: пусто OK; мусор/переполнение → ошибка поля (parseMoneyField /
    // MAX_DECIMAL_12_2 — тот же путь, что editStoneType на /kamen).
    const bp = parseMoneyField(input.newBasePrice ?? "");
    if (!bp.ok) {
      errors.newBasePrice = v.newBasePrice;
    }
    if (name && rockType && bp.ok) {
      stoneType = {
        kind: "new",
        name,
        rockType,
        color: color || null,
        description: (input.newDescription ?? "").trim() || null,
        basePrice: bp.value,
      };
      // Правка 9 — применение (неизвестные коды отбрасываются молча; пусто —
      // поля нет, как раньше: вид без применения подсветится в списке).
      const apps = STONE_APPLICATIONS.filter((a) => (input.newApplications ?? []).includes(a));
      if (apps.length > 0) stoneType.applications = apps;
    }
  } else {
    const id = input.stoneTypeId.trim();
    if (!id) errors.stoneTypeId = v.stoneTypeId;
    else stoneType = { kind: "existing", id };
  }
  return stoneType;
}

/** Дата прихода «ГГГГ-ММ-ДД»: пусто = сегодня, мусор → errors.arrivedAt. */
export function validateIntakeDate(
  raw: string,
  errors: IntakeErrors,
  locale: Locale = "ru",
): Date {
  const v = priemka[locale].val;
  const rawDate = raw.trim();
  if (rawDate === "") return new Date();
  if (!DATE_RE.test(rawDate) || Number.isNaN(new Date(`${rawDate}T00:00:00`).getTime())) {
    errors.arrivedAt = v.date;
    return new Date();
  }
  return new Date(`${rawDate}T00:00:00`);
}

export function validateIntake(input: IntakeInput, locale: Locale = "ru"): IntakeResult {
  const v = priemka[locale].val;
  const errors: IntakeErrors = {};

  // ── Вид камня: существующий ИЛИ новый (TZ §5.1) ──
  const stoneType = validateIntakeStone(input, errors, locale);

  // ── Количество: плиты и/или площадь — минимум одно (ADR-002, CHECK в БД) ──
  // BUG-02: для приёмки 0 == пусто (parseQuantityField). Отрицательное/текст
  // по-прежнему ошибка поля; правило «минимум одно» срабатывает, когда ОБА
  // пусты-или-ноль.
  //
  // ТЗ №19 A1 — с узорами количество партии ВЫЧИСЛЯЕМОЕ: = ИТОГО по узорам
  // (считается ниже, после разбора узоров). Введённые slabsTotal/areaTotalM2
  // игнорируются — складчик больше не вводит одно и то же дважды, а прямой
  // POST не может прислать партию, расходящуюся с узорами.
  let slabsTotal: number | null | undefined = null;
  let areaTotalM2: number | null | undefined = null;
  if (!input.patternsEnabled) {
    slabsTotal = parseQuantityField(input.slabsTotal, "int");
    areaTotalM2 = parseQuantityField(input.areaTotalM2, "decimal");
    if (slabsTotal === undefined) {
      errors.slabsTotal = v.slabsTotal;
    }
    if (areaTotalM2 === undefined) {
      errors.areaTotalM2 = v.areaTotal;
    }
    if (slabsTotal === null && areaTotalM2 === null) {
      errors.quantity = v.quantity;
    }
  }

  // ── ТЗ №12: габарит плиты (см) ──
  // Однородная партия → length/width обязательны на уровне партии.
  // С узорами → length/width обязательны в каждой подгруппе; партия thickness скрыта.
  let lengthMm: number | null = null;
  let widthMm: number | null = null;
  let thicknessMm: number | null = null;
  if (!input.patternsEnabled) {
    const rawLen = parsePositiveInt(input.lengthMm);
    if (rawLen === null || rawLen === undefined) {
      errors.lengthMm = v.lengthSlab;
      lengthMm = null;
    } else {
      lengthMm = rawLen;
    }
    const rawWid = parsePositiveInt(input.widthMm);
    if (rawWid === null || rawWid === undefined) {
      errors.widthMm = v.widthSlab;
      widthMm = null;
    } else {
      widthMm = rawWid;
    }
    if (input.thicknessMm.trim() === "") {
      // ТЗ №19 A3 — толщина обязательна: без неё поиск и продажа «слепые».
      errors.thicknessMm = v.thicknessRequired;
      thicknessMm = null;
    } else {
      // ТЗ №12 + решение владельца 2026-08-10: толщина ДРОБНАЯ (18 мм = 1,8 см).
      const rawTh = parseThicknessCm(input.thicknessMm);
      if (rawTh === undefined) {
        errors.thicknessMm = v.thicknessFormat;
        thicknessMm = null;
      } else {
        thicknessMm = rawTh;
      }
    }
  } else {
    // thickness on batch optional when patterns; length/width come from patterns
    thicknessMm = null;
    lengthMm = null;
    widthMm = null;
  }

  // ── ТЗ №22 A — площадь однородной партии из плит × длина × ширина ──
  // Пусто (или форма прислала «авто») и все три известны → считаем сами и
  // сохраняем с 2 знаками; иначе — что ввели (ручная).
  let areaManual = true;
  if (!input.patternsEnabled) {
    const wantsAuto = areaTotalM2 === null || input.areaManual === false;
    const auto =
      wantsAuto && typeof slabsTotal === "number" && lengthMm !== null && widthMm !== null
        ? computeAreaM2(lengthMm, widthMm, slabsTotal)
        : null;
    if (auto !== null) {
      areaTotalM2 = roundArea2(auto);
      areaManual = false;
      delete errors.areaTotalM2;
    } else if (typeof areaTotalM2 === "number") {
      // ТЗ №22 — ручная площадь тоже хранится с 2 знаками.
      areaTotalM2 = roundArea2(areaTotalM2);
      if (areaTotalM2 <= 0) errors.areaTotalM2 = v.areaMin;
    }
  }

  // ── Дата прихода: пусто = сегодня ──
  const arrivedAt = validateIntakeDate(input.arrivedAt, errors, locale);

  // ── Узоры в партии (подгруппы) — опционально (ТЗ №3) ──
  // ТЗ №18: локации валидируются ПОСЛЕ узоров — строке локации нужен список
  // проверенных узоров («Что здесь» + расчёт м² + сверка раскладки).
  // Галочка снята → пропускаем (быстрый путь для однородной партии).
  const patterns: ValidIntakePattern[] = [];
  if (input.patternsEnabled) {
    if (input.patterns.length === 0) {
      errors.patterns = v.patternsRequired;
    }
    input.patterns.forEach((p, i) => {
      // ТЗ №22 B3 — описание необязательно: пусто → «Узор N» (N — номер
      // строки), чтобы узоры различались в «Что здесь», продаже, брони…
      const description = (p.description ?? "").trim() || `Узор ${i + 1}`;
      const slabs = parsePositiveInt(p.slabs);
      if (typeof slabs !== "number") {
        errors[`pattern-${i}-slabs`] = v.patSlabs;
      }
      // ТЗ №22 B4 — толщина необязательна (пусто → null); кривая — ошибка.
      const thickness =
        (p.thicknessMm ?? "").trim() === "" ? null : parseThicknessCm(p.thicknessMm);
      if (thickness === undefined) {
        errors[`pattern-${i}-thickness`] =
          v.thicknessFormat;
      }
      // W11-A — «Размер у каждой плиты свой»: строка на плиту, каждая
      // обязательна (как размер узора); строк — сколько плит. Размер узора
      // (lengthMm/widthMm) = первая плита. Иначе — один размер, как было.
      let pLen: number | null | undefined;
      let pWid: number | null | undefined;
      let sizes: SlabSize[] | null = null;
      if (p.slabSizes !== undefined) {
        const rows = p.slabSizes;
        const parsed: SlabSize[] = [];
        rows.slice(0, MAX_SLAB_SIZE_ROWS).forEach((r, j) => {
          const l = parsePositiveInt(r.lengthMm ?? "");
          const w = parsePositiveInt(r.widthMm ?? "");
          if (typeof l !== "number") errors[`pattern-${i}-size-${j}-length`] = v.patLength;
          if (typeof w !== "number") errors[`pattern-${i}-size-${j}-width`] = v.patWidth;
          if (typeof l === "number" && typeof w === "number") {
            parsed.push({ lengthMm: l, widthMm: w });
          }
        });
        let countOk = true;
        if (rows.length > MAX_SLAB_SIZE_ROWS || (typeof slabs === "number" && slabs > MAX_SLAB_SIZE_ROWS)) {
          errors[`pattern-${i}-sizes`] = v.slabSizesMax(MAX_SLAB_SIZE_ROWS);
          countOk = false;
        } else if (rows.length === 0 || (typeof slabs === "number" && rows.length !== slabs)) {
          errors[`pattern-${i}-sizes`] = v.patSizesCount(typeof slabs === "number" ? slabs : 0);
          countOk = false;
        }
        if (countOk && parsed.length === rows.length && parsed.length > 0) {
          sizes = parsed;
          pLen = parsed[0].lengthMm;
          pWid = parsed[0].widthMm;
        }
      } else {
        pLen = parsePositiveInt(p.lengthMm ?? "");
        if (pLen === null || pLen === undefined) {
          errors[`pattern-${i}-length`] = v.patLength;
        }
        pWid = parsePositiveInt(p.widthMm ?? "");
        if (pWid === null || pWid === undefined) {
          errors[`pattern-${i}-width`] = v.patWidth;
        }
      }
      // ТЗ №22 B1/B2 — м² необязательны: пусто или «авто» → плит × L × W.
      // W11-A — у плит со своими размерами — сумма площадей плит.
      const auto =
        typeof slabs === "number" && typeof pLen === "number" && typeof pWid === "number"
          ? sizes !== null
            ? slabSizesAreaM2(sizes)
            : computeAreaM2(pLen, pWid, slabs)
          : null;
      const rawArea = (p.areaM2 ?? "").trim();
      const useAuto = rawArea === "" || p.areaManual === false;
      let area: number | null | undefined;
      if (useAuto) {
        area = auto === null ? null : roundArea2(auto);
      } else {
        area = parsePositiveDecimal(rawArea);
        if (typeof area !== "number") {
          errors[`pattern-${i}-area`] = v.areaTotal;
        } else {
          // ТЗ №22 — ручные м² тоже хранятся с 2 знаками.
          area = roundArea2(area);
          if (area <= 0) {
            errors[`pattern-${i}-area`] = v.areaMin;
            area = undefined;
          }
        }
      }
      if (
        typeof slabs === "number" &&
        typeof area === "number" &&
        thickness !== undefined &&
        typeof pLen === "number" &&
        typeof pWid === "number"
      ) {
        patterns.push({
          description,
          thicknessMm: thickness,
          lengthMm: pLen,
          widthMm: pWid,
          slabs,
          areaM2: area,
          areaManual: !useAuto,
          // W11-A — только когда размеры разные (иначе поля нет: один размер).
          ...(normalizeSlabSizes(sizes) ? { slabSizes: normalizeSlabSizes(sizes) } : {}),
        });
      }
    });
    // ТЗ №19 A1 — количество партии = ИТОГО по узорам (только когда ВСЕ
    // строки валидны; иначе сначала правим поля узоров). «Не сходится»
    // (patternsSum) больше не возникает: расходиться нечему.
    const allValid =
      input.patterns.length > 0 && patterns.length === input.patterns.length;
    if (allValid) {
      const totals = patternTotals(patterns);
      slabsTotal = totals.slabs;
      areaTotalM2 = totals.areaM2;
      // ТЗ №22 — площадь партии = сумма узоров; ручная, если правили хоть один.
      areaManual = patterns.some((p) => p.areaManual);
    }
  }

  // ── Локации: минимум одна; блок + ориентир + «плит здесь» (TZ §5.1; ТЗ №18) ──
  // ТЗ №18 §4: «плит здесь» обязательно; раскладка должна сойтись с итогами;
  // §3 — «Что здесь» (узор) в строке; §5 — м² считается, где размеры известны.
  const locations: ValidIntakeLocation[] = [];
  if (input.locations.length === 0) {
    errors.locations = v.locationsRequired;
  }
  // Все ли узор-строки прошли (только тогда пересчитываем м² и сверяем суммы).
  const patternsAllValid =
    !input.patternsEnabled ||
    (input.patterns.length > 0 && patterns.length === input.patterns.length);
  // W7-A B7 — пока узоры с ошибками, производные ошибки локаций («сколько
  // плит здесь», «м² для весь приход») не показываем: их значения подставятся
  // из узоров, когда узоры станут верными. Настоящая ошибка — в узоре.
  const patternsPending = input.patternsEnabled && !patternsAllValid;
  let allRowsValid = input.locations.length > 0;
  input.locations.forEach((loc, i) => {
    // ТЗ №7 §2 (BUG-01) — единый алфавит/регистр буквы блока (кир/лат дубли).
    const block = normalizeBlockLetter(loc.block);
    const landmark = loc.landmark.trim();
    if (!block) errors[`loc-${i}-block`] = v.pickBlock;
    // ТЗ №18 §2 — ориентир необязателен: пусто = «камень лежит в этом блоке,
    // точная позиция не указана». Блок по-прежнему обязателен.

    // ТЗ №18 §4.1 — обязательное: без количества строка локации бессмысленна.
    // Исключение — «партия без плит» (задана только площадь): там строка
    // сверяется по м², и требовать плиты не с чего.
    // ТЗ №18 (ориентир) §5 — при ЕДИНСТВЕННОЙ локации «плит здесь» и «м² здесь»
    // дублируют итог партии: складчик вводит одно и то же дважды. Пусто →
    // подставляем весь объём партии. Распределение требуем только когда локаций
    // две и более — там оно действительно несёт информацию (и суммы сверяются).
    const wholeBatchRow =
      input.locations.length === 1 && (loc.pattern ?? "").trim() === "";
    const slabsRequired =
      (input.patternsEnabled || slabsTotal !== null) && !wholeBatchRow;

    // ТЗ №18 §3 — «Что здесь»: "" = весь приход; иначе индекс узора.
    const rawPat = (loc.pattern ?? "").trim();
    let patternIdx: number | null = null;
    if (input.patternsEnabled && rawPat !== "") {
      const idx = /^\d+$/.test(rawPat) ? Number(rawPat) : NaN;
      if (!Number.isInteger(idx) || idx < 0 || idx >= input.patterns.length) {
        errors[`loc-${i}-pattern`] =
          v.pickPattern;
      } else {
        patternIdx = idx;
      }
    }

    let slabsHere = parsePositiveInt(loc.slabsHere);
    if (slabsHere === null && wholeBatchRow && typeof slabsTotal === "number") {
      slabsHere = slabsTotal;
    }
    // ТЗ №19 A2 — узор лежит в ОДНОЙ строке → пусто = весь узор здесь
    // (то же, что форма подставляет при выборе узора).
    if (slabsHere === null && patternIdx !== null && patternsAllValid) {
      slabsHere = soleLocationPatternSlabs(
        input.locations.map((l) =>
          input.patternsEnabled ? (l.pattern ?? "").trim() : "",
        ),
        i,
        (key) => patterns[Number(key)]?.slabs ?? null,
      );
    }
    const derivedPending =
      patternsPending && (patternIdx !== null || wholeBatchRow);
    if (slabsHere === null && slabsRequired && !derivedPending) {
      errors[`loc-${i}-slabsHere`] = v.slabsHereRequired;
    } else if (slabsHere === undefined) {
      errors[`loc-${i}-slabsHere`] = v.positiveInt;
    }

    // ТЗ №18 §5 — м² здесь: для строки с узором СЧИТАЕТСЯ из данных узора
    // (пропорционально его м², чтобы раскладка сходилась с ИТОГО копейка в
    // копейку — расчёт из габарита разошёлся бы с введённой площадью узора).
    // Для «весь приход» в партии с узорами — ручной ввод ОБЯЗАТЕЛЕН (без него
    // сверка м² невозможна). Без узоров — ручной ввод, как раньше (необязателен).
    let areaHereM2: number | null | undefined;
    if (
      input.patternsEnabled &&
      patternIdx !== null &&
      patternsAllValid &&
      typeof slabsHere === "number"
    ) {
      const p = patterns[patternIdx];
      areaHereM2 = shareAreaM2(p.areaM2, p.slabs, slabsHere);
    } else {
      areaHereM2 = parsePositiveDecimal(loc.areaHereM2);
      // §5 — единственная локация: вся площадь партии лежит здесь.
      if (
        areaHereM2 === null &&
        wholeBatchRow &&
        typeof areaTotalM2 === "number"
      ) {
        areaHereM2 = areaTotalM2;
      }
      // W7-A B8 — однородная партия в нескольких местах: пусто = авто,
      // м² здесь = плит здесь × м² одной плиты (площадь партии / плит).
      // Введённое руками — как ввели (сверка суммы ниже).
      if (
        areaHereM2 === null &&
        !input.patternsEnabled &&
        typeof slabsHere === "number" &&
        typeof slabsTotal === "number" &&
        typeof areaTotalM2 === "number"
      ) {
        areaHereM2 = shareAreaM2(areaTotalM2, slabsTotal, slabsHere);
      }
      if (areaHereM2 === undefined) {
        errors[`loc-${i}-areaHereM2`] = v.positiveDec;
      } else if (
        areaHereM2 === null &&
        input.patternsEnabled &&
        patternIdx === null &&
        rawPat === "" &&
        !(patternsPending && wholeBatchRow)
      ) {
        errors[`loc-${i}-areaHereM2`] =
          v.areaHereWhole;
        areaHereM2 = undefined;
      } else if (
        areaHereM2 === null &&
        !input.patternsEnabled &&
        slabsTotal === null
      ) {
        // «Партия без плит»: раскладка сверяется только по м² — поле нужно.
        errors[`loc-${i}-areaHereM2`] =
          v.areaHereByArea;
        areaHereM2 = undefined;
      }
    }

    const slabsOk =
      typeof slabsHere === "number" || (slabsHere === null && !slabsRequired);
    if (
      block &&
      slabsOk &&
      areaHereM2 !== undefined &&
      !errors[`loc-${i}-pattern`]
    ) {
      locations.push({
        block,
        landmark,
        slabsHere: slabsHere as number | null,
        areaHereM2,
        patternIdx,
      });
    } else {
      allRowsValid = false;
    }
  });

  // ТЗ №18 §4.2–4.3 — сверка раскладки (только когда все строки валидны:
  // сначала правим поля, потом пугаем «не сходится»).
  if (allRowsValid && locations.length === input.locations.length) {
    const sumSlabsLoc = locations.reduce((s, l) => s + (l.slabsHere ?? 0), 0);
    const sumAreaLoc = locations.reduce((s, l) => s + (l.areaHereM2 ?? 0), 0);

    if (input.patternsEnabled && patternsAllValid) {
      // §4.2 — по узору нельзя разложить больше, чем пришло.
      patterns.forEach((p, pi) => {
        const placed = locations
          .filter((l) => l.patternIdx === pi)
          .reduce((s, l) => s + (l.slabsHere ?? 0), 0);
        if (placed > p.slabs) {
          errors.locationsSum = v.patOverPlaced(p.description, placed, p.slabs);
        }
      });
      // §4.3 — раскладка должна сойтись с итогами (плиты И м²).
      if (
        !errors.locationsSum &&
        typeof slabsTotal === "number" &&
        typeof areaTotalM2 === "number"
      ) {
        if (sumSlabsLoc !== slabsTotal) {
          errors.locationsSum = v.slabsNotPlaced(sumSlabsLoc, slabsTotal);
        } else if (Math.abs(sumAreaLoc - areaTotalM2) > 0.01) {
          errors.locationsSum = v.areaMismatch(
            formatArea2(sumAreaLoc),
            formatArea2(areaTotalM2),
          );
        }
      }
    } else if (!input.patternsEnabled) {
      // Без узоров: сверяем то, что задано на партии (минимум одно есть).
      // W7-A B8 — м² сверяем, когда партия задана только площадью или когда
      // мест несколько и м² есть во всех строках (пустые посчитаны выше).
      if (typeof slabsTotal === "number" && sumSlabsLoc !== slabsTotal) {
        errors.locationsSum = v.slabsNotPlaced(sumSlabsLoc, slabsTotal);
      } else if (
        typeof areaTotalM2 === "number" &&
        (slabsTotal === null ||
          (locations.length > 1 && locations.every((l) => l.areaHereM2 !== null))) &&
        Math.abs(sumAreaLoc - areaTotalM2) > 0.01
      ) {
        errors.locationsSum = v.areaMismatch(
          formatArea2(sumAreaLoc),
          formatArea2(areaTotalM2),
        );
      }
    }
  }

  // ── G3 — отдельные плиты: свой размер (обязателен), толщина, заметка ──
  const separateSlabs: ValidSeparateSlab[] = [];
  const sepInput = input.separateSlabs ?? [];
  if (sepInput.length > MAX_SEPARATE_SLABS) {
    errors.separate = v.sepMax(MAX_SEPARATE_SLABS);
  }
  sepInput.slice(0, MAX_SEPARATE_SLABS).forEach((s, i) => {
    const l = parsePositiveInt(s.lengthMm ?? "");
    const w = parsePositiveInt(s.widthMm ?? "");
    if (typeof l !== "number") errors[`sep-${i}-length`] = v.patLength;
    if (typeof w !== "number") errors[`sep-${i}-width`] = v.patWidth;
    const th =
      (s.thicknessMm ?? "").trim() === "" ? null : parseThicknessCm(s.thicknessMm);
    if (th === undefined) errors[`sep-${i}-thickness`] = v.thicknessFormat;
    const note = (s.priceNote ?? "").trim();
    if (note.length > MAX_PRICE_NOTE) errors[`sep-${i}-priceNote`] = v.sepNoteLong(MAX_PRICE_NOTE);
    if (typeof l !== "number" || typeof w !== "number") return;
    const area = roundArea2(computeAreaM2(l, w, 1) ?? 0);
    if (area <= 0) {
      errors[`sep-${i}-length`] = v.areaMin;
      return;
    }
    if (th === undefined || note.length > MAX_PRICE_NOTE) return;
    separateSlabs.push({
      lengthMm: l,
      widthMm: w,
      thicknessMm: th,
      areaM2: area,
      priceNote: note || null,
    });
  });
  // Однородная партия с отдельными плитами хранится узорами (planIntakeStorage):
  // остальной части нужно число плит — одной площади мало.
  if (
    sepInput.length > 0 &&
    !input.patternsEnabled &&
    slabsTotal === null &&
    !errors.slabsTotal &&
    !errors.quantity
  ) {
    errors.slabsTotal = v.sepNeedSlabs;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    data: {
      stoneType: stoneType as ValidIntake["stoneType"],
      slabsTotal: slabsTotal as number | null,
      areaTotalM2: areaTotalM2 as number | null,
      areaManual,
      lengthMm,
      widthMm,
      thicknessMm,
      supplierNote: input.supplierNote.trim() || null,
      arrivedAt,
      locations,
      patterns,
      ...(separateSlabs.length > 0 ? { separateSlabs } : {}),
    },
  };
}
