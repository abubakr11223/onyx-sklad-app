// @vitest-environment jsdom
//
// Q1 — девять правок аудита простоты (склад, менеджер, владелец).
// Каждый блок — одна правка: условие, которое раньше давало неверный экран.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PrismaClient } from "@prisma/client";
import { Prisma } from "@prisma/client";

// ── моки для компонентов форм (server actions не исполняются в jsdom) ──
const createReservation = vi.fn();
vi.mock("@/app/bron/actions", () => ({
  createReservation: (...args: unknown[]) => createReservation(...args),
}));
vi.mock("@/app/prodazha/client-actions", () => ({
  searchClientsForSale: async () => ({ ok: true, clients: [] }),
  createClientForSale: async () => ({ ok: false, error: "x" }),
}));
vi.mock("@/app/k/actions", () => ({ submitCardLead: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next/script", () => ({ default: () => null }));

import { shipmentsListWhere } from "@/lib/shipments";
import { buildCardView, type CardFacts } from "@/lib/public-card";
import { capabilitiesFor } from "@/lib/permissions";
import { clientVisibleWhere } from "@/lib/clients";
import { clientSearchWhere } from "@/lib/client-search";
import { getClientDirectoryCard } from "@/lib/clients-directory";
import { missingReserveFields } from "@/app/bron/reserve-form-values";
import ReserveForm, { type StoneGroup } from "@/app/bron/ReserveForm";
import { saleTotalsFromGroups } from "@/lib/sale-history";
import { formatSaleTotals } from "@/app/prodazha/format-sale-price";
import { formatCurrencySummaryLine } from "@/lib/debts-ui";
import { loadHomeTasks } from "@/lib/home-tasks";
import {
  RATING_PERIODS,
  parseRatingPeriodKey,
  resolveRatingPeriod,
} from "@/lib/svodka-ratings";
import svodka from "@/i18n/svodka";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { buildPerfDataset } from "@/lib/seed-perf";
import { isLatinBlockCode, normalizeBlockLetter } from "@/lib/block-letter";
import CardLeadForm from "@/app/k/[code]/CardLeadForm";
import { publicDict } from "@/lib/public-i18n";
import TgMiniApp from "@/app/tg/page";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// ───────────── 1. Склад: «На сегодня» видит задачи без даты ─────────────

/** Строка подходит под where «На сегодня» (только условие по plannedAt). */
function matchesToday(where: ReturnType<typeof shipmentsListWhere>, plannedAt: Date | null) {
  const and = (Array.isArray(where.AND) ? where.AND : [where.AND]) as Array<{
    OR?: Array<{ plannedAt: null | { lt: Date } }>;
  }>;
  const cond = and.find((x) => x?.OR?.some((o) => "plannedAt" in o));
  if (!cond?.OR) throw new Error("no plannedAt condition");
  return cond.OR.some((o) =>
    o.plannedAt === null ? plannedAt === null : plannedAt !== null && plannedAt < o.plannedAt.lt,
  );
}

describe("Q1-1 «На сегодня» / плитка «К отгрузке»: сегодня, просрочено, без даты", () => {
  it("сегодня и без даты — в списке; завтра — нет; просроченная — в списке", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T07:00:00.000Z")); // 12:00 Ташкент
    const where = shipmentsListWhere({
      canSeeAll: true,
      actorId: "wh",
      tab: "open",
      filters: { today: true },
    });
    expect(where).toMatchObject({ cancelledAt: null, completedAt: null });
    expect(matchesToday(where, new Date("2026-12-06T10:00:00.000+05:00"))).toBe(true);
    expect(matchesToday(where, null)).toBe(true);
    expect(matchesToday(where, new Date("2026-12-07T00:00:00.000+05:00"))).toBe(false);
    expect(matchesToday(where, new Date("2026-12-04T00:00:00.000+05:00"))).toBe(true);
    // Прежнего «только сегодня» больше нет.
    expect(where.plannedAt).toBeUndefined();
  });

  it("фильтр по клиенту не теряет условие «сегодня» (оба в AND)", () => {
    const where = shipmentsListWhere({
      canSeeAll: true,
      actorId: "wh",
      tab: "open",
      filters: { today: true, client: "Ривьера" },
    });
    expect(Array.isArray(where.AND) && where.AND.length).toBe(2);
  });
});

// ───────────── 2. Проданная плита не предлагает «Продать» ─────────────

function facts(over: Partial<CardFacts> = {}): CardFacts {
  return {
    code: "ONX-AAAAA",
    kind: "SLAB",
    stoneTypeId: "st1",
    ids: { stoneTypeId: "st1", batchId: "b1", batchPatternId: null, slabId: "s1", pieceId: null },
    name: "Оникс",
    rockType: "оникс",
    color: null,
    description: null,
    detail: null,
    size: null,
    thickness: null,
    photoIds: [],
    interiorPhotoIds: [],
    textures: [],
    free: { slabs: 0, areaM2: 0 },
    freePieces: 0,
    inShowroom: false,
    unitStatus: "SOLD",
    staff: null,
    ...over,
  };
}
const MGR = capabilitiesFor("MANAGER", { canSeePurchasePrice: false });

function actionsOf(f: CardFacts) {
  const v = buildCardView(f, "staff", MGR);
  if (v.viewer !== "staff") throw new Error();
  return v.actions;
}

describe("Q1-2 «Продать» / «Забронировать» только при свободном остатке", () => {
  it("проданная плита — ни продажи, ни брони", () => {
    const a = actionsOf(facts());
    expect(a.sellHref).toBeNull();
    expect(a.reserveHref).toBeNull();
  });
  it("партия с нулевым свободным остатком — ни продажи, ни брони", () => {
    const a = actionsOf(
      facts({
        kind: "BATCH",
        unitStatus: null,
        ids: { stoneTypeId: "st1", batchId: "b1", batchPatternId: null, slabId: null, pieceId: null },
      }),
    );
    expect(a.sellHref).toBeNull();
    expect(a.reserveHref).toBeNull();
  });
  it("свободная плита и партия со свободным объёмом — обе кнопки есть", () => {
    const slab = actionsOf(facts({ unitStatus: "AVAILABLE", free: { slabs: 1, areaM2: 5 } }));
    expect(slab.sellHref).toBe("/prodazha?slab=s1");
    expect(slab.reserveHref).not.toBeNull();
    const batch = actionsOf(
      facts({
        kind: "BATCH",
        unitStatus: null,
        free: { slabs: 0, areaM2: 12.5 },
        ids: { stoneTypeId: "st1", batchId: "b1", batchPatternId: null, slabId: null, pieceId: null },
      }),
    );
    expect(batch.sellHref).not.toBeNull();
    expect(batch.reserveHref).not.toBeNull();
  });
  it("плита на витрине — продаётся из шоу-рума, брони нет", () => {
    const a = actionsOf(facts({ unitStatus: "SHOWROOM", inShowroom: true }));
    expect(a.sellHref).toContain("/shourum");
    expect(a.reserveHref).toBeNull();
  });
});

// ───────────── 3. Одно правило видимости клиента менеджером ─────────────

describe("Q1-3 clientVisibleWhere — одно правило для списка и карточки", () => {
  it("владелец — все; без actor — никого; менеджер — свои + с кем работал", () => {
    expect(clientVisibleWhere({ canSeeAllClients: true, actorId: "o" })).toEqual({});
    expect(clientVisibleWhere({ canSeeAllClients: false, actorId: null })).toEqual({
      managerId: "__no_actor__",
    });
    const w = clientVisibleWhere({ canSeeAllClients: false, actorId: "m1" });
    const mine = { some: { managerId: "m1" } };
    expect(w).toEqual({
      OR: [
        { managerId: "m1" },
        { sales: mine },
        { reservations: mine },
        { samples: mine },
        { sites: mine },
        { collections: mine },
      ],
    });
  });

  it("список «Клиенты» берёт то же правило (в AND, OR поиска не затирается)", () => {
    const w = clientSearchWhere({ q: "Тим", canSeeAllClients: false, actorId: "m1" });
    expect(w.AND).toEqual([clientVisibleWhere({ canSeeAllClients: false, actorId: "m1" })]);
    expect(Array.isArray(w.OR)).toBe(true);
  });

  function cardDb(visibleCount: number) {
    const count = vi.fn(async () => visibleCount);
    const db = {
      client: {
        findUnique: async () => ({
          id: "cl1",
          name: "Клиент владельца",
          type: "B2C",
          phone: "+998901112233",
          extraContacts: null,
          comment: null,
          locale: "ru",
          managerId: "owner",
          createdAt: new Date("2026-12-01"),
          manager: { name: "Владелец" },
          sites: [],
          sales: [],
          debts: [],
        }),
        count,
      },
      reservation: { findMany: async () => [] },
    };
    return { db: db as unknown as PrismaClient, count };
  }

  it("карточка: менеджер, продавший клиенту владельца, её видит", async () => {
    const { db, count } = cardDb(1);
    const card = await getClientDirectoryCard(db, {
      clientId: "cl1",
      canSeeAllClients: false,
      actorId: "m1",
    });
    expect(card?.id).toBe("cl1");
    expect(count).toHaveBeenCalledWith({
      where: { AND: [{ id: "cl1" }, clientVisibleWhere({ canSeeAllClients: false, actorId: "m1" })] },
    });
  });

  it("карточка: чужой клиент без общей работы — null (страница «у другого менеджера»)", async () => {
    const { db } = cardDb(0);
    expect(
      await getClientDirectoryCard(db, { clientId: "cl1", canSeeAllClients: false, actorId: "m2" }),
    ).toBeNull();
  });
});

// ───────────── 4. Бронь: все ошибки сразу ─────────────

const MSG = { stone: "Выберите вид камня", target: "T", qtySlabs: "Q", customerName: "Выберите клиента" };

describe("Q1-4 бронь — все пустые поля сразу", () => {
  it("missingReserveFields: вид камня и клиент — одним списком", () => {
    const base = { stoneId: "", target: "", isBatch: false, qtySlabs: "", hasClient: false };
    expect(missingReserveFields(base, MSG).map((x) => x.key)).toEqual(["stone", "customerName"]);
    expect(
      missingReserveFields({ ...base, stoneId: "s", target: "BATCH:b", isBatch: true }, MSG).map(
        (x) => x.key,
      ),
    ).toEqual(["qtySlabs", "customerName"]);
    expect(
      missingReserveFields({ ...base, stoneId: "s", target: "SLAB:x", hasClient: true }, MSG),
    ).toEqual([]);
  });

  const STONES: StoneGroup[] = [
    {
      id: "st-1",
      name: "Оникс Белый",
      rockType: "оникс",
      slabs: [{ value: "SLAB:s-1", label: "Плита №1" }],
      pieces: [],
      batches: [],
    },
  ];

  beforeEach(() => createReservation.mockReset());

  it("ReserveForm: один тап по пустой форме — ошибка у вида камня И у клиента", async () => {
    render(<ReserveForm stones={STONES} defaultDays={7} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /забронировать/i }));
    });
    await waitFor(() => expect(document.activeElement?.id).toBe("bron-stone"));
    expect(screen.getByText("Выберите вид камня")).toBeTruthy();
    expect(screen.getByText(/Выберите клиента из справочника/)).toBeTruthy();
    expect(createReservation).not.toHaveBeenCalled();
  });
});

