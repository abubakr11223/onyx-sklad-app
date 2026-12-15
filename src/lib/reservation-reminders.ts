// Бронь скоро истечёт — напоминание менеджеру в Telegram.
//
// Вызывается из ежедневного cron /api/cron/expire-reservations (03:00 UTC =
// 08:00 Ташкент) ПОСЛЕ снятия просроченных броней. Каждый менеджер получает
// ОДНО сообщение со списком своих активных броней, срок которых наступит до
// конца завтрашнего дня по Ташкенту: камень, код, клиент, срок, ссылка на /bron.
//
// Идемпотентность (как у долгов, src/lib/debt-reminders.ts):
//   • Reservation.remindedExpiresAt = срок, о котором уже напомнили. Совпадает
//     с expiresAt → повторно не шлём. Продлили бронь — срок другой (и поле
//     сброшено в extendReservation) → напомним о новом сроке.
//   • Перед отправкой каждая бронь «захватывается» условным UPDATE
//     (compare-and-set): параллельный запуск получит count = 0. Если отправка
//     менеджеру не удалась — захват откатываем, следующий запуск попробует снова.
//
// Менеджер без Telegram (или выключенный) пропускается молча. Ошибка одного
// менеджера не мешает остальным; сама функция не бросает — cron-маршрут
// дополнительно ловит всё, чтобы снятие броней не зависело от Telegram.
//
// Логика не трогает prisma напрямую — только через ReservationReminderStore
// (unit-тесты: src/tests/reservation-reminders.test.ts).

import type { PrismaClient } from "@prisma/client";
import type { SendResult } from "@/lib/telegram";
import type { InAppNotify } from "@/lib/notifications";
import { userLocale, type Locale } from "@/lib/i18n/locale";
import { tgMessages } from "@/lib/telegram-i18n";
import { formatTashkentDateTime, todayTashkentISO } from "@/lib/datetime";
import salesLabels from "@/i18n/sales-labels";

// ───────────────────────── Типы ─────────────────────────

export interface ReservationReminderManager {
  id: string;
  name: string;
  telegramId: string | null;
  isActive?: boolean;
  /** Язык сотрудника (User.locale) — напоминание приходит на нём. */
  locale?: Locale | null;
}

export interface ReservationReminderItem {
  id: string;
  expiresAt: Date;
  remindedExpiresAt: Date | null;
  customerName: string;
  stoneName: string;
  /** Код ONX-… самой точной единицы: плита / кусок / узор / партия. */
  code: string | null;
  slabLabel: string | null;
  pieceKind: string | null;
  qtySlabs: number | null;
  qtyAreaM2: number | null;
  manager: ReservationReminderManager;
}

export interface ReservationReminderStore {
  /** ACTIVE брони с now < expiresAt ≤ until. */
  loadExpiring(now: Date, until: Date): Promise<ReservationReminderItem[]>;
  /** CAS: remindedExpiresAt ≠ expiresAt → expiresAt. true = захватили мы. */
  claim(id: string, expiresAt: Date): Promise<boolean>;
  /** Откат захвата (отправка не удалась). */
  release(id: string, expiresAt: Date, prev: Date | null): Promise<void>;
}

export type SendFn = (chatId: string, text: string) => Promise<SendResult>;

export interface ReservationReminderDeps {
  store: ReservationReminderStore;
  sendMessage: SendFn;
  now: Date;
  /** База абсолютной ссылки, без хвостового «/». */
  baseUrl: string;
  /** В приложение — менеджеру брони, с Telegram или без. */
  notify?: InAppNotify;
}

export interface ReservationReminderStats {
  /** Сообщений отправлено (одно на менеджера). */
  sent: number;
  /** Броней в отправленных сообщениях. */
  reservations: number;
  /** Менеджеров без Telegram — пропущены. */
  skippedUnlinked: number;
  /** Ошибок отправки Telegram. */
  failed: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

// ───────────────────────── Даты ─────────────────────────

/** Конец завтрашнего дня по Ташкенту (UTC+5, без DST). */
export function endOfTomorrowTashkent(now: Date): Date {
  const today = todayTashkentISO(now);
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + DAY_MS)
    .toISOString()
    .slice(0, 10);
  return new Date(`${tomorrow}T23:59:59.999+05:00`);
}

