// Бот директора — изменения ТОЛЬКО после подтверждения кнопкой.
//
// Бот сам ничего не пишет. ИИ вызывает propose_change → здесь параметры
// строго проверяются, изменение прогоняется «вхолостую» (та же доменная
// функция в транзакции, которая откатывается) и директору уходит текст
// «было → станет» с кнопками. Выполняется тем же кодом, что и в приложении
// (валидация, AuditLog), когда нажали все нужные люди:
//   • цены, задачи, сотрудники — сам директор;
//   • склад — директор + зав. складом (через бот сотрудников);
//   • деньги — директор + ДРУГОЙ директор (один человек дважды не считается).
// «Отклонить» любым участником — запрос отклонён целиком. Не подтвердили за
// 2 часа — истёк (проверка при нажатии + cron).
// Выполнение ровно один раз: захват PENDING → APPLYING условным UPDATE под
// замком строки; повторное/одновременное нажатие получает «уже выполняется».
import { Prisma, type PrismaClient } from "@prisma/client";
import type { Director, BotName, BotOutbox } from "@/lib/director-bot";
import { knownDirectors } from "@/lib/director-bot";
import { formatPriceHint, PRICE_HINT_MAX } from "@/lib/price-hint";
import { formatMoney, formatMoneyNumber } from "@/lib/money";
import { formatLocation, validateQtyMove, areaForMovedSlabs, validateSlabLocation, buildMovePayload } from "@/lib/locations";
import { findUnknownLocations } from "@/lib/warehouse-grid";
import { normalizeStoneCode } from "@/lib/stone-code";
import { writeOffBatchInTx, WriteOffError, WRITE_OFF_REASONS } from "@/lib/write-off";
import writeOffDict from "@/i18n/write-off";
import { SlabUnitError, writeOffUnitInTx } from "@/lib/slab-units";
import { applyBatchEdit, BatchEditError } from "@/lib/batch-edit";
import { getBatchRemainders, freeRemainderFromAggregate, EMPTY_AGGREGATE } from "@/lib/batch-remainders";
import { addDebtPayment, debtRemainingCents, netPaidCents, isPayMethod, PaymentError } from "@/lib/payments";
import { returnSale, SaleLogicError } from "@/lib/sales";
import { DebtLogicError } from "@/lib/debts";
import { checkMinStockSafe } from "@/lib/min-stock-hook";
import { createTask, validateTaskInput } from "@/lib/manager-tasks";
import { formatTashkentDate, formatTashkentDateTime, todayTashkentISO } from "@/lib/datetime";
import { parseTashkentDayStart } from "@/lib/sale-history";

export const BOT_CHANGE_TTL_MS = 2 * 60 * 60 * 1000;

export const CHANGE_KINDS = [
  "price.set",
  "stock.adjust",
  "stock.write_off_batch",
  "stock.write_off_unit",
  "stock.move_slab",
  "stock.move_qty",
  "money.debt_payment",
  "money.debt_write_off",
  "money.sale_cancel",
  "task.create",
  "staff.set_active",
] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

export type Level = "single" | "lead" | "director2";
export type Slot = "requester" | "lead" | "director2";

export function levelOf(kind: ChangeKind): Level {
  if (kind.startsWith("stock.")) return "lead";
  if (kind.startsWith("money.")) return "director2";
  return "single";
}

export function slotsOf(level: Level): Slot[] {
  return level === "single" ? ["requester"] : level === "lead" ? ["requester", "lead"] : ["requester", "director2"];
}

/** Ошибка, понятная человеку (текст уходит в Telegram как есть). */
export class BotChangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BotChangeError";
  }
}

// ───────────────────────── Строгая проверка параметров ─────────────────────────

type Raw = Record<string, unknown>;
type FieldSpec = { req?: boolean; type: "string" | "number" | "int" | "boolean" | "numOrNull" };

const FIELDS: Record<ChangeKind, Record<string, FieldSpec>> = {
  "price.set": { stoneTypeId: { req: true, type: "string" }, uzsM2: { type: "numOrNull" }, usdM2: { type: "numOrNull" } },
  "stock.adjust": { batchId: { req: true, type: "string" }, freeSlabs: { type: "int" }, freeAreaM2: { type: "number" } },
  "stock.write_off_batch": {
    batchId: { req: true, type: "string" },
    patternId: { type: "string" },
    qtySlabs: { type: "int" },
    qtyAreaM2: { type: "number" },
    reason: { req: true, type: "string" },
    comment: { type: "string" },
  },
  "stock.write_off_unit": { code: { req: true, type: "string" }, reason: { req: true, type: "string" } },
  "stock.move_slab": { code: { req: true, type: "string" }, block: { req: true, type: "string" }, landmark: { req: true, type: "string" } },
  "stock.move_qty": {
    fromLocationId: { req: true, type: "string" },
    toLocationId: { req: true, type: "string" },
    qtySlabs: { type: "int" },
    qtyAreaM2: { type: "number" },
  },
  "money.debt_payment": {
    debtId: { req: true, type: "string" },
    amount: { req: true, type: "number" },
    method: { req: true, type: "string" },
    paidAt: { type: "string" },
  },
  "money.debt_write_off": { debtId: { req: true, type: "string" }, reason: { req: true, type: "string" } },
  "money.sale_cancel": { saleRecordId: { req: true, type: "string" }, refundMethod: { type: "string" }, reason: { req: true, type: "string" } },
  "task.create": {
    assigneeId: { req: true, type: "string" },
    title: { req: true, type: "string" },
    dueDate: { req: true, type: "string" },
    dueTime: { type: "string" },
    comment: { type: "string" },
    clientId: { type: "string" },
  },
  "staff.set_active": { userId: { req: true, type: "string" }, active: { req: true, type: "boolean" } },
};

export type ParsedChange = { kind: ChangeKind; input: Raw };

/** Строгий разбор: известный kind, только его поля, нужные типы. */
export function parseChangeInput(raw: unknown): { ok: true; change: ParsedChange } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Нужен объект с полем kind." };
  const r = raw as Raw;
  const kind = r.kind;
  if (typeof kind !== "string" || !(CHANGE_KINDS as readonly string[]).includes(kind)) {
    return { ok: false, error: `Неизвестный kind. Можно: ${CHANGE_KINDS.join(", ")}.` };
  }
  const spec = FIELDS[kind as ChangeKind];
  const input: Raw = {};
  for (const [k, v] of Object.entries(r)) {
    if (k === "kind" || v === undefined) continue;
    const f = spec[k];
    if (!f) return { ok: false, error: `Поле ${k} не подходит для ${kind}.` };
    const okType =
      f.type === "string"
        ? typeof v === "string" && v.trim() !== ""
        : f.type === "boolean"
          ? typeof v === "boolean"
          : f.type === "int"
            ? typeof v === "number" && Number.isInteger(v)
            : f.type === "number"
              ? typeof v === "number" && Number.isFinite(v)
              : v === null || (typeof v === "number" && Number.isFinite(v));
    if (!okType) return { ok: false, error: `Поле ${k}: неверный тип или пусто.` };
    input[k] = typeof v === "string" ? v.trim() : v;
  }
  for (const [k, f] of Object.entries(spec)) {
    if (f.req && !(k in input)) return { ok: false, error: `Не хватает поля ${k}.` };
  }
  return { ok: true, change: { kind: kind as ChangeKind, input } };
}

// ───────────────────────── Форматирование ─────────────────────────

