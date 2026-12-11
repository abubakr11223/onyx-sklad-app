// T-17 — поштучный учёт: план (чисто), перевод партии под batch-lock,
// инвариант §3 «партия = свободно + выделено + продано», смешанный склад.
import { describe, expect, it } from "vitest";
import {
  distributeArea,
  MAX_TRACKED_SLABS,
  nextSlabLabels,
  planSlabTracking,
  SlabTrackingError,
  trackBatchSlabsInTx,
  type TrackPlanInput,
} from "@/lib/slab-tracking";
import { computeFreeRemainder } from "@/lib/inventory";
import { createIntakeWithReceipt, type IntakeReceiptTx } from "@/lib/intake-receipt";
import type { ValidIntake } from "@/lib/validators/intake";
import { emptyState, fakeTx, type FakeBatch, type FakeState } from "./t17-fake-tx";

function batch(over: Partial<FakeBatch> = {}): FakeBatch {
  return {
    id: "b1",
    stoneTypeId: "st1",
    slabsTotal: 10,
    areaTotalM2: 44.8,
    slabsAdjusted: 0,
    areaAdjustedM2: 0,
    slabsSoldDirect: 0,
    areaSoldDirectM2: 0,
    lengthMm: 280,
    widthMm: 160,
    thicknessMm: 2,
    trackSlabs: false,
    ...over,
  };
}

/** §3 по состоянию fake-БД для партии. */
function freeOf(state: FakeState, batchId: string) {
  const b = state.batches.find((x) => x.id === batchId)!;
  return computeFreeRemainder(
    b,
    state.slabs.filter((s) => s.batchId === batchId).map((s) => ({ areaM2: s.areaM2 })),
    state.pieces
      .filter((p) => p.batchId === batchId && p.originSlabId === null)
      .map((p) => ({ areaM2: p.areaM2 })),
  );
}

/** Инвариант: всего = свободно + выделено (плиты + прямой бой) + продано напрямую. */
function expectInvariant(state: FakeState, batchId: string) {
  const b = state.batches.find((x) => x.id === batchId)!;
  const free = freeOf(state, batchId);
  const separated =
    state.slabs.filter((s) => s.batchId === batchId).length +
    state.pieces.filter((p) => p.batchId === batchId && p.originSlabId === null).length;
  expect(free.slabsFree).not.toBeNull();
  expect((free.slabsFree ?? 0) + separated + b.slabsSoldDirect).toBe(
    (b.slabsTotal ?? 0) + b.slabsAdjusted,
  );
  expect(free.slabsFree!).toBeGreaterThanOrEqual(0);
  if (free.areaFreeM2 !== null) expect(free.areaFreeM2).toBeGreaterThanOrEqual(-0.001);
}

describe("T-17 distributeArea / nextSlabLabels", () => {
  it("номинальные площади дают итог — плиты «как есть», не оценка", () => {
    expect(distributeArea(8.96, [4.48, 4.48])).toEqual({ areas: [4.48, 4.48], exact: true });
  });
  it("иначе — пропорционально, сумма не больше итога", () => {
    const r = distributeArea(10, [4.48, 4.48, 2.24]);
    expect(r.exact).toBe(false);
    const sum = r.areas.reduce((a, b) => a + b, 0);
    expect(sum).toBeLessThanOrEqual(10 + 1e-9);
    expect(sum).toBeGreaterThan(10 - 0.003);
    expect(r.areas[0]).toBeCloseTo(r.areas[1], 3);
  });
  it("без размеров — поровну", () => {
    expect(distributeArea(9, [null, null, null]).areas).toEqual([3, 3, 3]);
  });
  it("ярлыки продолжают нумерацию и обходят занятые", () => {
    expect(nextSlabLabels(["Плита №1", "Плита №3"], 2)).toEqual(["Плита №4", "Плита №5"]);
    expect(nextSlabLabels(["Плита №3"], 3)).toEqual(["Плита №2", "Плита №4", "Плита №5"]);
  });
});

