// Напоминание «бронь скоро истечёт» (cron expire-reservations): одно сообщение
// менеджеру, один раз на срок, снова — после продления; сбой Telegram не
// ломает ни остальных менеджеров, ни снятие просроченных броней.
// БД нет: in-memory store повторяет CAS-семантику prisma-адаптера.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  endOfTomorrowTashkent,
  expiringText,
  runReservationReminders,
  type ReservationReminderItem,
  type ReservationReminderManager,
  type ReservationReminderStore,
  type SendFn,
} from "@/lib/reservation-reminders";

const BASE = "https://onyx.test";
/** Запуск cron: 03:00 UTC = 08:00 по Ташкенту. */
const RUN = new Date("2026-12-05T08:00:00+05:00");

const alisher: ReservationReminderManager = {
  id: "m1",
  name: "Алишер",
  telegramId: "100",
  isActive: true,
  locale: "ru",
};
const bekzod: ReservationReminderManager = {
  id: "m2",
  name: "Бекзод",
  telegramId: "200",
  isActive: true,
  locale: "uz",
};

function item(over: Partial<ReservationReminderItem> = {}): ReservationReminderItem {
  return {
    id: "r1",
    expiresAt: new Date("2026-12-06T14:00:00+05:00"),
    remindedExpiresAt: null,
    customerName: "Тимур",
    stoneName: "Травертин Classic",
    code: "ONX-AB12CD",
    slabLabel: "Плита №2",
    pieceKind: null,
    qtySlabs: null,
    qtyAreaM2: null,
    manager: alisher,
    ...over,
  };
}

class MemStore implements ReservationReminderStore {
  constructor(public items: ReservationReminderItem[]) {}
  private get(id: string) {
    return this.items.find((r) => r.id === id)!;
  }
  async loadExpiring(now: Date, until: Date) {
    return this.items
      .filter((r) => r.expiresAt > now && r.expiresAt <= until)
      .map((r) => ({ ...r }));
  }
  async claim(id: string, expiresAt: Date) {
    const r = this.get(id);
    if (r.expiresAt.getTime() !== expiresAt.getTime()) return false;
    if (r.remindedExpiresAt?.getTime() === expiresAt.getTime()) return false;
    r.remindedExpiresAt = expiresAt;
    return true;
  }
  async release(id: string, expiresAt: Date, prev: Date | null) {
    const r = this.get(id);
    if (r.remindedExpiresAt?.getTime() === expiresAt.getTime()) r.remindedExpiresAt = prev;
  }
}

let sent: { chatId: string; text: string }[];
const okSend: SendFn = async (chatId, text) => {
  sent.push({ chatId, text });
  return { ok: true, messageId: 1 };
};
const run = (store: ReservationReminderStore, now: Date = RUN, send: SendFn = okSend) =>
  runReservationReminders({ store, sendMessage: send, now, baseUrl: BASE });

