// Русские подписи журнала действий (/istoriya). Чистый модуль без БД и Next —
// вынесен из страницы, чтобы `src/tests/history-labels.test.ts` мог сверять его
// с `AuditAction` в схеме Prisma.
//
// Зачем сверка. ТЗ №15 §7.9 требует «все действия в Истории». Формально это
// выполнялось: SHIPMENT_CONFIRM, SHOWROOM_SEND и SAMPLE_* писались в AuditLog.
// Но подписи для них не было, и журнал показывал сырой enum — читать его было
// нельзя. Ошибка тихая: новый член enum'а ничего не ломает, просто появляется
// английское слово в русском интерфейсе. Тест закрывает именно этот зазор.

import type { Locale } from "@/lib/i18n/locale";
import istoriya from "@/i18n/istoriya";
import leadsDict from "@/i18n/leads";
import { formatTashkentDate } from "@/lib/datetime";
import { formatMoney } from "@/lib/money";

/** AuditAction (schema §1.10) → русская подпись действия. Строки — src/i18n/istoriya.ts. */
export const ACTION_RU: Record<string, string> = istoriya.ru.action;

/** AuditLog.entityType (свободная строка «Batch»/«Slab»/…) → русская подпись. */
export const ENTITY_RU: Record<string, string> = istoriya.ru.entity;

export type HistoryBadgeVariant = "success" | "warning" | "danger" | "neutral";

/** Действия, где badge несёт «настроение» (продажа — успех, разбитие — риск). */
export const ACTION_VARIANT: Record<string, HistoryBadgeVariant> = {
  SALE: "success",
  RESERVE: "success",
  BREAK: "warning",
  SPLIT: "warning",
  RESERVE_EXPIRE: "warning",
  RESERVE_CANCEL: "neutral",
  RETURN: "warning",
  ADJUSTMENT: "warning",
  SAMPLE_ISSUE: "warning", // камень ушёл со склада, но не продан — держим на виду
  SAMPLE_RETURN: "success",
  SAMPLE_SELL: "success",
  SHIPMENT_CONFIRM: "success",
  SHOWROOM_SEND: "warning",
  SHOWROOM_RETURN: "success",
  RETURN_ACCEPT: "success",
  BACKUP: "success",
  // Выгрузка всей базы — редкое и крупное действие: держим на виду,
  // чтобы чужая строчка в журнале сразу бросалась в глаза.
  EXPORT: "warning",
  IMPORT: "success",
  // Тендер T-09 — выгрузка отчёта в Excel/PDF.
  REPORT_EXPORT: "neutral",
  WRITE_OFF: "danger",
  DEFECT_ADD: "warning",
};

/** Подпись действия; неизвестное — как есть (лучше сырой код, чем пустота). */
export function actionLabelRu(action: string, locale: Locale = "ru"): string {
  return (istoriya[locale].action as Record<string, string>)[action] ?? action;
}

/** Подпись сущности; неизвестная — как есть. */
export function entityLabelRu(entityType: string, locale: Locale = "ru"): string {
  return (istoriya[locale].entity as Record<string, string>)[entityType] ?? entityType;
}

/** Вариант badge; по умолчанию нейтральный. */
export function actionVariant(action: string): HistoryBadgeVariant {
  return ACTION_VARIANT[action] ?? "neutral";
}

/**
 * Запись SHIPMENT_CONFIRM, которая НЕ подтверждение выдачи: при продаже
 * задача отгрузки уходит складчикам в Telegram и пишется тем же действием
 * (payload.event = "telegram_task_dispatch"). В журнале это «Отгрузка
 * создана», иначе у каждой отгруженной продажи было две «Отгрузки».
 * Enum AuditAction не меняем — различаем по payload.
 */
export function isShipmentCreatedRow(row: Pick<HistoryRow, "action" | "payload">): boolean {
  if (row.action !== "SHIPMENT_CONFIRM") return false;
  const p = row.payload;
  return (
    typeof p === "object" &&
    p !== null &&
    (p as Record<string, unknown>).event === "telegram_task_dispatch"
  );
}

/** Подпись действия КОНКРЕТНОЙ записи (учитывает payload, см. выше). */
export function historyActionLabel(
  row: Pick<HistoryRow, "action" | "payload">,
  locale: Locale = "ru",
): string {
  if (isShipmentCreatedRow(row)) return istoriya[locale].shipmentCreated;
  return actionLabelRu(row.action, locale);
}

/** Вариант badge КОНКРЕТНОЙ записи: «создана» — нейтральный, не «успех». */
export function historyActionVariant(
  row: Pick<HistoryRow, "action" | "payload">,
): HistoryBadgeVariant {
  if (isShipmentCreatedRow(row)) return "neutral";
  return actionVariant(row.action);
}