const AREA_FMT = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
const fmtArea = (n: number) => `${AREA_FMT.format(n)} м²`;
function plural(n: number, one: string, few: string, many: string): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}
const fmtSlabs = (n: number) => `${n} ${plural(n, "плита", "плиты", "плит")}`;
function fmtQty(slabs: number | null | undefined, area: number | null | undefined): string {
  const parts = [slabs != null ? fmtSlabs(slabs) : null, area != null ? fmtArea(area) : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : "—";
}
const num = (d: { toString(): string } | null | undefined): number | null => (d == null ? null : Number(d.toString()));
const METHOD_RU: Record<string, string> = { CASH: "наличные", CARD: "карта", TRANSFER: "перечисление" };
const ROLE_RU: Record<string, string> = {
  OWNER: "владелец",
  MANAGER: "менеджер",
  WAREHOUSE: "кладовщик",
  WAREHOUSE_LEAD: "зав. складом",
  PARTNER: "партнёр",
};

function decimals(n: number, max: number): boolean {
  return Math.abs(Math.round(n * 10 ** max) - n * 10 ** max) < 1e-6;
}

// ───────────────────────── Виды изменений ─────────────────────────

type Tx = Prisma.TransactionClient;

export type Preview = {
  title: string;
  lines: string[];
  /** Что сохранить в BotChange.payload: входные данные + «было» для сверки при выполнении. */
  payload: Raw;
};

type KindDef = {
  /** Проверка + «было → станет» (может прогнать изменение вхолостую). */
  preview(db: PrismaClient, input: Raw, actorId: string): Promise<Preview>;
  /** Выполнение в транзакции (если outsideTx — сам открывает транзакцию). */
  apply(tx: Tx, payload: Raw, actorId: string): Promise<void>;
  outsideTx?: (db: PrismaClient, payload: Raw, actorId: string) => Promise<void>;
};

class DryRunRollback extends Error {}

/** Выполнить fn в транзакции и откатить — проверка тем же кодом, что и запись. */
export async function dryRun<T>(db: PrismaClient, fn: (tx: Tx) => Promise<T>): Promise<T> {
  let out: T | undefined;
  try {
    await db.$transaction(
      async (tx) => {
        out = await fn(tx);
        throw new DryRunRollback();
      },
      { timeout: 20_000 },
    );
  } catch (e) {
    if (e instanceof DryRunRollback) return out as T;
    throw e;
  }
  throw new Error("dryRun: unreachable");
}

/** Клиент для доменных функций, которые сами открывают транзакцию: работаем в нашей. */
function inTxClient(tx: Tx): PrismaClient {
  return new Proxy(tx as object, {
    get(target, key) {
      if (key === "$transaction") return (fn: (t: Tx) => Promise<unknown>) => fn(tx);
      return (target as Record<PropertyKey, unknown>)[key];
    },
  }) as unknown as PrismaClient;
}

function checkPrice(v: unknown, label: string): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  const n = v as number;
  if (!(n > 0) || n > PRICE_HINT_MAX || !decimals(n, 2)) throw new BotChangeError(`${label}: цена должна быть больше нуля, не больше 2 знаков после запятой.`);
  return n;
}

const priceSet: KindDef = {
  async preview(db, input) {
    const uzs = checkPrice(input.uzsM2, "Сум/м²");
    const usd = checkPrice(input.usdM2, "$/м²");
    if (uzs === undefined && usd === undefined) throw new BotChangeError("Укажите новую цену: uzsM2 и/или usdM2 (null — убрать).");
    const st = await db.stoneType.findUnique({
      where: { id: String(input.stoneTypeId) },
      select: { id: true, name: true, code: true, priceHintUzsM2: true, priceHintUsdM2: true },
    });
    if (!st) throw new BotChangeError("Камень не найден.");
    const curUzs = num(st.priceHintUzsM2);
    const curUsd = num(st.priceHintUsdM2);
    const lines: string[] = [];
    const show = (v: number | null, cur: "UZS" | "USD") =>
      v === null ? "не задано" : cur === "UZS" ? `${formatMoneyNumber(v, "UZS")} сум` : `$${formatMoneyNumber(v, "USD")}`;
    if (uzs !== undefined) lines.push(`Сум/м²: ${show(curUzs, "UZS")} → ${show(uzs, "UZS")}`);
    if (usd !== undefined) lines.push(`$/м²: ${show(curUsd, "USD")} → ${show(usd, "USD")}`);
    if ((uzs === undefined || uzs === curUzs) && (usd === undefined || usd === curUsd)) {
      throw new BotChangeError("Цена уже такая — менять нечего.");
    }
    return {
      title: `Цена за м² (ориентир) — ${st.name} · ${st.code}`,
      lines,
      payload: { stoneTypeId: st.id, uzsM2: uzs, usdM2: usd, before: { uzs: curUzs, usd: curUsd } },
    };
  },
  async apply(tx, p, actorId) {
    const st = await tx.stoneType.findUnique({
      where: { id: String(p.stoneTypeId) },
      select: { id: true, name: true, priceHintUzsM2: true, priceHintUsdM2: true },
    });
    if (!st) throw new BotChangeError("Камень не найден.");
    await tx.$queryRaw`SELECT id FROM "StoneType" WHERE id = ${st.id} FOR UPDATE`;
    const before = p.before as { uzs: number | null; usd: number | null };
    if (num(st.priceHintUzsM2) !== before.uzs || num(st.priceHintUsdM2) !== before.usd) {
      throw new BotChangeError(`Цену уже поменяли после запроса (сейчас: ${formatPriceHint(st.priceHintUzsM2, st.priceHintUsdM2) ?? "не задана"}).`);
    }
    // Как setPriceHint в приложении: поле не передано — остаётся прежним.
    const uzs = p.uzsM2 === undefined ? before.uzs : (p.uzsM2 as number | null);
    const usd = p.usdM2 === undefined ? before.usd : (p.usdM2 as number | null);
    await tx.stoneType.update({
      where: { id: st.id },
      data: { priceHintUzsM2: uzs === null ? null : uzs.toFixed(2), priceHintUsdM2: usd === null ? null : usd.toFixed(2) },
    });
    await tx.auditLog.create({
      data: {
        userId: actorId,
        action: "STATUS_CHANGE",
        entityType: "StoneType",
        entityId: st.id,
        payload: {
          kind: "stonetype.pricehint",
          name: st.name,
          from: formatPriceHint(st.priceHintUzsM2, st.priceHintUsdM2),
          to: formatPriceHint(uzs, usd),
          priceHintUzsM2: uzs,
          priceHintUsdM2: usd,
        },
      },
    });
  },
};

async function loadBatchHead(db: PrismaClient | Tx, batchId: string) {
  const b = await db.batch.findUnique({
    where: { id: batchId },
    select: {
      id: true,
      code: true,
      trackSlabs: true,
      slabsTotal: true,
      areaTotalM2: true,
      slabsAdjusted: true,
      areaAdjustedM2: true,
      slabsSoldDirect: true,
      areaSoldDirectM2: true,
      lengthMm: true,
      widthMm: true,
      thicknessMm: true,
      supplierNote: true,
      arrivedAt: true,
      stoneType: { select: { name: true } },
      patterns: { select: { id: true, description: true } },
      locations: { select: { id: true, block: true, landmark: true, slabsHere: true, areaHereM2: true, batchPatternId: true } },
    },
  });
  if (!b) throw new BotChangeError("Партия не найдена.");
  return b;
}

async function batchFree(db: PrismaClient | Tx, b: Awaited<ReturnType<typeof loadBatchHead>>) {
  const agg = (await getBatchRemainders(db as PrismaClient, [b.id])).get(b.id) ?? EMPTY_AGGREGATE;
  return freeRemainderFromAggregate(
    {
      slabsTotal: b.slabsTotal,
      areaTotalM2: num(b.areaTotalM2),
      slabsAdjusted: b.slabsAdjusted,
      areaAdjustedM2: Number(b.areaAdjustedM2),
      slabsSoldDirect: b.slabsSoldDirect,
      areaSoldDirectM2: Number(b.areaSoldDirectM2),
    },
    agg,
  );
}