function planInput(over: Partial<TrackPlanInput> = {}): TrackPlanInput {
  const b = batch();
  return {
    batch: b,
    patterns: [],
    slabs: [],
    directPieces: [],
    locations: [
      { id: "L1", block: "A1", landmark: "2", slabsHere: 6, areaHereM2: null, batchPatternId: null },
      { id: "L2", block: "B", landmark: "", slabsHere: 4, areaHereM2: null, batchPatternId: null },
    ],
    ...over,
  };
}

describe("T-17 planSlabTracking", () => {
  it("однородная партия: N плит с размером партии, места по раскладке, свободно 0", () => {
    const plan = planSlabTracking(planInput());
    expect(plan.slabs).toHaveLength(10);
    expect(plan.slabs[0]).toMatchObject({
      label: "Плита №1",
      lengthMm: 280,
      widthMm: 160,
      thicknessMm: 2,
      areaM2: 4.48,
      isAreaEstimated: false,
      block: "A1",
      landmark: "2",
    });
    expect(plan.slabs.filter((s) => s.block === "A1")).toHaveLength(6);
    expect(plan.slabs.filter((s) => s.block === "B")).toHaveLength(4);
    expect(plan.takes).toEqual([
      { locationId: "L1", slabs: 6, areaM2: expect.closeTo(26.88, 3) },
      { locationId: "L2", slabs: 4, areaM2: expect.closeTo(17.92, 3) },
    ]);
  });

  it("перевод: продано 3 напрямую и 1 уже выделена → заводит 6, ярлыки с №2", () => {
    const plan = planSlabTracking(
      planInput({
        batch: batch({ slabsSoldDirect: 3, areaSoldDirectM2: 13.44 }),
        slabs: [{ label: "Плита №1", areaM2: 4.48, batchPatternId: null }],
      }),
    );
    expect(plan.slabs).toHaveLength(6);
    expect(plan.slabs[0].label).toBe("Плита №2");
    const area = plan.slabs.reduce((s, x) => s + (x.areaM2 ?? 0), 0);
    expect(area).toBeCloseTo(26.88, 3);
  });

  it("площадь введена руками (≠ плиты × размер): площадь плит = свободные м², оценка", () => {
    const plan = planSlabTracking(planInput({ batch: batch({ areaTotalM2: 42 }) }));
    const area = plan.slabs.reduce((s, x) => s + (x.areaM2 ?? 0), 0);
    expect(area).toBeLessThanOrEqual(42 + 1e-9);
    expect(area).toBeGreaterThan(42 - 0.01);
    expect(plan.slabs.every((s) => s.isAreaEstimated)).toBe(true);
  });

  it("узоры: плиты узора с его размером, W11-A размеры — хвост списка", () => {
    const plan = planSlabTracking(
      planInput({
        batch: batch({
          slabsTotal: 5,
          areaTotalM2: 22.19,
          slabsSoldDirect: 1,
          areaSoldDirectM2: 4.4,
          lengthMm: null,
          widthMm: null,
          thicknessMm: null,
        }),
        patterns: [
          {
            id: "p1",
            slabsCount: 3,
            areaM2: 13.2,
            areaManual: false,
            slabsSold: 1,
            areaSoldM2: 4.4,
            lengthMm: 280,
            widthMm: 160,
            thicknessMm: 3,
            slabSizes: [
              { lengthMm: 280, widthMm: 160 },
              { lengthMm: 275, widthMm: 160 },
              { lengthMm: 270, widthMm: 160 },
            ],
          },
          {
            id: "p2",
            slabsCount: 2,
            areaM2: 8.99,
            areaManual: false,
            slabsSold: 0,
            areaSoldM2: 0,
            lengthMm: 290,
            widthMm: 155,
            thicknessMm: 2,
            slabSizes: null,
          },
        ],
      }),
    );
    // Партия: 5 − 1 продано из узора = 4 = узоры 2 + 2, «не разнесено» нет.
    expect(plan.slabs).toHaveLength(4);
    expect(plan.slabs.every((s) => s.batchPatternId !== null)).toBe(true);
    const area = plan.slabs.reduce((s, x) => s + (x.areaM2 ?? 0), 0);
    expect(area).toBeCloseTo(17.79, 2);
    const p1 = plan.slabs.filter((s) => s.batchPatternId === "p1");
    expect(p1.map((s) => [s.lengthMm, s.widthMm, s.thicknessMm])).toEqual([
      [275, 160, 3],
      [270, 160, 3],
    ]);
    const p2 = plan.slabs.filter((s) => s.batchPatternId === "p2");
    expect(p2).toHaveLength(2);
    expect(p2[0]).toMatchObject({ lengthMm: 290, widthMm: 155, thicknessMm: 2 });
  });

  it("партия только в м² (нет числа плит) — отказ", () => {
    expect(() => planSlabTracking(planInput({ batch: batch({ slabsTotal: null }) }))).toThrow(
      SlabTrackingError,
    );
  });

  it("больше предела — отказ", () => {
    expect(() =>
      planSlabTracking(
        planInput({ batch: batch({ slabsTotal: MAX_TRACKED_SLABS + 1, areaTotalM2: null }) }),
      ),
    ).toThrow(/не больше/);
  });

  it("свободных нет — пустой план (повторный перевод безопасен)", () => {
    const plan = planSlabTracking(
      planInput({ batch: batch({ slabsSoldDirect: 10, areaSoldDirectM2: 44.8 }) }),
    );
    expect(plan.slabs).toEqual([]);
  });
});

