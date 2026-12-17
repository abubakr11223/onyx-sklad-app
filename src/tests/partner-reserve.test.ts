// Кабинет партнёра: запрос брони и «Узнать срок».
//   • форма партнёра (объём / для кого), один открытый запрос на (партнёр, код),
//     двойной тап и гонка двух вкладок (UNIQUE dedupeKey);
//   • менеджер «Поставить бронь»: настоящая reserveUnit (mock-tx) — плита занята
//     → брони нет и запрос открыт; запрос уже обработан → бронь откатывается;
//   • отклонение с причиной; что видит партнёр в «Моих заявках».
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";

const M = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    appConfigFindUnique: fn(),
    slabUpdateMany: fn(),
    reservationCreate: fn(),
    auditCreate: fn(),
    leadUpdateMany: fn(),
  };
});

const tx = {
  appConfig: { findUnique: M.appConfigFindUnique },
  slab: { updateMany: M.slabUpdateMany },
  piece: { updateMany: vi.fn() },
  reservation: { create: M.reservationCreate },
  auditLog: { create: M.auditCreate },
  lead: { updateMany: M.leadUpdateMany },
};

vi.mock("@/lib/db", () => ({
  db: { $transaction: (cb: (t: unknown) => Promise<unknown>) => cb(tx) },
}));

import { reserveBatchVolume, reserveUnit } from "@/lib/reservations";
import {
  DECLINE_OCCUPIED,
  LeadReserveError,
  createLeadTimeRequest,
  createReserveRequest,
  declineReserveLead,
  defaultReserveCustomer,
  leadTimeDedupeKey,
  parseReserveRequest,
  parseReserveTarget,
  partnerLeadState,
  reserveDedupeKey,
  reserveFromLead,
} from "@/lib/partner-reserve";

beforeEach(() => {
  Object.values(M).forEach((f) => f.mockReset());
  M.appConfigFindUnique.mockResolvedValue(null);
  M.slabUpdateMany.mockResolvedValue({ count: 1 });
  M.reservationCreate.mockResolvedValue({ id: "res1" });
  M.auditCreate.mockResolvedValue({});
  M.leadUpdateMany.mockResolvedValue({ count: 1 });
});

describe("форма партнёра «Забронировать»", () => {
  it("конкретная плита — объём не нужен и не берётся", () => {
    expect(parseReserveRequest({ requestedSlabs: "5", clientText: "  Иван   Петров " }, { unit: true })).toEqual({
      ok: true,
      value: { requestedSlabs: null, requestedAreaM2: null, clientText: "Иван Петров", note: null },
    });
  });
  it("вид / партия — нужен объём: плиты или м²", () => {
    expect(parseReserveRequest({}, { unit: false })).toEqual({ ok: false, error: "volume" });
    expect(parseReserveRequest({ requestedSlabs: "3" }, { unit: false })).toMatchObject({
      ok: true,
      value: { requestedSlabs: 3, requestedAreaM2: null },
    });
    expect(parseReserveRequest({ requestedAreaM2: "12,5" }, { unit: false })).toMatchObject({
      ok: true,
      value: { requestedSlabs: null, requestedAreaM2: 12.5 },
    });
  });
  it("мусор в числах и длинные тексты — ошибка поля, а не усечение", () => {
    expect(parseReserveRequest({ requestedSlabs: "abc" }, { unit: false })).toEqual({ ok: false, error: "slabs" });
    expect(parseReserveRequest({ requestedAreaM2: "-1" }, { unit: false })).toEqual({ ok: false, error: "area" });
    expect(parseReserveRequest({ clientText: "я".repeat(121) }, { unit: true })).toEqual({ ok: false, error: "client" });
    expect(parseReserveRequest({ note: "я".repeat(501) }, { unit: true })).toEqual({ ok: false, error: "note" });
  });
});