const stockAdjust: KindDef = {
  async preview(db, input, actorId) {
    const b = await loadBatchHead(db, String(input.batchId));
    if (b.trackSlabs) throw new BotChangeError("Поштучная партия: остаток меняется по плитам (списание плиты по коду).");
    if (b.patterns.length > 0) throw new BotChangeError("У партии есть узоры — количество правится по узорам в приложении («Правка партии»).");
    const free = await batchFree(db, b);
    const tSlabs = input.freeSlabs as number | undefined;
    const tArea = input.freeAreaM2 as number | undefined;
    if (tSlabs === undefined && tArea === undefined) throw new BotChangeError("Укажите, сколько должно остаться: freeSlabs и/или freeAreaM2.");
    if (tSlabs !== undefined && tSlabs < 0) throw new BotChangeError("Остаток не может быть меньше нуля.");
    if (tArea !== undefined && (tArea < 0 || !decimals(tArea, 3))) throw new BotChangeError("Площадь: не меньше нуля, до 3 знаков.");
    const curArea = num(b.areaTotalM2);
    let slabsTotal = b.slabsTotal;
    let areaTotal = curArea;
    if (tSlabs !== undefined) {
      if (b.slabsTotal === null || free.slabsFree === null) throw new BotChangeError("У партии не ведётся счёт плит — укажите площадь.");
      const d = tSlabs - free.slabsFree;
      slabsTotal = b.slabsTotal + d;
      // Только плиты — м² меняются вместе с ними (средняя площадь плиты партии).
      if (tArea === undefined && curArea !== null && b.slabsTotal > 0) {
        areaTotal = Math.round((curArea + (d * curArea) / b.slabsTotal) * 1000) / 1000;
      }
    }
    if (tArea !== undefined) {
      if (curArea === null || free.areaFreeM2 === null) throw new BotChangeError("У партии не ведётся площадь — укажите плиты.");
      areaTotal = Math.round((curArea + (tArea - free.areaFreeM2)) * 1000) / 1000;
    }
    if (slabsTotal === b.slabsTotal && areaTotal === curArea) throw new BotChangeError("Остаток уже такой — менять нечего.");
    const locBefore = b.locations.map((l) => ({ id: l.id, slabsHere: l.slabsHere, areaHereM2: num(l.areaHereM2) }));
    const locAfter = spreadOverLocations(
      locBefore,
      slabsTotal !== null && b.slabsTotal !== null ? slabsTotal - b.slabsTotal : 0,
      areaTotal !== null && curArea !== null ? Math.round((areaTotal - curArea) * 1000) / 1000 : 0,
    );
    const payload: Raw = {
      batchId: b.id,
      slabsTotal,
      areaTotalM2: areaTotal,
      expected: { slabsTotal: b.slabsTotal, areaTotalM2: curArea, slabsSoldDirect: b.slabsSoldDirect, areaSoldDirectM2: Number(b.areaSoldDirectM2) },
      locBefore,
      locAfter,
    };
    await dryRun(db, (tx) => stockAdjust.apply(tx, payload, actorId));
    const freeAfter = {
      slabs: free.slabsFree === null || slabsTotal === null || b.slabsTotal === null ? null : free.slabsFree + (slabsTotal - b.slabsTotal),
      area: free.areaFreeM2 === null || areaTotal === null || curArea === null ? null : Math.round((free.areaFreeM2 + (areaTotal - curArea)) * 1000) / 1000,
    };
    const locLines = b.locations.flatMap((l, i) => {
      const a = locAfter[i];
      const bf = locBefore[i];
      if (a.slabsHere === bf.slabsHere && a.areaHereM2 === bf.areaHereM2) return [];
      return [`${formatLocation(l.block, l.landmark)}: ${fmtQty(bf.slabsHere, bf.areaHereM2)} → ${fmtQty(a.slabsHere, a.areaHereM2)}`];
    });
    return {
      title: `Остаток партии — ${b.stoneType.name} · партия ${b.code}`,
      lines: [
        `Свободно: ${fmtQty(free.slabsFree, free.areaFreeM2)} → ${fmtQty(freeAfter.slabs, freeAfter.area)}`,
        `Всего в партии: ${fmtQty(b.slabsTotal, curArea)} → ${fmtQty(slabsTotal, areaTotal)}`,
        ...locLines,
      ],
      payload,
    };
  },
  async apply(tx, p, actorId) {
    const b = await loadBatchHead(tx, String(p.batchId));
    const exp = p.expected as { slabsTotal: number | null; areaTotalM2: number | null; slabsSoldDirect: number; areaSoldDirectM2: number };
    // Места партии должны быть те же, что в превью (иначе раскладка устарела).
    type Loc = { id: string; slabsHere: number | null; areaHereM2: number | null };
    const locBefore = p.locBefore as Loc[];
    const locAfter = p.locAfter as Loc[];
    const same =
      b.locations.length === locBefore.length &&
      b.locations.every((l, i) => l.id === locBefore[i].id && l.slabsHere === locBefore[i].slabsHere && num(l.areaHereM2) === locBefore[i].areaHereM2);
    if (!same) throw new BotChangeError("Остаток партии изменился после запроса — создайте запрос заново.");
    // Та же правка, что «Правка партии» владельца: меняем только итог, остальное как есть.
    await applyBatchEdit(
      {
        batchId: b.id,
        expected: {
          ...exp,
          lengthMm: b.lengthMm,
          widthMm: b.widthMm,
          thicknessMm: num(b.thicknessMm),
          supplierNote: b.supplierNote,
          arrivedAtIso: b.arrivedAt.toISOString().slice(0, 10),
        },
        slabsTotal: p.slabsTotal as number | null,
        areaTotalM2: p.areaTotalM2 as number | null,
        lengthMm: b.lengthMm,
        widthMm: b.widthMm,
        thicknessMm: num(b.thicknessMm),
        supplierNote: b.supplierNote,
        arrivedAt: b.arrivedAt,
        locations: b.locations.map((l, i) => ({
          id: l.id,
          block: l.block,
          landmark: l.landmark,
          slabsHere: locAfter[i].slabsHere,
          areaHereM2: locAfter[i].areaHereM2,
          batchPatternId: l.batchPatternId,
        })),
        patterns: [],
        actorId,
        canEditQuantity: true,
      },
      { db: inTxClient(tx) },
    );
  },
};

/**
 * Изменение остатка раскладываем по местам партии (правка партии требует, чтобы
 * сумма по местам = остаток): убыль — с самых полных мест, прибыль — на самое
 * полное. Места без счёта (null) не трогаем.
 */
export function spreadOverLocations<T extends { slabsHere: number | null; areaHereM2: number | null }>(
  locs: T[],
  deltaSlabs: number,
  deltaArea: number,
): T[] {
  const out = locs.map((l) => ({ ...l }));
  const order = out
    .map((l, i) => ({ i, s: l.slabsHere ?? -1, a: l.areaHereM2 ?? -1 }))
    .sort((x, y) => y.s - x.s || y.a - x.a)
    .map((x) => x.i);
  if (order.length === 0) return out;
  const unit = (l: T) => (l.slabsHere && l.areaHereM2 !== null && l.slabsHere > 0 ? l.areaHereM2 / l.slabsHere : 0);
  let ds = deltaSlabs;
  let da = Math.round(deltaArea * 1000) / 1000;
  if (ds > 0) {
    const l = out[order[0]];
    if (l.slabsHere !== null) l.slabsHere += ds;
    ds = 0;
  }
  for (const i of order) {
    if (ds >= 0) break;
    const l = out[i];
    if (l.slabsHere === null || l.slabsHere <= 0) continue;
    const take = Math.min(l.slabsHere, -ds);
    const area = l.areaHereM2 === null ? 0 : Math.min(l.areaHereM2, Math.round(take * unit(locs[i]) * 1000) / 1000);
    l.slabsHere -= take;
    if (l.areaHereM2 !== null && da < 0) {
      const a = Math.min(area, -da);
      l.areaHereM2 = Math.round((l.areaHereM2 - a) * 1000) / 1000;
      da = Math.round((da + a) * 1000) / 1000;
    }
    ds += take;
  }
  // Остаток по м² (или только м²): прибыль — на самое полное место, убыль — по порядку.
  if (da > 0) {
    const l = out[order[0]];
    if (l.areaHereM2 !== null) l.areaHereM2 = Math.round((l.areaHereM2 + da) * 1000) / 1000;
  } else {
    for (const i of order) {
      if (da >= 0) break;
      const l = out[i];
      if (l.areaHereM2 === null || l.areaHereM2 <= 0) continue;
      const a = Math.min(l.areaHereM2, -da);
      l.areaHereM2 = Math.round((l.areaHereM2 - a) * 1000) / 1000;
      da = Math.round((da + a) * 1000) / 1000;
    }
  }
  return out;
}

function writeOffReason(raw: unknown): "SOLD" | "BROKEN" | "DEFECT" | "OTHER" {
  const s = String(raw ?? "").toUpperCase();
  if (!(WRITE_OFF_REASONS as readonly string[]).includes(s)) {
    throw new BotChangeError("Причина списания: SOLD (продано без учёта), BROKEN (раскололась), DEFECT (брак) или OTHER (другое, с комментарием).");
  }
  return s as "SOLD" | "BROKEN" | "DEFECT" | "OTHER";
}

const stockWriteOffBatch: KindDef = {
  async preview(db, input, actorId) {
    const reason = writeOffReason(input.reason);
    const qtySlabs = (input.qtySlabs as number | undefined) ?? null;
    const qtyAreaM2 = (input.qtyAreaM2 as number | undefined) ?? null;
    if (qtySlabs === null && qtyAreaM2 === null) throw new BotChangeError("Укажите, сколько списать: qtySlabs и/или qtyAreaM2.");
    if ((qtySlabs !== null && qtySlabs <= 0) || (qtyAreaM2 !== null && (qtyAreaM2 <= 0 || !decimals(qtyAreaM2, 3)))) {
      throw new BotChangeError("Количество должно быть больше нуля.");
    }
    const b = await loadBatchHead(db, String(input.batchId));
    const payload: Raw = {
      batchId: b.id,
      batchPatternId: (input.patternId as string | undefined) ?? null,
      qtySlabs,
      qtyAreaM2,
      reason,
      comment: (input.comment as string | undefined) ?? "",
    };
    const r = await dryRun(db, async (tx) => {
      const ok = await writeOffBatchInTx(tx, {
        batchId: b.id,
        batchPatternId: payload.batchPatternId as string | null,
        qtySlabs,
        qtyAreaM2,
        reason,
        comment: payload.comment as string,
        actorId,
      });
      const a = await tx.auditLog.findUnique({ where: { id: ok.auditId }, select: { payload: true } });
      return { ok, audit: (a?.payload ?? {}) as Raw };
    });
    const before = (r.audit.freeBefore ?? {}) as { slabsFree?: number | null; areaFreeM2?: number | null };
    const after = {
      slabs: before.slabsFree == null ? null : before.slabsFree - (r.ok.qtySlabs ?? 0),
      area: before.areaFreeM2 == null ? null : Math.round((before.areaFreeM2 - (r.ok.qtyAreaM2 ?? 0)) * 1000) / 1000,
    };
    const pattern = r.ok.batchPatternId ? b.patterns.find((p) => p.id === r.ok.batchPatternId)?.description : null;
    return {
      title: `Списание — ${b.stoneType.name} · партия ${b.code}${pattern ? ` · узор «${pattern}»` : ""}`,
      lines: [
        `Списать: ${fmtQty(r.ok.qtySlabs, r.ok.qtyAreaM2)}`,
        `Причина: ${String(r.audit.reason ?? writeOffDict.ru.reasons[reason])}`,
        `Свободно: ${fmtQty(before.slabsFree, before.areaFreeM2)} → ${fmtQty(after.slabs, after.area)}`,
      ],
      payload,
    };
  },
  async apply(tx, p, actorId) {
    await writeOffBatchInTx(tx, {
      batchId: String(p.batchId),
      batchPatternId: (p.batchPatternId as string | null) ?? null,
      qtySlabs: p.qtySlabs as number | null,
      qtyAreaM2: p.qtyAreaM2 as number | null,
      reason: writeOffReason(p.reason),
      comment: String(p.comment ?? ""),
      actorId,
    });
  },
};

