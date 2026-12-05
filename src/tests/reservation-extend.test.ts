// Продление брони (extendReservation): права как у снятия, истёкшую/закрытую
// не продлить, предел 60 дней с оформления, условная запись + AuditLog,
// сброс remindedExpiresAt. Mock-tx (как reservations-mutators.test.ts).
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    userFindUnique: fn(),
    reservationFindUnique: fn(),
    reservationUpdateMany: fn(),
    auditCreate: fn(),
  };
});

const tx = {
  user: { findUnique: M.userFindUnique },
  reservation: {
    findUnique: M.reservationFindUnique,
    updateMany: M.reservationUpdateMany,
  },
  auditLog: { create: M.auditCreate },
};

vi.mock("@/lib/db", () => ({
  db: {
    $transaction: (cb: (t: unknown) => Promise<unknown>) => cb(tx),
  },
}));

import {
  extendDatePicker,
  extendReservation,
  expiresAtOnDay,
  maxReservationExpiryYmd,
} from "@/lib/reservations";

// 05.12.2026 10:00 по Ташкенту; бронь оформлена 04.12 в 14:00 на 3 дня.
const NOW = new Date("2026-12-05T10:00:00+05:00");
const CREATED = new Date("2026-12-04T14:00:00+05:00");
const EXPIRES = new Date("2026-12-07T14:00:00+05:00");

function reservation(over: Record<string, unknown> = {}) {
  return {
    id: "r1",
    targetType: "SLAB",
    slabId: "s1",
    pieceId: null,
    batchId: null,
    managerId: "mgr1",
    customerName: "Тимур",
    status: "ACTIVE",
    expiresAt: EXPIRES,
    createdAt: CREATED,
    ...over,
  };
}

const extend = (newDate: string, byUserId = "mgr1") =>
  extendReservation({ id: "r1", byUserId, newDate, now: NOW });

beforeEach(() => {
  Object.values(M).forEach((f) => f.mockReset());
  M.reservationFindUnique.mockResolvedValue(reservation());
  M.userFindUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
    where.id === "owner1"
      ? { id: "owner1", role: "OWNER", isActive: true }
      : { id: where.id, role: "MANAGER", isActive: true },
  );
  M.reservationUpdateMany.mockResolvedValue({ count: 1 });
  M.auditCreate.mockResolvedValue({});
});

function expectNoWrite() {
  expect(M.reservationUpdateMany).not.toHaveBeenCalled();
  expect(M.auditCreate).not.toHaveBeenCalled();
}

describe("extendReservation — права", () => {
  it("менеджер продлевает свою бронь: новый срок, то же время суток, сброс напоминания, AuditLog", async () => {
    const res = await extend("2026-12-10");
    const want = new Date("2026-12-10T14:00:00+05:00");
    expect(res.expiresAt).toEqual(want);
    expect(M.reservationUpdateMany).toHaveBeenCalledTimes(1);
    expect(M.reservationUpdateMany.mock.calls[0][0]).toEqual({
      where: { id: "r1", status: "ACTIVE", expiresAt: { equals: EXPIRES, gt: NOW } },
      data: { expiresAt: want, remindedExpiresAt: null },
    });
    const audit = M.auditCreate.mock.calls[0][0].data;
    expect(audit).toMatchObject({
      userId: "mgr1",
      action: "RESERVE_EXTEND",
      entityType: "Slab",
      entityId: "s1",
      payload: {
        reservationId: "r1",
        previousExpiresAt: EXPIRES.toISOString(),
        expiresAt: want.toISOString(),
      },
    });
  });

  it("менеджер — чужую бронь → FORBIDDEN, ничего не пишется", async () => {
    await expect(extend("2026-12-10", "mgr2")).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Продлить бронь может только её менеджер или владелец",
    });
    expectNoWrite();
  });

  it("владелец продлевает чужую бронь", async () => {
    await extend("2026-12-10", "owner1");
    expect(M.reservationUpdateMany).toHaveBeenCalledTimes(1);
    expect(M.auditCreate.mock.calls[0][0].data.userId).toBe("owner1");
  });

  it("выключенный сотрудник → FORBIDDEN", async () => {
    M.userFindUnique.mockResolvedValue({ id: "mgr1", role: "MANAGER", isActive: false });
    await expect(extend("2026-12-10")).rejects.toMatchObject({ code: "FORBIDDEN" });
    expectNoWrite();
  });

  it("брони нет → NOT_FOUND", async () => {
    M.reservationFindUnique.mockResolvedValue(null);
    await expect(extend("2026-12-10")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expectNoWrite();
  });
});

