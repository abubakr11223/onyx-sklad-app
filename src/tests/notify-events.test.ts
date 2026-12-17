// События → колокольчик: получатели те же, что у бота, но без условия
// «привязан Telegram»; автор действия себе не пишет; сбой не бросает.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  notifyLeadSafe,
  notifyPhotoReadySafe,
  notifyPhotoRequestSafe,
  notifySaleSafe,
  notifyShipmentTaskSafe,
  notifyStockInSafe,
} from "@/lib/notify-events";

type U = { id: string; role: string; isActive: boolean; telegramId: string | null; partnerManagerId?: string };

const USERS: U[] = [
  { id: "o1", role: "OWNER", isActive: true, telegramId: null }, // без бота — тоже получает
  { id: "o2", role: "OWNER", isActive: false, telegramId: "2" },
  { id: "m1", role: "MANAGER", isActive: true, telegramId: "3" },
  { id: "m2", role: "MANAGER", isActive: true, telegramId: null },
  { id: "w1", role: "WAREHOUSE", isActive: true, telegramId: null },
  { id: "w2", role: "WAREHOUSE_LEAD", isActive: true, telegramId: "6" },
  { id: "w3", role: "WAREHOUSE", isActive: false, telegramId: "7" },
  { id: "p1", role: "PARTNER", isActive: true, telegramId: null, partnerManagerId: "m2" },
  { id: "p2", role: "PARTNER", isActive: true, telegramId: null },
];

function fakeDb(records: Record<string, unknown> = {}) {
  const rows: { userId: string; kind: string; params: Record<string, unknown>; href: string | null; dedupeKey: string | null }[] = [];
  const byId = (id: string) => USERS.find((u) => u.id === id);
  const db = {
    user: {
      findMany: vi.fn(async ({ where }: { where: { isActive: boolean; role?: { in: string[] }; id?: { in: string[] } } }) =>
        USERS.filter(
          (u) =>
            u.isActive === where.isActive &&
            (!where.role || where.role.in.includes(u.role)) &&
            (!where.id || where.id.in.includes(u.id)),
        ).map((u) => ({ id: u.id })),
      ),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const u = byId(where.id);
        if (!u) return null;
        const m = u.partnerManagerId ? byId(u.partnerManagerId) : null;
        return { partnerManager: m ? { id: m.id, isActive: m.isActive, role: m.role } : null };
      }),
    },
    notification: {
      createManyAndReturn: vi.fn(async ({ data }: { data: (typeof rows)[number][] }) => {
        const out: { id: string; userId: string }[] = [];
        for (const r of data) {
          if (rows.some((x) => x.userId === r.userId && x.dedupeKey === r.dedupeKey)) continue;
          rows.push(r);
          out.push({ id: String(rows.length), userId: r.userId });
        }
        return out;
      }),
    },
    photoRequest: { findUnique: vi.fn(async () => records.photoRequest ?? null) },
    shipment: { findUnique: vi.fn(async () => records.shipment ?? null) },
    saleRecord: { findUnique: vi.fn(async () => records.saleRecord ?? null) },
    lead: { findUnique: vi.fn(async () => records.lead ?? null) },
  };
  // Узкие Pick<PrismaClient, …> в сигнатурах — фейк подходит по форме.
  return { db: db as never, rows };
}

const to = (rows: { userId: string }[]) => rows.map((r) => r.userId).sort();

afterEach(() => vi.restoreAllMocks());

