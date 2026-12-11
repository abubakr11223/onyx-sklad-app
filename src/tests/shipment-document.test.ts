// ТЗ №15 §8.3 — накладная отгрузки: «что, сколько, кому, дата» + кто выдал.
//
// Главное, что здесь закрепляется, — не вёрстка, а ОБЛАСТЬ ВИДИМОСТИ. Ссылка
// на документ содержит id отгрузки, поэтому чужую накладную можно было бы
// открыть подбором. Менеджер обязан видеть только свои отгрузки — так же,
// как в списке.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadShipmentDocument,
  shipmentDocNumber,
  shipmentDocTotals,
} from "@/lib/shipments";

const shipmentFindFirst = vi.fn();
const auditFindFirst = vi.fn();

const db = {
  shipment: { findFirst: (...a: unknown[]) => shipmentFindFirst(...a) },
  auditLog: {
    findFirst: (...a: unknown[]) => auditFindFirst(...a),
    findMany: async (...a: unknown[]) => {
      const row = await auditFindFirst(...a);
      return row ? [row] : [];
    },
  },
} as unknown as Parameters<typeof loadShipmentDocument>[0];

function shipment(over: Record<string, unknown> = {}) {
  return {
    id: "cmshipment0001abcd",
    kind: "SALE",
    note: "позвонить за час",
    createdAt: new Date("2026-08-12T05:00:00Z"),
    completedAt: null,
    cancelledAt: null,
    manager: { name: "Менеджер А" },
    client: { name: "Ахмад" },
    site: { name: "Вилла" },
    saleRecord: { customerName: "Ахмад" },
    sample: null,
    lines: [
      {
        targetType: "SLAB",
        qtyOrderedSlabs: 1,
        qtyOrderedAreaM2: null,
        qtyShippedSlabs: 0,
        qtyShippedAreaM2: "0",
        locationSnapshot: "Блок Б, ор. 1–2",
        slab: {
          label: "Плита №1",
          lengthMm: 275,
          widthMm: 185,
          thicknessMm: "1.8",
          stoneType: { name: "Травертин" },
        },
        piece: null,
        batch: null,
      },
    ],
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  shipmentFindFirst.mockResolvedValue(shipment());
  auditFindFirst.mockResolvedValue(null);
});

describe("Область видимости", () => {
  it("менеджер — запрос сужен до его отгрузок", async () => {
    await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: false,
      actorId: "mgr-A",
    });

    expect(shipmentFindFirst.mock.calls[0][0].where).toEqual({
      id: "s1",
      managerId: "mgr-A",
    });
  });

  it("владелец / склад — без сужения", async () => {
    await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: true,
      actorId: "owner",
    });

    expect(shipmentFindFirst.mock.calls[0][0].where).toEqual({ id: "s1" });
  });

  it("без актора и без права видеть всё — ничего не отдаём", async () => {
    await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: false,
      actorId: null,
    });

    expect(shipmentFindFirst.mock.calls[0][0].where.managerId).toBe("__none__");
  });

  it("чужая отгрузка → null (страница отдаст 404)", async () => {
    shipmentFindFirst.mockResolvedValue(null);

    const doc = await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: false,
      actorId: "mgr-A",
    });

    expect(doc).toBeNull();
  });

  it("пустой id — в БД не ходим", async () => {
    const doc = await loadShipmentDocument(db, {
      shipmentId: "   ",
      canSeeAll: true,
      actorId: "owner",
    });

    expect(doc).toBeNull();
    expect(shipmentFindFirst).not.toHaveBeenCalled();
  });
});