// ───────────────────── ТЗ №19 E2 — содержание записи ─────────────────────
//
// «Отгрузка #cmvhvsy1» не говорит, что и сколько. Журнал — инструмент контроля
// (ТЗ №14 §3.2: правка количества — чувствительная операция), поэтому каждая
// строка показывает объект, количество, узор, локацию, а правки — «было → стало».
// Формат: «Травертин Классик · 6 пл. / 24,69 м² · 2 узора · A1, A2».
//
// Payload'ы читаются ТОЛЕРАНТНО: старые записи писались без части полей, новые
// поля добавляются по ходу ТЗ. Нет поля — сегмент просто не выводится, строка
// не ломается. Имена камня/клиента/узора, которых нет в payload, приходят из
// `HistoryLookups` — их страница собирает пакетными запросами (без N+1).

export type HistoryShipmentLineInfo = {
  id: string;
  stoneName: string | null;
  patternLabel: string | null;
  location: string | null;
  unitLabel: string | null;
};

export type HistoryShipmentInfo = {
  clientName: string | null;
  lines: HistoryShipmentLineInfo[];
};

export type HistorySampleInfo = {
  stoneName: string | null;
  clientName: string | null;
  unitLabel: string | null;
  patternLabel: string | null;
  qtySlabs: number | null;
  qtyAreaM2: number | null;
};

/** Справочники для журнала. Все необязательны — нет карты, нет и сегмента. */
export type HistoryLookups = {
  batches?: Map<string, { stoneName: string | null }>;
  slabs?: Map<string, { stoneName: string | null; label: string }>;
  pieces?: Map<string, { stoneName: string | null }>;
  /** batchPatternId → описание узора («ТЕСТ светлый 2см»). */
  patterns?: Map<string, string>;
  clients?: Map<string, string>;
  /** saleRecordId → имя покупателя (возврат, продажа образца). */
  sales?: Map<string, { customerName: string }>;
  locations?: Map<
    string,
    { stoneName: string | null; block: string; landmark: string }
  >;
  shipments?: Map<string, HistoryShipmentInfo>;
  samples?: Map<string, HistorySampleInfo>;
  /**
   * ТЗ №21 А8 — вид камня для записей без собственного формата
   * (Фотозапрос, Текстура 3D): entityId → название вида.
   */
  entityStones?: Map<string, string>;
};

export type HistoryRow = {
  action: string;
  entityType: string;
  entityId: string;
  payload: unknown;
};

export type HistoryDescription = {
  /** Основная строка без названия действия (его несёт badge). */
  summary: string;
  /** Правки «Поле: было → стало» — по одной на строку. */
  changes: string[];
};

/** Id, которые нужно разрешить в имена (страница грузит их пакетно). */
export type HistoryRefs = {
  batchIds: Set<string>;
  slabIds: Set<string>;
  pieceIds: Set<string>;
  patternIds: Set<string>;
  clientIds: Set<string>;
  saleIds: Set<string>;
  locationIds: Set<string>;
  shipmentIds: Set<string>;
  sampleIds: Set<string>;
};

type Rec = Record<string, unknown>;

function asRec(v: unknown): Rec | null {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Rec)
    : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** Число из number | Decimal-строки («24.690»); иначе null. */
function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.trim().replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function firstNum(rec: Rec, keys: string[]): number | null {
  for (const k of keys) {
    const n = num(rec[k]);
    if (n !== null) return n;
  }
  return null;
}

function firstStr(rec: Rec, keys: string[]): string | null {
  for (const k of keys) {
    const s = str(rec[k]);
    if (s) return s;
  }
  return null;
}

const NUM_RU = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

/** «24,69» — запятая, до 2 знаков, обычные пробелы в разрядах. */
export function formatQtyNumber(n: number): string {
  return NUM_RU.format(n).replace(/[  ]/g, " ");
}

/** «6 пл. / 24,69 м²», «6 пл.», «24,69 м²» или null. Нули не показываем. */
export function formatHistoryQty(
  slabs: number | null,
  areaM2: number | null,
  locale: Locale = "ru",
): string | null {
  const t = istoriya[locale];
  const parts: string[] = [];
  if (slabs !== null && slabs !== 0) parts.push(t.slabsQty(formatQtyNumber(slabs)));
  if (areaM2 !== null && areaM2 !== 0) parts.push(`${formatQtyNumber(areaM2)} ${t.m2}`);
  return parts.length ? parts.join(" / ") : null;
}

/** 1 узор · 2 узора · 5 узоров. */
export function patternCountRu(n: number, locale: Locale = "ru"): string {
  if (locale !== "ru") return istoriya[locale].patterns(n);
  const m10 = n % 10;
  const m100 = n % 100;
  const word =
    m10 === 1 && m100 !== 11
      ? "узор"
      : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)
        ? "узора"
        : "узоров";
  return `${n} ${word}`;
}

