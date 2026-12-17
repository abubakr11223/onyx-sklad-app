// Правка №40 — «Собрать»: склад сканирует QR плиты/боя (или отмечает руками),
// каждая строка отгрузки показывает «собрано N из M»; всё собрано → «Отгрузить».
//
// Сбор — только отметка на строке (ShipmentLine.collected*). Остатки, статусы
// плит и счётчики отгрузки здесь НЕ меняются: камень выдаёт по-прежнему
// confirmShipment (src/lib/shipments.ts).
//
// Что засчитывается скану:
//  • код плиты/боя строки-единицы (SLAB/PIECE) — эта строка;
//  • код партии/узора (этикетка на пачке: у плит объёмной продажи своих кодов
//    нет — выделенная плита с кодом в объём партии уже не входит) — +1 к
//    объёмной строке этой партии/узора;
//  • код другой плиты — «нет в этой отгрузке»; код вида камня — слишком общий.

import type { PrismaClient } from "@prisma/client";
import { findByCode, normalizeStoneCode, type StoneCodeHit } from "@/lib/stone-code";
import { lineIsFullyShipped } from "@/lib/shipments";
import type { Locale } from "@/lib/i18n/locale";
import dict from "@/i18n/otgruzki-collect";

/** Сколько отгрузок разом собирает «Собрать сегодня». */
export const MAX_COLLECT_SHIPMENTS = 100;

export type CollectLine = {
  id: string;
  shipmentId: string;
  targetType: string;
  slabId: string | null;
  pieceId: string | null;
  batchId: string | null;
  batchPatternId: string | null;
  qtyOrderedSlabs: number | null;
  qtyOrderedAreaM2: number | null;
  qtyShippedSlabs: number;
  qtyShippedAreaM2: number;
  collectedSlabs: number;
  collectedCodes: string[];
};

const isUnit = (l: Pick<CollectLine, "targetType">) =>
  l.targetType === "SLAB" || l.targetType === "PIECE";

/** Поля строки, по которым считается сбор (хватает строки списка отгрузок). */
export type CollectCounts = Pick<
  CollectLine,
  "targetType" | "qtyOrderedSlabs" | "qtyOrderedAreaM2" | "qtyShippedSlabs" | "qtyShippedAreaM2" | "collectedSlabs"
>;

/** Сколько единиц строки ещё надо собрать (то, что осталось отгрузить). */
export function collectTarget(l: CollectCounts): number {
  if (lineIsFullyShipped(l)) return 0;
  if (isUnit(l)) return 1;
  const ordered = l.qtyOrderedSlabs ?? 0;
  // Заказ только в м²: плит не знаем — строка собирается одной галочкой.
  if (ordered <= 0) return 1;
  return Math.max(0, ordered - l.qtyShippedSlabs);
}

/** Собрано (не больше, чем надо). */
export function collectedCount(l: CollectCounts): number {
  return Math.max(0, Math.min(l.collectedSlabs, collectTarget(l)));
}

export type ScanFail =
  | "bad_code"
  | "unknown_code"
  | "type_code"
  | "not_in_shipment"
  | "already"
  | "done";

export type ScanMatch =
  | { ok: true; lineId: string; code: string | null }
  | { ok: false; reason: ScanFail };

/** Чистое сопоставление найденного кода со строками (без БД). */
export function matchScan(
  hit: Pick<StoneCodeHit, "kind" | "code" | "ids">,
  lines: readonly CollectLine[],
): ScanMatch {
  if (hit.kind === "STONE_TYPE") return { ok: false, reason: "type_code" };
  const open = (l: CollectLine) => collectTarget(l) > 0;
  const room = (l: CollectLine) => collectedCount(l) < collectTarget(l);

  if (hit.kind === "SLAB" || hit.kind === "PIECE") {
    const own = lines.find((l) =>
      hit.kind === "SLAB"
        ? l.targetType === "SLAB" && l.slabId === hit.ids.slabId
        : l.targetType === "PIECE" && l.pieceId === hit.ids.pieceId,
    );
    if (!own) return { ok: false, reason: "not_in_shipment" };
    if (!open(own)) return { ok: false, reason: "done" };
    if (!room(own)) return { ok: false, reason: "already" };
    return { ok: true, lineId: own.id, code: hit.code };
  }

  // Этикетка партии/узора → объёмные строки той же партии (и узора).
  const volume = lines.filter((l) => {
    if (isUnit(l) || !l.batchId || l.batchId !== hit.ids.batchId) return false;
    if (hit.kind === "BATCH") return true;
    return !l.batchPatternId || l.batchPatternId === hit.ids.batchPatternId;
  });
  if (volume.length === 0) return { ok: false, reason: "not_in_shipment" };
  const line = volume.find((l) => open(l) && room(l));
  if (!line) return { ok: false, reason: "done" };
  return { ok: true, lineId: line.id, code: null };
}

