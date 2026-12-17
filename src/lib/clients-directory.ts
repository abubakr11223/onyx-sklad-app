// TZ №10+11 Этап 3 — справочники «Клиенты» / «Объекты»: domain + pure totals.
// Суммы считаются из SaleRecord (returnedAt == null), НЕ хранятся отдельно.
// ТЗ №20 F — за вычетом частичных возвратов (sale-net.ts).
// UZS и USD НИКОГДА не складываются (CONTRACT / «Правки модели» §5).

import { netSaleFields, SALE_RETURNED_SELECT } from "./sale-net";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  clientListScope,
  clientVisibleWhere,
  normalizeClientPhone,
  phonesMatch,
  sumMoneyByCurrency,
  type ClientType,
  type CurrencyMoney,
  type MoneyCurrency,
  type SiteStatus,
  type SiteType,
} from "@/lib/clients";
import {
  CLIENT_SEARCH_MAX_TAKE,
  clientSearchWhere,
  normalizeClientSearchQuery,
} from "@/lib/client-search";
import { formatCurrencySummaryLine, formatDebtMoney } from "@/lib/debts-ui";
import {
  effectiveClientKind,
  parseMessengers,
  parseRequisites,
  type ClientKind,
  type ClientMessengers,
  type ClientRequisites,
  type ClientSource,
} from "@/lib/client-profile";
import { countLoc, isLocale, type Locale } from "@/lib/i18n/locale";
import { SALE_STONE_SELECT, stoneNameOf } from "@/lib/client-history";
import common from "@/i18n/common";
import klienty from "@/i18n/klienty";

type Db = PrismaClient | Prisma.TransactionClient;

/** Sale row used for purchase / volume totals (directory cards). */
export type SaleTotRow = {
  returnedAt: Date | null;
  price: string | null;
  currency: MoneyCurrency | null;
  qtySlabs: number | null;
  qtyAreaM2: string | null;
};

/** Debt row for active-debt totals. */
export type DebtTotRow = {
  status: "ACTIVE" | "REPAID" | "CANCELLED";
  amount: string;
  currency: MoneyCurrency;
};

/** Active sale = not returned. Returned sales must not enter «итого куплено». */
export function isActiveSale(sale: { returnedAt: Date | null }): boolean {
  return sale.returnedAt == null;
}

/**
 * Purchase totals per currency from sales.
 * - skips returned (returnedAt set)
 * - skips missing price/currency (legacy incomplete rows)
 * - never mixes UZS+USD
 */
export function purchaseTotalsFromSales(
  sales: ReadonlyArray<SaleTotRow>,
): CurrencyMoney[] {
  const rows: { amount: string; currency: MoneyCurrency }[] = [];
  for (const s of sales) {
    if (!isActiveSale(s)) continue;
    if (s.price == null || s.currency == null) continue;
    if (s.currency !== "UZS" && s.currency !== "USD") continue;
    rows.push({ amount: s.price, currency: s.currency });
  }
  return sumMoneyByCurrency(rows);
}

/**
 * Shipped volume from active sales: slabs count + m² sum (decimal string).
 * Returned sales excluded. Area summed as cents-of-milli (3 dp) via integer math.
 */
export function volumeTotalsFromSales(sales: ReadonlyArray<SaleTotRow>): {
  qtySlabs: number;
  qtyAreaM2: string;
  saleCount: number;
} {
  let qtySlabs = 0;
  let areaMilli = 0n; // thousandths of m²
  let saleCount = 0;
  for (const s of sales) {
    if (!isActiveSale(s)) continue;
    saleCount += 1;
    if (s.qtySlabs != null && s.qtySlabs > 0) qtySlabs += s.qtySlabs;
    if (s.qtyAreaM2 != null && s.qtyAreaM2 !== "") {
      areaMilli += areaToMilli(s.qtyAreaM2);
    }
  }
  return {
    qtySlabs,
    qtyAreaM2: milliToArea(areaMilli),
    saleCount,
  };
}