/**
 * Снимок локации («Блок A1 · ориентир у ворот», см. formatLocation) → коротко
 * для журнала: «A1 (у ворот)». Другой формат — как есть.
 */
export function shortLocation(raw: string | null): string | null {
  const s = str(raw);
  if (!s) return null;
  const m = /^Блок\s+(.+?)(?:\s+·\s+ориентир\s+(.+))?$/.exec(s);
  if (!m) return s;
  return m[2] ? `${m[1]} (${m[2]})` : m[1];
}

function blockWithLandmark(block: unknown, landmark: unknown): string | null {
  const b = str(block);
  if (!b) return null;
  const lm = str(landmark);
  return lm && lm !== "—" ? `${b} (${lm})` : b;
}

function uniq(xs: (string | null)[]): string[] {
  return [...new Set(xs.filter((x): x is string => !!x))];
}

/** Камень/ярлык единицы по entityType+entityId (и id из payload). */
function resolveUnit(
  row: HistoryRow,
  p: Rec,
  lk: HistoryLookups,
  L: Locale,
): { stoneName: string | null; unitLabel: string | null } {
  let stoneName = str(p.stoneName);
  let unitLabel = str(p.slabLabel);
  const slabId =
    row.entityType === "Slab" ? row.entityId : str(p.slabId);
  const pieceId =
    row.entityType === "Piece" ? row.entityId : str(p.pieceId);
  const batchId =
    row.entityType === "Batch" ? row.entityId : str(p.batchId);
  if (slabId) {
    const s = lk.slabs?.get(slabId);
    if (s) {
      stoneName ??= s.stoneName;
      // Справочник знает плиту целиком («Плита №3 · 276×148 см · ONX-…») —
      // он важнее голого номера из payload (номера повторяются между партиями).
      unitLabel = s.label;
    }
  }
  if (pieceId) {
    const pc = lk.pieces?.get(pieceId);
    if (pc) stoneName ??= pc.stoneName;
    if (row.entityType === "Piece") unitLabel ??= istoriya[L].pieceOrOffcut;
  }
  if (batchId) stoneName ??= lk.batches?.get(batchId)?.stoneName ?? null;
  if (row.entityType === "BatchLocation") {
    stoneName ??= lk.locations?.get(row.entityId)?.stoneName ?? null;
  }
  return { stoneName, unitLabel };
}

function patternLabelOf(p: Rec, lk: HistoryLookups): string | null {
  const own = firstStr(p, ["patternLabel", "patternDescription"]);
  if (own) return own;
  const id = str(p.batchPatternId);
  return id ? (lk.patterns?.get(id) ?? null) : null;
}

function clientOf(p: Rec, lk: HistoryLookups): string | null {
  const name = firstStr(p, ["customerName", "clientName"]);
  if (name) return name;
  const id = str(p.clientId);
  if (id) {
    const c = lk.clients?.get(id);
    if (c) return c;
  }
  const saleId = firstStr(p, ["saleId", "saleRecordId"]);
  return saleId ? (lk.sales?.get(saleId)?.customerName ?? null) : null;
}

/** Сегменты через « · », клиент — хвостом « → Тимур». */
function join(segments: (string | null)[], client?: string | null): string {
  const body = segments.filter((s): s is string => !!s).join(" · ");
  if (!client) return body;
  return body ? `${body} → ${client}` : `→ ${client}`;
}

// ── правки «было → стало» ──


function changeValue(field: string, v: unknown, L: Locale): string {
  if (v === null || v === undefined || v === "") return "—";
  if (field === "locations" && typeof v === "string") {
    // «A|1|6|24.6|pid;B||2||» (batch-edit.ts) → «A (1): 6 пл.; B: 2 пл.»
    return v
      .split(";")
      .filter(Boolean)
      .map((row) => {
        const [b, lm, sl, ar] = row.split("|");
        const where = blockWithLandmark(b, lm) ?? "?";
        const q = formatHistoryQty(num(sl), num(ar), L);
        return q ? `${where}: ${q}` : where;
      })
      .join("; ");
  }
  if (typeof v === "number") return formatQtyNumber(v);
  if (typeof v === "boolean") return v ? istoriya[L].yes : istoriya[L].no;
  return String(v);
}