async function findUnitByCode(db: PrismaClient | Tx, rawCode: string) {
  const code = normalizeStoneCode(rawCode);
  if (!code) throw new BotChangeError("Код плиты/куска не распознан (нужен вид ONX-XXXXX).");
  const slab = await db.slab.findUnique({
    where: { code },
    select: { id: true, code: true, label: true, status: true, block: true, landmark: true, stoneType: { select: { name: true } }, batch: { select: { code: true } } },
  });
  if (slab) return { ...slab, unit: "SLAB" as const, what: `${slab.label} ${slab.code}` };
  const piece = await db.piece.findUnique({
    where: { code },
    select: { id: true, code: true, kind: true, status: true, block: true, landmark: true, stoneType: { select: { name: true } }, batch: { select: { code: true } } },
  });
  if (piece) return { ...piece, unit: "PIECE" as const, what: `${piece.kind === "BROKEN" ? "Бой" : "Остаток"} ${piece.code}` };
  throw new BotChangeError(`По коду ${code} нет ни плиты, ни куска.`);
}

const STATUS_RU: Record<string, string> = {
  AVAILABLE: "в наличии",
  RESERVED: "в брони",
  SOLD: "продана",
  BROKEN_OFFCUT: "бой",
  RETURNED: "возврат",
  SAMPLE: "образец",
  SHOWROOM: "в шоуруме",
  SPLIT: "разрезана",
  WRITTEN_OFF: "списана",
};

const stockWriteOffUnit: KindDef = {
  async preview(db, input, actorId) {
    const u = await findUnitByCode(db, String(input.code));
    const reason = String(input.reason);
    await dryRun(db, (tx) => writeOffUnitInTx(tx, { kind: u.unit, unitId: u.id, reason, actorId }));
    return {
      title: `Списание — ${u.what} (${u.stoneType.name}${u.batch ? `, партия ${u.batch.code}` : ""})`,
      lines: [`Статус: ${STATUS_RU[u.status] ?? u.status} → списана`, `Место: ${formatLocation(u.block, u.landmark)}`, `Причина: ${reason}`],
      payload: { unit: u.unit, unitId: u.id, code: u.code, reason },
    };
  },
  async apply(tx, p, actorId) {
    await writeOffUnitInTx(tx, { kind: p.unit as "SLAB" | "PIECE", unitId: String(p.unitId), reason: String(p.reason), actorId });
  },
};

/** Перенос плиты на другое место — как «Место плиты» в приложении (updateSlabLocation). */
const stockMoveSlab: KindDef = {
  async preview(db, input, actorId) {
    const u = await findUnitByCode(db, String(input.code));
    if (u.unit !== "SLAB") throw new BotChangeError("Переносить по коду можно плиту.");
    const payload: Raw = { slabId: u.id, block: input.block, landmark: input.landmark, before: { block: u.block, landmark: u.landmark } };
    await dryRun(db, (tx) => stockMoveSlab.apply(tx, payload, actorId));
    const v = validateSlabLocation({ block: String(input.block), landmark: String(input.landmark) });
    const to = v.ok ? v.data : { block: String(input.block), landmark: String(input.landmark) };
    return {
      title: `Перенос — ${u.what} (${u.stoneType.name})`,
      lines: [`Место: ${formatLocation(u.block, u.landmark)} → ${formatLocation(to.block, to.landmark)}`],
      payload: { ...payload, block: to.block, landmark: to.landmark },
    };
  },
  async apply(tx, p, actorId) {
    const v = validateSlabLocation({ block: String(p.block), landmark: String(p.landmark) });
    if (!v.ok) throw new BotChangeError(v.error);
    const slab = await tx.slab.findUnique({ where: { id: String(p.slabId) }, select: { id: true, block: true, landmark: true } });
    if (!slab) throw new BotChangeError("Плита не найдена.");
    const before = p.before as { block: string; landmark: string };
    if (slab.block !== before.block || slab.landmark !== before.landmark) {
      throw new BotChangeError(`Плиту уже перенесли (сейчас: ${formatLocation(slab.block, slab.landmark)}).`);
    }
    const payload = buildMovePayload(
      { block: slab.block, landmark: slab.landmark, note: null },
      { block: v.data.block, landmark: v.data.landmark, note: null },
    );
    if (Object.keys(payload).length === 0 || (slab.block === v.data.block && slab.landmark === v.data.landmark)) {
      throw new BotChangeError("Плита уже на этом месте.");
    }
    const [unknown] = await findUnknownLocations([v.data]);
    if (unknown) {
      throw new BotChangeError(
        unknown.reason === "block" ? `На карте склада нет блока ${unknown.block}.` : `В блоке ${unknown.block} нет ориентира ${unknown.landmark}.`,
      );
    }
    const res = await tx.slab.updateMany({
      where: { id: slab.id, block: slab.block, landmark: slab.landmark },
      data: { block: v.data.block, landmark: v.data.landmark },
    });
    if (res.count !== 1) throw new BotChangeError("Плиту переносят параллельно — повторите.");
    await tx.auditLog.create({
      data: { userId: actorId, action: "MOVE", entityType: "Slab", entityId: slab.id, payload: payload as Prisma.InputJsonValue },
    });
  },
};

/** Перенос количества между местами одной партии — как moveQty в приложении. */
const stockMoveQty: KindDef = {
  async preview(db, input, actorId) {
    const qtySlabs = (input.qtySlabs as number | undefined) ?? null;
    const qtyAreaM2 = (input.qtyAreaM2 as number | undefined) ?? null;
    const payload: Raw = { fromLocationId: input.fromLocationId, toLocationId: input.toLocationId, qtySlabs, qtyAreaM2 };
    const moved = await dryRun(db, (tx) => moveQtyInTx(tx, payload, actorId));
    return {
      title: `Перенос — ${moved.stone} · партия ${moved.batchCode}`,
      lines: [
        `Сколько: ${fmtQty(moved.qtySlabs, moved.qtyAreaM2)}`,
        `Откуда: ${moved.from} (${fmtQty(moved.fromBefore.slabs, moved.fromBefore.area)} → ${fmtQty(moved.fromAfter.slabs, moved.fromAfter.area)})`,
        `Куда: ${moved.to} (${fmtQty(moved.toBefore.slabs, moved.toBefore.area)} → ${fmtQty(moved.toAfter.slabs, moved.toAfter.area)})`,
      ],
      payload,
    };
  },
  async apply(tx, p, actorId) {
    await moveQtyInTx(tx, p, actorId);
  },
};