function seed(over: Partial<FakeBatch> = {}): FakeState {
  const s = emptyState();
  s.batches.push(batch(over));
  s.locations.push(
    { id: "L1", batchId: "b1", block: "A1", landmark: "2", slabsHere: 6, areaHereM2: 26.88, batchPatternId: null },
    { id: "L2", batchId: "b1", block: "B", landmark: "", slabsHere: 4, areaHereM2: 17.92, batchPatternId: null },
  );
  return s;
}

describe("T-17 trackBatchSlabsInTx", () => {
  it("lock первым, плиты созданы, места списаны, флаг, AuditLog SLABS_TRACK", async () => {
    const state = seed();
    const tx = fakeTx(state);
    const r = await trackBatchSlabsInTx(tx, { batchId: "b1", actorId: "u1", source: "CONVERT" });
    expect(state.locks).toEqual(["b1"]);
    // batch-lock — до первого чтения партии.
    const lockOrder = (tx.$queryRaw as unknown as { mock: { invocationCallOrder: number[] } }).mock
      .invocationCallOrder[0];
    const readOrder = (tx.batch.findUnique as unknown as { mock: { invocationCallOrder: number[] } })
      .mock.invocationCallOrder[0];
    expect(lockOrder).toBeLessThan(readOrder);
    expect(r.created).toBe(10);
    expect(state.slabs).toHaveLength(10);
    expect(state.batches[0].trackSlabs).toBe(true);
    expect(state.locations.map((l) => l.slabsHere)).toEqual([0, 0]);
    expect(state.audit).toHaveLength(1);
    expect(state.audit[0]).toMatchObject({
      action: "SLABS_TRACK",
      entityType: "Batch",
      entityId: "b1",
      payload: { source: "CONVERT", created: 10, freeAfter: { slabs: 0 } },
    });
    const free = freeOf(state, "b1");
    expect(free.slabsFree).toBe(0);
    expect(Math.abs(free.areaFreeM2!)).toBeLessThan(0.001);
    expectInvariant(state, "b1");
  });

  it("смешанная история: продажа, выделенная плита, прямой бой — инвариант держится", async () => {
    const state = seed({ slabsSoldDirect: 2, areaSoldDirectM2: 8.96 });
    state.slabs.push({
      id: "old",
      batchId: "b1",
      label: "Плита №1",
      status: "SOLD",
      areaM2: 4.48,
      isAreaEstimated: false,
      lengthMm: 280,
      widthMm: 160,
      thicknessMm: 2,
      block: "A1",
      landmark: "2",
      batchPatternId: null,
      code: "ONX-OLD",
    });
    state.pieces.push({
      id: "pc",
      batchId: "b1",
      originSlabId: null,
      status: "AVAILABLE",
      areaM2: 2,
      batchPatternId: null,
      code: "ONX-PC",
      kind: "BROKEN",
    });
    const r = await trackBatchSlabsInTx(fakeTx(state), {
      batchId: "b1",
      actorId: "u1",
      source: "CONVERT",
    });
    // 10 − 2 продано − 1 плита − 1 бой = 6.
    expect(r.created).toBe(6);
    expect(state.slabs.find((s) => s.id === "old")?.status).toBe("SOLD");
    expectInvariant(state, "b1");
    expect(freeOf(state, "b1").slabsFree).toBe(0);
  });

  it("повторный перевод — ничего не создаёт, остаток не уходит в минус", async () => {
    const state = seed();
    await trackBatchSlabsInTx(fakeTx(state), { batchId: "b1", actorId: "u1", source: "CONVERT" });
    const r = await trackBatchSlabsInTx(fakeTx(state), { batchId: "b1", actorId: "u1", source: "CONVERT" });
    expect(r.created).toBe(0);
    expect(state.slabs).toHaveLength(10);
    expectInvariant(state, "b1");
  });

  it("объёмная бронь на партии — отказ, ничего не записано", async () => {
    const state = seed();
    state.reservations.push({ batchId: "b1", targetType: "BATCH_VOLUME", status: "ACTIVE" });
    await expect(
      trackBatchSlabsInTx(fakeTx(state), { batchId: "b1", actorId: "u1", source: "CONVERT" }),
    ).rejects.toMatchObject({ code: "VOLUME_HOLDS" });
    expect(state.slabs).toHaveLength(0);
    expect(state.audit).toHaveLength(0);
    expect(state.batches[0].trackSlabs).toBe(false);
  });

  it("без сотрудника — отказ (Slab.separatedById обязателен)", async () => {
    await expect(
      trackBatchSlabsInTx(fakeTx(seed()), { batchId: "b1", actorId: null, source: "INTAKE" }),
    ).rejects.toMatchObject({ code: "NO_ACTOR" });
  });

  it("нет партии — BATCH_NOT_FOUND", async () => {
    await expect(
      trackBatchSlabsInTx(fakeTx(emptyState()), { batchId: "x", actorId: "u1", source: "CONVERT" }),
    ).rejects.toMatchObject({ code: "BATCH_NOT_FOUND" });
  });

  it("смешанный склад: поштучная партия и объёмная рядом — у каждой свой остаток", async () => {
    const state = seed();
    state.batches.push(batch({ id: "b2", slabsTotal: 20, areaTotalM2: 89.6 }));
    await trackBatchSlabsInTx(fakeTx(state), { batchId: "b1", actorId: "u1", source: "CONVERT" });
    // b2 не тронута: свободно 20 плит объёмом, ни одной Slab.
    expect(state.slabs.filter((s) => s.batchId === "b2")).toHaveLength(0);
    expect(freeOf(state, "b2")).toEqual({ slabsFree: 20, areaFreeM2: 89.6 });
    expect(state.batches.find((b) => b.id === "b2")?.trackSlabs).toBe(false);
    expectInvariant(state, "b1");
    expectInvariant(state, "b2");
  });

  it("10 000 плит — createMany порциями (≤ 1000), без N запросов на плиту", async () => {
    const state = emptyState();
    state.batches.push(batch({ slabsTotal: 10_000, areaTotalM2: 44_800 }));
    const tx = fakeTx(state);
    const t0 = Date.now();
    const r = await trackBatchSlabsInTx(tx, { batchId: "b1", actorId: "u1", source: "INTAKE" });
    expect(r.created).toBe(10_000);
    const calls = (tx.slab.createMany as unknown as { mock: { calls: unknown[][] } }).mock.calls;
    expect(calls).toHaveLength(10);
    expect(Date.now() - t0).toBeLessThan(5000);
    expectInvariant(state, "b1");
  });
});