beforeEach(() => {
  sent = [];
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("окно — до конца завтрашнего дня по Ташкенту", () => {
  it("08:00 05.12 → до 06.12 23:59:59.999 (+05:00)", () => {
    expect(endOfTomorrowTashkent(RUN)).toEqual(new Date("2026-12-06T23:59:59.999+05:00"));
    // 23:30 по Ташкенту (= 18:30 UTC того же дня) — «завтра» уже 06.12
    expect(endOfTomorrowTashkent(new Date("2026-12-05T18:30:00Z"))).toEqual(
      new Date("2026-12-06T23:59:59.999+05:00"),
    );
  });
});

describe("одно сообщение менеджеру", () => {
  it("сегодня и завтра — в одном сообщении; послезавтра — нет", async () => {
    const store = new MemStore([
      item({ id: "today", expiresAt: new Date("2026-12-05T18:00:00+05:00"), customerName: "Анвар" }),
      item({ id: "tomorrow" }),
      item({ id: "later", expiresAt: new Date("2026-12-07T09:00:00+05:00"), customerName: "Позже" }),
    ]);
    const stats = await run(store);

    expect(sent).toHaveLength(1);
    expect(sent[0].chatId).toBe("100");
    const text = sent[0].text;
    expect(text).toBe(
      [
        "Скоро истекают брони:",
        "1. Травертин Classic — Плита №2 · ONX-AB12CD · клиент Анвар · до 05.12.2026, 18:00",
        "2. Травертин Classic — Плита №2 · ONX-AB12CD · клиент Тимур · до 06.12.2026, 14:00",
        "",
        "Продлить или снять:",
        "https://onyx.test/bron",
      ].join("\n"),
    );
    expect(text).not.toContain("Позже");
    expect(stats).toEqual({ sent: 1, reservations: 2, skippedUnlinked: 0, failed: 0 });
  });

  it("каждому менеджеру — своё сообщение на его языке", async () => {
    const store = new MemStore([
      item({ id: "a" }),
      item({
        id: "b",
        manager: bekzod,
        customerName: "Dilshod",
        stoneName: "Oniks Paris",
        slabLabel: null,
        pieceKind: "OFFCUT",
        code: "ONX-ZZ99",
      }),
    ]);
    await run(store);
    expect(sent.map((m) => m.chatId).sort()).toEqual(["100", "200"]);
    const uz = sent.find((m) => m.chatId === "200")!.text;
    expect(uz.split("\n")[0]).toBe("Bronlar muddati tugayapti:");
    expect(uz).toContain(
      "1. Oniks Paris — qoldiq · ONX-ZZ99 · mijoz Dilshod · 06.12.2026, 14:00 gacha",
    );
    expect(uz).toContain("Uzaytirish yoki olib tashlash:");
    expect(uz).not.toMatch(/[А-яЁё]/);
  });

  it("объём партии — количество в строке", () => {
    const text = expiringText(
      [item({ slabLabel: null, qtySlabs: 3, qtyAreaM2: 12.5, code: "ONX-PAT1" })],
      BASE,
    );
    expect(text).toContain("1. Травертин Classic — 3 пл. + 12,5 м² · ONX-PAT1 · клиент Тимур");
  });

  it("менеджер без Telegram и выключенный — пропускаются молча, напоминание не помечается", async () => {
    const store = new MemStore([
      item({ id: "a", manager: { ...alisher, telegramId: null } }),
      item({ id: "b", manager: { ...bekzod, isActive: false } }),
    ]);
    const stats = await run(store);
    expect(sent).toEqual([]);
    expect(stats.skippedUnlinked).toBe(1);
    expect(store.items.every((r) => r.remindedExpiresAt === null)).toBe(true);
  });
});

describe("один раз на срок, снова — после продления", () => {
  it("повторный запуск в тот же день ничего не шлёт", async () => {
    const store = new MemStore([item()]);
    await run(store);
    await run(store);
    await run(store, new Date("2026-12-06T08:00:00+05:00"));
    expect(sent).toHaveLength(1);
    expect(store.items[0].remindedExpiresAt).toEqual(store.items[0].expiresAt);
  });

  it("продлили бронь (новый срок, отметка сброшена) → напоминание о новом сроке", async () => {
    const store = new MemStore([item()]);
    await run(store);
    // extendReservation: expiresAt → новый, remindedExpiresAt → null
    store.items[0].expiresAt = new Date("2026-12-07T14:00:00+05:00");
    store.items[0].remindedExpiresAt = null;
    await run(store, new Date("2026-12-06T08:00:00+05:00"));
    expect(sent).toHaveLength(2);
    expect(sent[1].text).toContain("до 07.12.2026, 14:00");
  });

  it("срок изменился, а отметка старая — тоже считается новым сроком", async () => {
    const store = new MemStore([item()]);
    await run(store);
    store.items[0].expiresAt = new Date("2026-12-06T20:00:00+05:00");
    await run(store);
    expect(sent).toHaveLength(2);
  });
});

describe("сбой Telegram", () => {
  it("исключение при отправке: не бросает, отметка откатывается, следующий запуск шлёт", async () => {
    const store = new MemStore([item()]);
    const boom: SendFn = async () => {
      throw new Error("network down");
    };
    const stats = await run(store, RUN, boom);
    expect(stats).toEqual({ sent: 0, reservations: 0, skippedUnlinked: 0, failed: 1 });
    expect(store.items[0].remindedExpiresAt).toBeNull();

    await run(store);
    expect(sent).toHaveLength(1);
  });

  it("ok:false тоже откатывает; другой менеджер всё равно получает", async () => {
    const store = new MemStore([item({ id: "a" }), item({ id: "b", manager: bekzod })]);
    const partly: SendFn = async (chatId, text) =>
      chatId === "100" ? { ok: false, error: "blocked" } : okSend(chatId, text);
    const stats = await run(store, RUN, partly);
    expect(stats.failed).toBe(1);
    expect(stats.sent).toBe(1);
    expect(sent.map((m) => m.chatId)).toEqual(["200"]);
    expect(store.items.find((r) => r.id === "a")!.remindedExpiresAt).toBeNull();
    expect(store.items.find((r) => r.id === "b")!.remindedExpiresAt).not.toBeNull();
  });

  it("сбой загрузки — пустая статистика, без исключения", async () => {
    const store = new MemStore([]);
    store.loadExpiring = async () => {
      throw new Error("db down");
    };
    await expect(run(store)).resolves.toEqual({
      sent: 0,
      reservations: 0,
      skippedUnlinked: 0,
      failed: 0,
    });
  });
});

// ── Cron-маршрут: снятие броней не зависит от Telegram ──

const R = vi.hoisted(() => ({
  expire: vi.fn(),
  findMany: vi.fn(),
  updateMany: vi.fn(),
  send: vi.fn(),
}));

vi.mock("@/lib/reservations", () => ({ expireOverdueReservations: R.expire }));
vi.mock("@/lib/min-stock-hook", () => ({ recheckAlertedMinStockSafe: vi.fn(async () => null) }));
vi.mock("@/lib/backup-status", () => ({
  BACKUP_STALE_HOURS: 36,
  isBackupStale: () => false,
  readLastBackupOk: vi.fn(async () => new Date().toISOString()),
  staleBackupMessage: () => "",
}));
vi.mock("@/lib/telegram", () => ({ sendMessage: R.send }));
vi.mock("@/lib/db", () => ({
  db: { reservation: { findMany: R.findMany, updateMany: R.updateMany } },
}));

describe("GET /api/cron/expire-reservations — напоминания", () => {
  const OLD_SECRET = process.env.CRON_SECRET;
  const authed = () =>
    new Request("https://onyx.test/api/cron/expire-reservations", {
      headers: { authorization: "Bearer s3cr3t" },
    });
  const row = () => ({
    id: "r1",
    expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000),
    remindedExpiresAt: null,
    customerName: "Тимур",
    qtySlabs: null,
    qtyAreaM2: null,
    manager: { id: "m1", name: "Алишер", telegramId: "100", isActive: true, locale: "ru" },
    slab: { label: "Плита №2", code: "ONX-AB12CD", stoneType: { name: "Травертин" } },
    piece: null,
    batch: null,
    batchPattern: null,
  });

  beforeEach(() => {
    process.env.CRON_SECRET = "s3cr3t";
    vi.spyOn(console, "info").mockImplementation(() => {});
    Object.values(R).forEach((f) => f.mockReset());
    R.expire.mockResolvedValue(2);
    R.findMany.mockResolvedValue([row()]);
    R.updateMany.mockResolvedValue({ count: 1 });
  });
  afterEach(() => {
    if (OLD_SECRET === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = OLD_SECRET;
  });

  it("отправка упала — ответ 200, брони сняты, отметка откатана", async () => {
    R.send.mockRejectedValue(new Error("telegram down"));
    const { GET } = await import("@/app/api/cron/expire-reservations/route");
    const res = await GET(authed());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, expired: 2, reminders: { sent: 0, failed: 1 } });
    // claim, затем release
    expect(R.updateMany).toHaveBeenCalledTimes(2);
    expect(R.updateMany.mock.calls[1][0].data).toEqual({ remindedExpiresAt: null });
  });

  it("база упала на выборке — ответ 200 с числом снятых броней", async () => {
    R.findMany.mockRejectedValue(new Error("db down"));
    const { GET } = await import("@/app/api/cron/expire-reservations/route");
    const res = await GET(authed());
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({ ok: true, expired: 2 });
    expect(R.send).not.toHaveBeenCalled();
  });

  it("успех — одно сообщение менеджеру, отметка ставится", async () => {
    R.send.mockResolvedValue({ ok: true, messageId: 1 });
    const { GET } = await import("@/app/api/cron/expire-reservations/route");
    const res = await GET(authed());
    await expect(res.json()).resolves.toMatchObject({
      expired: 2,
      reminders: { sent: 1, reservations: 1 },
    });
    expect(R.send).toHaveBeenCalledTimes(1);
    expect(R.send.mock.calls[0][0]).toBe("100");
    expect(R.send.mock.calls[0][1]).toContain("ONX-AB12CD · клиент Тимур");
  });
});
