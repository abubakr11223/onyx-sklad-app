// Правка №39 — карточка клиента: ОДНА лента истории вместо вкладок.
// Продажи, оплаты, брони, отгрузки, заявки, задачи и заметки (создание и
// правки карточки) — по времени, новые сверху. Деньги несут свою валюту:
// UZS и USD не складываются (здесь вообще ничего не суммируется).
//
// Чистая часть (merge / filter / parse) тестируется без базы; загрузка —
// ограниченные findMany (take), без unbounded запросов.

import type { Prisma, PrismaClient } from "@prisma/client";
import { normalizeClientPhone, phonesMatch, type MoneyCurrency } from "@/lib/clients";

type Db = PrismaClient | Prisma.TransactionClient;

/** Сколько строк каждого вида берём в ленту (продажи — из карточки, 200). */
export const CLIENT_HISTORY_TAKE = 50;

export type ClientHistoryEvent =
  | {
      kind: "sale";
      id: string;
      at: Date;
      targetType: string;
      stoneName: string | null;
      qtySlabs: number | null;
      qtyAreaM2: string | null;
      price: string | null;
      currency: MoneyCurrency | null;
      paymentMethod: string | null;
      siteName: string | null;
      managerName: string;
      returned: boolean;
    }
  | {
      kind: "payment";
      id: string;
      at: Date;
      amount: string;
      currency: MoneyCurrency;
      method: string;
      refund: boolean;
      /** Погашение долга (а не оплата при оформлении продажи). */
      toDebt: boolean;
      receivedByName: string;
    }
  | {
      kind: "reservation";
      id: string;
      at: Date;
      targetType: string;
      stoneName: string | null;
      status: "ACTIVE" | "COMPLETED" | "CANCELLED" | "EXPIRED";
      expiresAt: Date;
      managerName: string;
    }
  | {
      kind: "shipment";
      id: string;
      at: Date;
      state: "open" | "done" | "cancelled";
      plannedAt: Date | null;
      lineCount: number;
    }
  | {
      kind: "lead";
      id: string;
      at: Date;
      status: "NEW" | "CONTACTED" | "CLOSED";
      stoneName: string | null;
      requestedSlabs: number | null;
      requestedAreaM2: string | null;
      note: string | null;
      fromName: string | null;
    }
  | {
      kind: "task";
      id: string;
      at: Date;
      title: string;
      done: boolean;
      assigneeName: string;
    }
  | {
      kind: "note";
      id: string;
      at: Date;
      /** created — карточка заведена (с комментарием), edited — правка карточки. */
      what: "created" | "edited";
      userName: string | null;
      text: string | null;
    };

export type ClientHistoryKind = ClientHistoryEvent["kind"];

/** Фильтр ленты (?tab=). Старые вкладки карточки (obekty, dolgi …) = «всё». */
export const CLIENT_HISTORY_FILTERS = [
  "prodazhi",
  "oplaty",
  "broni",
  "otgruzki",
  "zayavki",
  "zadachi",
] as const;
export type ClientHistoryFilter = (typeof CLIENT_HISTORY_FILTERS)[number] | "all";

const FILTER_KIND: Record<Exclude<ClientHistoryFilter, "all">, ClientHistoryKind> = {
  prodazhi: "sale",
  oplaty: "payment",
  broni: "reservation",
  otgruzki: "shipment",
  zayavki: "lead",
  zadachi: "task",
};

export function parseClientHistoryFilter(raw: string | null | undefined): ClientHistoryFilter {
  const v = (raw ?? "").trim();
  return (CLIENT_HISTORY_FILTERS as readonly string[]).includes(v) ? (v as ClientHistoryFilter) : "all";
}

export function clientHistoryFilterKind(f: Exclude<ClientHistoryFilter, "all">): ClientHistoryKind {
  return FILTER_KIND[f];
}

// При равном времени: продажа раньше своей оплаты/отгрузки в списке «новые
// сверху» выглядит естественно, если продажа ниже — поэтому порядок видов.
const KIND_ORDER: Record<ClientHistoryKind, number> = {
  shipment: 0,
  payment: 1,
  sale: 2,
  reservation: 3,
  lead: 4,
  task: 5,
  note: 6,
};

/** Новые сверху; при равном времени — стабильно по виду и id. */
export function mergeClientHistory(events: readonly ClientHistoryEvent[]): ClientHistoryEvent[] {
  return [...events].sort((a, b) => {
    const dt = b.at.getTime() - a.at.getTime();
    if (dt !== 0) return dt;
    const dk = KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
    if (dk !== 0) return dk;
    return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
  });
}

export function filterClientHistory(
  events: readonly ClientHistoryEvent[],
  filter: ClientHistoryFilter,
): ClientHistoryEvent[] {
  if (filter === "all") return [...events];
  const kind = FILTER_KIND[filter];
  return events.filter((e) => e.kind === kind);
}

/** Счётчики для вкладок фильтра. */
export function countClientHistory(events: readonly ClientHistoryEvent[]): Record<ClientHistoryKind, number> {
  const out: Record<ClientHistoryKind, number> = {
    sale: 0,
    payment: 0,
    reservation: 0,
    shipment: 0,
    lead: 0,
    task: 0,
    note: 0,
  };
  for (const e of events) out[e.kind] += 1;
  return out;
}

type StoneRef = {
  slab?: { stoneType: { name: string } } | null;
  piece?: { stoneType: { name: string } } | null;
  batch?: { stoneType: { name: string } } | null;
} | null;

/** Название камня продажи/брони (вид плиты, куска или партии). */
export function stoneNameOf(r: StoneRef): string | null {
  if (!r) return null;
  return r.slab?.stoneType.name ?? r.piece?.stoneType.name ?? r.batch?.stoneType.name ?? null;
}