// ───────────── 5. Деньги владельца ─────────────

describe("Q1-5 сумма продаж, «Сегодня» в Сводке", () => {
  it("итог по валютам за вычетом частичных возвратов, legacy без валюты пропущен", () => {
    const totals = saleTotalsFromGroups([
      { currency: "USD", _sum: { price: "1500.00", returnedAmount: "200.00" }, _count: { _all: 3 } },
      { currency: "UZS", _sum: { price: "2500000", returnedAmount: null }, _count: { _all: 1 } },
      { currency: null, _sum: { price: "10", returnedAmount: null }, _count: { _all: 1 } },
    ]);
    expect(totals).toEqual([
      { currency: "UZS", amount: "2500000.00", count: 1 },
      { currency: "USD", amount: "1300.00", count: 3 },
    ]);
    expect(formatSaleTotals(totals)).toBe("2 500 000 сум · 1 300 $");
    expect(formatSaleTotals([])).toBeNull();
  });

  it("плитка «Продажи сегодня» владельца: число и сумма из той же выборки", async () => {
    const groupBy = vi.fn(async () => [
      { currency: "USD", _sum: { price: new Prisma.Decimal("800"), returnedAmount: null }, _count: { _all: 2 } },
    ]);
    const zero = { count: async () => 0, findMany: async () => [] };
    const db = {
      saleRecord: { count: async () => 2, groupBy, findMany: async () => [] },
      debt: zero,
      batch: zero,
      slab: zero,
      piece: zero,
      reservation: zero,
    } as unknown as PrismaClient;
    const tasks = await loadHomeTasks(db, {
      caps: capabilitiesFor("OWNER", { canSeePurchasePrice: true }),
      actorId: "o",
      now: new Date("2026-12-06T07:00:00.000Z"),
    });
    const sales = tasks.find((t) => t.key === "salesToday");
    expect(sales?.count).toBe(2);
    expect(sales?.money).toEqual([{ currency: "USD", amount: "800.00", count: 2 }]);
    // Плитка показывает сумму тем же видом, что «Долги» рядом.
    expect(formatCurrencySummaryLine(sales?.money ?? [])).toBe("$800");
  });

  it("период «Сегодня» — первый, сутки по Ташкенту; по умолчанию — месяц", () => {
    expect(RATING_PERIODS[0].key).toBe("today");
    expect(parseRatingPeriodKey("today")).toBe("today");
    expect(parseRatingPeriodKey("")).toBe("month");
    const p = resolveRatingPeriod("today", new Date("2026-12-31T20:30:00.000Z")); // 01.01 01:30 Ташкент
    expect(p.fromISO).toBe("2027-01-01");
    expect(p.toISO).toBe("2027-01-01");
    expect(p.from?.toISOString()).toBe("2026-12-31T19:00:00.000Z");
    expect(p.toExclusive?.toISOString()).toBe("2027-01-01T19:00:00.000Z");
    expect(svodka.ru.periodsShort.today).toBe("Сегодня");
    expect(svodka.uz.periodsShort.today).toBe("Bugun");
  });
});