/** Напоминание об этом сроке ещё не отправлено. */
export function needsReminder(
  r: Pick<ReservationReminderItem, "expiresAt" | "remindedExpiresAt">,
): boolean {
  return (
    r.remindedExpiresAt == null ||
    r.remindedExpiresAt.getTime() !== r.expiresAt.getTime()
  );
}

// ───────────────────────── Текст ─────────────────────────

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

/** «Травертин Classic — Плита №2» / «… — бой» / «… — 3 пл. + 12,5 м²». */
function stoneText(r: ReservationReminderItem, locale: Locale): string {
  const sl = salesLabels[locale];
  if (r.slabLabel) return `${r.stoneName} — ${r.slabLabel}`;
  if (r.pieceKind) return `${r.stoneName} — ${sl.pieceKind[r.pieceKind] ?? r.pieceKind}`;
  const qty: string[] = [];
  if (r.qtySlabs != null) qty.push(sl.slabsShort(r.qtySlabs));
  if (r.qtyAreaM2 != null) qty.push(`${m2Fmt.format(r.qtyAreaM2)} ${sl.m2}`);
  return qty.length > 0 ? `${r.stoneName} — ${qty.join(" + ")}` : r.stoneName;
}

export function expiringText(
  items: ReservationReminderItem[],
  baseUrl: string,
  locale: Locale = "ru",
): string {
  const m = tgMessages(locale);
  const lines = [m.resExpiringTitle];
  items.forEach((r, i) => {
    const parts = [stoneText(r, locale)];
    if (r.code) parts.push(r.code);
    parts.push(m.resClient(r.customerName));
    parts.push(m.resUntil(formatTashkentDateTime(r.expiresAt)));
    lines.push(`${i + 1}. ${parts.join(" · ")}`);
  });
  lines.push("");
  lines.push(m.resFooter);
  lines.push(`${baseUrl}/bron`);
  return lines.join("\n");
}

// ───────────────────────── Основной проход ─────────────────────────

