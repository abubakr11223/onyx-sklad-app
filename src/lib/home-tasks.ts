// Главная (U1-B): вместо 21 карточки-дубля меню — 2–4 задачи роли со счётчиком.
//
// Правило: число на плитке = число строк в списке, куда ведёт ссылка. Поэтому
// каждый счётчик строится ТЕМ ЖЕ where-хелпером, что и целевой список:
//   • «К отгрузке сегодня» → shipmentsListWhere(open, today) = /otgruzki?today=1
//     (сегодня + просроченные + без даты — Q1)
//   • «Фотозапросы»       → photoTasksListWhere             = /fotozapros
//   • «Требует проверки»  → NEEDS_CHECK_WHERE               = /poisk?check=1
//   • «Новые заявки»      → leadsPageWhere(status NEW)      = /zayavki?status=NEW
//     (менеджер — «Мои партнёры» + не закреплённые, как вид «Заявок» по умолчанию)
//   • «Ждут ответа»       → leadsPageWhere(awaiting)        = /zayavki?status=WAIT
//   • «Продажи сегодня»   → saleHistoryWhere(сегодня)       = /prodazha?view=history&from=…&to=…
//   • «Долги»             → debtSummary                     = /dolzhniki (итоги там же)
//   • «Задачи просрочены» → overdueTasksWhere (менеджер — свои) = /zadachi?tab=overdue
//   • «Брони истекают»    → ACTIVE + reservationListScope, срок до конца завтра.
//     Ссылка — вкладка «Истекают» (/bron?expiring=1), то же окно срока.
// Только count()/агрегаты, один Promise.all, без N+1. Сбой одного счётчика
// скрывает только его плитку.

import type { PrismaClient } from "@prisma/client";
import type { Capabilities } from "@/lib/permissions";
import { shipmentsListWhere } from "@/lib/shipments";
import { photoTasksListWhere } from "@/lib/photo-requests";
import { countNeedsCheck } from "@/lib/poisk-check";
import { leadsPageWhere } from "@/lib/leads";
import {
  filtersFromSearchParams,
  saleHistoryAccess,
  saleHistoryTotals,
  saleHistoryWhere,
} from "@/lib/sale-history";
import { debtSummary, type CurrencyMoney } from "@/lib/debts";
import { reservationListScope } from "@/lib/reservations";
import { endOfTomorrowTashkent } from "@/lib/reservation-reminders";
import { todayTashkentISO } from "@/lib/datetime";
import { overdueTasksWhere } from "@/lib/manager-tasks";

export type HomeRole = "owner" | "manager" | "warehouse";

export type HomeTaskKey =
  | "shipToday"
  | "photos"
  | "needsCheck"
  | "reservationsExpiring"
  | "tasksOverdue"
  | "newLeads"
  | "leadsAwaiting"
  | "debts"
  | "salesToday";

export type HomeTask = {
  key: HomeTaskKey;
  count: number;
  href: string;
  /** «Долги» — остаток; «Продажи сегодня» — сумма (Q1). По валютам: сум и $ не складываются. */
  money?: CurrencyMoney[];
};

/** Роль главной — по правам, а не по строке роли (зав. складом = склад). */
export function homeRoleOf(caps: Capabilities): HomeRole | null {
  if (caps.canSeeDebts) return "owner";
  if (caps.canSell) return "manager";
  if (caps.canManageWarehouse) return "warehouse";
  return null;
}

/** Плитки роли — в этом порядке. */
export function homeTaskKeys(role: HomeRole | null): HomeTaskKey[] {
  switch (role) {
    case "warehouse":
      return ["shipToday", "photos", "needsCheck"];
    case "manager":
      // Правка 29: менеджер начинает день с новых заявок и тех, что ждут ответа.
      return ["newLeads", "leadsAwaiting", "tasksOverdue", "reservationsExpiring"];
    case "owner":
      return ["debts", "salesToday", "needsCheck", "reservationsExpiring"];
    default:
      return [];
  }
}