async function moveQtyInTx(tx: Tx, p: Raw, actorId: string) {
  const sourceId = String(p.fromLocationId);
  const destId = String(p.toLocationId);
  if (sourceId === destId) throw new BotChangeError("Откуда и куда — одно и то же место.");
  await tx.$queryRaw`SELECT id FROM "BatchLocation" WHERE id IN (${sourceId}, ${destId}) ORDER BY id FOR UPDATE`;
  const sel = { id: true, batchId: true, block: true, landmark: true, slabsHere: true, areaHereM2: true } as const;
  const [source, dest] = await Promise.all([
    tx.batchLocation.findUnique({ where: { id: sourceId }, select: sel }),
    tx.batchLocation.findUnique({ where: { id: destId }, select: sel }),
  ]);
  if (!source || !dest) throw new BotChangeError("Место не найдено.");
  if (source.batchId !== dest.batchId) throw new BotChangeError("Переносить можно только между местами одной партии.");
  const sourceSlabs = source.slabsHere;
  const sourceArea = num(source.areaHereM2);
  const v = validateQtyMove(
    { qtySlabs: p.qtySlabs == null ? "" : String(p.qtySlabs), qtyAreaM2: p.qtyAreaM2 == null ? "" : String(p.qtyAreaM2) },
    { slabsHere: sourceSlabs, areaHereM2: sourceArea },
  );
  if (!v.ok) throw new BotChangeError(v.error);
  const { qtySlabs } = v.data;
  const qtyAreaM2 = v.data.qtyAreaM2 ?? (qtySlabs === null ? null : areaForMovedSlabs(qtySlabs, { slabsHere: sourceSlabs, areaHereM2: sourceArea }));
  const destSlabs = dest.slabsHere;
  const destArea = num(dest.areaHereM2);
  const su: { slabsHere?: number; areaHereM2?: number } = {};
  const du: { slabsHere?: number; areaHereM2?: number } = {};
  if (qtySlabs !== null) {
    su.slabsHere = (sourceSlabs ?? 0) - qtySlabs;
    du.slabsHere = (destSlabs ?? 0) + qtySlabs;
  }
  if (qtyAreaM2 !== null) {
    su.areaHereM2 = (sourceArea ?? 0) - qtyAreaM2;
    du.areaHereM2 = (destArea ?? 0) + qtyAreaM2;
  }
  await tx.batchLocation.update({ where: { id: sourceId }, data: su });
  await tx.batchLocation.update({ where: { id: destId }, data: du });
  await tx.auditLog.create({
    data: {
      userId: actorId,
      action: "MOVE",
      entityType: "BatchLocation",
      entityId: sourceId,
      payload: {
        from: { locationId: sourceId, block: source.block, landmark: source.landmark },
        to: { locationId: destId, block: dest.block, landmark: dest.landmark },
        qtySlabs,
        qtyAreaM2,
      } as Prisma.InputJsonValue,
    },
  });
  const batch = await tx.batch.findUnique({ where: { id: source.batchId }, select: { code: true, stoneType: { select: { name: true } } } });
  return {
    stone: batch?.stoneType.name ?? "",
    batchCode: batch?.code ?? "",
    qtySlabs,
    qtyAreaM2,
    from: formatLocation(source.block, source.landmark),
    to: formatLocation(dest.block, dest.landmark),
    fromBefore: { slabs: sourceSlabs, area: sourceArea },
    fromAfter: { slabs: su.slabsHere ?? sourceSlabs, area: su.areaHereM2 ?? sourceArea },
    toBefore: { slabs: destSlabs, area: destArea },
    toAfter: { slabs: du.slabsHere ?? destSlabs, area: du.areaHereM2 ?? destArea },
  };
}

async function loadDebt(db: PrismaClient | Tx, debtId: string) {
  const d = await db.debt.findUnique({
    where: { id: debtId },
    select: {
      id: true,
      status: true,
      amount: true,
      repaidAmount: true,
      currency: true,
      client: { select: { name: true } },
      saleRecord: { select: { id: true, customerName: true, soldAt: true } },
    },
  });
  if (!d) throw new BotChangeError("Долг не найден.");
  return d;
}

const debtLabel = (d: Awaited<ReturnType<typeof loadDebt>>) =>
  `${d.client?.name ?? d.saleRecord.customerName}, продажа ${formatTashkentDate(d.saleRecord.soldAt)}`;

/** Дата платежа: YYYY-MM-DD не позже сегодня (как форма «Должники»), полдень по Ташкенту. */
function paymentDate(raw: unknown, now: Date): Date {
  const today = todayTashkentISO(now);
  const iso = typeof raw === "string" && raw ? raw : today;
  const day = parseTashkentDayStart(iso);
  const max = parseTashkentDayStart(today)!;
  if (!day || day.getTime() > max.getTime()) throw new BotChangeError("Дата платежа: YYYY-MM-DD, не позже сегодня.");
  return new Date(day.getTime() + 12 * 60 * 60 * 1000);
}

const debtPayment: KindDef = {
  async preview(db, input, actorId) {
    const method = String(input.method).toUpperCase();
    if (!isPayMethod(method)) throw new BotChangeError("Способ оплаты: CASH, CARD или TRANSFER.");
    const amount = input.amount as number;
    const paidAt = paymentDate(input.paidAt, new Date());
    const d = await loadDebt(db, String(input.debtId));
    const left = debtRemainingCents(d);
    const payload: Raw = { debtId: d.id, amount, method, paidAt: paidAt.toISOString(), expectRepaid: num(d.repaidAmount) ?? 0 };
    const r = await dryRun(db, (tx) =>
      addDebtPayment(tx, { debtId: d.id, amount, method: method as "CASH", paidAt, actorId }),
    );
    return {
      title: `Платёж по долгу — ${debtLabel(d)}`,
      lines: [
        `Сумма: ${formatMoney(amount, d.currency)} (${METHOD_RU[method]}), дата ${formatTashkentDate(paidAt)}`,
        `Долг: ${formatMoney(left / 100, d.currency)} → ${r.closed ? "закрыт" : formatMoney(r.remainingCents / 100, d.currency)}`,
      ],
      payload,
    };
  },
  async apply(tx, p, actorId) {
    const d = await loadDebt(tx, String(p.debtId));
    if ((num(d.repaidAmount) ?? 0) !== p.expectRepaid) {
      throw new BotChangeError(`По долгу уже внесли платёж после запроса (осталось ${formatMoney(debtRemainingCents(d) / 100, d.currency)}).`);
    }
    await addDebtPayment(tx, {
      debtId: d.id,
      amount: p.amount as number,
      method: p.method as "CASH",
      paidAt: new Date(String(p.paidAt)),
      actorId,
      comment: "через бота директора",
    });
  },
};

const debtWriteOff: KindDef = {
  async preview(db, input, actorId) {
    const d = await loadDebt(db, String(input.debtId));
    const reason = String(input.reason).slice(0, 300);
    const payload: Raw = { debtId: d.id, reason, expectRepaid: num(d.repaidAmount) ?? 0 };
    await dryRun(db, (tx) => debtWriteOff.apply(tx, payload, actorId));
    return {
      title: `Списать долг — ${debtLabel(d)}`,
      lines: [`Долг: ${formatMoney(debtRemainingCents(d) / 100, d.currency)} → 0 (списан, деньги не поступят)`, `Причина: ${reason}`],
      payload,
    };
  },
  async apply(tx, p, actorId) {
    // Как отмена долга при возврате (debts.ts): замок, условный ACTIVE → CANCELLED, журнал.
    await tx.$queryRaw`SELECT id FROM "Debt" WHERE id = ${String(p.debtId)} FOR UPDATE`;
    const d = await loadDebt(tx, String(p.debtId));
    if (d.status !== "ACTIVE") throw new BotChangeError(d.status === "REPAID" ? "Долг уже погашен." : "Долг уже снят.");
    if ((num(d.repaidAmount) ?? 0) !== p.expectRepaid) throw new BotChangeError("По долгу уже внесли платёж после запроса.");
    const left = debtRemainingCents(d);
    const res = await tx.debt.updateMany({ where: { id: d.id, status: "ACTIVE" }, data: { status: "CANCELLED" } });
    if (res.count !== 1) throw new BotChangeError("Долг меняется параллельно — повторите.");
    await tx.auditLog.create({
      data: {
        userId: actorId,
        action: "STATUS_CHANGE",
        entityType: "Debt",
        entityId: d.id,
        payload: {
          kind: "debt.writeoff",
          saleRecordId: d.saleRecord.id,
          from: "ACTIVE",
          to: "CANCELLED",
          amount: (left / 100).toFixed(2),
          currency: d.currency,
          reason: String(p.reason),
        },
      },
    });
  },
};

const TARGET_RU: Record<string, string> = { SLAB: "плита", PIECE: "кусок", BATCH_VOLUME: "объём" };

