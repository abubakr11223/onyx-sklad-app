// Уведомления в приложении — второй канал рядом с Telegram-ботом.
//
// Бот пишет только тем, у кого есть telegramId. Здесь — те же события, но
// получатель выбирается без этого условия: склад, менеджер, владелец видят
// событие в колокольчике (/uvedomleniya), даже если бот не привязан.
//
// ПРАВИЛА (как у shipment-notify-hook / min-stock-hook):
//  1. Писать только ПОСЛЕ коммита бизнес-транзакции.
//  2. notifyUsers НИКОГДА не бросает: сбой уведомления — строка в лог, а не
//     откат продажи/приёмки.
//  3. Идемпотентность — dedupeKey: (userId, dedupeKey) уникален в базе, вставка
//     с skipDuplicates. Повторный запуск cron'а / повтор действия не создаёт
//     второй строки и возвращает только реально созданные (для push — PR B).
//
// Текст не хранится: kind + params, рендер на языке читателя при показе.

import type { Currency, Prisma } from "@prisma/client";
import type { Locale } from "@/lib/i18n/locale";
import notificationsDict from "@/i18n/notifications";
import { formatMoneyCents } from "@/lib/payments";
import { formatTashkentDateTime } from "@/lib/datetime";
import { tgLocation, tgMessages } from "@/lib/telegram-i18n";
import { pluralDays } from "@/lib/debt-reminders";
import { formatStockQty, formatThreshold, type MinStockUnit } from "@/lib/min-stock";
import { taskWhen } from "@/lib/task-reminders";
import { isLeadAnswer, leadAnswerText, leadKindLabel } from "@/lib/leads";
import { safeLocalPath } from "@/lib/safe-path";
import { staleBackupMessage } from "@/lib/backup-status";
import type { PushDb } from "@/lib/push";
import type { LeadKind } from "@prisma/client";

// ───────────────────────── Виды ─────────────────────────

export const NOTIFICATION_KINDS = [
  "PHOTO_REQUEST",
  "PHOTO_READY",
  "SHIPMENT_TASK",
  "TASK_DUE",
  "DEBT_TOMORROW",
  "DEBT_OVERDUE",
  "DEBT_SUMMARY",
  "RESERVATION_EXPIRING",
  "LOW_STOCK",
  "LEAD_NEW",
  "PARTNER_LEAD",
  "LEAD_ANSWER",
  "STOCK_IN",
  "SALE",
  "BACKUP_STALE",
] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Плоские данные для текста (JSON). */
export type NotificationParams = Record<string, string | number | boolean | null>;

export interface NotifyInput {
  kind: NotificationKind;
  params: NotificationParams;
  /** Куда ведёт нажатие — локальный путь. Чужой/битый → null. */
  href?: string | null;
  /** Один раз на (получатель, ключ). */
  dedupeKey?: string | null;
}

export interface CreatedNotification {
  id: string;
  userId: string;
}

/** Минимальный контракт базы для записи (Prisma и мок в тестах). */
export interface NotificationWriter {
  notification: {
    createManyAndReturn(args: {
      data: Prisma.NotificationCreateManyInput[];
      skipDuplicates: boolean;
      select: { id: true; userId: true };
    }): Promise<CreatedNotification[]>;
  };
}

/** Функция записи, которую получают cron-модули (deps.notify). */
export type InAppNotify = (
  userIds: readonly (string | null | undefined)[],
  input: NotifyInput,
) => Promise<CreatedNotification[]>;

function cleanIds(ids: readonly (string | null | undefined)[], exclude?: string | null): string[] {
  const out = new Set<string>();
  for (const id of ids) {
    if (typeof id === "string" && id.trim() !== "" && id !== exclude) out.add(id);
  }
  return [...out];
}

/** Локальный путь или null (уведомление не уводит на чужой сайт). */
export function safeNotificationHref(href: string | null | undefined): string | null {
  if (!href) return null;
  const s = safeLocalPath(href, "");
  return s === "" ? null : s;
}

/**
 * Записать уведомление каждому получателю. Дубликаты id, пустые id и
 * `exclude` (тот, кто сам сделал действие) отбрасываются. Никогда не бросает:
 * возвращает созданные строки (пусто — ничего не создано или сбой).
 */