/** Ссылка плитки — на список, отфильтрованный ровно до этого набора. */
export function homeTaskHref(key: HomeTaskKey, todayIso: string): string {
  switch (key) {
    case "shipToday":
      return "/otgruzki?today=1";
    case "photos":
      return "/fotozapros";
    case "needsCheck":
      return "/poisk?check=1";
    case "reservationsExpiring":
      return "/bron?expiring=1";
    case "tasksOverdue":
      return "/zadachi?tab=overdue";
    case "newLeads":
      return "/zayavki?status=NEW";
    case "leadsAwaiting":
      return "/zayavki?status=WAIT";
    case "debts":
      return "/dolzhniki";
    case "salesToday":
      return `/prodazha?view=history&from=${todayIso}&to=${todayIso}`;
  }
}

/** Брони «истекают скоро»: срок ещё не прошёл и наступит до конца завтра (Ташкент). */
export function expiringReservationsWhere(
  caps: Pick<Capabilities, "canSeeAllReservations">,
  actorId: string | null,
  now: Date,
) {
  return {
    status: "ACTIVE" as const,
    ...reservationListScope({
      canSeeAllReservations: caps.canSeeAllReservations,
      actorId,
    }),
    expiresAt: { gt: now, lte: endOfTomorrowTashkent(now) },
  };
}

// Where-хелперы счётчиков «работы» — общие с бейджами меню (src/lib/nav-badges.ts):
// число на плитке, на бейдже и строк в списке — одно и то же.

/** «К отгрузке сегодня» = /otgruzki?today=1. */
export function shipTodayWhere(
  caps: Pick<Capabilities, "canConfirmShipment" | "canSeeAllClients">,
  actorId: string | null,
) {
  return shipmentsListWhere({
    canSeeAll: caps.canConfirmShipment || caps.canSeeAllClients,
    actorId,
    tab: "open",
    filters: { today: true },
  });
}

/** Ждущие фотозапросы = /fotozapros (менеджеру — только PENDING). */
export function pendingPhotosWhere(
  caps: Pick<Capabilities, "canRequestPhoto">,
  actorId: string | null,
) {
  const scope = photoTasksListWhere({ canRequestPhoto: caps.canRequestPhoto, actorId });
  // Менеджеру/владельцу список показывает все запросы — на плитке ждущие.
  return caps.canRequestPhoto ? { ...scope, status: "PENDING" as const } : scope;
}

/**
 * Правка 29 — менеджеру «Заявки» по умолчанию открываются видом «Мои
 * партнёры» (+ не закреплённые и QR). Владельцу — «Все».
 */
export function leadsDefaultMine(caps: Capabilities): boolean {
  return homeRoleOf(caps) === "manager";
}

/** Чей вид «Заявок» по умолчанию: id менеджера или undefined («Все»). */
export function leadsScopeId(caps: Capabilities, actorId: string | null): string | undefined {
  return actorId && leadsDefaultMine(caps) ? actorId : undefined;
}

/** «Новые заявки» = /zayavki?status=NEW (в виде по умолчанию этого пользователя). */
export function newLeadsWhere(mineScopeManagerId?: string) {
  return leadsPageWhere({ status: "NEW", cursor: null, mineScopeManagerId });
}

/** «Ждут ответа» = /zayavki?status=WAIT (в виде по умолчанию этого пользователя). */
export function awaitingLeadsWhere(mineScopeManagerId?: string) {
  return leadsPageWhere({ awaiting: true, cursor: null, mineScopeManagerId });
}

/** Просроченные задачи (менеджер — свои) = /zadachi?tab=overdue. */
export function overdueTasksCountWhere(
  caps: Pick<Capabilities, "canSeeAllClients">,
  actorId: string,
  now: Date,
) {
  return overdueTasksWhere({ canSeeAllClients: caps.canSeeAllClients, actorId }, now);
}

function guard<T>(p: Promise<T>, key: HomeTaskKey): Promise<T | null> {
  return p.catch((e: unknown) => {
    console.warn(`[home] ${key}:`, e);
    return null;
  });
}