// ───────────────────────── БД ─────────────────────────

type Db = Pick<PrismaClient, "shipment" | "shipmentLine" | "stoneType" | "batch" | "batchPattern" | "slab" | "piece">;

const lineSelect = {
  id: true,
  shipmentId: true,
  targetType: true,
  slabId: true,
  pieceId: true,
  batchId: true,
  batchPatternId: true,
  qtyOrderedSlabs: true,
  qtyOrderedAreaM2: true,
  qtyShippedSlabs: true,
  qtyShippedAreaM2: true,
  collectedSlabs: true,
  collectedCodes: true,
  locationSnapshot: true,
  slab: { select: { label: true, code: true, stoneType: { select: { name: true } } } },
  piece: { select: { kind: true, code: true, stoneType: { select: { name: true } } } },
  batch: { select: { stoneType: { select: { name: true } } } },
  batchPattern: { select: { description: true } },
} as const;

type LineRow = {
  id: string;
  shipmentId: string;
  targetType: string;
  slabId: string | null;
  pieceId: string | null;
  batchId: string | null;
  batchPatternId: string | null;
  qtyOrderedSlabs: number | null;
  qtyOrderedAreaM2: { toString(): string } | null;
  qtyShippedSlabs: number;
  qtyShippedAreaM2: { toString(): string };
  collectedSlabs: number;
  collectedCodes: string[];
  locationSnapshot: string | null;
  slab: { label: string; code: string; stoneType: { name: string } } | null;
  piece: { kind: string; code: string; stoneType: { name: string } } | null;
  batch: { stoneType: { name: string } } | null;
  batchPattern: { description: string } | null;
};

function toCollectLine(r: LineRow): CollectLine {
  return {
    id: r.id,
    shipmentId: r.shipmentId,
    targetType: r.targetType,
    slabId: r.slabId,
    pieceId: r.pieceId,
    batchId: r.batchId,
    batchPatternId: r.batchPatternId,
    qtyOrderedSlabs: r.qtyOrderedSlabs,
    qtyOrderedAreaM2: r.qtyOrderedAreaM2 == null ? null : Number(r.qtyOrderedAreaM2.toString()),
    qtyShippedSlabs: r.qtyShippedSlabs,
    qtyShippedAreaM2: Number(r.qtyShippedAreaM2.toString()),
    collectedSlabs: r.collectedSlabs,
    collectedCodes: r.collectedCodes ?? [],
  };
}

/** Открытые (не отменены, не закрыты) отгрузки из списка — только они собираются. */
async function loadOpenLines(db: Db, shipmentIds: readonly string[]): Promise<LineRow[]> {
  const ids = [...new Set(shipmentIds)].slice(0, MAX_COLLECT_SHIPMENTS);
  if (ids.length === 0) return [];
  return (await db.shipmentLine.findMany({
    where: { shipmentId: { in: ids }, shipment: { cancelledAt: null, completedAt: null } },
    select: lineSelect,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  })) as unknown as LineRow[];
}

export type CollectViewLine = {
  id: string;
  title: string;
  code: string | null;
  location: string | null;
  target: number;
  collected: number;
  /** Объёмная строка (счёт «N из M»), а не одна плита/бой. */
  volume: boolean;
};

export type CollectViewShipment = {
  id: string;
  client: string;
  lines: CollectViewLine[];
  /** Всё, что осталось отгрузить, собрано. */
  complete: boolean;
  collected: number;
  target: number;
};

function lineTitle(r: LineRow, locale: Locale): string {
  const t = dict[locale];
  if (r.slab) return `${r.slab.stoneType.name} · ${r.slab.label}`;
  if (r.piece) return `${r.piece.stoneType.name} · ${r.piece.kind === "BROKEN" ? t.broken : t.remainder}`;
  const stone = r.batch?.stoneType.name ?? t.stone;
  return r.batchPattern ? `${stone} · ${r.batchPattern.description}` : stone;
}