describe("запрос брони: запись и защита от дублей", () => {
  const args = {
    partnerId: "p1",
    stoneTypeId: "st1",
    stoneCode: "ONX-SLAB1",
    stoneName: "Calacatta",
    value: { requestedSlabs: null, requestedAreaM2: null, clientText: "Иван", note: null },
  };
  const mkDb = (existing: Array<{ id: string } | null>, create: () => Promise<{ id: string }>) => {
    const leadCreate = vi.fn(create);
    const auditCreate = vi.fn(async () => ({}));
    const findUnique = vi.fn(async () => existing.shift() ?? null);
    const db = {
      lead: { findUnique },
      $transaction: async (cb: (t: unknown) => Promise<unknown>) =>
        cb({ lead: { create: leadCreate }, auditLog: { create: auditCreate } }),
    };
    return { db, leadCreate, auditCreate, findUnique };
  };

  it("новый запрос: Lead(RESERVE, NEW, PARTNER) + «История»; склад не трогается", async () => {
    const { db, leadCreate, auditCreate } = mkDb([null], async () => ({ id: "L1" }));
    expect(await createReserveRequest(db as never, args)).toEqual({ id: "L1", created: true });
    const data = (leadCreate.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data;
    expect(data).toMatchObject({
      createdById: "p1",
      source: "PARTNER",
      kind: "RESERVE",
      status: "NEW",
      stoneCode: "ONX-SLAB1",
      contact: "Иван",
      dedupeKey: reserveDedupeKey("p1", "ONX-SLAB1"),
    });
    const audit = (auditCreate.mock.calls[0] as unknown as [{ data: { action: string; payload: { kind: string } } }])[0].data;
    expect(audit.action).toBe("LEAD_CREATE");
    expect(audit.payload.kind).toBe("lead.reserve_request");
  });

  it("та же плита второй раз — прежний запрос, новой строки нет", async () => {
    const { db, leadCreate } = mkDb([{ id: "L-old" }], async () => ({ id: "L2" }));
    expect(await createReserveRequest(db as never, args)).toEqual({ id: "L-old", created: false });
    expect(leadCreate).not.toHaveBeenCalled();
  });

  it("двойной тап / две вкладки: вторая упирается в UNIQUE → тот же запрос", async () => {
    const dup = new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "n/a" });
    const { db } = mkDb([null, { id: "L-first" }], async () => {
      throw dup;
    });
    expect(await createReserveRequest(db as never, args)).toEqual({ id: "L-first", created: false });
  });

  it("прочая ошибка БД не глотается", async () => {
    const { db } = mkDb([null], async () => {
      throw new Error("db down");
    });
    await expect(createReserveRequest(db as never, args)).rejects.toThrow("db down");
  });

  it("«Узнать срок» — один открытый вопрос на вид", async () => {
    const a = { partnerId: "p1", stoneTypeId: "st1", stoneCode: "ONX-TYPE1", stoneName: "Calacatta" };
    const first = mkDb([null], async () => ({ id: "Q1" }));
    expect(await createLeadTimeRequest(first.db as never, a)).toEqual({ id: "Q1", created: true });
    const data = (first.leadCreate.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data;
    expect(data).toMatchObject({ kind: "LEAD_TIME", dedupeKey: leadTimeDedupeKey("p1", "st1") });
    const again = mkDb([{ id: "Q1" }], async () => ({ id: "Q2" }));
    expect(await createLeadTimeRequest(again.db as never, a)).toEqual({ id: "Q1", created: false });
  });
});

