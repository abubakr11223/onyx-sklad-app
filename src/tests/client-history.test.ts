// Правка №39 — карточка клиента: одна лента истории (новые сверху), фильтр
// по видам, загрузка без лишних прав; «Продать/Забронировать/Подборка» с
// карточки открывают форму с клиентом — только если сотрудник видит клиента.
import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import {
  countClientHistory,
  filterClientHistory,
  loadClientHistoryExtras,
  mergeClientHistory,
  parseClientHistoryFilter,
  stoneNameOf,
  type ClientHistoryEvent,
} from "@/lib/client-history";
import { loadClientHitById } from "@/lib/client-search";

const d = (s: string) => new Date(s);

const sale = (id: string, at: string): ClientHistoryEvent => ({
  kind: "sale",
  id,
  at: d(at),
  targetType: "SLAB",
  stoneName: null,
  qtySlabs: null,
  qtyAreaM2: null,
  price: "100.00",
  currency: "USD",
  paymentMethod: "CASH",
  siteName: null,
  managerName: "M",
  returned: false,
});
const payment = (id: string, at: string, currency: "UZS" | "USD" = "UZS"): ClientHistoryEvent => ({
  kind: "payment",
  id,
  at: d(at),
  amount: "5.00",
  currency,
  method: "CASH",
  refund: false,
  toDebt: true,
  receivedByName: "M",
});

describe("mergeClientHistory", () => {
  it("newest first, all kinds in one list", () => {
    const out = mergeClientHistory([
      sale("s1", "2026-01-01T10:00:00Z"),
      payment("p1", "2026-03-01T10:00:00Z"),
      sale("s2", "2026-02-01T10:00:00Z"),
    ]);
    expect(out.map((e) => e.id)).toEqual(["p1", "s2", "s1"]);
  });

  it("same moment: stable order by kind, does not mutate input", () => {
    const input = [sale("s1", "2026-01-01T10:00:00Z"), payment("p1", "2026-01-01T10:00:00Z")];
    const out = mergeClientHistory(input);
    expect(out.map((e) => e.kind)).toEqual(["payment", "sale"]);
    expect(input[0].id).toBe("s1");
  });
});

describe("filter / parse / count", () => {
  const all = [sale("s1", "2026-01-01"), payment("p1", "2026-01-02"), payment("p2", "2026-01-03", "USD")];

  it("parses known filters, anything else (old tabs too) is «all»", () => {
    expect(parseClientHistoryFilter("oplaty")).toBe("oplaty");
    expect(parseClientHistoryFilter("prodazhi")).toBe("prodazhi");
    expect(parseClientHistoryFilter("dolgi")).toBe("all");
    expect(parseClientHistoryFilter("obekty")).toBe("all");
    expect(parseClientHistoryFilter(undefined)).toBe("all");
    expect(parseClientHistoryFilter("<script>")).toBe("all");
  });

  it("filters by kind; currencies are kept per row (never summed)", () => {
    const pays = filterClientHistory(all, "oplaty");
    expect(pays.map((e) => e.id)).toEqual(["p1", "p2"]);
    expect(pays.map((e) => (e.kind === "payment" ? e.currency : null))).toEqual(["UZS", "USD"]);
    expect(filterClientHistory(all, "all")).toHaveLength(3);
    expect(filterClientHistory(all, "otgruzki")).toEqual([]);
  });

  it("counts per kind", () => {
    const c = countClientHistory(all);
    expect(c.sale).toBe(1);
    expect(c.payment).toBe(2);
    expect(c.lead).toBe(0);
  });
});

describe("stoneNameOf", () => {
  it("slab, piece or batch stone type", () => {
    expect(stoneNameOf({ slab: { stoneType: { name: "A" } } })).toBe("A");
    expect(stoneNameOf({ slab: null, piece: { stoneType: { name: "B" } } })).toBe("B");
    expect(stoneNameOf({ batch: { stoneType: { name: "C" } } })).toBe("C");
    expect(stoneNameOf({})).toBeNull();
    expect(stoneNameOf(null)).toBeNull();
  });
});

function historyDb(over: Partial<Record<string, unknown[]>> = {}) {
  const leadFind = vi.fn(async () => over.leads ?? []);
  const db = {
    payment: { findMany: vi.fn(async () => over.payments ?? []) },
    reservation: { findMany: vi.fn(async () => over.reservations ?? []) },
    shipment: { findMany: vi.fn(async () => over.shipments ?? []) },
    lead: { findMany: leadFind },
    managerTask: { findMany: vi.fn(async () => over.tasks ?? []) },
    auditLog: { findMany: vi.fn(async () => over.edits ?? []) },
  };
  return { db, leadFind };
}

const client = {
  id: "c1",
  name: "Тимур",
  phone: "+998 90 123 45 67",
  createdAt: d("2026-01-01T00:00:00Z"),
  comment: "звонить после обеда",
  managerName: "Менеджер",
};