const saleCancel: KindDef = {
  async preview(db, input) {
    const method = String(input.refundMethod ?? "CASH").toUpperCase();
    if (!isPayMethod(method)) throw new BotChangeError("Способ возврата денег: CASH, CARD или TRANSFER.");
    const s = await db.saleRecord.findUnique({
      where: { id: String(input.saleRecordId) },
      select: {
        id: true,
        customerName: true,
        price: true,
        currency: true,
        soldAt: true,
        returnedAt: true,
        targetType: true,
        qtySlabs: true,
        qtyAreaM2: true,
        returnedSlabs: true,
        returnedAreaM2: true,
        client: { select: { name: true } },
        slab: { select: { code: true, stoneType: { select: { name: true } } } },
        piece: { select: { code: true, stoneType: { select: { name: true } } } },
        batch: { select: { code: true, stoneType: { select: { name: true } } } },
        debt: { select: { status: true, amount: true, repaidAmount: true } },
      },
    });
    if (!s) throw new BotChangeError("Продажа не найдена.");
    if (s.returnedAt) throw new BotChangeError("Продажа уже отменена (возврат оформлен).");
    const stone = s.slab?.stoneType.name ?? s.piece?.stoneType.name ?? s.batch?.stoneType.name ?? "";
    const code = s.slab?.code ?? s.piece?.code ?? s.batch?.code ?? "";
    const cur = s.currency ?? "UZS";
    const paid = await dryRun(db, (tx) => netPaidCents(tx, s.id));
    const debtLeft = s.debt?.status === "ACTIVE" ? debtRemainingCents(s.debt) : 0;
    const qty =
      s.targetType === "BATCH_VOLUME"
        ? fmtQty(
            s.qtySlabs === null ? null : s.qtySlabs - s.returnedSlabs,
            s.qtyAreaM2 === null ? null : Math.round((Number(s.qtyAreaM2) - Number(s.returnedAreaM2)) * 1000) / 1000,
          )
        : TARGET_RU[s.targetType];
    return {
      title: `Отмена продажи — ${stone} ${code}, ${s.client?.name ?? s.customerName}, ${formatTashkentDate(s.soldAt)}`,
      lines: [
        `Продажа: ${qty}${s.price !== null ? `, ${formatMoney(Number(s.price), cur)}` : ""}`,
        `Долг: ${debtLeft > 0 ? `${formatMoney(debtLeft / 100, cur)} → снимается` : "нет"}`,
        `Вернуть клиенту: ${paid > 0 ? `${formatMoney(paid / 100, cur)} (${METHOD_RU[method]})` : "ничего (оплат не было)"}`,
        "Камень возвращается на склад (неотгруженное — сразу, отгруженное — после приёма складом).",
      ],
      payload: { saleRecordId: s.id, refundMethod: method, reason: String(input.reason).slice(0, 500), expectPaidCents: paid, expectDebtCents: debtLeft },
    };
  },
  async apply() {
    throw new Error("sale_cancel: outsideTx");
  },
  // returnSale сам открывает транзакцию (как кнопка «Оформить возврат»); идемпотентен по returnedAt.
  async outsideTx(db, p, actorId) {
    const now = await dryRun(db, async (tx) => {
      const s = await tx.saleRecord.findUnique({ where: { id: String(p.saleRecordId) }, select: { returnedAt: true, debt: { select: { status: true, amount: true, repaidAmount: true } } } });
      return { s, paid: await netPaidCents(tx, String(p.saleRecordId)) };
    });
    if (!now.s) throw new BotChangeError("Продажа не найдена.");
    if (now.s.returnedAt) throw new BotChangeError("Продажа уже отменена.");
    const debtLeft = now.s.debt?.status === "ACTIVE" ? debtRemainingCents(now.s.debt) : 0;
    if (now.paid !== p.expectPaidCents || debtLeft !== p.expectDebtCents) {
      throw new BotChangeError("Оплаты по продаже изменились после запроса — создайте запрос заново.");
    }
    const r = await returnSale({
      saleRecordId: String(p.saleRecordId),
      managerId: actorId,
      method: p.refundMethod as "CASH",
      reason: String(p.reason),
    });
    if (!r.ok) throw new BotChangeError(r.error.message);
    await checkMinStockSafe({ saleRecordIds: [String(p.saleRecordId)] });
  },
};

const taskCreate: KindDef = {
  async preview(db, input, actorId) {
    const v = validateTaskInput(
      {
        title: String(input.title),
        comment: (input.comment as string | undefined) ?? "",
        dueDate: String(input.dueDate),
        dueTime: (input.dueTime as string | undefined) ?? "",
        assigneeId: String(input.assigneeId),
        clientId: (input.clientId as string | undefined) ?? "",
      },
      { canAssignOthers: true, actorId },
    );
    if (!v.ok) throw new BotChangeError(Object.values(v.errors).join(" "));
    const payload: Raw = { ...v.data, dueAt: v.data.dueAt.toISOString() };
    await dryRun(db, (tx) => taskCreate.apply(tx, payload, actorId));
    const [who, client] = await Promise.all([
      db.user.findUnique({ where: { id: v.data.assigneeId }, select: { name: true, role: true } }),
      v.data.clientId ? db.client.findUnique({ where: { id: v.data.clientId }, select: { name: true } }) : null,
    ]);
    return {
      title: `Новая задача — ${who?.name ?? "?"} (${ROLE_RU[who?.role ?? ""] ?? ""})`,
      lines: [
        `Задача: ${v.data.title}`,
        `Срок: ${formatTashkentDateTime(v.data.dueAt)}`,
        ...(client ? [`Клиент: ${client.name}`] : []),
        ...(v.data.comment ? [`Комментарий: ${v.data.comment}`] : []),
      ],
      payload,
    };
  },
  async apply(tx, p, actorId) {
    const data = {
      title: String(p.title),
      comment: (p.comment as string | null) ?? null,
      dueAt: new Date(String(p.dueAt)),
      assigneeId: String(p.assigneeId),
      clientId: (p.clientId as string | null) ?? null,
    };
    const r = await createTask(inTxClient(tx), { data, actor: { canSeeAllClients: true, actorId }, now: new Date(), mutationId: null });
    if (!r.ok) {
      throw new BotChangeError(
        r.reason === "bad_assignee" ? "Задачу можно поставить только активному менеджеру или владельцу." : r.reason === "bad_client" ? "Клиент не найден." : "Задачу не удалось создать.",
      );
    }
  },
};

const staffSetActive: KindDef = {
  async preview(db, input, actorId) {
    const u = await db.user.findUnique({ where: { id: String(input.userId) }, select: { id: true, name: true, role: true, isActive: true } });
    if (!u) throw new BotChangeError("Сотрудник не найден.");
    const active = input.active as boolean;
    const payload: Raw = { userId: u.id, active };
    await dryRun(db, (tx) => staffSetActive.apply(tx, payload, actorId));
    return {
      title: `${active ? "Вернуть доступ" : "Отключить доступ"} — ${u.name} (${ROLE_RU[u.role] ?? u.role})`,
      lines: [`Доступ в приложение: ${u.isActive ? "включён" : "отключён"} → ${active ? "включён" : "отключён"}`],
      payload,
    };
  },
  async apply(tx, p, actorId) {
    // Как «Сотрудники» → отключить / вернуть доступ (accounts/actions.ts).
    const u = await tx.user.findUnique({ where: { id: String(p.userId) }, select: { id: true, role: true, isActive: true } });
    if (!u) throw new BotChangeError("Сотрудник не найден.");
    if (u.role === "OWNER") throw new BotChangeError("Доступ владельца так не меняется.");
    if (u.id === actorId) throw new BotChangeError("Себе доступ отключить нельзя.");
    const active = p.active === true;
    if (u.isActive === active) throw new BotChangeError(active ? "Доступ уже включён." : "Доступ уже отключён.");
    const res = await tx.user.updateMany({ where: { id: u.id, isActive: u.isActive }, data: { isActive: active } });
    if (res.count !== 1) throw new BotChangeError("Сотрудника меняют параллельно — повторите.");
    await tx.auditLog.create({
      data: {
        userId: actorId,
        action: "STATUS_CHANGE",
        entityType: "User",
        entityId: u.id,
        payload: { kind: active ? "account.reactivate" : "account.deactivate" },
      },
    });
  },
};

export const KINDS: Record<ChangeKind, KindDef> = {
  "price.set": priceSet,
  "stock.adjust": stockAdjust,
  "stock.write_off_batch": stockWriteOffBatch,
  "stock.write_off_unit": stockWriteOffUnit,
  "stock.move_slab": stockMoveSlab,
  "stock.move_qty": stockMoveQty,
  "money.debt_payment": debtPayment,
  "money.debt_write_off": debtWriteOff,
  "money.sale_cancel": saleCancel,
  "task.create": taskCreate,
  "staff.set_active": staffSetActive,
};

// ───────────────────────── Ошибки для человека ─────────────────────────

const HUMAN_ERRORS = [BotChangeError, WriteOffError, SlabUnitError, BatchEditError, PaymentError, SaleLogicError, DebtLogicError];

export function humanError(e: unknown): string {
  if (HUMAN_ERRORS.some((C) => e instanceof C) && (e as Error).message) return (e as Error).message;
  console.error("[bot-changes] ошибка:", e);
  return "Не получилось выполнить — ошибка на сервере. Данные не изменены.";
}

// ───────────────────────── Запрос, подтверждения, выполнение ─────────────────────────

export type Approval = { slot: Slot; tgId: string; userId: string | null; name: string; at: string };
export type MessageRef = { bot: BotName; chatId: string; messageId: number };

export type BotChangeDeps = {
  db: PrismaClient;
  outbox: BotOutbox;
  now?: () => Date;
};