describe("менеджер: «Поставить бронь» по запросу", () => {
  const LEAD = {
    id: "L1",
    kind: "RESERVE",
    status: "NEW",
    reservationId: null,
    stoneTypeId: "st1",
    createdBy: { phone: "+998901112233", role: "PARTNER" },
  };
  const mkDb = (lead: unknown = LEAD, unitType: string | null = "st1") => ({
    lead: { findUnique: vi.fn(async () => lead) },
    slab: { findUnique: vi.fn(async () => (unitType ? { stoneTypeId: unitType } : null)) },
    piece: { findUnique: vi.fn(async () => null) },
    batch: { findUnique: vi.fn(async () => ({ stoneTypeId: "st1" })) },
    batchPattern: {
      findUnique: vi.fn(async () => ({ id: "pat1", batchId: "b1", batch: { stoneTypeId: "st1" } })),
    },
  });
  const ARGS = {
    leadId: "L1",
    managerId: "mgr1",
    target: "SLAB:slab1",
    qtySlabs: null,
    qtyAreaM2: null,
    days: 3,
    customerName: "Иван · Лола",
  };
  const FNS = { reserveUnit, reserveBatchVolume };

  it("плита свободна: бронь + запрос закрыт со ссылкой — в одной транзакции", async () => {
    const res = await reserveFromLead(mkDb() as never, ARGS, FNS);
    expect(res.reservationId).toBe("res1");
    expect(M.slabUpdateMany.mock.calls[0][0].where).toMatchObject({ id: "slab1", status: "AVAILABLE" });
    expect(M.reservationCreate.mock.calls[0][0].data).toMatchObject({
      slabId: "slab1",
      managerId: "mgr1",
      customerName: "Иван · Лола",
      customerContact: "+998901112233",
    });
    const upd = M.leadUpdateMany.mock.calls[0][0];
    expect(upd.where).toEqual({ id: "L1", kind: "RESERVE", status: { not: "CLOSED" }, reservationId: null });
    expect(upd.data).toMatchObject({ status: "CLOSED", reservationId: "res1", assignedManagerId: "mgr1", dedupeKey: null });
    const audits = M.auditCreate.mock.calls.map((c) => c[0].data);
    expect(audits.map((a) => a.action)).toEqual(["RESERVE", "STATUS_CHANGE"]);
    expect(audits[1].payload).toMatchObject({ kind: "lead.reserve", reservationId: "res1" });
  });

  it("плиту уже заняли: UNIT_UNAVAILABLE, брони нет, запрос остаётся открытым", async () => {
    M.slabUpdateMany.mockResolvedValue({ count: 0 });
    await expect(reserveFromLead(mkDb() as never, ARGS, FNS)).rejects.toMatchObject({
      name: "ReservationError",
      code: "UNIT_UNAVAILABLE",
    });
    expect(M.reservationCreate).not.toHaveBeenCalled();
    expect(M.leadUpdateMany).not.toHaveBeenCalled();
  });

  it("гонка двух менеджеров: запрос уже закрыт → транзакция брони падает (откат)", async () => {
    M.leadUpdateMany.mockResolvedValue({ count: 0 });
    await expect(reserveFromLead(mkDb() as never, ARGS, FNS)).rejects.toMatchObject({
      name: "LeadReserveError",
      code: "handled",
    });
    // Аудит закрытия запроса не пишется.
    expect(M.auditCreate.mock.calls.map((c) => c[0].data.action)).toEqual(["RESERVE"]);
  });

  it("правка 36: заявка на объём («Есть — забронировать») — та же бронь, заявка закрыта", async () => {
    const res = await reserveFromLead(mkDb({ ...LEAD, kind: "REQUEST" }) as never, ARGS, FNS);
    expect(res.reservationId).toBe("res1");
    const upd = M.leadUpdateMany.mock.calls[0][0];
    expect(upd.where).toEqual({ id: "L1", kind: "REQUEST", status: { not: "CLOSED" }, reservationId: null });
    expect(upd.data).toMatchObject({ status: "CLOSED", reservationId: "res1" });
  });

  it("закрытый / чужой / не тот вид запроса — отказ до склада", async () => {
    const cases: Array<[unknown, string]> = [
      [null, "notfound"],
      [{ ...LEAD, kind: "VIEW" }, "notfound"],
      [{ ...LEAD, kind: "LEAD_TIME" }, "notfound"],
      [{ ...LEAD, createdBy: { phone: null, role: "MANAGER" } }, "notfound"],
      [{ ...LEAD, status: "CLOSED" }, "handled"],
      [{ ...LEAD, reservationId: "r0" }, "handled"],
    ];
    for (const [lead, code] of cases) {
      await expect(reserveFromLead(mkDb(lead) as never, ARGS, FNS)).rejects.toMatchObject({ code });
    }
    expect(M.slabUpdateMany).not.toHaveBeenCalled();
  });

  it("цель не от этого камня (подделанный POST) — отказ до склада", async () => {
    await expect(reserveFromLead(mkDb(LEAD, "other") as never, ARGS, FNS)).rejects.toMatchObject({ code: "target" });
    await expect(reserveFromLead(mkDb(LEAD, null) as never, ARGS, FNS)).rejects.toMatchObject({ code: "target" });
    await expect(
      reserveFromLead(mkDb() as never, { ...ARGS, target: "SLAB:../x" }, FNS),
    ).rejects.toMatchObject({ code: "target" });
    expect(M.slabUpdateMany).not.toHaveBeenCalled();
  });

  it("объём по узору уходит в reserveBatchVolume с партией узора", async () => {
    const vol = vi.fn(async () => ({ reservationId: "res2", expiresAt: new Date() }));
    await reserveFromLead(
      mkDb() as never,
      { ...ARGS, target: "PATTERN:pat1", qtySlabs: 2 },
      { reserveUnit, reserveBatchVolume: vol as never },
    );
    expect((vol.mock.calls[0] as unknown as [Record<string, unknown>])[0]).toMatchObject({
      batchId: "b1",
      batchPatternId: "pat1",
      qtySlabs: 2,
      managerId: "mgr1",
    });
  });

  it("цель и клиент брони", () => {
    expect(parseReserveTarget("SLAB:abc")).toEqual({ kind: "SLAB", id: "abc" });
    expect(parseReserveTarget("STONE:abc")).toBeNull();
    expect(parseReserveTarget("")).toBeNull();
    expect(defaultReserveCustomer("Иван", "Лола")).toBe("Иван · Лола");
    expect(defaultReserveCustomer("  ", "Лола")).toBe("Лола");
  });
});

