// Тендер ТЗ T-10 (§4.9) — блок «Требует внимания» в сводке владельца:
// просроченные долги, брони, истекающие в ближайшие 24 ч, просроченные задачи
// менеджеров (ManagerTask: doneAt IS NULL и dueAt < now). Счётчики — count /
// groupBy в SQL, списки — первые 5 строк по сроку.

import type { PrismaClient } from "@prisma/client";
import type { MoneyCurrency } from "@/lib/clients";
import { centsToStr, decToCents } from "@/lib/svodka-ratings";

type Db = PrismaClient;
type Dec = { toString(): string } | null | undefined;

export const CRITICAL_LIST = 5;
export const RESERVATION_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Остаток долга: amount − repaidAmount, не ниже 0. */
export function debtLeft(amount: Dec, repaid: Dec): bigint {
  const left = decToCents(amount) - decToCents(repaid);
  return left > 0n ? left : 0n;
}

export type OverdueDebtRow = {
  id: string;
  name: string;
  /** Карточка клиента в «Должниках» (null — старый долг без клиента). */
  clientId: string | null;
  currency: MoneyCurrency;
  left: string;
  dueDate: Date;
};

export type CriticalEvents = {
  overdueDebts: { count: number; totals: { currency: MoneyCurrency; amount: string; count: number }[]; rows: OverdueDebtRow[] };
  expiringReservations: { count: number; rows: { id: string; customerName: string; managerName: string; expiresAt: Date }[] };
  overdueTasks: { count: number; rows: { id: string; title: string; assigneeName: string; dueAt: Date; clientId: string | null }[] };
};

/** Суммы просроченных долгов по валютам (сум и $ отдельно). */
export function debtTotals(
  groups: readonly { currency: string; _sum: { amount: Dec; repaidAmount: Dec }; _count: { _all: number } }[],
): { currency: MoneyCurrency; amount: string; count: number }[] {
  const out: { currency: MoneyCurrency; amount: string; count: number }[] = [];
  for (const c of ["UZS", "USD"] as const) {
    const g = groups.find((x) => x.currency === c);
    if (!g || g._count._all === 0) continue;
    out.push({ currency: c, amount: centsToStr(debtLeft(g._sum.amount, g._sum.repaidAmount)), count: g._count._all });
  }
  return out;
}

export async function loadCriticalEvents(db: Db, now: Date = new Date()): Promise<CriticalEvents> {
  const debtWhere = { status: "ACTIVE" as const, dueDate: { lt: now } };
  const resWhere = {
    status: "ACTIVE" as const,
    expiresAt: { gt: now, lte: new Date(now.getTime() + RESERVATION_WINDOW_MS) },
  };
  const taskWhere = { doneAt: null, dueAt: { lt: now } };
  const [debtGroups, debtRows, resCount, resRows, taskCount, taskRows] = await Promise.all([
    db.debt.groupBy({
      by: ["currency"],
      where: debtWhere,
      _sum: { amount: true, repaidAmount: true },
      _count: { _all: true },
    }),
    db.debt.findMany({
      where: debtWhere,
      orderBy: [{ dueDate: "asc" }, { id: "asc" }],
      take: CRITICAL_LIST,
      select: {
        id: true,
        amount: true,
        repaidAmount: true,
        currency: true,
        dueDate: true,
        clientId: true,
        client: { select: { name: true } },
        saleRecord: { select: { customerName: true } },
      },
    }),
    db.reservation.count({ where: resWhere }),
    db.reservation.findMany({
      where: resWhere,
      orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
      take: CRITICAL_LIST,
      select: { id: true, customerName: true, expiresAt: true, manager: { select: { name: true } } },
    }),
    db.managerTask.count({ where: taskWhere }),
    db.managerTask.findMany({
      where: taskWhere,
      orderBy: [{ dueAt: "asc" }, { id: "asc" }],
      take: CRITICAL_LIST,
      select: { id: true, title: true, dueAt: true, clientId: true, assignee: { select: { name: true } } },
    }),
  ]);
  const totals = debtTotals(debtGroups);
  return {
    overdueDebts: {
      count: totals.reduce((n, t) => n + t.count, 0),
      totals,
      rows: debtRows.map((d) => ({
        id: d.id,
        name: d.client?.name ?? d.saleRecord.customerName,
        clientId: d.clientId ?? null,
        currency: d.currency as MoneyCurrency,
        left: centsToStr(debtLeft(d.amount, d.repaidAmount)),
        dueDate: d.dueDate!,
      })),
    },
    expiringReservations: {
      count: resCount,
      rows: resRows.map((r) => ({ id: r.id, customerName: r.customerName, managerName: r.manager.name, expiresAt: r.expiresAt })),
    },
    overdueTasks: {
      count: taskCount,
      rows: taskRows.map((t) => ({ id: t.id, title: t.title, assigneeName: t.assignee.name, dueAt: t.dueAt, clientId: t.clientId })),
    },
  };
}