/** Одна правка: «Плиты: 6 → 5», «Узор «светлый»: плиты 3 → 2». */
export function formatFieldChange(
  change: { field: string; old: unknown; new: unknown },
  lk: HistoryLookups = {},
  locale: Locale = "ru",
): string {
  const t = istoriya[locale];
  const fieldLabel = (k: string): string =>
    (t.field as Record<string, string>)[k] ?? k;
  const pm = /^pattern\.([^.]+)\.(.+)$/.exec(change.field);
  let label: string;
  let valueField = change.field;
  if (pm) {
    const desc = lk.patterns?.get(pm[1]);
    valueField = pm[2];
    label = `${t.patternWord}${desc ? ` «${desc}»` : ""}: ${fieldLabel(pm[2])}`;
  } else {
    label = fieldLabel(change.field);
  }
  return `${label}: ${changeValue(valueField, change.old, locale)} → ${changeValue(valueField, change.new, locale)}`;
}

/** {from:{block,landmark}, to:{…}} (buildMovePayload) → правки. */
function fromToChanges(p: Rec, L: Locale): string[] {
  const from = asRec(p.from);
  const to = asRec(p.to);
  if (!from || !to) return [];
  const keys = uniq([...Object.keys(from), ...Object.keys(to)]).filter(
    (k) => k !== "locationId",
  );
  return keys.map((k) =>
    formatFieldChange({ field: k, old: from[k] ?? null, new: to[k] ?? null }, {}, L),
  );
}

// ── по действиям ──

function describeIntake(
  row: HistoryRow,
  p: Rec,
  lk: HistoryLookups,
  L: Locale,
): HistoryDescription {
  const { stoneName } = resolveUnit(row, p, lk, L);
  const patterns = Array.isArray(p.patterns) ? p.patterns.map(asRec) : [];
  const sumPat = (k: string) =>
    patterns.length
      ? patterns.reduce<number | null>((acc, pt) => {
          const n = pt ? num(pt[k]) : null;
          return n === null ? acc : (acc ?? 0) + n;
        }, null)
      : null;
  const slabs = firstNum(p, ["slabsTotal", "slabs", "qtySlabs"]) ?? sumPat("slabs");
  const area = firstNum(p, ["areaTotalM2", "areaM2", "qtyAreaM2"]) ?? sumPat("areaM2");
  const patternCount = firstNum(p, ["patternCount", "patternsCount"]) ??
    (patterns.length || null);
  const blocksRaw = Array.isArray(p.locationBlocks)
    ? p.locationBlocks
    : Array.isArray(p.blocks)
      ? p.blocks
      : null;
  const blocks = blocksRaw
    ? uniq(blocksRaw.map(str))
    : Array.isArray(p.locations)
      ? uniq(p.locations.map((l) => str(asRec(l)?.block)))
      : uniq([shortLocation(str(p.location))]);
  return {
    summary: join([
      stoneName,
      formatHistoryQty(slabs, area, L),
      patternCount ? patternCountRu(patternCount, L) : null,
      blocks.length ? blocks.join(", ") : null,
    ]),
    changes: [],
  };
}

function describeSale(
  row: HistoryRow,
  p: Rec,
  lk: HistoryLookups,
  L: Locale,
): HistoryDescription {
  const { stoneName, unitLabel } = resolveUnit(row, p, lk, L);
  const client = clientOf(p, lk);
  const lines = Array.isArray(p.lines)
    ? p.lines.map(asRec).filter((l): l is Rec => l !== null)
    : [];
  if (lines.length > 0) {
    const parts = lines.map((l) =>
      join([
        patternLabelOf(l, lk),
        formatHistoryQty(
          firstNum(l, ["qtySlabs", "qtyOrderedSlabs"]),
          firstNum(l, ["qtyAreaM2", "qtyOrderedAreaM2"]), L,
        ),
        shortLocation(str(l.location) ?? str(l.locationSnapshot)),
      ]),
    );
    return {
      summary: join([stoneName, parts.filter(Boolean).join(" + ") || null], client),
      changes: [],
    };
  }
  return {
    summary: join(
      [
        stoneName,
        row.entityType === "Batch" ? patternLabelOf(p, lk) : unitLabel,
        formatHistoryQty(num(p.qtySlabs), num(p.qtyAreaM2), L),
      ],
      client,
    ),
    changes: [],
  };
}

function describeShipment(
  row: HistoryRow,
  p: Rec,
  lk: HistoryLookups,
  L: Locale,
): HistoryDescription {
  const t = istoriya[L];
  const ship = lk.shipments?.get(row.entityId);
  const lineId = str(p.lineId);
  const line =
    (lineId ? ship?.lines.find((l) => l.id === lineId) : undefined) ??
    (ship && ship.lines.length === 1 ? ship.lines[0] : undefined);
  const event = str(p.event);
  const stoneName =
    line?.stoneName ??
    resolveUnit(row, p, lk, L).stoneName ??
    (ship ? uniq(ship.lines.map((l) => l.stoneName)).join(", ") || null : null);
  if (event === "shipment_fact_photo") {
    return { summary: join([stoneName, line?.unitLabel ?? null, t.factPhoto]), changes: [] };
  }
  if (event === "telegram_task_dispatch") {
    const ok = p.delivered === true;
    return {
      summary: join([stoneName, ok ? t.tgSent : t.tgFailed]),
      changes: [],
    };
  }
  return {
    summary: join(
      [
        stoneName,
        line?.patternLabel ?? null,
        line?.unitLabel ?? null,
        formatHistoryQty(num(p.addSlabs), num(p.addArea), L),
        shortLocation(line?.location ?? null),
        p.fully === true ? t.fully : null,
      ],
      ship?.clientName ?? null,
    ),
    changes: [],
  };
}

