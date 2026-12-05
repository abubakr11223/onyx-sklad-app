// Импорт из Excel — проверка строк по видам. Чистый модуль (без БД): то, что
// нужно из базы (существующие камни, телефоны, ошибки сетки склада),
// приходит готовым контекстом. Правила — те же, что у ручного ввода:
//   камни    — validateStoneEdit (название, порода, цена — как карточка вида);
//   остатки  — validateIntake (приёмка однородной партии с одной локацией);
//   клиенты  — validateNewClient + нормализация телефона из lib/clients.

import type { Locale } from "@/lib/i18n/locale";
import importDict from "@/i18n/import";
import priemka from "@/i18n/priemka";
import { parseMoneyField, validateStoneEdit } from "@/lib/stone-edit";
import {
  validateIntake,
  type IntakeInput,
  type ValidIntake,
} from "@/lib/validators/intake";
import { validateNewClient } from "@/lib/validators/sale-client";
import { normalizeClientPhone, type ClientType } from "@/lib/clients";
import { normalizeNumberCell, type SheetRecord } from "@/lib/import/columns";
import { todayTashkentISO } from "@/lib/datetime";

export type RowStatus = "add" | "exists" | "error";

/** Одна строка отчёта проверки (то, что видит владелец в таблице). */
export interface RowReport {
  row: number;
  status: RowStatus;
  /** Короткая подпись строки: название / камень · блок / имя · телефон. */
  label: string;
  /** Почему пропущена или ошибочна; null — будет добавлена. */
  reason: string | null;
}

export interface Validated<T> {
  reports: RowReport[];
  valid: (T & { row: number })[];
}

/** Ключ сравнения названий: без регистра, ё = е, пробелы схлопнуты. */
export function stoneNameKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
}

function v(rec: SheetRecord, key: string): string {
  return rec.values[key] ?? "";
}

function joinReasons(messages: string[]): string {
  return [...new Set(messages.filter(Boolean))].join("; ");
}

// ─────────────────────────────── Камни ───────────────────────────────

export interface ValidStoneRow {
  name: string;
  rockType: string;
  color: string | null;
  description: string | null;
  basePrice: number | null;
}

export function validateStoneRows(
  records: readonly SheetRecord[],
  ctx: { existingKeys: ReadonlySet<string> },
  locale: Locale = "ru",
): Validated<ValidStoneRow> {
  const t = importDict[locale].row;
  const pv = priemka[locale].val;
  const reports: RowReport[] = [];
  const valid: Validated<ValidStoneRow>["valid"] = [];
  const seen = new Map<string, number>();

  for (const rec of records) {
    const name = v(rec, "name");
    const label = name || "—";
    const res = validateStoneEdit({
      name,
      rockType: v(rec, "rockType"),
      color: v(rec, "color"),
      description: v(rec, "description"),
      basePrice: normalizeNumberCell(v(rec, "basePrice")),
      purchasePrice: "",
      properties: "",
    });
    if (!res.ok) {
      // Валидатор отдаёт первую ошибку; собираем все ошибки строки сразу,
      // чтобы не гонять файл по кругу.
      const messages: string[] = [];
      if (!name.trim()) messages.push(pv.newName);
      if (!v(rec, "rockType").trim()) messages.push(pv.newRockType);
      if (!parseMoneyField(normalizeNumberCell(v(rec, "basePrice"))).ok) {
        messages.push(pv.newBasePrice);
      }
      reports.push({ row: rec.row, status: "error", label, reason: joinReasons(messages) });
      continue;
    }
    const key = stoneNameKey(res.value.name);
    if (ctx.existingKeys.has(key)) {
      reports.push({ row: rec.row, status: "exists", label, reason: t.stoneExists });
      continue;
    }
    const first = seen.get(key);
    if (first !== undefined) {
      reports.push({ row: rec.row, status: "exists", label, reason: t.duplicateRow(first) });
      continue;
    }
    seen.set(key, rec.row);
    reports.push({ row: rec.row, status: "add", label, reason: null });
    valid.push({
      row: rec.row,
      name: res.value.name,
      rockType: res.value.rockType,
      color: res.value.color,
      description: res.value.description,
      basePrice: res.value.basePrice,
    });
  }
  return { reports, valid };
}

// ─────────────────────────────── Остатки ───────────────────────────────

export interface StoneRef {
  id: string;
  name: string;
  isArchived: boolean;
}

export interface ValidStockRow {
  stoneName: string;
  stoneTypeId: string;
  data: ValidIntake;
}

/** Самая ранняя принимаемая дата прихода. */
export const MIN_ARRIVAL_DATE = "2000-01-01";

export type ArrivalDateResult =
  | { ok: true; iso: string }
  | { ok: false; error: "format" | "future" | "tooOld" };