export async function notifyUsers(
  db: NotificationWriter,
  userIds: readonly (string | null | undefined)[],
  input: NotifyInput,
  opts: { exclude?: string | null } = {},
): Promise<CreatedNotification[]> {
  const ids = cleanIds(userIds, opts.exclude ?? null);
  if (ids.length === 0) return [];
  const href = safeNotificationHref(input.href);
  const dedupeKey = input.dedupeKey?.trim() || null;
  let created: CreatedNotification[];
  try {
    created = await db.notification.createManyAndReturn({
      data: ids.map((userId) => ({
        userId,
        kind: input.kind,
        params: input.params as Prisma.InputJsonObject,
        href,
        dedupeKey,
      })),
      skipDuplicates: true,
      select: { id: true, userId: true },
    });
  } catch (e) {
    console.warn(`[notifications] ${input.kind} не записано (действие сохранено):`, e);
    return [];
  }
  // Push на телефоны — только для НОВЫХ строк (повтор по ключу push не шлёт).
  if (created.length > 0 && hasDeviceTokens(db)) {
    await schedulePush(db, created, { ...input, href });
  }
  return created;
}

function hasDeviceTokens(db: NotificationWriter): db is NotificationWriter & PushDb {
  return typeof (db as Partial<PushDb>).deviceToken?.findMany === "function";
}

/**
 * Push — после ответа пользователю (next/server after), чтобы действие не ждало
 * FCM. Вне запроса (скрипт, тест) — сразу. Без ключей FCM — ничего.
 */
async function schedulePush(db: PushDb, created: CreatedNotification[], input: NotifyInput): Promise<void> {
  try {
    const { pushConfigured, pushNotifications } = await import("@/lib/push");
    if (!pushConfigured()) {
      await pushNotifications(db, created, input, { config: null }); // только строка в лог
      return;
    }
    const task = () => pushNotifications(db, created, input).then(() => undefined);
    try {
      const { after } = await import("next/server");
      after(task);
    } catch {
      await task();
    }
  } catch (e) {
    console.warn(`[notifications] push ${input.kind}:`, e);
  }
}

/** Привязка notifyUsers к базе — для deps.notify cron-модулей. */
export function inAppNotifier(db: NotificationWriter): InAppNotify {
  return (ids, input) => notifyUsers(db, ids, input);
}

// ───────────────────────── Текст ─────────────────────────

function str(p: NotificationParams, k: string): string {
  const v = p[k];
  return v == null ? "" : String(v);
}

function num(p: NotificationParams, k: string): number | null {
  const v = p[k];
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
}

function money(p: NotificationParams, locale: Locale): string {
  const cents = num(p, "cents") ?? 0;
  const currency = (str(p, "currency") === "USD" ? "USD" : "UZS") as Currency;
  return formatMoneyCents(cents, currency, locale);
}