function describeSample(
  row: HistoryRow,
  p: Rec,
  lk: HistoryLookups,
  L: Locale,
): HistoryDescription {
  const s = lk.samples?.get(row.entityId);
  const unit = resolveUnit(row, p, lk, L);
  return {
    summary: join(
      [
        s?.stoneName ?? unit.stoneName,
        s?.patternLabel ?? null,
        s?.unitLabel ?? unit.unitLabel,
        formatHistoryQty(s?.qtySlabs ?? null, s?.qtyAreaM2 ?? null, L),
      ],
      s?.clientName ?? clientOf(p, lk),
    ),
    changes: [],
  };
}

function describeMove(
  row: HistoryRow,
  p: Rec,
  lk: HistoryLookups,
  L: Locale,
): HistoryDescription {
  const t = istoriya[L];
  const { stoneName, unitLabel } = resolveUnit(row, p, lk, L);
  const created = asRec(p.created);
  if (created) {
    return {
      summary: join([
        stoneName,
        t.newLocation(blockWithLandmark(created.block, created.landmark) ?? "").trim(),
        formatHistoryQty(num(created.slabsHere), num(created.areaHereM2), L),
      ]),
      changes: [],
    };
  }
  const from = asRec(p.from);
  const to = asRec(p.to);
  const qty = formatHistoryQty(num(p.qtySlabs), num(p.qtyAreaM2), L);
  if (from && to && qty) {
    // Перенос количества между локациями (moveBetweenLocations).
    return {
      summary: join([
        stoneName,
        qty,
        `${blockWithLandmark(from.block, from.landmark) ?? "?"} → ${blockWithLandmark(to.block, to.landmark) ?? "?"}`,
      ]),
      changes: [],
    };
  }
  const loc = row.entityType === "BatchLocation" ? lk.locations?.get(row.entityId) : undefined;
  return {
    summary: join([stoneName, unitLabel, loc ? blockWithLandmark(loc.block, loc.landmark) : null]),
    changes: fromToChanges(p, L),
  };
}

function describeAdjustment(
  row: HistoryRow,
  p: Rec,
  lk: HistoryLookups,
  L: Locale,
): HistoryDescription {
  const t = istoriya[L];
  const kind = str(p.kind);
  if (kind === "KARTA_BLOCK_RENAME") {
    return {
      summary: t.blockRename(str(p.from) ?? "?", str(p.to) ?? "?"),
      changes: [],
    };
  }
  const { stoneName, unitLabel } = resolveUnit(row, p, lk, L);
  const changes = Array.isArray(p.changes)
    ? p.changes
        .map(asRec)
        .filter((c): c is Rec => c !== null && typeof c.field === "string")
        .map((c) => formatFieldChange({ field: c.field as string, old: c.old, new: c.new }, lk, L))
    : [];
  // Старый/иной формат корректировки: delta по количеству.
  const delta = formatHistoryQty(
    firstNum(p, ["deltaSlabs", "slabsDelta"]),
    firstNum(p, ["deltaAreaM2", "areaDelta"]), L,
  );
  return {
    summary:
      join([stoneName, unitLabel, delta ? t.delta(delta) : null]) ||
      fallbackTarget(row, p, {}, L),
    changes,
  };
}