/**
 * «Дата прихода» из ячейки → «ГГГГ-ММ-ДД»; пусто → "" (приёмка поставит
 * сегодня). Принимает «05.12.2026», «5.12.2026» и «2026-12-05» (так
 * приходит настоящая дата-ячейка Excel, см. cellText). Несуществующая дата
 * (31.02), позже `today` (Ташкент) или раньше 2000 года — ошибка.
 */
export function parseArrivalDate(raw: string, today: string): ArrivalDateResult {
  const s = raw.trim();
  if (s === "") return { ok: true, iso: "" };
  let y: number;
  let m: number;
  let d: number;
  const dmy = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  const ymd = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (dmy) [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
  else if (ymd) [y, m, d] = [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])];
  else return { ok: false, error: "format" };
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return { ok: false, error: "format" };
  }
  const iso = date.toISOString().slice(0, 10);
  if (iso > today) return { ok: false, error: "future" };
  if (iso < MIN_ARRIVAL_DATE) return { ok: false, error: "tooOld" };
  return { ok: true, iso };
}

/** «2026-12-05» → «05.12.2026» (подпись строки в превью). */
function displayDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

/**
 * Строка остатков → форма приёмки (однородная партия, одна локация).
 * `arrivedAt` — уже проверенная дата «ГГГГ-ММ-ДД» (parseArrivalDate); пусто —
 * сегодня, как в ручной приёмке.
 */
export function stockIntakeInput(
  rec: SheetRecord,
  stoneTypeId: string,
  arrivedAt = "",
): IntakeInput {
  const area = normalizeNumberCell(v(rec, "area"));
  return {
    stoneTypeId,
    newStoneType: false,
    newName: "",
    newRockType: "",
    newColor: "",
    newDescription: "",
    newBasePrice: "",
    slabsTotal: normalizeNumberCell(v(rec, "slabs")),
    areaTotalM2: area,
    // Площадь указана — ручная (как ввёл человек); пусто — из плит × размера.
    areaManual: area !== "",
    lengthMm: normalizeNumberCell(v(rec, "length")),
    widthMm: normalizeNumberCell(v(rec, "width")),
    thicknessMm: normalizeNumberCell(v(rec, "thickness")),
    supplierNote: v(rec, "note"),
    arrivedAt,
    locations: [
      {
        block: v(rec, "block"),
        landmark: v(rec, "landmark"),
        slabsHere: "",
        areaHereM2: "",
        pattern: "",
      },
    ],
    patternsEnabled: false,
    patterns: [],
  };
}

export function validateStockRows(
  records: readonly SheetRecord[],
  ctx: {
    /** stoneNameKey → вид камня. */
    stones: ReadonlyMap<string, StoneRef>;
    /**
     * Ошибки сетки склада (validateLocationsAgainstGrid) по индексу записи:
     * ключи «loc-{i}-block» / «loc-{i}-landmark».
     */
    gridErrors: Readonly<Record<string, string>>;
    /** «Сегодня» (ГГГГ-ММ-ДД) для проверки даты прихода; по умолчанию — Ташкент. */
    today?: string;
  },
  locale: Locale = "ru",
): Validated<ValidStockRow> {
  const t = importDict[locale].row;
  const reports: RowReport[] = [];
  const valid: Validated<ValidStockRow>["valid"] = [];
  const today = ctx.today ?? todayTashkentISO();
  const arrivalErrors = {
    format: t.arrivedFormat,
    future: t.arrivedFuture,
    tooOld: t.arrivedTooOld,
  } as const;

  records.forEach((rec, i) => {
    const stoneRaw = v(rec, "stone");
    const block = v(rec, "block");
    const arrivedRaw = v(rec, "arrivedAt");
    const arrival = parseArrivalDate(arrivedRaw, today);
    const arrivedLabel = arrival.ok ? (arrival.iso ? displayDate(arrival.iso) : "") : arrivedRaw;
    const label = [stoneRaw || "—", block, arrivedLabel].filter(Boolean).join(" · ");
    const messages: string[] = [];

    let stone: StoneRef | null = null;
    if (!stoneRaw) {
      messages.push(t.stoneRequired);
    } else {
      stone = ctx.stones.get(stoneNameKey(stoneRaw)) ?? null;
      if (!stone) messages.push(t.stoneNotFound(stoneRaw));
      else if (stone.isArchived) {
        messages.push(t.stoneArchived(stone.name));
        stone = null;
      }
    }

    // Те же правила, что у формы приёмки; id-заглушка, если камень не найден,
    // — чтобы показать и остальные ошибки строки за один проход.
    const res = validateIntake(
      stockIntakeInput(rec, stone?.id ?? "-", arrival.ok ? arrival.iso : ""),
      locale,
    );
    if (!res.ok) {
      // Локация в строке одна и несёт весь объём партии: её «плит/м² здесь» и
      // сверка раскладки — лишь эхо ошибки количества, человеку их не показываем.
      for (const [key, msg] of Object.entries(res.errors)) {
        if (/^loc-0-(slabsHere|areaHereM2)$/.test(key) || key === "locationsSum") continue;
        messages.push(msg);
      }
    }
    if (block.trim()) {
      const g = ctx.gridErrors[`loc-${i}-block`] ?? ctx.gridErrors[`loc-${i}-landmark`];
      if (g) messages.push(g);
    }
    if (!arrival.ok) messages.push(arrivalErrors[arrival.error]);

    if (messages.length > 0 || !res.ok || !stone) {
      reports.push({ row: rec.row, status: "error", label, reason: joinReasons(messages) });
      return;
    }
    reports.push({ row: rec.row, status: "add", label, reason: null });
    valid.push({ row: rec.row, stoneName: stone.name, stoneTypeId: stone.id, data: res.data });
  });
  return { reports, valid };
}

