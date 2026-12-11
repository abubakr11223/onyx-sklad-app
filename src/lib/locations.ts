// SK-1 — Локация партии (BatchLocation) правка/перемещение: TZ §5.7
// «отметить/изменить локацию». Складчик меняет block/landmark (и note) у уже
// существующей локации — это записывается как аудит MOVE. Здесь — ЧИСТЫЕ (без DB,
// без next, без new Date()) хелперы: валидация ввода и сборка delta-payload'а
// для MOVE. UI ga bog'liq narsa yo'q — bu funksiyalar server action'dan ham,
// kelajakdagi Telegram botdan ham chaqirilishi mumkin va alohida unit-testlanadi.
//
// SK-1b — реализовано ниже (отдельные чистые хелперы): добавление НОВОЙ локации
// (validateNewLocation), перенос количества между локациями одной партии
// (validateQtyMove) и локация на уровне плиты (validateSlabLocation).

import { normalizeBlockLetter } from "@/lib/block-letter";
import { parsePositiveDecimal, parsePositiveInt } from "@/lib/validators/intake";
import type { Locale } from "@/lib/i18n/locale";
import stockLabels from "@/i18n/stock-labels";

// ──────────────────── Sof helperlar (DB YO'Q — unit-test) ────────────────────

/** Локация после нормализации: block/landmark непусты, note → строка или null. */
export interface NormalizedLocation {
  block: string;
  landmark: string;
  note: string | null;
}

export interface LocationEditInput {
  block: string;
  landmark: string;
  note?: string | null;
}

export type ValidateLocationResult =
  | { ok: true; data: NormalizedLocation }
  | { ok: false; error: string };

/**
 * Правка локации: block и landmark — обязательны (после trim непусты), note —
 * необязателен (пустой/пробельный → null). Сообщения — русские (язык UI),
 * согласованы с остальными валидаторами. Сама строка НЕ мутируется — возвращаем
 * тримленные значения в data.
 */
export function validateLocationEdit(
  input: LocationEditInput,
  locale: Locale = "ru",
): ValidateLocationResult {
  const t = stockLabels[locale];
  // ТЗ №7 §2 (BUG-01) — единый алфавит/регистр буквы блока (кир/лат дубли).
  const block = normalizeBlockLetter(input.block);
  if (!block) return { ok: false, error: t.locBlockRequired };

  // ТЗ №18 §2 — ориентир НЕОБЯЗАТЕЛЕН: пусто = адрес до уровня блока
  // (см. NO_LANDMARK ниже). Блок остаётся обязательным.
  const landmark = input.landmark.trim();

  const note = input.note?.trim() || null;

  return { ok: true, data: { block, landmark, note } };
}

/**
 * Delta-payload для аудита MOVE: сравниваем before/after и складываем в
 * self-описывающую структуру `{ from: {...}, to: {...} }`, где показаны ТОЛЬКО
 * изменённые поля (block/landmark/note). Если ничего не поменялось — обе стороны
 * пустые ({}), что тоже честно фиксирует «MOVE без фактических изменений».
 * Чистая функция: никакого DB/времени внутри.
 */
export function buildMovePayload(
  before: NormalizedLocation,
  after: NormalizedLocation,
): Record<string, unknown> {
  const from: Record<string, unknown> = {};
  const to: Record<string, unknown> = {};

  (["block", "landmark", "note"] as const).forEach((field) => {
    if (before[field] !== after[field]) {
      from[field] = before[field];
      to[field] = after[field];
    }
  });

  return { from, to };
}

/**
 * MOVE-payload'да реальных изменений НЕТ? (пустая дельта `{from:{},to:{}}`).
 * Server action использует это, чтобы не писать бессмысленный аудит MOVE и не
 * трогать строку, когда «Сохранить» нажали без правок. Читаемо и тестируемо.
 */
export function isNoopMove(payload: Record<string, unknown>): boolean {
  const from = payload.from;
  return (
    from == null ||
    typeof from !== "object" ||
    Object.keys(from as Record<string, unknown>).length === 0
  );
}

// ─────────────── SK-1b (1): добавление НОВОЙ локации к партии ────────────────

/** Нормализованная новая локация: block/landmark непусты; qty — число или null. */
export interface NormalizedNewLocation {
  block: string;
  landmark: string;
  slabsHere: number | null;
  areaHereM2: number | null;
  note: string | null;
}

/** Сырой ввод формы: qty — строки («40», «12,5», ""), парсим тем же слоем. */
export interface NewLocationInput {
  block: string;
  landmark: string;
  slabsHere?: string | null;
  areaHereM2?: string | null;
  note?: string | null;
}

export type ValidateNewLocationResult =
  | { ok: true; data: NormalizedNewLocation }
  | { ok: false; error: string };

/**
 * Добавление локации к партии: block/landmark — обязательны (те же русские
 * сообщения, что у правки — «Укажите блок»/«Укажите ориентир»). slabsHere и
 * areaHereM2 — НЕОБЯЗАТЕЛЬНЫ: пусто → null; заданы → парсятся через общий слой
 * приёмки (parsePositiveInt/parsePositiveDecimal, поддержка «12,5» и верхние
 * пределы под Int4/Decimal(12,3)); неверное/отрицательное/переполнение →
 * ошибка. note — необязателен (пустой/пробельный → null). Чистая функция.
 */