function areaToMilli(raw: string): bigint {
  const s = raw.trim().replace(",", ".");
  const m = /^(-?)(\d+)(?:\.(\d{0,3})\d*)?$/.exec(s);
  if (!m) return 0n;
  const neg = m[1] === "-";
  const whole = BigInt(m[2] || "0");
  const frac = BigInt(((m[3] ?? "") + "000").slice(0, 3));
  const v = whole * 1000n + frac;
  return neg ? -v : v;
}

function milliToArea(milli: bigint): string {
  const neg = milli < 0n;
  const a = neg ? -milli : milli;
  const whole = a / 1000n;
  const frac = a % 1000n;
  // Always 3 dp string for stable tests; UI may pretty-print.
  const body = `${whole.toString()}.${frac.toString().padStart(3, "0")}`;
  return neg ? `-${body}` : body;
}

/** Active debt totals per currency (ACTIVE only). Never mixes currencies. */
export function debtTotalsFromDebts(
  debts: ReadonlyArray<DebtTotRow>,
): CurrencyMoney[] {
  const rows: { amount: string; currency: MoneyCurrency }[] = [];
  for (const d of debts) {
    if (d.status !== "ACTIVE") continue;
    if (d.currency !== "UZS" && d.currency !== "USD") continue;
    rows.push({ amount: d.amount, currency: d.currency });
  }
  return sumMoneyByCurrency(rows);
}

/**
 * Whether actor may see this client/site record (TZ §12).
 * Owner (canSeeAll) → true; manager → only own managerId.
 */
export function canAccessDirectoryRecord(args: {
  canSeeAllClients: boolean;
  actorId: string | null;
  recordManagerId: string;
}): boolean {
  if (args.canSeeAllClients) return true;
  if (!args.actorId) return false;
  return args.actorId === args.recordManagerId;
}

/**
 * Format volume for list/card: «3 плиты · 12,5 м²» / «3 plita · 12,5 m²» or
 * partial. Язык — последним аргументом (без него — по-русски, как раньше).
 */