// ─────────────────────────────── Клиенты ───────────────────────────────

/** «Частный» / «физ. лицо» / «B2C» / «Xususiy»… → тип; пусто → частный. */
export function parseClientType(raw: string): ClientType | null {
  const s = raw.trim().toLowerCase().replace(/ё/g, "е").replace(/[\s.\-‘’'`ʻʼ]+/g, "");
  if (s === "") return "B2C";
  const b2c = ["частный", "частное", "частноелицо", "физ", "физлицо", "физическоелицо", "b2c", "xususiy", "jismoniy", "jismoniyshaxs"];
  const b2b = ["компания", "юр", "юрлицо", "юридическоелицо", "организация", "фирма", "b2b", "kompaniya", "yuridik", "yuridikshaxs", "tashkilot"];
  if (b2c.includes(s)) return "B2C";
  if (b2b.includes(s)) return "B2B";
  return null;
}

/** «RU» / «русский» / «UZ» / «o‘zbek»… → язык документов; пусто → ru. */
export function parseDocLocale(raw: string): Locale | null {
  const s = raw.trim().toLowerCase().replace(/[\s.‘’'`ʻʼ]+/g, "");
  if (s === "") return "ru";
  if (["ru", "rus", "рус", "русский", "ruscha", "rustili"].includes(s)) return "ru";
  if (["uz", "uzb", "узб", "узбекский", "ozbek", "ozbekcha", "uzbek", "ozbektili"].includes(s)) return "uz";
  return null;
}

export interface ValidClientRow {
  name: string;
  type: ClientType;
  phone: string;
  locale: Locale;
  comment: string | null;
}

export function validateClientRows(
  records: readonly SheetRecord[],
  ctx: {
    /** Нормализованный телефон → имя существующего клиента. */
    existingPhones: ReadonlyMap<string, string>;
  },
  locale: Locale = "ru",
): Validated<ValidClientRow> {
  const t = importDict[locale].row;
  const reports: RowReport[] = [];
  const valid: Validated<ValidClientRow>["valid"] = [];
  const seen = new Map<string, number>();

  for (const rec of records) {
    const name = v(rec, "name");
    const phoneRaw = v(rec, "phone");
    const label = [name || "—", phoneRaw].filter(Boolean).join(" · ");
    const messages: string[] = [];

    const type = parseClientType(v(rec, "type"));
    if (!type) messages.push(t.clientType);
    const docLocale = parseDocLocale(v(rec, "locale"));
    if (!docLocale) messages.push(t.clientLocale);
    const res = validateNewClient({ name, type: type ?? "B2C", phone: phoneRaw }, locale);
    if (!res.ok) messages.push(...Object.values(res.errors));

    if (messages.length > 0 || !res.ok || !type || !docLocale) {
      reports.push({ row: rec.row, status: "error", label, reason: joinReasons(messages) });
      continue;
    }
    const key = normalizeClientPhone(res.data.phone);
    const existing = ctx.existingPhones.get(key);
    if (existing !== undefined) {
      reports.push({ row: rec.row, status: "exists", label, reason: t.clientExists(existing) });
      continue;
    }
    const first = seen.get(key);
    if (first !== undefined) {
      reports.push({ row: rec.row, status: "exists", label, reason: t.duplicateRow(first) });
      continue;
    }
    seen.set(key, rec.row);
    reports.push({ row: rec.row, status: "add", label, reason: null });
    valid.push({
      row: rec.row,
      name: res.data.name,
      type: res.data.type,
      phone: res.data.phone,
      locale: docLocale,
      comment: v(rec, "note") || null,
    });
  }
  return { reports, valid };
}