// ───────────── 7. Коды блоков латиницей ─────────────

describe("Q1-7 блоки: один код для кир./лат. двойников", () => {
  it("normalizeBlockLetter сводит «А» (кир.) к «A» (лат.)", () => {
    expect(normalizeBlockLetter("А")).toBe("A");
    expect(normalizeBlockLetter("A")).toBe("A");
  });
  it("seed-perf пишет только латинские коды блоков", () => {
    const data = buildPerfDataset({ types: 6, slabs: 40, pieces: 20 }, Date.UTC(2026, 11, 6));
    const codes = new Set([
      ...data.slabs.map((s) => String(s.block)),
      ...data.pieces.map((p) => String(p.block)),
    ]);
    expect(codes.size).toBeGreaterThan(0);
    for (const c of codes) expect(isLatinBlockCode(c) && normalizeBlockLetter(c) === c).toBe(true);
  });
});

// ───────────── 8. Одна звёздочка у «Ваше имя» ─────────────

describe("Q1-8 заявка гостя — одна отметка «обязательно»", () => {
  it("в подписи нет второй «*» (её рисует Field по required)", () => {
    const t = publicDict("ru");
    render(<CardLeadForm code="ONX-AAAAA" t={t} />);
    for (const id of ["k-name", "k-phone"]) {
      const label = document.querySelector(`label[for="${id}"]`);
      expect(label?.textContent?.trim()).toBe(id === "k-name" ? t.name : t.phone);
      expect(label?.className).toContain("after:content-['*']");
    }
  });
});