function describeStatusChange(
  row: HistoryRow,
  p: Rec,
  lk: HistoryLookups,
  L: Locale,
): HistoryDescription {
  const t = istoriya[L];
  if (str(p.kind) === "botchange.apply") {
    // Бот директора: что изменили и кто подтвердил (сама правка — отдельной записью рядом).
    const lines = Array.isArray(p.lines) ? p.lines.filter((x): x is string => typeof x === "string") : [];
    const by = Array.isArray(p.confirmedBy) ? p.confirmedBy.filter((x): x is string => typeof x === "string") : [];
    return {
      summary: str(p.title) ?? "",
      changes: [`Через бота директора. Запросил(а): ${str(p.requestedBy) ?? "—"}; подтвердили: ${by.join(", ") || "—"}`, ...lines],
    };
  }
  const { stoneName, unitLabel } = resolveUnit(row, p, lk, L);
  const nc = asRec(p.needsCheck);
  if (nc) {
    return {
      summary: join([
        stoneName,
        unitLabel,
        nc.to === true ? t.markedCheck : t.checkCleared,
      ]),
      changes: [],
    };
  }
  const kind = str(p.kind);
  if (kind === "stonetype.edit") {
    return { summary: join([str(p.name) ?? stoneName, t.stoneTypeEdited]), changes: [] };
  }
  if (kind === "stonetype.pricehint") {
    // ТЗ №20 H — «Ориентир цены» (было → стало).
    return {
      summary: join([str(p.name) ?? stoneName, t.priceHint]),
      changes: [
        formatFieldChange(
          {
            field: t.priceHintField,
            old: str(p.from) ?? t.notSet,
            new: str(p.to) ?? t.notSet,
          },
          {},
          L,
        ),
      ],
    };
  }
  if (kind === "stonetype.catalog") {
    // ТЗ №20 I (§10.1) — флаг «Показывать в каталоге».
    return {
      summary: join([
        str(p.name) ?? stoneName,
        p.to === true ? t.catalogShown : t.catalogHidden,
      ]),
      changes: [],
    };
  }
  if (kind && kind.startsWith("collection.")) {
    // ТЗ №20 I (§10.3) — подборки: создание, камни, «Нравится», закрытие.
    const title = str(p.title) ? `«${str(p.title)}»` : null;
    const stone = join([str(p.stoneName), str(p.stoneCode)]) || null;
    return {
      summary: join([t.collection[kind] ?? t.collectionChanged, title, stone], str(p.clientName)),
      changes: [],
    };
  }
  if (kind === "lead.qr_create") {
    // ТЗ №20 H (§9.2) — заявка клиента с карточки по QR.
    return {
      summary: join([
        t.leadQr,
        str(p.stoneName),
        str(p.code),
        str(p.clientName),
        // ТЗ №20 I — заявка со страницы подборки.
        str(p.collectionTitle) ? t.fromCollection(str(p.collectionTitle) ?? "") : null,
        p.leadTime === true ? t.leadKind["lead.leadtime_request"] : null,
      ]),
      changes: [],
    };
  }
  if (kind === "lead.reserve" || kind === "lead.decline") {
    // Запрос брони партнёра: менеджер поставил бронь / отклонил с причиной.
    const reason = str(p.reason);
    return {
      summary: join([
        t.leadKind[kind],
        kind === "lead.reserve" ? extendedToOf(p, L) : null,
        reason === "occupied" ? t.leadOccupied : reason,
      ]),
      changes: [],
    };
  }
  if (kind === "lead.claim") {
    // ТЗ №20 H — «Менеджер связался» в Telegram: первый нажавший — ответственный.
    return {
      summary: join([t.leadClaim, str(p.managerName)]),
      changes: [],
    };
  }
  if (kind === "stonetype.minstock") {
    // ТЗ №20 C — порог «Минимальный остаток».
    const label = str(p.label);
    return {
      summary: join([
        str(p.name) ?? stoneName,
        label ? t.minStock(label) : t.minStockCleared,
      ]),
      changes: [],
    };
  }
  // Статус заявки — словом («Закрыта»), а не кодом из базы (CLOSED).
  const leadStatuses = leadsDict[L].status as Record<string, string>;
  const leadStatus = (v: unknown): unknown =>
    row.entityType === "Lead" && typeof v === "string" ? (leadStatuses[v] ?? v) : v;
  const changes =
    str(p.from) !== null || str(p.to) !== null
      ? [
          formatFieldChange(
            { field: t.statusField, old: leadStatus(p.from), new: leadStatus(p.to) },
            {},
            L,
          ),
        ]
      : [];
  return {
    summary: join([stoneName, unitLabel]) || fallbackTarget(row, p, {}, L),
    changes,
  };
}

/**
 * Для действий без собственного формата. ТЗ №21 А8: служебный id
 * («#cmvhvqkr») пользователю не показываем — «Фотозапрос · Травертин»,
 * а если вид камня неизвестен — просто «Фотозапрос».
 */
function fallbackTarget(row: HistoryRow, p: Rec, lk: HistoryLookups, L: Locale): string {
  const stone = str(p.stoneName);
  if (stone) return stone;
  const slab = str(p.slabLabel);
  if (slab) return slab;
  const customer = str(p.customerName);
  if (customer) return istoriya[L].client(customer);
  const entityStone = lk.entityStones?.get(row.entityId);
  return entityStone
    ? `${entityLabelRu(row.entityType, L)} · ${entityStone}`
    : entityLabelRu(row.entityType, L);
}

/** RESERVE_EXTEND: «до 12.12.2026» — новый срок брони из payload. */
function extendedToOf(p: Rec, L: Locale): string | null {
  const iso = str(p.expiresAt);
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : istoriya[L].extendedTo(formatTashkentDate(d));
}