describe("loadClientHistoryExtras", () => {
  it("no leads without canSeeLeads; always a «client added» note with the comment", async () => {
    const { db, leadFind } = historyDb();
    const ev = await loadClientHistoryExtras(db as never, { client, canSeeLeads: false });
    expect(leadFind).not.toHaveBeenCalled();
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ kind: "note", what: "created", text: "звонить после обеда", userName: "Менеджер" });
  });

  it("maps payments, shipments, done tasks, edits and leads", async () => {
    const { db } = historyDb({
      payments: [
        {
          id: "p1",
          paidAt: d("2026-02-01"),
          amount: new Prisma.Decimal("1500000"),
          currency: "UZS",
          method: "CASH",
          kind: "PAYMENT",
          debtId: "d1",
          receivedBy: { name: "M" },
        },
        {
          id: "p2",
          paidAt: d("2026-02-02"),
          amount: new Prisma.Decimal("20"),
          currency: "USD",
          method: "CARD",
          kind: "REFUND",
          debtId: null,
          receivedBy: { name: "M" },
        },
      ],
      shipments: [
        { id: "sh1", createdAt: d("2026-02-03"), completedAt: d("2026-02-05"), cancelledAt: null, plannedAt: null, _count: { lines: 2 } },
        { id: "sh2", createdAt: d("2026-02-04"), completedAt: null, cancelledAt: null, plannedAt: d("2026-02-10"), _count: { lines: 1 } },
      ],
      tasks: [{ id: "t1", title: "Позвонить", doneAt: d("2026-02-06"), assignee: { name: "M" } }],
      edits: [{ id: "a1", createdAt: d("2026-02-07"), user: { name: "O" } }],
      leads: [
        {
          id: "l1",
          createdAt: d("2026-02-08"),
          status: "NEW",
          requestedSlabs: 3,
          requestedAreaM2: new Prisma.Decimal("12.5"),
          note: null,
          clientName: "Тимур",
          stoneType: { name: "Оникс" },
          createdBy: null,
        },
      ],
    });
    const ev = await loadClientHistoryExtras(db as never, { client, canSeeLeads: true });
    const byId = Object.fromEntries(ev.map((e) => [e.id, e]));
    expect(byId.p1).toMatchObject({ kind: "payment", amount: "1500000.00", currency: "UZS", toDebt: true, refund: false });
    expect(byId.p2).toMatchObject({ kind: "payment", currency: "USD", refund: true, toDebt: false });
    expect(byId.sh1).toMatchObject({ kind: "shipment", state: "done", lineCount: 2 });
    expect(byId.sh1.at).toEqual(d("2026-02-05"));
    expect(byId.sh2).toMatchObject({ kind: "shipment", state: "open" });
    expect(byId.t1).toMatchObject({ kind: "task", done: true, title: "Позвонить" });
    expect(byId.a1).toMatchObject({ kind: "note", what: "edited", userName: "O" });
    expect(byId.l1).toMatchObject({ kind: "lead", stoneName: "Оникс", requestedAreaM2: "12.5", fromName: "Тимур" });
  });

  it("reservations: own clientId or legacy soft match by name/phone; other clients dropped", async () => {
    const base = {
      createdAt: d("2026-03-01"),
      expiresAt: d("2026-03-04"),
      status: "ACTIVE",
      targetType: "SLAB",
      manager: { name: "M" },
      slab: { stoneType: { name: "A" } },
      piece: null,
      batch: null,
    };
    const { db } = historyDb({
      reservations: [
        { ...base, id: "r1", clientId: "c1", customerName: "другое имя", customerContact: null },
        { ...base, id: "r2", clientId: null, customerName: "Тимур", customerContact: null },
        { ...base, id: "r3", clientId: null, customerName: "X", customerContact: "+998 (90) 123-45-67" },
        { ...base, id: "r4", clientId: null, customerName: "X", customerContact: "+998 91 000 00 00 123 45 67" },
      ],
    });
    const ev = await loadClientHistoryExtras(db as never, { client, canSeeLeads: false });
    const ids = ev.filter((e) => e.kind === "reservation").map((e) => e.id);
    expect(ids).toContain("r1");
    expect(ids).toContain("r2");
    expect(ids).toContain("r3");
    expect(ids).not.toContain("r4");
  });
});

describe("loadClientHitById (prefill from the client card)", () => {
  it("rejects malformed ids without touching the db", async () => {
    const findFirst = vi.fn();
    const db = { client: { findFirst } };
    expect(await loadClientHitById(db as never, { clientId: "", canSeeAllClients: true, actorId: "u" })).toBeNull();
    expect(await loadClientHitById(db as never, { clientId: "x' OR 1=1", canSeeAllClients: true, actorId: "u" })).toBeNull();
    expect(await loadClientHitById(db as never, { clientId: null, canSeeAllClients: true, actorId: "u" })).toBeNull();
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("manager: lookup is scoped to clients they can see", async () => {
    const findFirst = vi.fn(async () => null);
    const db = { client: { findFirst } };
    const r = await loadClientHitById(db as never, {
      clientId: "cmxpy2ncv014i7dggaym0e656",
      canSeeAllClients: false,
      actorId: "mgr1",
    });
    expect(r).toBeNull();
    const where = (findFirst.mock.calls[0] as unknown as [{ where: { AND: unknown[] } }])[0].where;
    expect(where.AND[0]).toEqual({ id: "cmxpy2ncv014i7dggaym0e656" });
    expect(JSON.stringify(where.AND[1])).toContain("mgr1");
  });

  it("returns the client hit when visible", async () => {
    const db = {
      client: {
        findFirst: vi.fn(async () => ({ id: "cmxpy2ncv014i7dggaym0e656", name: "Тимур", phone: "+998", type: "B2C" })),
      },
    };
    expect(
      await loadClientHitById(db as never, {
        clientId: "cmxpy2ncv014i7dggaym0e656",
        canSeeAllClients: true,
        actorId: "o",
      }),
    ).toEqual({ id: "cmxpy2ncv014i7dggaym0e656", name: "Тимур", phone: "+998", type: "B2C" });
  });
});