/** Что показать в листе «Собрать»: отгрузки (в порядке ids) и их строки. */
export async function loadCollectView(
  db: Db,
  shipmentIds: readonly string[],
  locale: Locale = "ru",
): Promise<CollectViewShipment[]> {
  const rows = await loadOpenLines(db, shipmentIds);
  if (rows.length === 0) return [];
  const ships = await db.shipment.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.shipmentId))] } },
    select: {
      id: true,
      kind: true,
      client: { select: { name: true } },
      saleRecord: { select: { customerName: true } },
      sample: { select: { client: { select: { name: true } } } },
    },
  });
  const t = dict[locale];
  const byId = new Map(ships.map((s) => [s.id, s]));
  const order = [...new Set(shipmentIds)].filter((id) => byId.has(id));
  return order.map((id) => {
    const s = byId.get(id)!;
    const lines = rows
      .filter((r) => r.shipmentId === id)
      .map((r) => {
        const l = toCollectLine(r);
        return {
          id: r.id,
          title: lineTitle(r, locale),
          code: r.slab?.code ?? r.piece?.code ?? null,
          location: r.locationSnapshot,
          target: collectTarget(l),
          collected: collectedCount(l),
          volume: !isUnit(l) && (l.qtyOrderedSlabs ?? 0) > 0,
        };
      })
      .filter((l) => l.target > 0);
    const target = lines.reduce((a, l) => a + l.target, 0);
    const collected = lines.reduce((a, l) => a + l.collected, 0);
    return {
      id,
      client:
        s.kind === "SHOWROOM"
          ? t.showroom
          : (s.client?.name ?? s.sample?.client?.name ?? s.saleRecord?.customerName ?? "—"),
      lines,
      complete: target > 0 && collected >= target,
      collected,
      target,
    };
  }).filter((s) => s.lines.length > 0);
}

export type ScanOutcome =
  | { ok: true; lineId: string; shipmentId: string; title: string; collected: number; target: number }
  | { ok: false; reason: ScanFail; title?: string };

/**
 * Скан (или ручной ввод кода) в лист «Собрать». Запись — одна строка,
 * optimistic lock на счётчике (два телефона на одной отгрузке не дадут +2
 * за одну плиту; один повтор при гонке).
 */
export async function applyCollectScan(
  db: Db,
  args: { shipmentIds: readonly string[]; raw: string },
  locale: Locale = "ru",
): Promise<ScanOutcome> {
  const code = normalizeStoneCode(args.raw);
  if (!code) return { ok: false, reason: "bad_code" };
  const hit = await findByCode(db, code);
  if (!hit) return { ok: false, reason: "unknown_code" };
  for (let attempt = 0; attempt < 2; attempt++) {
    const rows = await loadOpenLines(db, args.shipmentIds);
    const lines = rows.map(toCollectLine);
    const m = matchScan(hit, lines);
    if (!m.ok) {
      const own = rows.find((r) => r.slab?.code === code || r.piece?.code === code);
      return { ok: false, reason: m.reason, title: own ? lineTitle(own, locale) : undefined };
    }
    const row = rows.find((r) => r.id === m.lineId)!;
    const line = lines.find((l) => l.id === m.lineId)!;
    const next = collectedCount(line) + 1;
    const res = await db.shipmentLine.updateMany({
      where: { id: line.id, collectedSlabs: line.collectedSlabs },
      data: {
        collectedSlabs: next,
        collectedAt: new Date(),
        ...(m.code ? { collectedCodes: { push: m.code } } : {}),
      },
    });
    if (res.count === 1) {
      return {
        ok: true,
        lineId: line.id,
        shipmentId: line.shipmentId,
        title: lineTitle(row, locale),
        collected: next,
        target: collectTarget(line),
      };
    }
  }
  return { ok: false, reason: "already" };
}

/**
 * Ручная галочка: собрано всё / снять отметку. Только строки открытых
 * отгрузок из переданного списка.
 */
export async function setLineCollected(
  db: Db,
  args: { shipmentIds: readonly string[]; lineId: string; collected: boolean },
): Promise<boolean> {
  const rows = await loadOpenLines(db, args.shipmentIds);
  const row = rows.find((r) => r.id === args.lineId);
  if (!row) return false;
  const line = toCollectLine(row);
  await db.shipmentLine.update({
    where: { id: line.id },
    data: args.collected
      ? { collectedSlabs: collectTarget(line), collectedAt: new Date() }
      : { collectedSlabs: 0, collectedCodes: [], collectedAt: null },
  });
  return true;
}

/** «Собрано N из M» по строкам задачи (для карточки в списке). */
export function collectProgress(lines: readonly CollectCounts[]): { collected: number; target: number } {
  let collected = 0;
  let target = 0;
  for (const l of lines) {
    target += collectTarget(l);
    collected += collectedCount(l);
  }
  return { collected, target };
}
