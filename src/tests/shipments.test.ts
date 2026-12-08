// TZ №15 Slice 1+2 — pure derive + confirm mock-tx (no UnitStatus / Sample touch).
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    userFindUnique: fn(),
    shipmentFindUnique: fn(),
    shipmentUpdate: fn(),
    shipmentUpdateMany: fn(),
    shipmentLineUpdateMany: fn(),
    auditCreate: fn(),
    // Guards: confirm must never call these.
    sampleCreate: fn(),
    sampleUpdate: fn(),
    sampleUpdateMany: fn(),
    slabUpdateMany: fn(),
    pieceUpdateMany: fn(),
  };
});

const tx = {
  user: { findUnique: M.userFindUnique },
  shipment: {
    findUnique: M.shipmentFindUnique,
    update: M.shipmentUpdate,
    updateMany: M.shipmentUpdateMany,
  },
  shipmentLine: { updateMany: M.shipmentLineUpdateMany },
  auditLog: { create: M.auditCreate },
  sample: {
    create: M.sampleCreate,
    update: M.sampleUpdate,
    updateMany: M.sampleUpdateMany,
  },
  slab: { updateMany: M.slabUpdateMany },
  piece: { updateMany: M.pieceUpdateMany },
};

vi.mock("@/lib/db", () => ({
  db: {
    $transaction: (cb: (t: unknown) => Promise<unknown>) => cb(tx),
  },
}));

import {
  confirmShipment,
  deriveShipmentStatus,
  lineIsFullyShipped,
  parseShipQtyInput,
  shipmentAwaitsWarehouse,
  shipmentStatusLabelRu,
} from "@/lib/shipments";

describe("deriveShipmentStatus (legacy + lines)", () => {
  it("null shipment → DONE (grandfather legacy sale)", () => {
    expect(deriveShipmentStatus(null)).toBe("DONE");
    expect(shipmentStatusLabelRu("DONE")).toMatch(/Отгружено/);
  });

  it("cancelled → CANCELLED", () => {
    expect(
      deriveShipmentStatus({
        cancelledAt: new Date(),
        completedAt: null,
        lines: [],
      }),
    ).toBe("CANCELLED");
  });

  it("open unit line → OPEN", () => {
    expect(
      deriveShipmentStatus({
        cancelledAt: null,
        completedAt: null,
        lines: [
          {
            targetType: "SLAB",
            qtyOrderedSlabs: 1,
            qtyOrderedAreaM2: null,
            qtyShippedSlabs: 0,
            qtyShippedAreaM2: 0,
          },
        ],
      }),
    ).toBe("OPEN");
  });

  it("volume partial → PARTIAL", () => {
    expect(
      deriveShipmentStatus({
        cancelledAt: null,
        completedAt: null,
        lines: [
          {
            targetType: "BATCH_VOLUME",
            qtyOrderedSlabs: 10,
            qtyOrderedAreaM2: null,
            qtyShippedSlabs: 3,
            qtyShippedAreaM2: 0,
          },
        ],
      }),
    ).toBe("PARTIAL");
  });

  it("completedAt set → DONE", () => {
    expect(
      deriveShipmentStatus({
        cancelledAt: null,
        completedAt: new Date(),
        lines: [
          {
            targetType: "SLAB",
            qtyOrderedSlabs: 1,
            qtyOrderedAreaM2: null,
            qtyShippedSlabs: 1,
            qtyShippedAreaM2: 0,
          },
        ],
      }),
    ).toBe("DONE");
  });
});

describe("lineIsFullyShipped", () => {
  it("unit needs qtyShippedSlabs >= 1", () => {
    expect(
      lineIsFullyShipped({
        targetType: "PIECE",
        qtyOrderedSlabs: 1,
        qtyOrderedAreaM2: null,
        qtyShippedSlabs: 0,
        qtyShippedAreaM2: 0,
      }),
    ).toBe(false);
    expect(
      lineIsFullyShipped({
        targetType: "PIECE",
        qtyOrderedSlabs: 1,
        qtyOrderedAreaM2: null,
        qtyShippedSlabs: 1,
        qtyShippedAreaM2: 0,
      }),
    ).toBe(true);
  });
});