/** Счётчики плиток роли. Скрытые правами плитки не считаются вовсе. */
export async function loadHomeTasks(
  db: PrismaClient,
  args: { caps: Capabilities; actorId: string | null; now?: Date },
): Promise<HomeTask[]> {
  const { caps, actorId } = args;
  const now = args.now ?? new Date();
  const today = todayTashkentISO(now);
  const keys = homeTaskKeys(homeRoleOf(caps));

  const load = (key: HomeTaskKey): Promise<HomeTask | null> => {
    const href = homeTaskHref(key, today);
    const task = (count: number, money?: CurrencyMoney[]): HomeTask =>
      money ? { key, count, href, money } : { key, count, href };
    switch (key) {
      case "shipToday": {
        if (!caps.canSeeShipments) return Promise.resolve(null);
        const where = shipTodayWhere(caps, actorId);
        return guard(db.shipment.count({ where }).then((n) => task(n)), key);
      }
      case "photos": {
        if (!caps.canViewPhotoTasks) return Promise.resolve(null);
        const where = pendingPhotosWhere(caps, actorId);
        return guard(db.photoRequest.count({ where }).then((n) => task(n)), key);
      }
      case "needsCheck": {
        if (!caps.canManageWarehouse) return Promise.resolve(null);
        return guard(countNeedsCheck(db).then((c) => task(c.total)), key);
      }
      case "reservationsExpiring": {
        if (!caps.canReserve) return Promise.resolve(null);
        if (!caps.canSeeAllReservations && !actorId) return Promise.resolve(null);
        const where = expiringReservationsWhere(caps, actorId, now);
        return guard(db.reservation.count({ where }).then((n) => task(n)), key);
      }
      case "tasksOverdue": {
        // Тендер ТЗ T-11 — просроченные задачи менеджера (свои).
        if (!caps.canSeeClients || !actorId) return Promise.resolve(null);
        const where = overdueTasksCountWhere(caps, actorId, now);
        return guard(db.managerTask.count({ where }).then((n) => task(n)), key);
      }
      case "newLeads": {
        if (!caps.canSeeLeads) return Promise.resolve(null);
        const where = newLeadsWhere(leadsScopeId(caps, actorId));
        return guard(db.lead.count({ where }).then((n) => task(n)), key);
      }
      case "leadsAwaiting": {
        if (!caps.canSeeLeads) return Promise.resolve(null);
        const where = awaitingLeadsWhere(leadsScopeId(caps, actorId));
        return guard(db.lead.count({ where }).then((n) => task(n)), key);
      }
      case "debts": {
        if (!caps.canSeeDebts) return Promise.resolve(null);
        return guard(
          debtSummary(db, { now }).then((s) => task(s.activeDebtorCount, s.activeByCurrency)),
          key,
        );
      }
      case "salesToday": {
        const access = saleHistoryAccess({
          canSell: caps.canSell,
          canSeeHistory: caps.canSeeHistory,
          actorId,
        });
        if (!access.allowed) return Promise.resolve(null);
        const filters = filtersFromSearchParams({ from: today, to: today }, access.managerId);
        const where = saleHistoryWhere(filters, null);
        // Q1 — рядом с числом сумма (та же выборка, что итог истории). Сбой
        // суммы не прячет плитку: число остаётся. Цены — только canSeePrices.
        const money: Promise<CurrencyMoney[] | undefined> = caps.canSeePrices
          ? Promise.resolve()
              .then(() => saleHistoryTotals(db, filters))
              .catch((e: unknown) => {
                console.warn(`[home] ${key} totals:`, e);
                return undefined;
              })
          : Promise.resolve(undefined);
        return guard(
          Promise.all([db.saleRecord.count({ where }), money]).then(([n, m]) => task(n, m)),
          key,
        );
      }
    }
  };

  const tasks = await Promise.all(keys.map(load));
  return tasks.filter((t): t is HomeTask => t !== null);
}