describe("менеджер: «Отклонить»", () => {
  const mkDb = (count: number, kind: string | null = "RESERVE") => {
    const updateMany = vi.fn(async () => ({ count }));
    const auditCreate = vi.fn(async () => ({}));
    const db = {
      $transaction: async (cb: (t: unknown) => Promise<unknown>) =>
        cb({
          lead: { updateMany, findUnique: vi.fn(async () => (kind ? { kind } : null)) },
          auditLog: { create: auditCreate },
        }),
    };
    return { db, updateMany, auditCreate };
  };

  it("причина обязательна и короткая", async () => {
    const { db, updateMany } = mkDb(1);
    await expect(declineReserveLead(db as never, { leadId: "L1", managerId: "m", reason: "  " })).rejects.toMatchObject({ code: "reason" });
    await expect(
      declineReserveLead(db as never, { leadId: "L1", managerId: "m", reason: "я".repeat(201) }),
    ).rejects.toBeInstanceOf(LeadReserveError);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("закрывает с причиной, снимает ключ дубля и пишет «Историю»", async () => {
    const { db, updateMany, auditCreate } = mkDb(1);
    await declineReserveLead(db as never, { leadId: "L1", managerId: "m", reason: " Плита  отложена " });
    const call = (updateMany.mock.calls[0] as unknown as [{ where: unknown; data: Record<string, unknown> }])[0];
    expect(call.data).toMatchObject({ status: "CLOSED", closeReason: "Плита отложена", dedupeKey: null });
    expect((auditCreate.mock.calls[0] as unknown as [{ data: { payload: { kind: string } } }])[0].data.payload.kind).toBe("lead.decline");
  });

  it("уже обработан / не найден", async () => {
    await expect(
      declineReserveLead(mkDb(0).db as never, { leadId: "L1", managerId: "m", reason: "x" }),
    ).rejects.toMatchObject({ code: "handled" });
    await expect(
      declineReserveLead(mkDb(0, null).db as never, { leadId: "L1", managerId: "m", reason: "x" }),
    ).rejects.toMatchObject({ code: "notfound" });
  });
});

describe("что видит партнёр в «Моих заявках»", () => {
  const until = new Date("2026-12-20T10:00:00Z");
  const base = { kind: "RESERVE" as const, status: "NEW" as const, closeReason: null, reservation: null };

  it("отправлена → бронь до … → продано / снята / истекла", () => {
    expect(partnerLeadState(base)).toEqual({ kind: "sent" });
    expect(partnerLeadState({ ...base, status: "CONTACTED" })).toEqual({ kind: "contacted" });
    const closed = { ...base, status: "CLOSED" as const };
    expect(partnerLeadState({ ...closed, reservation: { status: "ACTIVE", expiresAt: until } })).toEqual({ kind: "reserved", until });
    expect(partnerLeadState({ ...closed, reservation: { status: "COMPLETED", expiresAt: until } })).toEqual({ kind: "reserveEnded", how: "sold" });
    expect(partnerLeadState({ ...closed, reservation: { status: "CANCELLED", expiresAt: until } })).toEqual({ kind: "reserveEnded", how: "cancelled" });
    expect(partnerLeadState({ ...closed, reservation: { status: "EXPIRED", expiresAt: until } })).toEqual({ kind: "reserveEnded", how: "expired" });
  });

  it("отклонена с причиной; «уже занят» — и по отказу, и по живому статусу плиты", () => {
    const closed = { ...base, status: "CLOSED" as const };
    expect(partnerLeadState({ ...closed, closeReason: "Плита отложена" })).toEqual({ kind: "declined", reason: "Плита отложена" });
    expect(partnerLeadState({ ...closed, closeReason: DECLINE_OCCUPIED })).toEqual({ kind: "occupied" });
    expect(partnerLeadState({ ...base, unitFree: false })).toEqual({ kind: "occupied" });
    expect(partnerLeadState({ ...base, unitFree: true })).toEqual({ kind: "sent" });
    expect(partnerLeadState(closed)).toEqual({ kind: "closed" });
  });

  it("обычные заявки — три статуса, причина отказа к ним не относится", () => {
    expect(partnerLeadState({ ...base, kind: "REQUEST" })).toEqual({ kind: "sent" });
    expect(partnerLeadState({ ...base, kind: "LEAD_TIME", status: "CLOSED", closeReason: "x" })).toEqual({ kind: "closed" });
  });
});