describe("Содержимое документа (ТЗ §8.3: что, сколько, кому, дата)", () => {
  it("кому, кто оформил, номер и дата", async () => {
    const doc = await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: true,
      actorId: "owner",
    });

    expect(doc?.clientName).toBe("Ахмад");
    expect(doc?.siteName).toBe("Вилла");
    expect(doc?.managerName).toBe("Менеджер А");
    expect(doc?.number).toBe(shipmentDocNumber("cmshipment0001abcd"));
    expect(doc?.createdAt).toEqual(new Date("2026-08-12T05:00:00Z"));
  });

  it("строка: камень, что именно, размер в см, заказано/отгружено", async () => {
    const doc = await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: true,
      actorId: "owner",
    });

    expect(doc?.lines).toHaveLength(1);
    const l = doc!.lines[0];
    expect(l.stoneName).toBe("Травертин");
    expect(l.what).toBe("Плита №1");
    expect(l.gabarit).toBe("275×185×1,8 см");
    expect(l.qtyOrdered).toBe("1 плита");
    expect(l.qtyShipped).toBeNull(); // ещё не выдано
    expect(l.locationSnapshot).toBe("Блок Б, ор. 1–2");
  });

  it("«кто выдал» берётся из Истории, а не из самой отгрузки", async () => {
    // В Shipment такого поля нет, и подтвердить мог не тот, кто оформлял.
    auditFindFirst.mockResolvedValue({
      createdAt: new Date("2026-08-12T09:00:00Z"),
      user: { name: "Складчик Б" },
    });

    const doc = await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: true,
      actorId: "owner",
    });

    expect(doc?.issuedByName).toBe("Складчик Б");
    expect(doc?.issuedAt).toEqual(new Date("2026-08-12T09:00:00Z"));
    expect(auditFindFirst.mock.calls[0][0].where).toMatchObject({
      action: "SHIPMENT_CONFIRM",
      entityType: "Shipment",
    });
  });

  it("ещё не подтверждено → «кто выдал» пустой, документ всё равно печатается", async () => {
    const doc = await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: true,
      actorId: "owner",
    });

    expect(doc?.issuedByName).toBeNull();
    expect(doc?.statusLabel).toBe("К отгрузке");
  });

  it("образец: тип и срок возврата на документе", async () => {
    shipmentFindFirst.mockResolvedValue(
      shipment({
        kind: "SAMPLE",
        client: null,
        saleRecord: null,
        sample: {
          returnDueDate: new Date("2026-08-20T00:00:00Z"),
          client: { name: "Дизайнер" },
        },
      }),
    );

    const doc = await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: true,
      actorId: "owner",
    });

    expect(doc?.kindLabel).toBe("Образец");
    expect(doc?.clientName).toBe("Дизайнер");
    expect(doc?.returnDueDate).toEqual(new Date("2026-08-20T00:00:00Z"));
  });

  it("шоу-рум: получатель — витрина, а не клиент", async () => {
    shipmentFindFirst.mockResolvedValue(
      shipment({ kind: "SHOWROOM", client: null, saleRecord: null }),
    );

    const doc = await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: true,
      actorId: "owner",
    });

    expect(doc?.kindLabel).toBe("Шоу-рум");
    expect(doc?.clientName).toBe("Шоу-рум");
  });

  it("объёмная продажа: размера нет, количество есть", async () => {
    shipmentFindFirst.mockResolvedValue(
      shipment({
        lines: [
          {
            targetType: "BATCH_VOLUME",
            qtyOrderedSlabs: 5,
            qtyOrderedAreaM2: "10.5",
            qtyShippedSlabs: 2,
            qtyShippedAreaM2: "4",
            locationSnapshot: null,
            slab: null,
            piece: null,
            batch: { stoneType: { name: "Оникс" } },
          },
        ],
      }),
    );

    const doc = await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: true,
      actorId: "owner",
    });

    const l = doc!.lines[0];
    expect(l.stoneName).toBe("Оникс");
    expect(l.gabarit).toBeNull();
    expect(l.qtyOrdered).toBe("5 плит · 10,50 м²");
    expect(l.qtyShipped).toBe("2 плиты · 4,00 м²");
    expect(doc?.statusLabel).toBe("Отгружено частично");
  });
});

describe("Накладная для печати: строки, доставка, итог", () => {
  it("все строки по порядку оформления — без обрезки (раньше take: 20)", async () => {
    await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: true,
      actorId: "owner",
    });

    const lines = shipmentFindFirst.mock.calls[0][0].select.lines;
    expect(lines.take).toBeUndefined();
    expect(lines.orderBy).toEqual([{ createdAt: "asc" }, { id: "asc" }]);
  });

  it("адрес объекта и способ/дата получения — из отгрузки", async () => {
    shipmentFindFirst.mockResolvedValue(
      shipment({
        site: { name: "Вилла", address: "  Ташкент, ул. Навои 1 " },
        deliveryMode: "DELIVERY",
        plannedAt: new Date("2026-08-14T05:00:00Z"),
        plannedHasTime: true,
      }),
    );

    const doc = await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: true,
      actorId: "owner",
    });

    expect(doc?.siteAddress).toBe("Ташкент, ул. Навои 1");
    expect(doc?.deliveryMode).toBe("DELIVERY");
    expect(doc?.plannedAt).toEqual(new Date("2026-08-14T05:00:00Z"));
    expect(doc?.plannedHasTime).toBe(true);
  });

  it("не указано → пусто, ничего не выдумываем", async () => {
    const doc = await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: true,
      actorId: "owner",
    });

    expect(doc?.siteAddress).toBeNull();
    expect(doc?.deliveryMode).toBeNull();
    expect(doc?.plannedAt).toBeNull();
    expect(doc?.plannedHasTime).toBe(false);
  });

  it("числа строки для колонок «Шт» / «м²» и признак полной выдачи", async () => {
    shipmentFindFirst.mockResolvedValue(
      shipment({
        lines: [
          {
            targetType: "BATCH_VOLUME",
            qtyOrderedSlabs: 5,
            qtyOrderedAreaM2: "10.5",
            qtyShippedSlabs: 2,
            qtyShippedAreaM2: "4",
            locationSnapshot: null,
            slab: null,
            piece: null,
            batch: { stoneType: { name: "Оникс" } },
          },
        ],
      }),
    );

    const doc = await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: true,
      actorId: "owner",
    });

    expect(doc!.lines[0]).toMatchObject({
      orderedSlabs: 5,
      orderedAreaM2: 10.5,
      shippedSlabs: 2,
      shippedAreaM2: 4,
      fullyShipped: false,
    });
  });

  it("итог: сумма штук и м², нули и пустые не считаются", () => {
    expect(
      shipmentDocTotals([
        { orderedSlabs: 1, orderedAreaM2: null },
        { orderedSlabs: 6, orderedAreaM2: 31.92 },
        { orderedSlabs: null, orderedAreaM2: 0.1 },
        { orderedSlabs: null, orderedAreaM2: 0.2 },
      ]),
    ).toEqual({ slabs: 7, areaM2: 32.22 });
    expect(shipmentDocTotals([{ orderedSlabs: null, orderedAreaM2: null }])).toEqual({
      slabs: null,
      areaM2: null,
    });
  });
});

describe("Номер накладной", () => {
  it("короткий, заглавными — по нему ищут бумагу", () => {
    expect(shipmentDocNumber("cmshipment0001abcd")).toBe("0001ABCD");
  });
});