function dateParam(p: NotificationParams, k: string): Date | null {
  const s = str(p, k);
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Текст уведомления на языке читателя. Незнакомый вид — пустая строка не бывает. */
export function renderNotification(
  n: { kind: string; params: unknown },
  locale: Locale,
  now: Date = new Date(),
): string {
  const t = notificationsDict[locale];
  const p: NotificationParams =
    n.params && typeof n.params === "object" && !Array.isArray(n.params)
      ? (n.params as NotificationParams)
      : {};
  const stone = str(p, "stone") || t.stoneFallback;
  switch (n.kind as NotificationKind) {
    case "PHOTO_REQUEST": {
      const block = str(p, "block");
      return block
        ? t.photoRequestAt(stone, tgLocation(block, str(p, "landmark") || null, locale))
        : t.photoRequest(stone);
    }
    case "PHOTO_READY":
      return t.photoReady(stone);
    case "SHIPMENT_TASK": {
      const kind = t.shipmentKind[str(p, "shipmentKind")] ?? t.shipmentKind.SALE;
      return t.shipmentTask(kind, stone, str(p, "client") || "—");
    }
    case "TASK_DUE": {
      const due = dateParam(p, "dueAt");
      return t.taskDue(str(p, "title"), due ? taskWhen(due, now, locale) : "—");
    }
    case "DEBT_TOMORROW":
      return t.debtTomorrow(str(p, "customer"), money(p, locale));
    case "DEBT_OVERDUE": {
      const d = num(p, "days") ?? 1;
      const days = locale === "ru" ? pluralDays(d) : tgMessages(locale).days(d);
      return t.debtOverdue(days, str(p, "customer"), money(p, locale));
    }
    case "DEBT_SUMMARY": {
      const c = num(p, "overdue") ?? 0;
      return c > 0 ? t.debtSummary(c) : t.debtSummaryNone;
    }
    case "RESERVATION_EXPIRING": {
      const until = dateParam(p, "until");
      const code = str(p, "code");
      return t.reservationExpiring(
        until ? formatTashkentDateTime(until) : "—",
        code ? `${stone} · ${code}` : stone,
        str(p, "customer"),
      );
    }
    case "LOW_STOCK": {
      const unit: MinStockUnit = str(p, "unit") === "AREA_M2" ? "AREA_M2" : "SLABS";
      return t.lowStock(
        stone,
        formatStockQty(num(p, "qty") ?? 0, unit, locale),
        formatThreshold({ qty: num(p, "threshold") ?? 0, unit }, locale),
      );
    }
    case "LEAD_NEW":
      return p.leadTime === true
        ? t.leadAsksTime(stone, str(p, "client"))
        : t.leadNew(stone, str(p, "client"));
    case "PARTNER_LEAD":
      return t.partnerLead(
        leadKindLabel(str(p, "leadKind") as LeadKind, locale),
        str(p, "partner"),
        stone,
      );
    case "LEAD_ANSWER": {
      // Правка 36 — дизайнеру: только слова менеджера, без остатков.
      const answer = str(p, "answer");
      if (!isLeadAnswer(answer)) return t.title;
      return t.leadAnswer(
        stone,
        leadAnswerText({ answer, days: num(p, "days"), altName: str(p, "alt") || null }, locale),
      );
    }
    case "STOCK_IN": {
      const qty: string[] = [];
      const slabs = num(p, "slabs");
      const area = num(p, "area");
      if (slabs != null && slabs > 0) qty.push(formatStockQty(slabs, "SLABS", locale));
      if (area != null && area > 0) qty.push(formatStockQty(area, "AREA_M2", locale));
      return qty.length > 0 ? t.stockInQty(stone, qty.join(" · ")) : t.stockIn(stone);
    }
    case "SALE": {
      const manager = str(p, "manager");
      const customer = str(p, "customer") || "—";
      return manager
        ? t.saleBy(stone, customer, money(p, locale), manager)
        : t.sale(stone, customer, money(p, locale));
    }
    case "BACKUP_STALE":
      return staleBackupMessage(str(p, "lastOkAt") || null, str(p, "at") || now.toISOString(), locale);
    default:
      return t.title;
  }
}

// ───────────────────────── Чтение и отметка ─────────────────────────

/** Сколько строк показывает /uvedomleniya (новые сверху). */
export const NOTIFICATIONS_PAGE_SIZE = 100;
/** Прочитанные старше этого удаляются при «Прочитать все». */
export const READ_RETENTION_MS = 60 * 24 * 60 * 60 * 1000;

export interface NotificationReader {
  notification: {
    count(args: { where: { userId: string; readAt: null } }): Promise<number>;
    findMany(args: {
      where: { userId: string };
      orderBy: Array<{ createdAt: "desc" } | { id: "desc" }>;
      take: number;
      select: { id: true; kind: true; params: true; href: true; createdAt: true; readAt: true };
    }): Promise<
      Array<{
        id: string;
        kind: string;
        params: Prisma.JsonValue;
        href: string | null;
        createdAt: Date;
        readAt: Date | null;
      }>
    >;
    findFirst(args: {
      where: { id: string; userId: string };
      select: { href: true };
    }): Promise<{ href: string | null } | null>;
    updateMany(args: {
      where: { userId: string; readAt: null; id?: string };
      data: { readAt: Date };
    }): Promise<{ count: number }>;
    deleteMany(args: {
      where: { userId: string; readAt: { lt: Date } };
    }): Promise<{ count: number }>;
  };
}

export function unreadNotificationCount(db: NotificationReader, userId: string): Promise<number> {
  return db.notification.count({ where: { userId, readAt: null } });
}

export function listNotifications(db: NotificationReader, userId: string) {
  return db.notification.findMany({
    where: { userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: NOTIFICATIONS_PAGE_SIZE,
    select: { id: true, kind: true, params: true, href: true, createdAt: true, readAt: true },
  });
}

/**
 * Открыть уведомление: отметить прочитанным (только своё) и вернуть, куда
 * перейти. Чужое/несуществующее — список уведомлений.
 */
export async function openNotification(
  db: NotificationReader,
  userId: string,
  id: string,
  now: Date = new Date(),
): Promise<string> {
  const fallback = "/uvedomleniya";
  if (!id) return fallback;
  const row = await db.notification.findFirst({ where: { id, userId }, select: { href: true } });
  if (!row) return fallback;
  await db.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: now } });
  return safeNotificationHref(row.href) ?? fallback;
}

/** «Прочитать все» + уборка старых прочитанных. Возвращает число отмеченных. */
export async function markAllNotificationsRead(
  db: NotificationReader,
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  const res = await db.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: now } });
  try {
    await db.notification.deleteMany({
      where: { userId, readAt: { lt: new Date(now.getTime() - READ_RETENTION_MS) } },
    });
  } catch (e) {
    console.warn("[notifications] уборка старых не удалась:", e);
  }
  return res.count;
}