describe("получатели по событиям", () => {
  it("фотозапрос → активный склад (складчик и зав. складом)", async () => {
    const { db, rows } = fakeDb({
      photoRequest: {
        id: "pr1",
        batch: { stoneType: { name: "Оникс" }, locations: [{ block: "A", landmark: null }] },
        batchLocation: null,
      },
    });
    await notifyPhotoRequestSafe(db, "pr1");
    expect(to(rows)).toEqual(["w1", "w2"]);
    expect(rows[0]).toMatchObject({
      kind: "PHOTO_REQUEST",
      href: "/fotozapros",
      dedupeKey: "photo-request:pr1",
      params: { stone: "Оникс", block: "A" },
    });
  });

  it("фото готово → менеджеру запроса; повтор (вторая плита) — без дубля", async () => {
    const { db, rows } = fakeDb({
      photoRequest: { id: "pr1", managerId: "m1", batch: { stoneType: { name: "Оникс" } } },
    });
    await notifyPhotoReadySafe(db, "pr1");
    await notifyPhotoReadySafe(db, "pr1");
    expect(to(rows)).toEqual(["m1"]);
    expect(rows[0]).toMatchObject({ kind: "PHOTO_READY", dedupeKey: "photo-ready:pr1" });
  });

  it("фото готово, менеджер отключён — никому", async () => {
    const { db, rows } = fakeDb({
      photoRequest: { id: "pr1", managerId: "o2", batch: { stoneType: { name: "Оникс" } } },
    });
    await notifyPhotoReadySafe(db, "pr1");
    expect(rows).toEqual([]);
  });

  it("отгрузка → склад; отменённая — никому", async () => {
    const ship = {
      id: "s1",
      kind: "SALE",
      cancelledAt: null,
      client: { name: "Тимур" },
      lines: [{ slab: { label: "П-2", stoneType: { name: "Оникс" } }, piece: null, batch: null }],
    };
    const a = fakeDb({ shipment: ship });
    await notifyShipmentTaskSafe(a.db, "s1");
    expect(to(a.rows)).toEqual(["w1", "w2"]);
    expect(a.rows[0]).toMatchObject({
      href: "/otgruzki/s1",
      dedupeKey: "shipment:s1",
      params: { stone: "Оникс · П-2", client: "Тимур", shipmentKind: "SALE" },
    });
    const b = fakeDb({ shipment: { ...ship, cancelledAt: new Date() } });
    await notifyShipmentTaskSafe(b.db, "s1");
    expect(b.rows).toEqual([]);
  });

  it("продажа → активные владельцы; владелец, продавший сам, себе не пишет", async () => {
    const sale = {
      id: "sale1",
      customerName: "Тимур",
      price: { toString: () => "1500.5" },
      currency: "USD",
      manager: { name: "Алишер" },
      slab: null,
      piece: null,
      batch: { stoneType: { name: "Оникс" } },
    };
    const a = fakeDb({ saleRecord: sale });
    await notifySaleSafe(a.db, "sale1", "m1");
    expect(to(a.rows)).toEqual(["o1"]);
    expect(a.rows[0]).toMatchObject({
      kind: "SALE",
      href: "/prodazha?view=history",
      dedupeKey: "sale:sale1",
      params: { cents: 150050, currency: "USD", manager: "Алишер", stone: "Оникс" },
    });
    const b = fakeDb({ saleRecord: sale });
    await notifySaleSafe(b.db, "sale1", "o1");
    expect(b.rows).toEqual([]);
  });

  it("приёмка → владельцы и менеджеры, кроме принявшего", async () => {
    const { db, rows } = fakeDb();
    await notifyStockInSafe(db, {
      batchId: "b1",
      stoneTypeId: "st1",
      stoneName: "Оникс",
      slabs: 12,
      areaM2: 45,
      actorId: "m1",
    });
    expect(to(rows)).toEqual(["m2", "o1"]);
    expect(rows[0]).toMatchObject({ kind: "STOCK_IN", href: "/kamen/st1", dedupeKey: "stock-in:b1" });
  });

  it("заявка партнёра → закреплённый менеджер", async () => {
    const { db, rows } = fakeDb({
      lead: {
        id: "l1",
        kind: "SAMPLE",
        clientName: null,
        stoneCode: null,
        createdById: "p1",
        createdBy: { name: "Студия", role: "PARTNER" },
        stoneType: { name: "Оникс" },
      },
    });
    await notifyLeadSafe(db, "l1");
    expect(to(rows)).toEqual(["m2"]);
    expect(rows[0]).toMatchObject({ kind: "PARTNER_LEAD", href: "/zayavki?status=NEW", dedupeKey: "lead:l1" });
  });

  it("заявка партнёра без менеджера → все владельцы и менеджеры", async () => {
    const { db, rows } = fakeDb({
      lead: {
        id: "l2",
        kind: "REQUEST",
        clientName: null,
        stoneCode: "ONX-1",
        createdById: "p2",
        createdBy: { name: "Студия 2", role: "PARTNER" },
        stoneType: null,
      },
    });
    await notifyLeadSafe(db, "l2");
    expect(to(rows)).toEqual(["m1", "m2", "o1"]);
    expect(rows[0]).toMatchObject({ href: "/zayavki?status=NEW", params: { stone: "ONX-1", leadKind: "REQUEST" } });
  });

  it("правка 30: просмотр камня / скачанная текстура — не заявка, в уведомления не идёт", async () => {
    for (const kind of ["VIEW", "TEXTURE_DOWNLOAD"] as const) {
      const { db, rows } = fakeDb({
        lead: {
          id: "l4",
          kind,
          clientName: null,
          stoneCode: "ONX-1",
          createdById: "p2",
          createdBy: { name: "Студия 2", role: "PARTNER" },
          stoneType: null,
        },
      });
      expect(await notifyLeadSafe(db, "l4")).toEqual([]);
      expect(rows).toEqual([]);
    }
  });

  it("заявка клиента (публичная) → владельцы и менеджеры", async () => {
    const { db, rows } = fakeDb({
      lead: {
        id: "l3",
        kind: "LEAD_TIME",
        clientName: "Тимур",
        stoneCode: null,
        createdById: null,
        createdBy: null,
        stoneType: { name: "Оникс" },
      },
    });
    await notifyLeadSafe(db, "l3");
    expect(to(rows)).toEqual(["m1", "m2", "o1"]);
    expect(rows[0]).toMatchObject({ kind: "LEAD_NEW", params: { leadTime: true, client: "Тимур" } });
  });

  it("заявка, созданная сотрудником, — не событие", async () => {
    const { db, rows } = fakeDb({
      lead: {
        id: "l4",
        kind: "SAMPLE",
        clientName: "X",
        stoneCode: null,
        createdById: "m1",
        createdBy: { name: "Алишер", role: "MANAGER" },
        stoneType: null,
      },
    });
    await notifyLeadSafe(db, "l4");
    expect(rows).toEqual([]);
  });

  it("сбой базы — пустой ответ, без исключения", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { db } = fakeDb();
    (db as unknown as { saleRecord: { findUnique: () => Promise<never> } }).saleRecord.findUnique = () =>
      Promise.reject(new Error("db down"));
    await expect(notifySaleSafe(db, "x", null)).resolves.toEqual([]);
    await expect(notifyPhotoRequestSafe(db, "missing")).resolves.toEqual([]);
  });
});