/**
 * Содержание записи журнала (ТЗ №19 E2). Pure: payload + справочники.
 * Не бросает на любом payload — худший случай прежний «Партия #a1b2c3d4».
 */
export function describeHistoryEntry(
  row: HistoryRow,
  lk: HistoryLookups = {},
  locale: Locale = "ru",
): HistoryDescription {
  const t = istoriya[locale];
  const L = locale;
  const p = asRec(row.payload) ?? {};
  let d: HistoryDescription;
  switch (row.action) {
    case "INTAKE":
      d = describeIntake(row, p, lk, locale);
      break;
    case "SALE":
      d = describeSale(row, p, lk, locale);
      break;
    case "SHIPMENT_CONFIRM":
      d = describeShipment(row, p, lk, locale);
      break;
    case "SAMPLE_ISSUE":
    case "SAMPLE_RETURN":
    case "SAMPLE_SELL":
    case "SAMPLE_EXTEND":
      d = describeSample(row, p, lk, locale);
      break;
    case "MOVE":
      d = describeMove(row, p, lk, locale);
      break;
    case "ADJUSTMENT":
      d = describeAdjustment(row, p, lk, locale);
      break;
    case "STATUS_CHANGE":
      d = describeStatusChange(row, p, lk, locale);
      break;
    case "IMPORT": {
      // Импорт из Excel: «Остатки · ostatki.xlsx · добавлено 120 · пропущено 3 (…)».
      const added = num(p.added) ?? 0;
      const exists = num(p.exists) ?? 0;
      const errors = num(p.errors) ?? 0;
      d = {
        summary: join([
          t.importKind[str(p.kind) ?? ""] ?? null,
          str(p.fileName),
          t.importAdded(added),
          exists + errors > 0 ? t.importSkipped(exists, errors) : null,
        ]),
        changes: [],
      };
      break;
    }
    case "RESERVE":
    case "RESERVE_CANCEL":
    case "RESERVE_EXPIRE":
    case "RESERVE_EXTEND":
    case "RETURN":
    case "RETURN_ACCEPT": {
      const { stoneName, unitLabel } = resolveUnit(row, p, lk, L);
      const days = num(p.days);
      // ТЗ №20 F — частичный возврат: «частично», долг/деньги, сколько ждёт склада.
      const partial = str(p.kind) === "sale.partial_return";
      const cur = str(p.currency) === "USD" ? "USD" : "UZS";
      const debtCut = num(p.debtReduction);
      const cash = num(p.cashRefund);
      const pend = formatHistoryQty(num(p.pendingSlabs) || null, num(p.pendingAreaM2) || null, locale);
      d = {
        summary: join(
          [
            stoneName,
            row.entityType === "Batch" ? patternLabelOf(p, lk) : unitLabel,
            partial ? t.partial : null,
            formatHistoryQty(num(p.qtySlabs), num(p.qtyAreaM2), locale),
            row.action === "RESERVE" && days ? t.days(days) : null,
            row.action === "RESERVE_EXTEND" ? extendedToOf(p, locale) : null,
            debtCut ? t.debtCut(formatMoney(debtCut, cur, locale)) : null,
            cash ? t.cashRefund(formatMoney(cash, cur, locale)) : null,
            row.action === "RETURN" && pend ? t.pendingWarehouse(pend) : null,
            row.action === "RETURN_ACCEPT" ? t.backInStock : null,
          ],
          clientOf(p, lk),
        ),
        changes: [],
      };
      break;
    }
    case "BREAK":
    case "SPLIT": {
      const { stoneName, unitLabel } = resolveUnit(row, p, lk, L);
      const pieces = num(p.pieceCount);
      const sold = asRec(p.soldPart);
      d = {
        summary: join(
          [
            stoneName,
            unitLabel,
            pieces ? t.pieces(pieces) : formatHistoryQty(null, num(p.areaM2), locale),
          ],
          sold ? str(sold.customerName) : null,
        ),
        changes: [],
      };
      break;
    }
    // Тендер ТЗ T-03 / T-21: вид камня / поставщик / документ партии — по имени.
    case "STONE_EDIT":
    case "SUPPLIER_EDIT":
    case "BATCH_DOCUMENT":
      d = {
        summary: join([
          // Переименование тега: «Старый → Новый».
          str(p.kind) === "tag.rename" && str(p.from) ? `${str(p.from)} → ${str(p.name)}` : (str(p.name) ?? str(p.stoneName)),
          str(p.fileName),
          t.refKind[str(p.kind) ?? ""] ?? null,
        ]),
        changes: [],
      };
      break;
    case "ROLE_EDIT": {
      // Свои роли: название роли и что с ней сделали (раньше — «RoleDefinition»).
      const to = asRec(p.to);
      d = { summary: join([str(p.name) ?? (to ? str(to.name) : null), t.accessKind[str(p.kind) ?? ""] ?? null]), changes: [] };
      break;
    }
    case "LOGIN_2FA": {
      const kind = str(p.kind) ?? str(p.result) ?? "";
      const key = kind === "toggle" ? (p.enabled === true ? "toggle_on" : "toggle_off") : kind;
      const what = t.accessKind[key] ?? null;
      d = {
        summary:
          kind === "policy" && what
            ? `${what}: ${t.accessKind[str(p.from) ?? ""] ?? "—"} → ${t.accessKind[str(p.to) ?? ""] ?? "—"}`
            : (what ?? ""),
        changes: [],
      };
      break;
    }
    case "WRITE_OFF": {
      // Списание: плита/кусок (T-17) или объём партии/узора — сколько и почему.
      const { stoneName, unitLabel } = resolveUnit(row, p, lk, L);
      d = {
        summary: join([
          stoneName,
          unitLabel,
          row.entityType === "Batch" ? patternLabelOf(p, lk) : null,
          formatHistoryQty(num(p.qtySlabs), num(p.qtyAreaM2), L),
          str(p.reason),
        ]),
        changes: [],
      };
      break;
    }
    case "TASK_CREATE":
    case "TASK_DONE": {
      // Задача менеджера: её текст и клиент (раньше — только слово «Задача»).
      const client = clientOf(p, lk);
      d = { summary: join([str(p.title), client ? t.client(client) : null]), changes: [] };
      break;
    }
    default: {
      // Запрос брони / вопрос о сроке партнёра (LEAD_CREATE с kind в payload).
      const leadKind = row.action === "LEAD_CREATE" ? t.leadKind[str(p.kind) ?? ""] : undefined;
      if (leadKind) {
        d = { summary: join([leadKind, str(p.stoneName), str(p.stoneCode)]), changes: [] };
        break;
      }
      const { stoneName, unitLabel } = resolveUnit(row, p, lk, L);
      d = { summary: join([stoneName, unitLabel]), changes: [] };
    }
  }
  if (!d.summary) d = { ...d, summary: fallbackTarget(row, p, lk, L) };
  return d;
}