export function validateNewLocation(
  input: NewLocationInput,
  locale: Locale = "ru",
): ValidateNewLocationResult {
  const t = stockLabels[locale];
  // ТЗ №7 §2 (BUG-01) — единый алфавит/регистр буквы блока (кир/лат дубли).
  const block = normalizeBlockLetter(input.block);
  if (!block) return { ok: false, error: t.locBlockRequired };

  // ТЗ №18 §2 — ориентир необязателен (см. validateLocationEdit).
  const landmark = input.landmark.trim();

  const slabsHere = parsePositiveInt(input.slabsHere ?? "");
  if (slabsHere === undefined) {
    return { ok: false, error: t.locSlabsInt };
  }

  const areaHereM2 = parsePositiveDecimal(input.areaHereM2 ?? "");
  if (areaHereM2 === undefined) {
    return { ok: false, error: t.locAreaPositive };
  }

  const note = input.note?.trim() || null;

  return { ok: true, data: { block, landmark, slabsHere, areaHereM2, note } };
}

// ────────── SK-1b (2): перенос количества между локациями (A→B) ──────────────

/** Нормализованный объём переноса: минимум одно из полей — положительное. */
export interface NormalizedQtyMove {
  qtySlabs: number | null;
  qtyAreaM2: number | null;
}

/** Сырой ввод переноса — строки формы. */
export interface QtyMoveInput {
  qtySlabs?: string | null;
  qtyAreaM2?: string | null;
}

/** Наличие в источнике (свежечитанная строка BatchLocation) — против чего сверяем. */
export interface QtyMoveSource {
  slabsHere: number | null;
  areaHereM2: number | null;
}

export type ValidateQtyMoveResult =
  | { ok: true; data: NormalizedQtyMove }
  | { ok: false; error: string };

/**
 * Перенос количества A→B в пределах ОДНОЙ партии. BatchLocation.slabsHere/
 * areaHereM2 — это физическое распределение, а НЕ вход формулы свободного
 * остатка §3 (batch totals − sold − adjusted), поэтому batch-lock ADR-007 здесь
 * не нужен: перенос remainder-нейтрален. Но локация не должна уйти в минус —
 * это проверяем против СВЕЖЕ прочитанного источника (в action под FOR UPDATE).
 *
 * Правила: хотя бы одно из qtySlabs/qtyAreaM2 — положительное число (иначе
 * «Укажите количество для переноса»); если задано qtySlabs — в источнике должно
 * быть неnull и ≥ qtySlabs («Недостаточно плит в источнике»); аналогично площадь
 * («Недостаточно площади в источнике»). Неверный формат числа → ошибка формата.
 */
export function validateQtyMove(
  input: QtyMoveInput,
  source: QtyMoveSource,
  locale: Locale = "ru",
): ValidateQtyMoveResult {
  const t = stockLabels[locale];
  const qtySlabs = parsePositiveInt(input.qtySlabs ?? "");
  if (qtySlabs === undefined) {
    return { ok: false, error: t.locSlabsInt };
  }

  const qtyAreaM2 = parsePositiveDecimal(input.qtyAreaM2 ?? "");
  if (qtyAreaM2 === undefined) {
    return { ok: false, error: t.locAreaPositive };
  }

  if (qtySlabs === null && qtyAreaM2 === null) {
    return { ok: false, error: t.locMoveQty };
  }

  if (qtySlabs !== null) {
    if (source.slabsHere === null || source.slabsHere < qtySlabs) {
      return { ok: false, error: t.locNotEnoughSlabs };
    }
  }

  if (qtyAreaM2 !== null) {
    if (source.areaHereM2 === null || source.areaHereM2 < qtyAreaM2) {
      return { ok: false, error: t.locNotEnoughArea };
    }
  }

  return { ok: true, data: { qtySlabs, qtyAreaM2 } };
}

/**
 * Сколько м² уходит вместе с плитами, когда кладовщик указал только плиты:
 * доля площади источника по числу плит (все плиты — вся площадь). Без этого
 * плиты переезжали, а их м² оставались на старом месте. null — площадь
 * источника неизвестна или плит там нет.
 */
export function areaForMovedSlabs(qtySlabs: number, source: QtyMoveSource): number | null {
  if (source.areaHereM2 === null || !source.slabsHere || source.slabsHere <= 0) return null;
  if (qtySlabs >= source.slabsHere) return source.areaHereM2;
  return Math.round(((source.areaHereM2 * qtySlabs) / source.slabsHere) * 1000) / 1000;
}

// ───────────────── SK-1b (3): локация на уровне ПЛИТЫ (Slab) ─────────────────

/** У Slab только block/landmark (обязательны), поля note НЕТ (schema). */
export interface SlabLocation {
  block: string;
  landmark: string;
}

