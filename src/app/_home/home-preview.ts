// F2-C — «Сегодня» как в прототипе p3: под заголовком задачи (число в
// заголовке секции) — первые строки самого списка (кто, что, когда), а не
// только число. Только чтение: тот же where, что у счётчика задачи
// (src/lib/home-tasks.ts) и у целевого списка, take ≤ 3, без N+1.
// Сбой выборки одной задачи прячет только её строки — число остаётся.

import type { PrismaClient } from "@prisma/client";
import type { Capabilities } from "@/lib/permissions";
import type { Locale } from "@/lib/i18n/locale";
import {
  awaitingLeadsWhere,
  expiringReservationsWhere,
  homeTaskHref,
  leadsScopeId,
  newLeadsWhere,
  type HomeTask,
  type HomeTaskKey,
} from "@/lib/home-tasks";
import {
  filtersFromSearchParams,
  saleHistoryAccess,
  saleHistoryTotals,
  saleHistoryWhere,
} from "@/lib/sale-history";
import { todayTashkentISO } from "@/lib/datetime";
import { listShipments } from "@/lib/shipments";
import { photoTasksListWhere } from "@/lib/photo-requests";
import { listDebts } from "@/lib/debts";
import { overdueTasksWhere } from "@/lib/manager-tasks";
import { formatDebtMoney } from "@/lib/debts-ui";

/** Сколько строк задачи показывать на главной. */
export const HOME_PREVIEW_ROWS = 3;

export type PreviewRow = {
  id: string;
  title: string;
  subtitle: string | null;
  /** Справа: дата/сумма. */
  after: string | null;
  afterTone?: "honey" | "danger" | "muted";
  href: string;
};

const TZ = "Asia/Tashkent";
const intlLocale = (l: Locale) => (l === "uz" ? "uz-Latn-UZ" : "ru-RU");

/** «8 дек» / «8-dek». */
export function shortDay(d: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { day: "numeric", month: "short", timeZone: TZ })
    .format(d)
    .replace(/\.$/, "");
}

/** «воскресенье, 6 декабря» / «yakshanba, 6-dekabr». */
export function longToday(now: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: TZ,
  }).format(now);
}

