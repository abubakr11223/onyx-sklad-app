// L1 — «Отгрузить» с карточки камня /k/<код>: ссылка на /otgruzki несёт
// focus=<id>, и список ВСЕГДА содержит эту отгрузку первой строкой, даже если
// по порядку она за пределами первой страницы (очередь — до 100, архив — 50).
import { describe, expect, it } from "vitest";
import {
  listShipmentsPage,
  MAX_SHIPMENTS_PAGE,
  shipmentFocusHref,
} from "@/lib/shipments";

type Row = Record<string, unknown> & { id: string; createdAt: Date };

function ship(id: string, createdAt: Date, over: Partial<Row> = {}): Row {
  return {
    id,
    kind: "SALE",
    createdAt,
    completedAt: null,
    cancelledAt: null,
    managerId: "mgr1",
    isUrgent: false,
    plannedAt: null,
    note: null,
    manager: { name: "Менеджер" },
    client: { name: "Клиент " + id },
    site: null,
    saleRecord: null,
    sample: null,
    lines: [
      {
        id: "l-" + id,
        targetType: "SLAB",
        qtyOrderedSlabs: null,
        qtyOrderedAreaM2: null,
        qtyShippedSlabs: 0,
        qtyShippedAreaM2: 0,
        locationSnapshot: null,
        slab: null,
        piece: null,
      },
    ],
    ...over,
  };
}

/** Мини-интерпретатор where: AND, in, null, { not: null }, OR и скаляры. */
function matches(row: Row, where: unknown): boolean {
  if (!where || typeof where !== "object") return true;
  for (const [k, v] of Object.entries(where as Record<string, unknown>)) {
    if (k === "AND") {
      if (!(v as unknown[]).every((w) => matches(row, w))) return false;
    } else if (k === "OR") {
      if (!(v as unknown[]).some((w) => matches(row, w))) return false;
    } else if (v === null) {
      if (row[k] !== null && row[k] !== undefined) return false;
    } else if (typeof v === "object" && !(v instanceof Date)) {
      const c = v as Record<string, unknown>;
      const ops = ["in", "not", "lt", "contains", "mode"];
      if (!Object.keys(c).every((x) => ops.includes(x))) {
        // связь: client.name, saleRecord.customerName…
        const rel = row[k];
        if (!rel || typeof rel !== "object" || !matches(rel as Row, c)) return false;
        continue;
      }
      if ("contains" in c) {
        const hay = String(row[k] ?? "").toLowerCase();
        if (!hay.includes(String(c.contains).toLowerCase())) return false;
      }
      if ("in" in c && !(c.in as unknown[]).includes(row[k])) return false;
      if ("not" in c && c.not === null && (row[k] === null || row[k] === undefined)) return false;
      if ("lt" in c && !((row[k] as Date) < (c.lt as Date))) return false;
    } else if (row[k] !== v) return false;
  }
  return true;
}

function fakeDb(rows: Row[]) {
  const calls: unknown[] = [];
  const sorted = [...rows].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1),
  );
  const shipment = {
    findMany: async (args: { where?: unknown; take?: number }) => {
      calls.push(args.where);
      return sorted.filter((r) => matches(r, args.where)).slice(0, args.take ?? Infinity);
    },
  };
  return { db: { shipment } as unknown as Parameters<typeof listShipmentsPage>[0], calls };
}

const day = (i: number) => new Date(Date.UTC(2026, 10, 1, 0, 0, i));

describe("L1 — /otgruzki?focus=<id>", () => {
  // 120 открытых: самая старая «s000» — 120-я, за пределом очереди (100).
  const open = Array.from({ length: 120 }, (_, i) =>
    ship(`s${String(i).padStart(3, "0")}`, day(i)),
  );

  it("очередь: без focus отгрузки s000 нет; с focus — первая, без повтора", async () => {
    const { db } = fakeDb(open);
    const plain = await listShipmentsPage(db, { canSeeAll: true, actorId: null, tab: "open" });
    expect(plain.items).toHaveLength(MAX_SHIPMENTS_PAGE);
    expect(plain.items.some((s) => s.id === "s000")).toBe(false);

    const focused = await listShipmentsPage(db, {
      canSeeAll: true,
      actorId: null,
      tab: "open",
      focusId: "s000",
    });
    expect(focused.items[0].id).toBe("s000");
    expect(focused.items.filter((s) => s.id === "s000")).toHaveLength(1);

    // Уже на странице — поднимается наверх, не дублируется.
    const top = await listShipmentsPage(db, {
      canSeeAll: true,
      actorId: null,
      tab: "open",
      focusId: "s110",
    });
    expect(top.items[0].id).toBe("s110");
    expect(top.items.filter((s) => s.id === "s110")).toHaveLength(1);
    expect(top.items).toHaveLength(MAX_SHIPMENTS_PAGE);
  });

  it("фильтр по клиенту не прячет focus; чужая отгрузка менеджеру — нет", async () => {
    const rows = [...open, ship("other", day(500), { managerId: "mgr2" })];
    const { db } = fakeDb(rows);
    const filtered = await listShipmentsPage(db, {
      canSeeAll: true,
      actorId: null,
      tab: "open",
      filters: { client: "Клиент s119" },
      focusId: "s000",
    });
    expect(filtered.items.map((s) => s.id)).toEqual(["s000", "s119"]);

    const mine = await listShipmentsPage(db, {
      canSeeAll: false,
      actorId: "mgr1",
      tab: "open",
      focusId: "other",
    });
    expect(mine.items.some((s) => s.id === "other")).toBe(false);
  });

  it("архив: focus только на первой странице (страница 50 + focus сверху)", async () => {
    const archive = open.map((r) => ({ ...r, completedAt: r.createdAt }));
    const { db } = fakeDb(archive);
    const p1 = await listShipmentsPage(db, {
      canSeeAll: true,
      actorId: null,
      tab: "archive",
      pageSize: 50,
      focusId: "s000",
    });
    expect(p1.items[0].id).toBe("s000");
    expect(p1.items).toHaveLength(51);
    expect(p1.nextCursor).not.toBeNull();
    const p2 = await listShipmentsPage(db, {
      canSeeAll: true,
      actorId: null,
      tab: "archive",
      pageSize: 50,
      cursor: p1.nextCursor,
      focusId: "s000",
    });
    expect(p2.items[0].id).not.toBe("s000");
  });

  it("ссылка с карточки камня: focus + якорь, клиент / тип шоу-рума", () => {
    expect(shipmentFocusHref({ id: "sh1", kind: "SALE", clientName: " ООО Ривьера " })).toBe(
      "/otgruzki?today=0&client=%D0%9E%D0%9E%D0%9E+%D0%A0%D0%B8%D0%B2%D1%8C%D0%B5%D1%80%D0%B0&focus=sh1#s-sh1",
    );
    expect(shipmentFocusHref({ id: "sh2", kind: "SHOWROOM", clientName: null })).toBe(
      "/otgruzki?today=0&kind=SHOWROOM&focus=sh2#s-sh2",
    );
    expect(shipmentFocusHref({ id: "sh3", kind: "SAMPLE", clientName: "" })).toBe(
      "/otgruzki?today=0&focus=sh3#s-sh3",
    );
  });
});