export type ValidateSlabLocationResult =
  | { ok: true; data: SlabLocation }
  | { ok: false; error: string };

/**
 * Правка локации плиты: block/landmark — обязательны (те же русские сообщения).
 * Переиспользуем validateLocationEdit (без note) и отдаём только block/landmark,
 * чтобы не дублировать правила валидации. Чистая функция.
 */
export function validateSlabLocation(
  input: SlabLocation,
  locale: Locale = "ru",
): ValidateSlabLocationResult {
  const r = validateLocationEdit({ block: input.block, landmark: input.landmark }, locale);
  if (!r.ok) return r;
  return { ok: true, data: { block: r.data.block, landmark: r.data.landmark } };
}

// ─────────────────── ТЗ №17 §3.2 / §10.8 — формат адреса ────────────────────

/**
 * Единый формат адреса по всей системе: «Блок A1 · ориентир 5».
 *
 * ТЗ №17 §10.8 — «формат адреса одинаков в поиске, продаже, отгрузках,
 * разбитии». До этого в коде жили три варианта одновременно («Блок X,
 * ориентир Y», «Блок X, ор. Y», «блок X, ориентир Y»), и один и тот же адрес
 * выглядел по-разному на соседних экранах — складчик каждый раз перечитывал.
 *
 * Точка с запятой между «блоком» и «ориентиром» именно «·»: он визуально
 * разделяет две координаты сильнее запятой, а сам адрес часто стоит в строке,
 * где запятыми уже перечислено что-то другое (размеры, статус).
 */
export function formatLocation(
  block: string,
  landmark?: string | null,
  locale: Locale = "ru",
): string {
  const t = stockLabels[locale];
  // ТЗ №18 §3 — без ориентира выводим ТОЛЬКО блок: ни «· ориентир —», ни
  // пустого хвоста. «Блок A1» — это законченный адрес, а не обрезанный.
  // Место неизвестно (плита выделена из партии без локации — UNKNOWN_BLOCK):
  // словами, а не «Блок ? · ориентир ?».
  if (isUnknownBlock(block)) return t.noLocation;
  const lm = (landmark ?? "").trim();
  return lm && lm !== UNKNOWN_BLOCK ? t.blockLandmark(block, lm) : t.block(block);
}

/**
 * Значение Slab/Piece.block «место не указано». Колонка NOT NULL, а единица из
 * партии без локации (старые партии, перевод в поштучный учёт, шоурум, фото из
 * Telegram) всё равно должна завестись — ей пишется этот знак. На экран он
 * НЕ выводится: formatLocation даёт «локация не указана», поля формы — пусто.
 */
export const UNKNOWN_BLOCK = "?";

/** Блок не задан: пусто или UNKNOWN_BLOCK. */
export function isUnknownBlock(block: string | null | undefined): boolean {
  const b = (block ?? "").trim();
  return b === "" || b === UNKNOWN_BLOCK;
}

/**
 * Снимок адреса в строке отгрузки хранится по-русски («Блок A1 · ориентир 3»,
 * formatLocation без locale). Для узбекской накладной/списка — переводим
 * служебные слова, имя блока и ориентир оставляем как записано.
 */
export function localizeLocationSnapshot(snapshot: string, locale: Locale): string {
  const m = /^Блок (.+?)(?: · ориентир (.+))?$/.exec(snapshot.trim());
  // Старые снимки «Блок ? · ориентир ?» (место не было указано) — словами.
  if (m && isUnknownBlock(m[1])) return stockLabels[locale].noLocation;
  if (locale === "ru") return snapshot;
  return m ? formatLocation(m[1], m[2] ?? "", locale) : snapshot;
}

/** Снимок адреса говорит «место неизвестно» («Блок ?…»). */
export function isUnknownLocationSnapshot(snapshot: string | null | undefined): boolean {
  const m = /^Блок (.+?)(?: · ориентир (.+))?$/.exec((snapshot ?? "").trim());
  return !!m && isUnknownBlock(m[1]);
}

// ───────────────── ТЗ №18 — «локация без ориентира» ──────────────────
//
// Хранение: landmark = "" (пустая строка), НЕ null. Причина — колонки
// BatchLocation/Slab/Piece.landmark объявлены NOT NULL, и перевод их в
// nullable потянул бы миграцию на боевой базе плюс `string | null` в
// четырёх десятках мест чтения. Семантика от этого не страдает: пустая
// строка — единственное значение, которое справочник ориентиров никогда
// не выдаёт (номер ориентира не может быть пустым, см. addLandmark).
//
// Смысл значения: адрес известен ДО УРОВНЯ БЛОКА. Это нормальный рабочий
// случай (ориентиры внутри блока зав. складом расставляет постепенно), а
// не «недозаполненная форма».

/** Значение landmark, означающее «ориентир не указан» (ТЗ №18). */
export const NO_LANDMARK = "";

/** Указан ли ориентир (после trim). Пусто → адрес до уровня блока. */
export function hasLandmark(landmark: string | null | undefined): boolean {
  return (landmark ?? "").trim() !== "";
}