const STONE_SELECT = {
  slab: { select: { stoneType: { select: { name: true } } } },
  piece: { select: { stoneType: { select: { name: true } } } },
  batch: { select: { stoneType: { select: { name: true } } } },
} as const;

/** Выбор для продаж карточки — название камня в ленте. */
export const SALE_STONE_SELECT = STONE_SELECT;

/**
 * Всё, кроме продаж (они уже загружены карточкой, getClientDirectoryCard),
 * одним параллельным заходом. Видимость самой карточки проверена раньше
 * (clientVisibleWhere); здесь — только права на виды событий (заявки).
 */
export async function loadClientHistoryExtras(
  db: Db,
  args: {
    client: {
      id: string;
      name: string;
      phone: string;
      createdAt: Date;
      comment: string | null;
      managerName: string;
    };
    canSeeLeads: boolean;
    take?: number;
  },
): Promise<ClientHistoryEvent[]> {
  const take = args.take ?? CLIENT_HISTORY_TAKE;
  const { client } = args;
  const phoneTail = normalizeClientPhone(client.phone).slice(-9) || client.phone;

  const [payments, reservations, shipments, leads, tasks, edits] = await Promise.all([
    db.payment.findMany({
      where: { saleRecord: { clientId: client.id } },
      orderBy: [{ paidAt: "desc" }, { id: "desc" }],
      take,
      select: {
        id: true,
        paidAt: true,
        amount: true,
        currency: true,
        method: true,
        kind: true,
        debtId: true,
        receivedBy: { select: { name: true } },
      },
    }),
    // Бронь привязана к клиенту (clientId) или — старые — по имени/телефону.
    db.reservation.findMany({
      where: {
        OR: [
          { clientId: client.id },
          { clientId: null, customerName: client.name },
          { clientId: null, customerContact: { contains: phoneTail } },
        ],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take,
      select: {
        id: true,
        clientId: true,
        customerName: true,
        customerContact: true,
        createdAt: true,
        expiresAt: true,
        status: true,
        targetType: true,
        manager: { select: { name: true } },
        ...STONE_SELECT,
      },
    }),
    db.shipment.findMany({
      where: { clientId: client.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take,
      select: {
        id: true,
        createdAt: true,
        completedAt: true,
        cancelledAt: true,
        plannedAt: true,
        _count: { select: { lines: true } },
      },
    }),
    args.canSeeLeads
      ? db.lead.findMany({
          where: { clientId: client.id },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take,
          select: {
            id: true,
            createdAt: true,
            status: true,
            requestedSlabs: true,
            requestedAreaM2: true,
            note: true,
            clientName: true,
            stoneType: { select: { name: true } },
            createdBy: { select: { name: true } },
          },
        })
      : Promise.resolve([]),
    // Открытые задачи — в блоке «Задачи» сверху; в ленте — выполненные.
    db.managerTask.findMany({
      where: { clientId: client.id, doneAt: { not: null } },
      orderBy: [{ doneAt: "desc" }, { id: "desc" }],
      take,
      select: { id: true, title: true, doneAt: true, assignee: { select: { name: true } } },
    }),
    db.auditLog.findMany({
      where: { entityType: "Client", entityId: client.id, action: "CLIENT_EDIT" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take,
      select: { id: true, createdAt: true, user: { select: { name: true } } },
    }),
  ]);

  const events: ClientHistoryEvent[] = [];
  for (const p of payments) {
    events.push({
      kind: "payment",
      id: p.id,
      at: p.paidAt,
      amount: p.amount.toFixed(2),
      currency: p.currency as MoneyCurrency,
      method: p.method,
      refund: p.kind === "REFUND",
      toDebt: p.debtId != null,
      receivedByName: p.receivedBy.name,
    });
  }
  for (const r of reservations) {
    // Мягкое совпадение старых броней — тем же правилом, что в карточке.
    if (
      r.clientId !== client.id &&
      r.customerName !== client.name &&
      !(r.customerContact != null && phonesMatch(r.customerContact, client.phone))
    ) {
      continue;
    }
    events.push({
      kind: "reservation",
      id: r.id,
      at: r.createdAt,
      targetType: r.targetType,
      stoneName: stoneNameOf(r),
      status: r.status,
      expiresAt: r.expiresAt,
      managerName: r.manager.name,
    });
  }
  for (const s of shipments) {
    events.push({
      kind: "shipment",
      id: s.id,
      at: s.completedAt ?? s.cancelledAt ?? s.createdAt,
      state: s.cancelledAt ? "cancelled" : s.completedAt ? "done" : "open",
      plannedAt: s.plannedAt,
      lineCount: s._count.lines,
    });
  }
  for (const l of leads) {
    events.push({
      kind: "lead",
      id: l.id,
      at: l.createdAt,
      status: l.status,
      stoneName: l.stoneType?.name ?? null,
      requestedSlabs: l.requestedSlabs,
      requestedAreaM2: l.requestedAreaM2 != null ? l.requestedAreaM2.toString() : null,
      note: l.note,
      fromName: l.createdBy?.name ?? l.clientName ?? null,
    });
  }
  for (const t of tasks) {
    if (!t.doneAt) continue;
    events.push({
      kind: "task",
      id: t.id,
      at: t.doneAt,
      title: t.title,
      done: true,
      assigneeName: t.assignee.name,
    });
  }
  for (const e of edits) {
    events.push({
      kind: "note",
      id: e.id,
      at: e.createdAt,
      what: "edited",
      userName: e.user?.name ?? null,
      text: null,
    });
  }
  events.push({
    kind: "note",
    id: `created-${client.id}`,
    at: client.createdAt,
    what: "created",
    userName: client.managerName,
    text: client.comment,
  });
  return events;
}