describe("confirmShipment — mock-tx", () => {
  beforeEach(() => {
    Object.values(M).forEach((f) => f.mockReset());
    M.userFindUnique.mockResolvedValue({
      id: "wh1",
      role: "WAREHOUSE",
      isActive: true,
    });
    M.shipmentLineUpdateMany.mockResolvedValue({ count: 1 });
    M.shipmentUpdate.mockResolvedValue({});
    M.auditCreate.mockResolvedValue({});
  });

  it("unit confirm → full ship + completedAt + SHIPMENT_CONFIRM audit; no slab update", async () => {
    M.shipmentFindUnique.mockResolvedValue({
      id: "ship1",
      kind: "SALE",
      cancelledAt: null,
      completedAt: null,
      lines: [
        {
          id: "ln1",
          targetType: "SLAB",
          qtyOrderedSlabs: 1,
          qtyOrderedAreaM2: null,
          qtyShippedSlabs: 0,
          qtyShippedAreaM2: 0,
        },
      ],
    });

    const res = await confirmShipment({
      shipmentId: "ship1",
      actorId: "wh1",
    });
    expect(res.status).toBe("DONE");
    expect(M.shipmentLineUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ qtyShippedSlabs: 1 }),
      }),
    );
    expect(M.shipmentUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ completedAt: expect.any(Date) }),
      }),
    );
    expect(M.auditCreate.mock.calls[0][0].data).toMatchObject({
      action: "SHIPMENT_CONFIRM",
      entityType: "Shipment",
      payload: expect.objectContaining({ unitStatusTouched: false }),
    });
    // No UnitStatus write path in this module
    expect(JSON.stringify(M)).not.toMatch(/slabUpdateMany|pieceUpdateMany/);
  });

  it("volume partial cannot exceed remainder", async () => {
    M.shipmentFindUnique.mockResolvedValue({
      id: "ship1",
      kind: "SALE",
      cancelledAt: null,
      completedAt: null,
      lines: [
        {
          id: "ln1",
          targetType: "BATCH_VOLUME",
          qtyOrderedSlabs: 10,
          qtyOrderedAreaM2: null,
          qtyShippedSlabs: 8,
          qtyShippedAreaM2: 0,
        },
      ],
    });

    await expect(
      confirmShipment({
        shipmentId: "ship1",
        actorId: "wh1",
        qtySlabs: 5, // rem only 2
      }),
    ).rejects.toMatchObject({ code: "INVALID_QTY" });
    expect(M.shipmentLineUpdateMany).not.toHaveBeenCalled();
  });

  it("volume partial within remainder → PARTIAL (no completedAt)", async () => {
    M.shipmentFindUnique.mockResolvedValue({
      id: "ship1",
      kind: "SALE",
      cancelledAt: null,
      completedAt: null,
      lines: [
        {
          id: "ln1",
          targetType: "BATCH_VOLUME",
          qtyOrderedSlabs: 10,
          qtyOrderedAreaM2: null,
          qtyShippedSlabs: 0,
          qtyShippedAreaM2: 0,
        },
      ],
    });

    const res = await confirmShipment({
      shipmentId: "ship1",
      actorId: "wh1",
      qtySlabs: 3,
    });
    expect(res.status).toBe("PARTIAL");
    expect(M.shipmentUpdate).not.toHaveBeenCalled();
  });

  it("MANAGER cannot confirm", async () => {
    M.userFindUnique.mockResolvedValue({
      id: "mgr1",
      role: "MANAGER",
      isActive: true,
    });
    M.shipmentFindUnique.mockResolvedValue({
      id: "ship1",
      kind: "SALE",
      cancelledAt: null,
      completedAt: null,
      lines: [
        {
          id: "ln1",
          targetType: "SLAB",
          qtyOrderedSlabs: 1,
          qtyOrderedAreaM2: null,
          qtyShippedSlabs: 0,
          qtyShippedAreaM2: 0,
        },
      ],
    });
    await expect(
      confirmShipment({ shipmentId: "ship1", actorId: "mgr1" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("SAMPLE confirm → DONE + audit; does NOT create/update Sample or UnitStatus", async () => {
    M.shipmentFindUnique.mockResolvedValue({
      id: "ship-s1",
      kind: "SAMPLE",
      cancelledAt: null,
      completedAt: null,
      lines: [
        {
          id: "ln1",
          targetType: "SLAB",
          qtyOrderedSlabs: 1,
          qtyOrderedAreaM2: null,
          qtyShippedSlabs: 0,
          qtyShippedAreaM2: 0,
        },
      ],
    });

    const res = await confirmShipment({
      shipmentId: "ship-s1",
      actorId: "wh1",
    });
    expect(res.status).toBe("DONE");
    expect(M.shipmentLineUpdateMany).toHaveBeenCalled();
    expect(M.auditCreate.mock.calls[0][0].data).toMatchObject({
      action: "SHIPMENT_CONFIRM",
      payload: expect.objectContaining({
        kind: "SAMPLE",
        unitStatusTouched: false,
        sampleTouched: false,
      }),
    });
    // Single-writer invariant: confirm never writes Sample / unit status.
    expect(M.sampleCreate).not.toHaveBeenCalled();
    expect(M.sampleUpdate).not.toHaveBeenCalled();
    expect(M.sampleUpdateMany).not.toHaveBeenCalled();
    expect(M.slabUpdateMany).not.toHaveBeenCalled();
    expect(M.pieceUpdateMany).not.toHaveBeenCalled();
  });
});

describe("«Отгрузить часть» — неверный ввод не отгружает весь остаток (QA crit)", () => {
  const volumeLine = (shippedArea = 0) => ({
    id: "ship1",
    kind: "SALE",
    cancelledAt: null,
    completedAt: null,
    lines: [
      {
        id: "ln1",
        targetType: "BATCH_VOLUME",
        qtyOrderedSlabs: 3,
        qtyOrderedAreaM2: 15,
        qtyShippedSlabs: 0,
        qtyShippedAreaM2: shippedArea,
      },
    ],
  });

  beforeEach(() => {
    Object.values(M).forEach((f) => f.mockReset());
    M.userFindUnique.mockResolvedValue({ id: "wh1", role: "WAREHOUSE", isActive: true });
    M.shipmentLineUpdateMany.mockResolvedValue({ count: 1 });
    M.shipmentUpdate.mockResolvedValue({});
    M.auditCreate.mockResolvedValue({});
    M.shipmentFindUnique.mockResolvedValue(volumeLine());
  });

  it("parseShipQtyInput: пусто → null, запятая → точка, мусор/минус → NaN", () => {
    expect(parseShipQtyInput("")).toBeNull();
    expect(parseShipQtyInput("  ")).toBeNull();
    expect(parseShipQtyInput(null)).toBeNull();
    expect(parseShipQtyInput("2")).toBe(2);
    expect(parseShipQtyInput("1,5")).toBe(1.5);
    expect(parseShipQtyInput("1 000,25")).toBe(1000.25);
    expect(parseShipQtyInput("-1")).toBeNaN();
    expect(parseShipQtyInput("abc")).toBeNaN();
    expect(parseShipQtyInput("1e3")).toBeNaN();
  });

  it.each([
    ["плиты 1,5", { qtySlabs: 1.5 }],
    ["плиты NaN", { qtySlabs: Number.NaN }],
    ["плиты 0", { qtySlabs: 0 }],
    ["плиты -1", { qtySlabs: -1 }],
    ["м² -1", { qtyAreaM2: -1 }],
    ["м² NaN («abc»)", { qtyAreaM2: Number.NaN }],
    ["м² 0", { qtyAreaM2: 0 }],
    ["м² Infinity", { qtyAreaM2: Number.POSITIVE_INFINITY }],
  ])("%s → INVALID_QTY, ничего не пишется", async (_label, qty) => {
    await expect(
      confirmShipment({ shipmentId: "ship1", actorId: "wh1", ...qty }),
    ).rejects.toMatchObject({ code: "INVALID_QTY" });
    expect(M.shipmentLineUpdateMany).not.toHaveBeenCalled();
    expect(M.shipmentUpdate).not.toHaveBeenCalled();
    expect(M.auditCreate).not.toHaveBeenCalled();
  });

  it("оба поля пустые → весь остаток (прежнее поведение)", async () => {
    const res = await confirmShipment({ shipmentId: "ship1", actorId: "wh1", qtySlabs: null, qtyAreaM2: null });
    expect(res.status).toBe("DONE");
    expect(M.shipmentLineUpdateMany.mock.calls[0][0].data).toMatchObject({
      qtyShippedSlabs: 3,
      qtyShippedAreaM2: "15.000",
    });
  });

  it("м² 1,5 (разобрано как 1.5) → частичная отгрузка 1.5 м²", async () => {
    const res = await confirmShipment({
      shipmentId: "ship1",
      actorId: "wh1",
      qtyAreaM2: parseShipQtyInput("1,5"),
    });
    expect(res.status).toBe("PARTIAL");
    expect(M.shipmentLineUpdateMany.mock.calls[0][0].data).toMatchObject({
      qtyShippedSlabs: 0,
      qtyShippedAreaM2: "1.500",
    });
  });
});

describe("confirmShipment — параллельные частичные по м² (lost update)", () => {
  beforeEach(() => {
    Object.values(M).forEach((f) => f.mockReset());
    M.userFindUnique.mockResolvedValue({ id: "wh1", role: "WAREHOUSE", isActive: true });
    M.shipmentUpdate.mockResolvedValue({});
    M.auditCreate.mockResolvedValue({});
  });

  const ship = (shippedArea: number) => ({
    id: "ship1",
    kind: "SALE",
    cancelledAt: null,
    completedAt: null,
    lines: [
      {
        id: "ln1",
        targetType: "BATCH_VOLUME",
        qtyOrderedSlabs: null,
        qtyOrderedAreaM2: 12.5,
        qtyShippedSlabs: 0,
        qtyShippedAreaM2: shippedArea,
      },
    ],
  });

  it("optimistic lock включает qtyShippedAreaM2 и заказ по м²", async () => {
    M.shipmentFindUnique.mockResolvedValue(ship(2.5));
    M.shipmentLineUpdateMany.mockResolvedValue({ count: 1 });
    await confirmShipment({ shipmentId: "ship1", actorId: "wh1", qtyAreaM2: 2 });
    expect(M.shipmentLineUpdateMany.mock.calls[0][0].where).toMatchObject({
      id: "ln1",
      qtyShippedSlabs: 0,
      qtyShippedAreaM2: 2.5,
      qtyOrderedAreaM2: 12.5,
    });
  });

  it("конфликт → перечитать и повторить: прибавка к СВЕЖЕМУ значению", async () => {
    // Первая попытка видит 2.5, но строку уже изменили (4.5) — count 0.
    M.shipmentFindUnique
      .mockResolvedValueOnce(ship(2.5))
      .mockResolvedValueOnce(ship(4.5));
    M.shipmentLineUpdateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 });
    const res = await confirmShipment({ shipmentId: "ship1", actorId: "wh1", qtyAreaM2: 2 });
    expect(res.status).toBe("PARTIAL");
    expect(M.shipmentLineUpdateMany).toHaveBeenCalledTimes(2);
    expect(M.shipmentLineUpdateMany.mock.calls[1][0]).toMatchObject({
      where: { qtyShippedAreaM2: 4.5 },
      data: { qtyShippedAreaM2: "6.500" },
    });
    expect(M.auditCreate).toHaveBeenCalledTimes(1);
  });

  it("повтор пересчитывает остаток: больше заказа не отгрузить", async () => {
    M.shipmentFindUnique
      .mockResolvedValueOnce(ship(2.5))
      .mockResolvedValueOnce(ship(11.5));
    M.shipmentLineUpdateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      confirmShipment({ shipmentId: "ship1", actorId: "wh1", qtyAreaM2: 2 }),
    ).rejects.toMatchObject({ code: "INVALID_QTY" });
    expect(M.shipmentLineUpdateMany).toHaveBeenCalledTimes(1);
  });

  it("постоянный конфликт → CONFLICT после ограниченного числа попыток", async () => {
    M.shipmentFindUnique.mockResolvedValue(ship(2.5));
    M.shipmentLineUpdateMany.mockResolvedValue({ count: 0 });
    await expect(
      confirmShipment({ shipmentId: "ship1", actorId: "wh1", qtyAreaM2: 2 }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(M.shipmentLineUpdateMany.mock.calls.length).toBeGreaterThan(1);
    expect(M.shipmentLineUpdateMany.mock.calls.length).toBeLessThanOrEqual(5);
  });
});

describe("shipmentAwaitsWarehouse — badge derive", () => {
  it("null / DONE / CANCELLED → false; OPEN/PARTIAL → true", () => {
    expect(shipmentAwaitsWarehouse(null)).toBe(false);
    expect(
      shipmentAwaitsWarehouse({
        cancelledAt: null,
        completedAt: new Date(),
        lines: [],
      }),
    ).toBe(false);
    expect(
      shipmentAwaitsWarehouse({
        cancelledAt: new Date(),
        completedAt: null,
        lines: [],
      }),
    ).toBe(false);
    expect(
      shipmentAwaitsWarehouse({
        cancelledAt: null,
        completedAt: null,
        lines: [
          {
            targetType: "SLAB",
            qtyOrderedSlabs: 1,
            qtyOrderedAreaM2: null,
            qtyShippedSlabs: 0,
            qtyShippedAreaM2: 0,
          },
        ],
      }),
    ).toBe(true);
    expect(
      shipmentAwaitsWarehouse({
        cancelledAt: null,
        completedAt: null,
        lines: [
          {
            targetType: "BATCH_VOLUME",
            qtyOrderedSlabs: 10,
            qtyOrderedAreaM2: null,
            qtyShippedSlabs: 3,
            qtyShippedAreaM2: 0,
          },
        ],
      }),
    ).toBe(true);
  });
});