/** Полная строка «Продажа · Травертин Классик · … → Тимур» (тесты, текст). */
export function historyLineRu(
  row: HistoryRow,
  lk: HistoryLookups = {},
  locale: Locale = "ru",
): string {
  return `${historyActionLabel(row, locale)} · ${describeHistoryEntry(row, lk, locale).summary}`;
}

/** Собрать id из записей, которые стоит разрешить в имена (для пакетной загрузки). */
export function collectHistoryRefs(rows: readonly HistoryRow[]): HistoryRefs {
  const refs: HistoryRefs = {
    batchIds: new Set(),
    slabIds: new Set(),
    pieceIds: new Set(),
    patternIds: new Set(),
    clientIds: new Set(),
    saleIds: new Set(),
    locationIds: new Set(),
    shipmentIds: new Set(),
    sampleIds: new Set(),
  };
  const add = (set: Set<string>, v: unknown) => {
    const s = str(v);
    if (s) set.add(s);
  };
  for (const row of rows) {
    const p = asRec(row.payload) ?? {};
    switch (row.entityType) {
      case "Batch":
        refs.batchIds.add(row.entityId);
        break;
      case "Slab":
        refs.slabIds.add(row.entityId);
        break;
      case "Piece":
        refs.pieceIds.add(row.entityId);
        break;
      case "BatchLocation":
        refs.locationIds.add(row.entityId);
        break;
      case "Shipment":
        refs.shipmentIds.add(row.entityId);
        break;
      case "Sample":
        refs.sampleIds.add(row.entityId);
        break;
    }
    add(refs.batchIds, p.batchId);
    add(refs.slabIds, p.slabId);
    add(refs.pieceIds, p.pieceId);
    add(refs.patternIds, p.batchPatternId);
    add(refs.clientIds, p.clientId);
    if (!str(p.customerName)) {
      add(refs.saleIds, p.saleId);
      add(refs.saleIds, p.saleRecordId);
    }
    if (Array.isArray(p.lines)) {
      for (const l of p.lines) {
        const lr = asRec(l);
        if (lr && !str(lr.patternLabel)) add(refs.patternIds, lr.batchPatternId);
      }
    }
    if (Array.isArray(p.changes)) {
      for (const c of p.changes) {
        const f = str(asRec(c)?.field);
        const m = f ? /^pattern\.([^.]+)\./.exec(f) : null;
        if (m) refs.patternIds.add(m[1]);
      }
    }
  }
  return refs;
}