/** Время «14:30» (для броней, что истекают сегодня). */
function hhmm(d: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(intlLocale(locale), { hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(d);
}

function guard<T>(p: Promise<T>, key: string): Promise<T | null> {
  return p.catch((e: unknown) => {
    console.warn(`[home-preview] ${key}:`, e);
    return null;
  });
}

const join = (...xs: Array<string | null | undefined | false>) =>
  xs.filter((x): x is string => typeof x === "string" && x.trim() !== "").join(" · ") || null;

export async function loadHomePreviews(
  db: PrismaClient,
  args: {
    caps: Capabilities;
    actorId: string | null;
    tasks: HomeTask[];
    locale: Locale;
    labels: { showroom: string; until: (d: string) => string; today: (t: string) => string; overdue: string };
    now?: Date;
  },
): Promise<Partial<Record<HomeTaskKey, PreviewRow[]>>> {
  const { caps, actorId, tasks, locale, labels } = args;
  const now = args.now ?? new Date();
  const todayKey = shortDay(now, locale);
  const take = HOME_PREVIEW_ROWS;

  const load = async (t: HomeTask): Promise<[HomeTaskKey, PreviewRow[] | null]> => {
    if (t.count === 0) return [t.key, []];
    switch (t.key) {
      case "shipToday": {
        const rows = await guard(
          listShipments(db, {
            canSeeAll: caps.canConfirmShipment || caps.canSeeAllClients,
            actorId,
            tab: "open",
            take,
            filters: { today: true },
            locale,
          }),
          t.key,
        );
        return [
          t.key,
          rows?.map((s) => ({
            id: s.id,
            title: s.clientName ?? (s.isShowroom ? labels.showroom : s.managerName),
            subtitle: join(s.stoneLabel, s.gabarit),
            after: s.plannedAt
              ? s.plannedHasTime
                ? `${shortDay(s.plannedAt, locale)}, ${hhmm(s.plannedAt, locale)}`
                : shortDay(s.plannedAt, locale)
              : null,
            afterTone: s.planOverdue || s.isUrgent ? "danger" : "honey",
            href: `/otgruzki?today=1#s-${s.id}`,
          })) ?? null,
        ];
      }
      case "photos": {
        const scope = photoTasksListWhere({ canRequestPhoto: caps.canRequestPhoto, actorId });
        const where = caps.canRequestPhoto ? { ...scope, status: "PENDING" as const } : scope;
        const rows = await guard(
          db.photoRequest.findMany({
            where,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take,
            select: {
              id: true,
              comment: true,
              createdAt: true,
              batch: { select: { stoneType: { select: { name: true } } } },
              batchPattern: { select: { description: true } },
            },
          }),
          t.key,
        );
        return [
          t.key,
          rows?.map((r) => ({
            id: r.id,
            title: r.batch.stoneType.name,
            subtitle: join(r.batchPattern?.description, r.comment),
            after: shortDay(r.createdAt, locale),
            afterTone: "muted" as const,
            href: "/fotozapros",
          })) ?? null,
        ];
      }
      case "reservationsExpiring": {
        const rows = await guard(
          db.reservation.findMany({
            where: expiringReservationsWhere(caps, actorId, now),
            orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
            take,
            select: {
              id: true,
              customerName: true,
              expiresAt: true,
              qtySlabs: true,
              slab: { select: { label: true, code: true, stoneType: { select: { name: true } } } },
              piece: { select: { code: true, stoneType: { select: { name: true } } } },
              batch: { select: { stoneType: { select: { name: true } } } },
            },
          }),
          t.key,
        );
        return [
          t.key,
          rows?.map((r) => {
            const stone = r.slab?.stoneType.name ?? r.piece?.stoneType.name ?? r.batch?.stoneType.name ?? null;
            const day = shortDay(r.expiresAt, locale);
            return {
              id: r.id,
              title: r.customerName,
              subtitle: join(stone, r.slab?.label, r.slab?.code ?? r.piece?.code),
              after: day === todayKey ? labels.today(hhmm(r.expiresAt, locale)) : labels.until(day),
              afterTone: "honey" as const,
              href: "/bron?expiring=1",
            };
          }) ?? null,
        ];
      }
      case "tasksOverdue": {
        // Тендер ТЗ T-11 — просроченные задачи (тот же where, что счётчик).
        const rows = await guard(
          db.managerTask.findMany({
            where: overdueTasksWhere({ canSeeAllClients: caps.canSeeAllClients, actorId }, now),
            orderBy: [{ dueAt: "asc" }, { id: "asc" }],
            take,
            select: { id: true, title: true, dueAt: true, client: { select: { name: true } } },
          }),
          t.key,
        );
        return [
          t.key,
          rows?.map((r) => ({
            id: r.id,
            title: r.title,
            subtitle: r.client?.name ?? null,
            after: shortDay(r.dueAt, locale),
            afterTone: "danger" as const,
            href: `/zadachi/${r.id}`,
          })) ?? null,
        ];
      }
      case "newLeads":
      case "leadsAwaiting": {
        // Правка 29 — каждая строка — кнопка прямо в заявку (якорь в списке).
        const scope = leadsScopeId(caps, actorId);
        const awaiting = t.key === "leadsAwaiting";
        const rows = await guard(
          db.lead.findMany({
            where: awaiting ? awaitingLeadsWhere(scope) : newLeadsWhere(scope),
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take,
            select: {
              id: true,
              clientName: true,
              contact: true,
              createdAt: true,
              stoneType: { select: { name: true } },
              createdBy: { select: { name: true } },
            },
          }),
          t.key,
        );
        return [
          t.key,
          rows?.map((r) => ({
            id: r.id,
            title: r.clientName || r.contact || r.createdBy?.name || "—",
            subtitle: join(r.stoneType?.name, r.createdBy?.name),
            after: shortDay(r.createdAt, locale),
            afterTone: "muted" as const,
            href: `${t.href}#lead-${r.id}`,
          })) ?? null,
        ];
      }
      case "debts": {
        const res = await guard(listDebts(db, { status: "ACTIVE", pageSize: take, now }), t.key);
        return [
          t.key,
          res?.items.map((d) => ({
            id: d.id,
            title: d.sale.customerName,
            subtitle: d.overdue
              ? labels.overdue
              : d.dueDate
                ? labels.until(shortDay(d.dueDate, locale))
                : null,
            after: formatDebtMoney(d.remaining, d.currency, locale),
            afterTone: "danger" as const,
            href: d.clientId && caps.canSeeAllClients ? `/klienty/${d.clientId}` : "/dolzhniki",
          })) ?? null,
        ];
      }
      default:
        return [t.key, null];
    }
  };

  const entries = await Promise.all(tasks.map(load));
  const out: Partial<Record<HomeTaskKey, PreviewRow[]>> = {};
  for (const [k, rows] of entries) if (rows) out[k] = rows;
  return out;
}

/**
 * «Продажи сегодня» менеджера для блока профиля (как p3): та же выборка и
 * тот же итог, что у задачи владельца (home-tasks.ts → salesToday) и у
 * истории продаж за сегодня. null — нет доступа или сбой.
 */
export async function loadSalesToday(
  db: PrismaClient,
  args: { caps: Capabilities; actorId: string | null; now?: Date },
): Promise<HomeTask | null> {
  const { caps, actorId } = args;
  const today = todayTashkentISO(args.now ?? new Date());
  const access = saleHistoryAccess({ canSell: caps.canSell, canSeeHistory: caps.canSeeHistory, actorId });
  if (!access.allowed) return null;
  const filters = filtersFromSearchParams({ from: today, to: today }, access.managerId);
  const money = caps.canSeePrices
    ? saleHistoryTotals(db, filters).catch((e: unknown) => {
        console.warn("[home-preview] salesToday totals:", e);
        return undefined;
      })
    : Promise.resolve(undefined);
  return guard(
    Promise.all([db.saleRecord.count({ where: saleHistoryWhere(filters, null) }), money]).then(
      ([count, m]): HomeTask => ({
        key: "salesToday",
        count,
        href: homeTaskHref("salesToday", today),
        ...(m ? { money: m } : {}),
      }),
    ),
    "salesToday",
  );
}