export async function runReservationReminders(
  deps: ReservationReminderDeps,
): Promise<ReservationReminderStats> {
  const { store, sendMessage: send, now, baseUrl } = deps;
  const stats: ReservationReminderStats = {
    sent: 0,
    reservations: 0,
    skippedUnlinked: 0,
    failed: 0,
  };

  let items: ReservationReminderItem[];
  try {
    items = (await store.loadExpiring(now, endOfTomorrowTashkent(now)))
      .filter((r) => r.expiresAt > now && needsReminder(r))
      .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime());
  } catch (e) {
    console.warn(
      `[reservation-reminders] не загрузились брони: ${e instanceof Error ? e.message : String(e)}`,
    );
    return stats;
  }

  // Колокольчик — по одной строке на бронь и срок (ключ со сроком: продлили —
  // напомним о новом). Независимо от Telegram: менеджер без бота тоже узнаёт.
  if (deps.notify) {
    for (const r of items) {
      if (r.manager.isActive === false) continue;
      try {
        await deps.notify([r.manager.id], {
          kind: "RESERVATION_EXPIRING",
          params: {
            stone: r.slabLabel ? `${r.stoneName} · ${r.slabLabel}` : r.stoneName,
            code: r.code,
            customer: r.customerName,
            until: r.expiresAt.toISOString(),
          },
          href: "/bron?expiring=1",
          dedupeKey: `reservation-expiring:${r.id}:${r.expiresAt.toISOString()}`,
        });
      } catch (e) {
        console.warn(`[reservation-reminders] бронь ${r.id}: в приложение не записано:`, e);
      }
    }
  }

  const byManager = new Map<string, ReservationReminderItem[]>();
  for (const r of items) {
    const list = byManager.get(r.manager.id);
    if (list) list.push(r);
    else byManager.set(r.manager.id, [r]);
  }

  for (const list of byManager.values()) {
    const manager = list[0]!.manager;
    if (manager.isActive === false) continue;
    if (!manager.telegramId) {
      stats.skippedUnlinked += 1;
      continue;
    }
    try {
      const claimed: ReservationReminderItem[] = [];
      for (const r of list) {
        if (await store.claim(r.id, r.expiresAt)) claimed.push(r);
      }
      if (claimed.length === 0) continue;

      let ok = false;
      try {
        const res = await send(
          manager.telegramId,
          expiringText(claimed, baseUrl, userLocale(manager)),
        );
        ok = res.ok;
        if (!res.ok) {
          console.warn(`[reservation-reminders] не отправлено ${manager.name}: ${res.error}`);
        }
      } catch (e) {
        console.warn(
          `[reservation-reminders] ошибка отправки ${manager.name}: ${e instanceof Error ? e.message : String(e)}`,
        );
      }

      if (ok) {
        stats.sent += 1;
        stats.reservations += claimed.length;
      } else {
        stats.failed += 1;
        for (const r of claimed) {
          await store.release(r.id, r.expiresAt, r.remindedExpiresAt);
        }
      }
    } catch (e) {
      console.warn(
        `[reservation-reminders] менеджер ${manager.id}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  return stats;
}

// ───────────────────────── Prisma-адаптер ─────────────────────────

/** Верхняя граница выборки за один запуск (окно — меньше двух суток). */
const LOAD_CAP = 1000;

function toNum(d: { toString(): string } | null): number | null {
  return d === null ? null : Number(d.toString());
}

export function prismaReservationReminderStore(
  db: PrismaClient,
): ReservationReminderStore {
  return {
    async loadExpiring(now, until) {
      const rows = await db.reservation.findMany({
        where: { status: "ACTIVE", expiresAt: { gt: now, lte: until } },
        orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
        take: LOAD_CAP,
        select: {
          id: true,
          expiresAt: true,
          remindedExpiresAt: true,
          customerName: true,
          qtySlabs: true,
          qtyAreaM2: true,
          manager: {
            select: { id: true, name: true, telegramId: true, isActive: true, locale: true },
          },
          slab: { select: { label: true, code: true, stoneType: { select: { name: true } } } },
          piece: { select: { kind: true, code: true, stoneType: { select: { name: true } } } },
          batch: { select: { code: true, stoneType: { select: { name: true } } } },
          batchPattern: { select: { code: true } },
        },
      });
      return rows.map((r) => ({
        id: r.id,
        expiresAt: r.expiresAt,
        remindedExpiresAt: r.remindedExpiresAt,
        customerName: r.customerName,
        stoneName:
          r.slab?.stoneType.name ?? r.piece?.stoneType.name ?? r.batch?.stoneType.name ?? "—",
        code: r.slab?.code ?? r.piece?.code ?? r.batchPattern?.code ?? r.batch?.code ?? null,
        slabLabel: r.slab?.label ?? null,
        pieceKind: r.piece?.kind ?? null,
        qtySlabs: r.qtySlabs,
        qtyAreaM2: toNum(r.qtyAreaM2),
        manager: r.manager,
      }));
    },
    async claim(id, expiresAt) {
      const r = await db.reservation.updateMany({
        where: {
          id,
          status: "ACTIVE",
          expiresAt,
          OR: [{ remindedExpiresAt: null }, { remindedExpiresAt: { not: expiresAt } }],
        },
        data: { remindedExpiresAt: expiresAt },
      });
      return r.count === 1;
    },
    async release(id, expiresAt, prev) {
      await db.reservation.updateMany({
        where: { id, remindedExpiresAt: expiresAt },
        data: { remindedExpiresAt: prev },
      });
    },
  };
}