describe("extendReservation — истёкшую и закрытую не продлить", () => {
  it("срок уже прошёл (ещё ACTIVE, sweep не успел) → NOT_ACTIVE", async () => {
    M.reservationFindUnique.mockResolvedValue(
      reservation({ expiresAt: new Date("2026-12-05T09:00:00+05:00") }),
    );
    await expect(extend("2026-12-10")).rejects.toMatchObject({
      code: "NOT_ACTIVE",
      message: "Бронь уже истекла или снята — продлить нельзя",
    });
    expectNoWrite();
  });

  it.each(["EXPIRED", "CANCELLED", "COMPLETED"])("статус %s → NOT_ACTIVE", async (status) => {
    M.reservationFindUnique.mockResolvedValue(reservation({ status }));
    await expect(extend("2026-12-10")).rejects.toMatchObject({ code: "NOT_ACTIVE" });
    expectNoWrite();
  });

  it("гонка: условный UPDATE вернул 0 строк → NOT_ACTIVE, без AuditLog", async () => {
    M.reservationUpdateMany.mockResolvedValue({ count: 0 });
    await expect(extend("2026-12-10")).rejects.toMatchObject({ code: "NOT_ACTIVE" });
    expect(M.auditCreate).not.toHaveBeenCalled();
  });
});

describe("extendReservation — новый срок", () => {
  it("не позже текущего (тот же день / раньше) → VALIDATION", async () => {
    await expect(extend("2026-12-07")).rejects.toMatchObject({
      code: "VALIDATION",
      message: "Новый срок должен быть позже текущего (07.12.2026)",
    });
    await expect(extend("2026-12-06")).rejects.toMatchObject({ code: "VALIDATION" });
    expectNoWrite();
  });

  it("пустая или несуществующая дата → VALIDATION", async () => {
    for (const d of ["", "завтра", "2026-02-31", "2026-13-01"]) {
      await expect(extend(d)).rejects.toMatchObject({ code: "VALIDATION" });
    }
    expectNoWrite();
  });

  it("предел — 60 дней с оформления: 02.02.2027 можно, 03.02.2027 нельзя", async () => {
    expect(maxReservationExpiryYmd(CREATED)).toBe("2027-02-02");
    await expect(extend("2027-02-03")).rejects.toMatchObject({
      code: "VALIDATION",
      message: "Бронь держится не больше 60 дней с оформления — самое позднее 02.02.2027",
    });
    expectNoWrite();

    const res = await extend("2027-02-02");
    expect(res.expiresAt).toEqual(new Date("2027-02-02T14:00:00+05:00"));
  });

  it("сообщения на узбекском", async () => {
    await expect(
      extendReservation({ id: "r1", byUserId: "mgr2", newDate: "2026-12-10", now: NOW, locale: "uz" }),
    ).rejects.toMatchObject({
      message: "Bronni faqat uning menejeri yoki egasi uzaytira oladi",
    });
  });
});

describe("date-picker «Продлить до»", () => {
  it("по умолчанию — текущий срок + срок брони из настроек", () => {
    expect(extendDatePicker({ expiresAt: EXPIRES, createdAt: CREATED }, 3)).toEqual({
      min: "2026-12-08",
      max: "2027-02-02",
      defaultValue: "2026-12-10",
    });
  });

  it("у предела — по умолчанию сам предел", () => {
    const expiresAt = new Date("2027-02-01T14:00:00+05:00");
    expect(extendDatePicker({ expiresAt, createdAt: CREATED }, 3)).toEqual({
      min: "2027-02-02",
      max: "2027-02-02",
      defaultValue: "2027-02-02",
    });
  });

  it("срок уже на пределе — продлевать некуда", () => {
    const expiresAt = new Date("2027-02-02T14:00:00+05:00");
    expect(extendDatePicker({ expiresAt, createdAt: CREATED }, 3)).toBeNull();
  });

  it("история: подпись действия RU/UZ и новый срок в строке", async () => {
    const { actionLabelRu, describeHistoryEntry } = await import("@/lib/history-labels");
    expect(actionLabelRu("RESERVE_EXTEND")).toBe("Продление брони");
    expect(actionLabelRu("RESERVE_EXTEND", "uz")).toBe("Bronni uzaytirish");
    const row = {
      action: "RESERVE_EXTEND",
      entityType: "Slab",
      entityId: "s1",
      payload: {
        reservationId: "r1",
        customerName: "Тимур",
        expiresAt: new Date("2026-12-10T14:00:00+05:00").toISOString(),
      },
    };
    const lk = { slabs: new Map([["s1", { stoneName: "Оникс Париж", label: "Плита №2" }]]) };
    expect(describeHistoryEntry(row, lk).summary).toContain("до 10.12.2026");
    expect(describeHistoryEntry(row, lk, "uz").summary).toContain("10.12.2026 gacha");
  });

  it("время суток по Ташкенту сохраняется и около полуночи", () => {
    const late = new Date("2026-12-07T23:30:00+05:00"); // = 18:30 UTC
    expect(expiresAtOnDay(late, "2026-12-09")).toEqual(new Date("2026-12-09T23:30:00+05:00"));
    const early = new Date("2026-12-07T00:15:00+05:00"); // = 19:15 UTC накануне
    expect(expiresAtOnDay(early, "2026-12-09")).toEqual(new Date("2026-12-09T00:15:00+05:00"));
  });
});