const nowOf = (deps: BotChangeDeps) => (deps.now ? deps.now() : new Date());

export const callbackData = (action: "y" | "n", id: string) => `bc:${action}:${id}`;

export function parseCallbackData(data: string | undefined): { action: "y" | "n"; id: string } | null {
  const m = /^bc:([yn]):([a-z0-9]{10,40})$/.exec(data ?? "");
  return m ? { action: m[1] as "y" | "n", id: m[2] } : null;
}

const cancelButton = (id: string) => ({ inline_keyboard: [[{ text: "✖️ Отменить запрос", callback_data: callbackData("n", id) }]] });

const buttons = (id: string) => ({
  inline_keyboard: [[{ text: "✅ Подтвердить", callback_data: callbackData("y", id) }, { text: "✖️ Отклонить", callback_data: callbackData("n", id) }]],
});

/** Кто выполняет доменную операцию: директор (аккаунт) → подтвердивший директор → любой активный владелец. */
async function resolveActorId(db: PrismaClient | Tx, ids: (string | null | undefined)[]): Promise<string> {
  for (const id of ids) {
    if (!id) continue;
    const u = await db.user.findFirst({ where: { id, isActive: true }, select: { id: true } });
    if (u) return u.id;
  }
  const owner = await db.user.findFirst({ where: { role: "OWNER", isActive: true }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!owner) throw new BotChangeError("В системе нет активного владельца — некому записать изменение.");
  return owner.id;
}

async function activeLeads(db: PrismaClient) {
  const rows = await db.user.findMany({
    where: { role: "WAREHOUSE_LEAD", isActive: true, telegramId: { not: null } },
    select: { id: true, name: true, telegramId: true },
  });
  return rows.filter((r): r is { id: string; name: string; telegramId: string } => Boolean(r.telegramId));
}

async function otherDirectors(db: PrismaClient, requester: Pick<Director, "tgId" | "userId">) {
  const all = await knownDirectors(db);
  return all.filter((d) => d.tgId !== requester.tgId && !(d.userId && requester.userId && d.userId === requester.userId));
}

const NEED_TEXT: Record<Level, string> = {
  single: "Подтвердите кнопкой — без этого ничего не изменится.",
  lead: "Нужно 2 подтверждения: ваше и зав. склада.",
  director2: "Нужно 2 подтверждения: ваше и второго директора.",
};

export function previewText(p: { title: string; lines: string[] }): string {
  return [p.title, ...p.lines.map((l) => `• ${l}`)].join("\n");
}

export type ProposeResult = { ok: true; id: string; preview: string; level: Level } | { ok: false; error: string };

/** Создать запрос и отправить директору «было → станет» с кнопками. */
export async function proposeChange(
  deps: BotChangeDeps,
  requester: Director,
  raw: unknown,
): Promise<ProposeResult> {
  const parsed = parseChangeInput(raw);
  if (!parsed.ok) return parsed;
  const { kind, input } = parsed.change;
  const level = levelOf(kind);
  const now = nowOf(deps);
  if (level === "lead" && (await activeLeads(deps.db)).length === 0) {
    return { ok: false, error: "Нет зав. склада с привязанным Telegram — некому подтвердить. Запрос не создан." };
  }
  if (level === "director2" && (await otherDirectors(deps.db, requester)).length === 0) {
    return { ok: false, error: "Второй директор ещё не пользуется ботом — некому подтвердить. Запрос не создан." };
  }
  let preview: Preview;
  try {
    const actorId = await resolveActorId(deps.db, [requester.userId]);
    preview = await KINDS[kind].preview(deps.db, input, actorId);
  } catch (e) {
    return { ok: false, error: humanError(e) };
  }
  const text = previewText(preview);
  const expiresAt = new Date(now.getTime() + BOT_CHANGE_TTL_MS);
  const row = await deps.db.botChange.create({
    data: {
      kind,
      level,
      payload: preview.payload as Prisma.InputJsonValue,
      preview: JSON.stringify({ title: preview.title, lines: preview.lines }),
      requiredApprovers: slotsOf(level),
      approvals: [],
      requestedByTgId: requester.tgId,
      requestedByUserId: requester.userId,
      requestedByName: requester.name,
      expiresAt,
    },
    select: { id: true },
  });
  const messageId = await deps.outbox.send(
    "director",
    requester.tgId,
    `${text}\n\n${NEED_TEXT[level]} Срок — 2 часа.`,
    buttons(row.id),
  );
  if (messageId !== null) {
    await deps.db.botChange.update({
      where: { id: row.id },
      data: { messages: [{ bot: "director", chatId: requester.tgId, messageId }] },
    });
  }
  return { ok: true, id: row.id, preview: text, level };
}

type Row = NonNullable<Awaited<ReturnType<typeof loadRow>>>;

function loadRow(db: PrismaClient | Tx, id: string) {
  return db.botChange.findUnique({ where: { id } });
}

const approvalsOf = (r: { approvals: Prisma.JsonValue }) => (Array.isArray(r.approvals) ? (r.approvals as unknown as Approval[]) : []);
const messagesOf = (r: { messages: Prisma.JsonValue }) => (Array.isArray(r.messages) ? (r.messages as unknown as MessageRef[]) : []);
const slotsRequired = (r: { requiredApprovers: Prisma.JsonValue }) => (r.requiredApprovers as unknown as Slot[]) ?? [];
const previewOf = (r: { preview: string }): { title: string; lines: string[] } => {
  try {
    return JSON.parse(r.preview) as { title: string; lines: string[] };
  } catch {
    return { title: r.preview, lines: [] };
  }
};

/** Переписать все сообщения запроса (кнопки снимаются) — итог виден у всех. */
async function closeMessages(deps: BotChangeDeps, row: Row, footer: string) {
  const text = `${previewText(previewOf(row))}\n\n${footer}`;
  for (const m of messagesOf(row)) {
    await deps.outbox.edit(m.bot, m.chatId, m.messageId, text).catch(() => undefined);
  }
}

const STATUS_ANSWER: Record<string, string> = {
  APPLIED: "Уже выполнено.",
  REJECTED: "Запрос отклонён.",
  EXPIRED: "Запрос истёк.",
  FAILED: "Запрос не выполнен.",
  APPLYING: "Уже выполняется…",
};

export type Presser =
  | { bot: "director"; tgId: string; director: Director | null }
  | { bot: "staff"; tgId: string; lead: { id: string; name: string } | null };

/** Какой слот может закрыть нажавший (или null — не его запрос). */
export function slotFor(row: Pick<Row, "level" | "requestedByTgId" | "requestedByUserId"> & { approvals: Approval[] }, p: Presser): Slot | null {
  const requesterDone = row.approvals.some((a) => a.slot === "requester");
  if (p.bot === "director") {
    if (!p.director) return null;
    if (p.tgId === row.requestedByTgId) return "requester";
    if (row.level !== "director2" || !requesterDone) return null;
    // Один человек дважды не считается: тот же аккаунт под другим Telegram — тоже он.
    if (p.director.userId && row.requestedByUserId && p.director.userId === row.requestedByUserId) return null;
    return "director2";
  }
  if (!p.lead || row.level !== "lead" || !requesterDone) return null;
  return "lead";
}

/** Пометить истёкшим (если ещё PENDING) и сообщить запросившему. */
async function expireRow(deps: BotChangeDeps, row: Row): Promise<boolean> {
  const res = await deps.db.botChange.updateMany({
    where: { id: row.id, status: "PENDING" },
    data: { status: "EXPIRED", decidedAt: nowOf(deps) },
  });
  if (res.count !== 1) return false;
  await closeMessages(deps, row, "⌛ Не подтвердили за 2 часа — запрос отменён, ничего не изменено.");
  await deps.outbox.send("director", row.requestedByTgId, `⌛ Запрос истёк (2 часа), ничего не изменено:\n${previewOf(row).title}`);
  return true;
}

/** Cron: истёкшие запросы. Возвращает число отменённых. */
export async function expireDueChanges(deps: BotChangeDeps): Promise<number> {
  const rows = await deps.db.botChange.findMany({
    where: { status: "PENDING", expiresAt: { lte: nowOf(deps) } },
    take: 100,
    orderBy: { expiresAt: "asc" },
  });
  let n = 0;
  for (const r of rows) if (await expireRow(deps, r)) n++;
  return n;
}

export type DecideInput = { id: string; action: "y" | "n"; presser: Presser; callbackId: string };

/** Нажатие «Подтвердить» / «Отклонить». Всегда отвечает на callback. */
export async function decideChange(deps: BotChangeDeps, d: DecideInput): Promise<void> {
  const answer = (text: string, alert = false) => deps.outbox.answer(d.presser.bot, d.callbackId, text, alert);
  const row = await loadRow(deps.db, d.id);
  if (!row) return answer("Запрос не найден.", true);
  if (row.status === "PENDING" && row.expiresAt.getTime() <= nowOf(deps).getTime()) {
    await expireRow(deps, row);
    return answer("Запрос истёк (прошло больше 2 часов).", true);
  }
  if (row.status !== "PENDING") return answer(STATUS_ANSWER[row.status] ?? "Запрос закрыт.", true);
  const slot = slotFor({ ...row, approvals: approvalsOf(row) }, d.presser);
  if (!slot) return answer("Этот запрос подтверждает не вы.", true);
  const who =
    d.presser.bot === "director"
      ? { tgId: d.presser.tgId, userId: d.presser.director!.userId, name: d.presser.director!.name }
      : { tgId: d.presser.tgId, userId: d.presser.lead!.id, name: d.presser.lead!.name };

  if (d.action === "n") {
    const res = await deps.db.botChange.updateMany({
      where: { id: row.id, status: "PENDING" },
      data: { status: "REJECTED", decidedAt: nowOf(deps), error: `Отклонил(а): ${who.name}` },
    });
    if (res.count !== 1) {
      const again = await loadRow(deps.db, row.id);
      return answer(STATUS_ANSWER[again?.status ?? ""] ?? "Запрос закрыт.", true);
    }
    const fresh = (await loadRow(deps.db, row.id))!;
    await closeMessages(deps, fresh, `✖️ Отклонил(а): ${who.name}. Ничего не изменено.`);
    if (who.tgId !== row.requestedByTgId) {
      await deps.outbox.send("director", row.requestedByTgId, `✖️ ${who.name} отклонил(а) запрос — ничего не изменено:\n${previewOf(row).title}`);
    }
    return answer("Отклонено.");
  }

  // Подтверждение: под замком строки — два одновременных нажатия не сольются.
  const step = await deps.db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "BotChange" WHERE id = ${row.id} FOR UPDATE`;
    const cur = (await loadRow(tx, row.id))!;
    if (cur.status !== "PENDING") return { kind: "closed" as const, status: cur.status };
    const approvals = approvalsOf(cur);
    if (approvals.some((a) => a.slot === slot)) return { kind: "dup" as const };
    // Один человек — одно подтверждение (на случай двух ролей сразу).
    if (approvals.some((a) => a.tgId === who.tgId || (a.userId && who.userId && a.userId === who.userId))) return { kind: "dup" as const };
    const next = [...approvals, { slot, ...who, at: nowOf(deps).toISOString() }];
    const complete = slotsRequired(cur).every((s) => next.some((a) => a.slot === s));
    await tx.botChange.update({
      where: { id: cur.id },
      data: { approvals: next as unknown as Prisma.InputJsonValue, ...(complete ? { status: "APPLYING" } : {}) },
    });
    return { kind: complete ? ("apply" as const) : ("wait" as const), row: { ...cur, approvals: next as unknown as Prisma.JsonValue } };
  });

  if (step.kind === "closed") return answer(STATUS_ANSWER[step.status] ?? "Запрос закрыт.", true);
  if (step.kind === "dup") return answer("Вы уже подтвердили.");
  if (step.kind === "wait") {
    await answer("Подтверждено.");
    await askSecond(deps, step.row);
    return;
  }
  await answer("Подтверждено — выполняю.");
  await applyChange(deps, step.row.id);
}

/** Директор подтвердил — отправить запрос второму (зав. складом / другой директор). */
async function askSecond(deps: BotChangeDeps, row: Row) {
  const text = previewText(previewOf(row));
  const until = formatTashkentDateTime(row.expiresAt);
  const msgs = messagesOf(row);
  const sent: MessageRef[] = [];
  const intro = `Запрос от ${row.requestedByName} (бот директора). Изменится только после вашего подтверждения.\n\n`;
  const outro = `\n\nСрок — до ${until}.`;
  let who = "";
  if (row.level === "lead") {
    who = "зав. склада";
    for (const l of await activeLeads(deps.db)) {
      const id = await deps.outbox.send("staff", l.telegramId, `${intro}${text}${outro}`, buttons(row.id));
      if (id !== null) sent.push({ bot: "staff", chatId: l.telegramId, messageId: id });
    }
  } else {
    who = "второго директора";
    for (const dd of await otherDirectors(deps.db, { tgId: row.requestedByTgId, userId: row.requestedByUserId })) {
      const id = await deps.outbox.send("director", dd.tgId, `${intro}${text}${outro}`, buttons(row.id));
      if (id !== null) sent.push({ bot: "director", chatId: dd.tgId, messageId: id });
    }
  }
  // Сообщение запросившего: статус «ждём», остаётся только «Отменить».
  for (const m of msgs) {
    await deps.outbox
      .edit(m.bot, m.chatId, m.messageId, `${text}\n\n✅ Вы подтвердили. Ждём подтверждения ${who} (до ${until}).`, cancelButton(row.id))
      .catch(() => undefined);
  }
  await deps.db.botChange.update({
    where: { id: row.id },
    data: { messages: [...msgs, ...sent] as unknown as Prisma.InputJsonValue },
  });
  if (sent.length === 0) {
    await deps.outbox.send("director", row.requestedByTgId, `Не удалось отправить запрос ${who} в Telegram. Он истечёт через 2 часа.`);
  }
}

/** Все подтвердили (status = APPLYING, захвачено ровно одним вызовом) → выполнить. */
export async function applyChange(deps: BotChangeDeps, id: string): Promise<"APPLIED" | "FAILED"> {
  const row = (await loadRow(deps.db, id))!;
  const kind = row.kind as ChangeKind;
  const def = KINDS[kind];
  const approvals = approvalsOf(row);
  const payload = row.payload as Raw;
  const pv = previewOf(row);
  const confirmedBy = approvals.map((a) => a.name);
  const audit = (actorId: string) => ({
    userId: actorId,
    action: "STATUS_CHANGE" as const,
    entityType: "BotChange",
    entityId: row.id,
    payload: {
      kind: "botchange.apply",
      changeKind: kind,
      title: pv.title,
      lines: pv.lines,
      via: "через бота директора",
      requestedBy: row.requestedByName,
      confirmedBy,
    } as Prisma.InputJsonValue,
  });
  let error: string | null = null;
  try {
    const actorId = await resolveActorId(deps.db, [row.requestedByUserId, ...approvals.map((a) => (a.slot === "director2" ? a.userId : null))]);
    if (def.outsideTx) {
      await def.outsideTx(deps.db, payload, actorId);
      await deps.db.$transaction(async (tx) => {
        await tx.auditLog.create({ data: audit(actorId) });
        await tx.botChange.updateMany({ where: { id: row.id, status: "APPLYING" }, data: { status: "APPLIED", decidedAt: nowOf(deps) } });
      });
    } else {
      await deps.db.$transaction(
        async (tx) => {
          await def.apply(tx, payload, actorId);
          await tx.auditLog.create({ data: audit(actorId) });
          const u = await tx.botChange.updateMany({ where: { id: row.id, status: "APPLYING" }, data: { status: "APPLIED", decidedAt: nowOf(deps) } });
          if (u.count !== 1) throw new BotChangeError("Запрос уже обработан.");
        },
        { timeout: 30_000 },
      );
    }
  } catch (e) {
    error = humanError(e);
    await deps.db.botChange.updateMany({ where: { id: row.id, status: "APPLYING" }, data: { status: "FAILED", decidedAt: nowOf(deps), error } });
  }
  const by = `Подтвердили: ${confirmedBy.join(", ")}.`;
  const footer = error ? `⚠️ Не выполнено: ${error}\nДанные не изменены.` : `✅ Выполнено. ${by}`;
  await closeMessages(deps, row, footer);
  // Итог виден во всех сообщениях запроса; запросившему двухэтапного — ещё и отдельным сообщением.
  if (row.level !== "single") {
    await deps.outbox.send("director", row.requestedByTgId, error ? `⚠️ Не выполнено: ${pv.title}\n${error}` : `✅ Готово: ${pv.title}\n${by}`);
  }
  return error ? "FAILED" : "APPLIED";
}

/**
 * Бот сотрудников: кнопка под запросом склада («bc:…»). Нажавший должен быть
 * активным зав. складом с этим Telegram. Не наша кнопка — false (дальше по цепочке).
 */
export async function handleStaffChangeCallback(
  cq: { id: string; from: { id: number }; data?: string },
  deps: BotChangeDeps,
): Promise<boolean> {
  const parsed = parseCallbackData(cq.data);
  if (!parsed) return false;
  const tgId = String(cq.from.id);
  const lead = await deps.db.user.findFirst({
    where: { telegramId: tgId, isActive: true, role: "WAREHOUSE_LEAD" },
    select: { id: true, name: true },
  });
  await decideChange(deps, { id: parsed.id, action: parsed.action, callbackId: cq.id, presser: { bot: "staff", tgId, lead } });
  return true;
}