export function formatVolumeLine(
  v: {
    qtySlabs: number;
    qtyAreaM2: string;
  },
  locale: Locale = "ru",
): string | null {
  const parts: string[] = [];
  if (v.qtySlabs > 0) {
    parts.push(countLoc(locale, v.qtySlabs, ["плита", "плиты", "плит"], "plita"));
  }
  const area = (v.qtyAreaM2 ?? "").trim();
  const areaNum = Number(area.replace(",", "."));
  if (Number.isFinite(areaNum) && areaNum > 0) {
    // RU decimal comma; trim trailing zeros (12.750 → 12,75)
    const nice = areaNum.toFixed(3).replace(/\.?0+$/, "").replace(".", ",");
    parts.push(`${nice} ${common[locale].m2}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

/**
 * Сумма для справочников на языке интерфейса: formatDebtMoney («1 500 сум»,
 * «$20»), но с узбекской подписью валюты («1 500 so‘m»). Числа — ru-RU для
 * обоих языков (docs/i18n.md).
 */
export function formatMoneyLoc(
  amount: string,
  currency: MoneyCurrency,
  locale: Locale = "ru",
): string {
  return localizeSum(formatDebtMoney(amount, currency), locale);
}

/** formatCurrencySummaryLine на языке интерфейса (валюты не складываются). */
export function formatMoneyLineLoc(
  rows: ReadonlyArray<CurrencyMoney>,
  locale: Locale = "ru",
): string | null {
  const line = formatCurrencySummaryLine(rows);
  return line == null ? null : localizeSum(line, locale);
}

function localizeSum(s: string, locale: Locale): string {
  if (locale === "ru") return s;
  return s.replace(/ сум(?=$|\s)/g, ` ${klienty[locale].sum}`);
}

/**
 * Язык документов клиента (накладная печатается на нём). Правит тот же, кто
 * видит карточку: владелец — любую, менеджер — только свою (TZ §12,
 * canAccessDirectoryRecord). Значение — только ru / uz.
 */
export async function updateClientLocale(
  db: Db,
  args: {
    clientId: string;
    locale: unknown;
    canSeeAllClients: boolean;
    actorId: string | null;
  },
): Promise<
  | { ok: true; locale: Locale }
  | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "INVALID" }
> {
  const id = String(args.clientId ?? "").trim();
  if (!id) return { ok: false, code: "NOT_FOUND" };
  const locale = typeof args.locale === "string" ? args.locale.trim() : args.locale;
  if (!isLocale(locale)) return { ok: false, code: "INVALID" };
  const client = await db.client.findUnique({
    where: { id },
    select: { id: true, managerId: true },
  });
  if (!client) return { ok: false, code: "NOT_FOUND" };
  if (
    !canAccessDirectoryRecord({
      canSeeAllClients: args.canSeeAllClients,
      actorId: args.actorId,
      recordManagerId: client.managerId,
    })
  ) {
    return { ok: false, code: "FORBIDDEN" };
  }
  await db.client.update({ where: { id: client.id }, data: { locale } });
  return { ok: true, locale };
}

// ───────────────────────── DB: list / card ─────────────────────────

export type ClientListFilters = {
  q?: string;
  type?: ClientType | "";
  /** Filter by who created the client (owner can filter any). */
  managerId?: string;
  /** T-02 — подробный вид (вид по умолчанию из B2C/B2B тоже считается). */
  kind?: ClientKind | "";
  canSeeAllClients: boolean;
  actorId: string | null;
  take?: number;
};

export type ClientListItem = {
  id: string;
  name: string;
  type: ClientType;
  /** T-02 — выбранный вид или вид по типу. */
  kind: ClientKind;
  email: string | null;
  phone: string;
  managerId: string;
  managerName: string;
  saleCount: number;
  purchaseTotals: CurrencyMoney[];
  hasActiveDebt: boolean;
  activeDebtTotals: CurrencyMoney[];
};

/** Shared select for directory list rows (list + paginated list). */
const clientListSelect = {
  id: true,
  name: true,
  type: true,
  kind: true,
  email: true,
  phone: true,
  managerId: true,
  manager: { select: { name: true } },
  sales: {
    select: {
      returnedAt: true,
      price: true,
      ...SALE_RETURNED_SELECT,
      currency: true,
      qtySlabs: true,
      qtyAreaM2: true,
    },
  },
  debts: {
    where: { status: "ACTIVE" },
    // ТЗ №20 A — долг гасится по частям: в итогах остаток (amount − repaidAmount).
    select: { amount: true, repaidAmount: true, currency: true, status: true },
  },
} satisfies Prisma.ClientSelect;

type ClientListRow = Prisma.ClientGetPayload<{
  select: typeof clientListSelect;
}>;

function mapClientListRow(r: ClientListRow): ClientListItem {
  const sales: SaleTotRow[] = r.sales.map((s) => ({
    returnedAt: s.returnedAt,
    price: netSaleFields(s).price,
    currency: (s.currency as MoneyCurrency | null) ?? null,
    qtySlabs: netSaleFields(s).qtySlabs,
    qtyAreaM2: netSaleFields(s).qtyAreaM2,
  }));
  const debts: DebtTotRow[] = r.debts.map((d) => ({
    status: d.status as DebtTotRow["status"],
    amount: d.amount.minus(d.repaidAmount ?? 0).toFixed(2),
    currency: d.currency as MoneyCurrency,
  }));
  const vol = volumeTotalsFromSales(sales);
  return {
    id: r.id,
    name: r.name,
    type: r.type as ClientType,
    kind: effectiveClientKind({ kind: r.kind, type: r.type as ClientType }),
    email: r.email,
    phone: r.phone,
    managerId: r.managerId,
    managerName: r.manager.name,
    saleCount: vol.saleCount,
    purchaseTotals: purchaseTotalsFromSales(sales),
    hasActiveDebt: debts.length > 0,
    activeDebtTotals: debtTotalsFromDebts(debts),
  };
}

export async function listClientsDirectory(
  db: Db,
  filters: ClientListFilters,
): Promise<ClientListItem[]> {
  // TZ №14 BUG-02: same name/phone OR as sale form (client-search.ts).
  const q = normalizeClientSearchQuery(filters.q ?? "");
  const where = clientSearchWhere({
    q,
    canSeeAllClients: filters.canSeeAllClients,
    actorId: filters.actorId,
    type: filters.type,
    managerId: filters.managerId,
    kind: filters.kind,
  });

  const take = Math.min(
    CLIENT_SEARCH_MAX_TAKE,
    Math.max(1, filters.take ?? 50),
  );
  const rows = await db.client.findMany({
    where,
    orderBy: [{ name: "asc" }],
    take,
    select: clientListSelect,
  });

  return rows.map(mapClientListRow);
}

// ───────────── W3-T5: keyset pagination for /klienty ─────────────
// Compound cursor over the list's natural sort (name ASC) + id ASC —
// same «страницы без пропусков» contract as debts.ts / sale-history.ts.
// Id-only cursors over a two-column order skip/duplicate on name ties.

export const CLIENTS_DIRECTORY_PAGE_SIZE = 50;
const CLIENTS_DIRECTORY_MAX_PAGE = 100;

export type ClientsDirectoryCursor = {
  name: string;
  id: string;
};

/**
 * Cursor: `${encodeURIComponent(name)}_${id}`. Client names may contain "_",
 * but ids are cuid (no underscore) — parse splits on the LAST underscore.
 */
export function encodeClientsCursor(c: ClientsDirectoryCursor): string {
  return `${encodeURIComponent(c.name)}_${c.id}`;
}

/** Malformed / legacy id-only → null (caller serves an empty page, not page one). */
export function parseClientsCursor(
  raw: string | null | undefined,
): ClientsDirectoryCursor | null {
  if (!raw) return null;
  const s = raw.trim();
  const i = s.lastIndexOf("_");
  if (i <= 0) return null;
  const id = s.slice(i + 1);
  if (!id) return null;
  try {
    return { name: decodeURIComponent(s.slice(0, i)), id };
  } catch {
    return null;
  }
}

/**
 * Filters + compound keyset. Order: name ASC, id ASC.
 * Next page: name > c.name OR (name = c.name AND id > c.id).
 */
export function clientsDirectoryWhere(
  filters: Omit<ClientListFilters, "take">,
  cursor: ClientsDirectoryCursor | null,
): Prisma.ClientWhereInput {
  const base = clientSearchWhere({
    q: normalizeClientSearchQuery(filters.q ?? ""),
    canSeeAllClients: filters.canSeeAllClients,
    actorId: filters.actorId,
    type: filters.type,
    managerId: filters.managerId,
    kind: filters.kind,
  });
  if (!cursor) return base;
  return {
    AND: [
      base,
      {
        OR: [
          { name: { gt: cursor.name } },
          { name: cursor.name, id: { gt: cursor.id } },
        ],
      },
    ],
  };
}

/**
 * Paginated directory list. `nextCursor !== null` ⟺ more rows exist
 * (poisk invariant): «Показать ещё» renders exactly when nextCursor is set.
 */
export async function listClientsDirectoryPage(
  db: Db,
  filters: Omit<ClientListFilters, "take"> & {
    cursor?: string | null;
    pageSize?: number;
  },
): Promise<{ items: ClientListItem[]; nextCursor: string | null }> {
  const pageSize = Math.min(
    CLIENTS_DIRECTORY_MAX_PAGE,
    Math.max(1, filters.pageSize ?? CLIENTS_DIRECTORY_PAGE_SIZE),
  );

  // Non-empty but unparseable cursor → empty page, never a silent restart.
  if (filters.cursor != null && String(filters.cursor).trim() !== "") {
    if (!parseClientsCursor(filters.cursor)) {
      return { items: [], nextCursor: null };
    }
  }
  const cursor = parseClientsCursor(filters.cursor);
  const where = clientsDirectoryWhere(filters, cursor);

  const rows = await db.client.findMany({
    where,
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: pageSize + 1,
    select: clientListSelect,
  });

  const page = rows.slice(0, pageSize);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > pageSize && last
      ? encodeClientsCursor({ name: last.name, id: last.id })
      : null;

  return { items: page.map(mapClientListRow), nextCursor };
}

export type ClientCard = {
  id: string;
  name: string;
  type: ClientType;
  phone: string;
  extraContacts: string | null;
  comment: string | null;
  /** T-02 — вид: выбранный (kindChosen) или по типу. */
  kind: ClientKind;
  kindChosen: boolean;
  email: string | null;
  messengers: ClientMessengers;
  source: ClientSource | null;
  sourceNote: string | null;
  requisites: ClientRequisites;
  /** Язык документов клиента (накладная). */
  locale: Locale;
  managerId: string;
  managerName: string;
  createdAt: Date;
  sites: Array<{
    id: string;
    name: string;
    type: SiteType;
    status: SiteStatus;
    purchaseTotals: CurrencyMoney[];
    volume: { qtySlabs: number; qtyAreaM2: string; saleCount: number };
  }>;
  sales: Array<{
    id: string;
    soldAt: Date;
    returnedAt: Date | null;
    targetType: string;
    qtySlabs: number | null;
    qtyAreaM2: string | null;
    price: string | null;
    currency: MoneyCurrency | null;
    paymentMethod: string | null;
    siteId: string | null;
    siteName: string | null;
    managerName: string;
    /** Правка №39 — вид камня (лента истории). */
    stoneName: string | null;
  }>;
  debts: Array<{
    id: string;
    amount: string;
    currency: MoneyCurrency;
    status: string;
    dueDate: Date | null;
    saleId: string;
  }>;
  reservations: Array<{
    id: string;
    customerName: string;
    expiresAt: Date;
    targetType: string;
  }>;
  purchaseTotals: CurrencyMoney[];
  debtTotals: CurrencyMoney[];
  volume: { qtySlabs: number; qtyAreaM2: string; saleCount: number };
};

export async function getClientDirectoryCard(
  db: Db,
  args: {
    clientId: string;
    canSeeAllClients: boolean;
    actorId: string | null;
    now?: Date;
  },
): Promise<ClientCard | null> {
  const row = await db.client.findUnique({
    where: { id: args.clientId },
    select: {
      id: true,
      name: true,
      type: true,
      phone: true,
      extraContacts: true,
      comment: true,
      kind: true,
      email: true,
      messengers: true,
      source: true,
      sourceNote: true,
      requisites: true,
      locale: true,
      managerId: true,
      createdAt: true,
      manager: { select: { name: true } },
      sites: {
        orderBy: [{ status: "asc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          type: true,
          status: true,
          sales: {
            select: {
              returnedAt: true,
              price: true,
              ...SALE_RETURNED_SELECT,
              currency: true,
              qtySlabs: true,
              qtyAreaM2: true,
            },
          },
        },
      },
      sales: {
        orderBy: [{ soldAt: "desc" }, { id: "desc" }],
        take: 200,
        select: {
          id: true,
          soldAt: true,
          returnedAt: true,
          targetType: true,
          qtySlabs: true,
          qtyAreaM2: true,
          price: true,
          ...SALE_RETURNED_SELECT,
          currency: true,
          paymentMethod: true,
          siteId: true,
          site: { select: { name: true } },
          manager: { select: { name: true } },
          ...SALE_STONE_SELECT,
        },
      },
      debts: {
        orderBy: [{ createdAt: "desc" }],
        take: 50,
        select: {
          id: true,
          amount: true,
          repaidAmount: true,
          currency: true,
          status: true,
          dueDate: true,
          saleRecordId: true,
        },
      },
    },
  });
  if (!row) return null;
  if (
    !canAccessDirectoryRecord({
      canSeeAllClients: args.canSeeAllClients,
      actorId: args.actorId,
      recordManagerId: row.managerId,
    }) &&
    // Q1 — не автор карточки: то же правило, что у списка (clientVisibleWhere).
    (await db.client.count({
      where: {
        AND: [
          { id: row.id },
          clientVisibleWhere({ canSeeAllClients: args.canSeeAllClients, actorId: args.actorId }),
        ],
      },
    })) === 0
  ) {
    return null;
  }

  const salesTot: SaleTotRow[] = row.sales.map((s) => ({
    returnedAt: s.returnedAt,
    price: netSaleFields(s).price,
    currency: (s.currency as MoneyCurrency | null) ?? null,
    qtySlabs: netSaleFields(s).qtySlabs,
    qtyAreaM2: netSaleFields(s).qtyAreaM2,
  }));

  const debtRows: DebtTotRow[] = row.debts.map((d) => ({
    status: d.status as DebtTotRow["status"],
    amount: d.amount.minus(d.repaidAmount ?? 0).toFixed(2),
    currency: d.currency as MoneyCurrency,
  }));

  // Active reservations: soft match by name or normalized phone (no clientId on Reservation yet).
  const now = args.now ?? new Date();
  const resRows = await db.reservation.findMany({
    where: {
      status: "ACTIVE",
      expiresAt: { gt: now },
      OR: [
        // Правка №39 — бронь с карточки (клиент из справочника) — по clientId.
        { clientId: row.id },
        { customerName: row.name },
        { customerContact: { contains: normalizeClientPhone(row.phone).slice(-9) || row.phone } },
      ],
    },
    orderBy: { expiresAt: "asc" },
    take: 30,
    select: {
      id: true,
      clientId: true,
      customerName: true,
      customerContact: true,
      expiresAt: true,
      targetType: true,
    },
  });
  const reservations = resRows.filter(
    (r) =>
      r.clientId === row.id ||
      r.customerName === row.name ||
      (r.customerContact != null && phonesMatch(r.customerContact, row.phone)),
  );

  return {
    id: row.id,
    name: row.name,
    type: row.type as ClientType,
    phone: row.phone,
    extraContacts: row.extraContacts,
    comment: row.comment,
    kind: effectiveClientKind({ kind: row.kind, type: row.type as ClientType }),
    kindChosen: row.kind != null,
    email: row.email,
    messengers: parseMessengers(row.messengers),
    source: (row.source as ClientSource | null) ?? null,
    sourceNote: row.sourceNote,
    requisites: parseRequisites(row.requisites),
    locale: isLocale(row.locale) ? row.locale : "ru",
    managerId: row.managerId,
    managerName: row.manager.name,
    createdAt: row.createdAt,
    sites: row.sites.map((s) => {
      const ss: SaleTotRow[] = s.sales.map((x) => ({
        returnedAt: x.returnedAt,
        price: netSaleFields(x).price,
        currency: (x.currency as MoneyCurrency | null) ?? null,
        qtySlabs: netSaleFields(x).qtySlabs,
        qtyAreaM2: netSaleFields(x).qtyAreaM2,
      }));
      return {
        id: s.id,
        name: s.name,
        type: s.type as SiteType,
        status: s.status as SiteStatus,
        purchaseTotals: purchaseTotalsFromSales(ss),
        volume: volumeTotalsFromSales(ss),
      };
    }),
    sales: row.sales.map((s) => ({
      id: s.id,
      soldAt: s.soldAt,
      returnedAt: s.returnedAt,
      targetType: s.targetType,
      qtySlabs: netSaleFields(s).qtySlabs,
      qtyAreaM2: netSaleFields(s).qtyAreaM2,
      price: netSaleFields(s).price,
      currency: (s.currency as MoneyCurrency | null) ?? null,
      paymentMethod: s.paymentMethod,
      siteId: s.siteId,
      siteName: s.site?.name ?? null,
      managerName: s.manager.name,
      stoneName: stoneNameOf(s),
    })),
    debts: row.debts.map((d) => ({
      id: d.id,
      amount: d.amount.minus(d.repaidAmount ?? 0).toFixed(2),
      currency: d.currency as MoneyCurrency,
      status: d.status,
      dueDate: d.dueDate,
      saleId: d.saleRecordId,
    })),
    reservations: reservations.map((r) => ({
      id: r.id,
      customerName: r.customerName,
      expiresAt: r.expiresAt,
      targetType: r.targetType,
    })),
    purchaseTotals: purchaseTotalsFromSales(salesTot),
    debtTotals: debtTotalsFromDebts(debtRows),
    volume: volumeTotalsFromSales(salesTot),
  };
}

export type SiteListFilters = {
  status?: SiteStatus | "ALL" | "";
  type?: SiteType | "";
  clientId?: string;
  q?: string;
  canSeeAllClients: boolean;
  actorId: string | null;
  take?: number;
};

export type SiteListItem = {
  id: string;
  name: string;
  type: SiteType;
  status: SiteStatus;
  address: string | null;
  clientId: string;
  clientName: string;
  managerId: string;
  managerName: string;
  purchaseTotals: CurrencyMoney[];
  volume: { qtySlabs: number; qtyAreaM2: string; saleCount: number };
};

export async function listSitesDirectory(
  db: Db,
  filters: SiteListFilters,
): Promise<SiteListItem[]> {
  const scope = clientListScope({
    canSeeAllClients: filters.canSeeAllClients,
    actorId: filters.actorId,
  });
  const where: Prisma.SiteWhereInput = { ...scope };
  if (filters.status === "ACTIVE" || filters.status === "COMPLETED") {
    where.status = filters.status;
  }
  if (
    filters.type === "RESIDENTIAL" ||
    filters.type === "COMMERCIAL" ||
    filters.type === "OTHER"
  ) {
    where.type = filters.type;
  }
  if (filters.clientId?.trim()) {
    where.clientId = filters.clientId.trim();
  }
  const q = filters.q?.trim();
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { address: { contains: q, mode: "insensitive" } },
      { client: { name: { contains: q, mode: "insensitive" } } },
    ];
  }

  const take = Math.min(100, Math.max(1, filters.take ?? 50));
  const rows = await db.site.findMany({
    where,
    orderBy: [{ status: "asc" }, { name: "asc" }],
    take,
    select: {
      id: true,
      name: true,
      type: true,
      status: true,
      address: true,
      clientId: true,
      managerId: true,
      client: { select: { name: true } },
      manager: { select: { name: true } },
      sales: {
        select: {
          returnedAt: true,
          price: true,
          ...SALE_RETURNED_SELECT,
          currency: true,
          qtySlabs: true,
          qtyAreaM2: true,
        },
      },
    },
  });

  return rows.map((r) => {
    const sales: SaleTotRow[] = r.sales.map((s) => ({
      returnedAt: s.returnedAt,
      price: netSaleFields(s).price,
      currency: (s.currency as MoneyCurrency | null) ?? null,
      qtySlabs: netSaleFields(s).qtySlabs,
      qtyAreaM2: netSaleFields(s).qtyAreaM2,
    }));
    return {
      id: r.id,
      name: r.name,
      type: r.type as SiteType,
      status: r.status as SiteStatus,
      address: r.address,
      clientId: r.clientId,
      clientName: r.client.name,
      managerId: r.managerId,
      managerName: r.manager.name,
      purchaseTotals: purchaseTotalsFromSales(sales),
      volume: volumeTotalsFromSales(sales),
    };
  });
}

export type SiteCard = {
  id: string;
  name: string;
  type: SiteType;
  status: SiteStatus;
  address: string | null;
  comment: string | null;
  contactPerson: string | null;
  clientId: string;
  clientName: string;
  clientPhone: string;
  managerId: string;
  managerName: string;
  sales: Array<{
    id: string;
    soldAt: Date;
    returnedAt: Date | null;
    targetType: string;
    qtySlabs: number | null;
    qtyAreaM2: string | null;
    price: string | null;
    currency: MoneyCurrency | null;
    paymentMethod: string | null;
    managerName: string;
  }>;
  purchaseTotals: CurrencyMoney[];
  debtTotals: CurrencyMoney[];
  volume: { qtySlabs: number; qtyAreaM2: string; saleCount: number };
};

export async function getSiteDirectoryCard(
  db: Db,
  args: {
    siteId: string;
    canSeeAllClients: boolean;
    actorId: string | null;
  },
): Promise<SiteCard | null> {
  const row = await db.site.findUnique({
    where: { id: args.siteId },
    select: {
      id: true,
      name: true,
      type: true,
      status: true,
      address: true,
      comment: true,
      contactPerson: true,
      clientId: true,
      managerId: true,
      client: { select: { name: true, phone: true } },
      manager: { select: { name: true } },
      sales: {
        orderBy: [{ soldAt: "desc" }, { id: "desc" }],
        take: 200,
        select: {
          id: true,
          soldAt: true,
          returnedAt: true,
          targetType: true,
          qtySlabs: true,
          qtyAreaM2: true,
          price: true,
          ...SALE_RETURNED_SELECT,
          currency: true,
          paymentMethod: true,
          manager: { select: { name: true } },
          debt: {
            select: {
              amount: true,
              currency: true,
              status: true,
            },
          },
        },
      },
    },
  });
  if (!row) return null;
  if (
    !canAccessDirectoryRecord({
      canSeeAllClients: args.canSeeAllClients,
      actorId: args.actorId,
      recordManagerId: row.managerId,
    }) &&
    // Q1 — не автор карточки: то же правило, что у списка (clientVisibleWhere).
    (await db.client.count({
      where: {
        AND: [
          { id: row.id },
          clientVisibleWhere({ canSeeAllClients: args.canSeeAllClients, actorId: args.actorId }),
        ],
      },
    })) === 0
  ) {
    return null;
  }

  const salesTot: SaleTotRow[] = row.sales.map((s) => ({
    returnedAt: s.returnedAt,
    price: netSaleFields(s).price,
    currency: (s.currency as MoneyCurrency | null) ?? null,
    qtySlabs: netSaleFields(s).qtySlabs,
    qtyAreaM2: netSaleFields(s).qtyAreaM2,
  }));

  const debtRows: DebtTotRow[] = [];
  for (const s of row.sales) {
    if (!s.debt) continue;
    debtRows.push({
      status: s.debt.status as DebtTotRow["status"],
      amount: s.debt.amount.toString(),
      currency: s.debt.currency as MoneyCurrency,
    });
  }

  return {
    id: row.id,
    name: row.name,
    type: row.type as SiteType,
    status: row.status as SiteStatus,
    address: row.address,
    comment: row.comment,
    contactPerson: row.contactPerson,
    clientId: row.clientId,
    clientName: row.client.name,
    clientPhone: row.client.phone,
    managerId: row.managerId,
    managerName: row.manager.name,
    sales: row.sales.map((s) => ({
      id: s.id,
      soldAt: s.soldAt,
      returnedAt: s.returnedAt,
      targetType: s.targetType,
      qtySlabs: netSaleFields(s).qtySlabs,
      qtyAreaM2: netSaleFields(s).qtyAreaM2,
      price: netSaleFields(s).price,
      currency: (s.currency as MoneyCurrency | null) ?? null,
      paymentMethod: s.paymentMethod,
      managerName: s.manager.name,
    })),
    purchaseTotals: purchaseTotalsFromSales(salesTot),
    debtTotals: debtTotalsFromDebts(debtRows),
    volume: volumeTotalsFromSales(salesTot),
  };
}

/**
 * Mark site COMPLETED. Scope-checked. Returns error code string or null on ok.
 */
export async function completeSiteRecord(
  db: Db,
  args: {
    siteId: string;
    canSeeAllClients: boolean;
    actorId: string | null;
  },
): Promise<{ ok: true } | { ok: false; code: "NOT_FOUND" | "FORBIDDEN" | "ALREADY" }> {
  const site = await db.site.findUnique({
    where: { id: args.siteId },
    select: { id: true, managerId: true, status: true },
  });
  if (!site) return { ok: false, code: "NOT_FOUND" };
  if (
    !canAccessDirectoryRecord({
      canSeeAllClients: args.canSeeAllClients,
      actorId: args.actorId,
      recordManagerId: site.managerId,
    })
  ) {
    return { ok: false, code: "FORBIDDEN" };
  }
  if (site.status === "COMPLETED") return { ok: false, code: "ALREADY" };
  await db.site.update({
    where: { id: site.id },
    data: { status: "COMPLETED" },
  });
  return { ok: true };
}