describe("T-17 приёмка «Учёт поштучно»", () => {
  const data: ValidIntake = {
    stoneType: { kind: "existing", id: "st1" },
    slabsTotal: 4,
    areaTotalM2: 17.92,
    areaManual: false,
    lengthMm: 280,
    widthMm: 160,
    thicknessMm: 2,
    supplierNote: null,
    arrivedAt: new Date("2026-12-11T00:00:00Z"),
    locations: [
      { block: "A1", landmark: "1", slabsHere: 3, areaHereM2: null, patternIdx: null },
      { block: "B", landmark: "", slabsHere: 1, areaHereM2: null, patternIdx: null },
    ],
    patterns: [],
  };
  const base = {
    mutationId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    actorId: "u1",
    canSeePrices: false,
    slugify: (n: string) => n,
    randomSuffix: () => "x",
  };

  it("плиты заводятся в той же транзакции: N Slab, места, флаг, SLABS_TRACK + INTAKE", async () => {
    const state = emptyState();
    const tx = fakeTx(state) as unknown as IntakeReceiptTx;
    const r = await createIntakeWithReceipt(tx, { ...base, data, trackSlabs: true });
    expect(r.trackedSlabs).toBe(4);
    expect(state.slabs).toHaveLength(4);
    expect(state.slabs.map((s) => s.block)).toEqual(["A1", "A1", "A1", "B"]);
    expect(state.batches[0].trackSlabs).toBe(true);
    expect(state.audit.map((a) => a.action)).toEqual(["SLABS_TRACK", "INTAKE"]);
    expect(state.audit[1].payload).toMatchObject({ trackSlabs: true, trackedSlabs: 4 });
    expectInvariant(state, r.batchId);
    expect(freeOf(state, r.batchId).slabsFree).toBe(0);
  });

  it("без флага — как раньше: ни одной плиты, партия объёмом", async () => {
    const state = emptyState();
    const r = await createIntakeWithReceipt(fakeTx(state) as unknown as IntakeReceiptTx, {
      ...base,
      data,
    });
    expect(r.trackedSlabs).toBeNull();
    expect(state.slabs).toHaveLength(0);
    expect(state.batches[0].trackSlabs).toBe(false);
  });

  it("узоры с размером каждой плиты (W11-A) — у плит свои размеры", async () => {
    const state = emptyState();
    const r = await createIntakeWithReceipt(fakeTx(state) as unknown as IntakeReceiptTx, {
      ...base,
      trackSlabs: true,
      data: {
        ...data,
        slabsTotal: 2,
        areaTotalM2: 8.88,
        lengthMm: null,
        widthMm: null,
        thicknessMm: null,
        locations: [{ block: "A1", landmark: "", slabsHere: null, areaHereM2: null, patternIdx: null }],
        patterns: [
          {
            description: "светлый",
            thicknessMm: 3,
            lengthMm: 280,
            widthMm: 160,
            slabs: 2,
            areaM2: 8.88,
            areaManual: false,
            slabSizes: [
              { lengthMm: 280, widthMm: 160 },
              { lengthMm: 275, widthMm: 160 },
            ],
          },
        ],
      },
    });
    expect(r.trackedSlabs).toBe(2);
    expect(state.slabs.map((s) => [s.lengthMm, s.widthMm, s.thicknessMm, s.areaM2])).toEqual([
      [280, 160, 3, 4.48],
      [275, 160, 3, 4.4],
    ]);
    expectInvariant(state, r.batchId);
  });
});