// ───────────── 9. /tg — не тупик ─────────────

describe("Q1-9 /tg вне Telegram — ссылка на главную", () => {
  afterEach(() => {
    delete (globalThis as { Telegram?: unknown }).Telegram;
  });
  it("пока идёт проверка — ссылки нет; вне Telegram — «На главную» ведёт на /", async () => {
    const { unmount } = render(<TgMiniApp />);
    expect(screen.queryByRole("link")).toBeNull();
    unmount();
    // SDK загружен, но initData пустой — страница открыта не в Telegram.
    (globalThis as { Telegram?: unknown }).Telegram = { WebApp: { initData: "" } };
    render(<TgMiniApp />);
    const link = await screen.findByRole("link", { name: "На главную" });
    expect(link.getAttribute("href")).toBe("/");
  });
});

describe("Q1 п.5c — шесть периодов «Сводки» на 390px", () => {
  it("grid3: сетка 3 колонки на касании, один ряд с мышью; без grid3 — как было", () => {
    const opts = ["today", "month", "prev-month", "quarter", "year", "all"].map((v) => ({
      value: v,
      label: v,
    }));
    const { rerender } = render(
      <SegmentedControl label="p" value="month" onChange={() => {}} options={opts} dense grid3 />,
    );
    const g = screen.getByRole("radiogroup", { name: "p" });
    expect(g.className).toContain("grid-cols-3");
    expect(g.className).toContain("desk:flex");
    rerender(<SegmentedControl label="p" value="month" onChange={() => {}} options={opts} dense />);
    expect(screen.getByRole("radiogroup", { name: "p" }).className).not.toContain("grid-cols-3");
  });
});
