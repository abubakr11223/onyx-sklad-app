// W11-A — integration: приёмка узора из 2 плит разного размера через НАСТОЯЩИЙ
// server action и НАСТОЯЩУЮ БД, затем правка размеров плит (склад и
// владелец) через applyBatchEdit.
//
// Darvoza: DATABASE_URL bo'lmasa (CI, oddiy `npm test`) — o'tkazib yuboriladi.
// Yurgizish (lokal, o'z bazangiz bilan):
//   DATABASE_URL="postgresql://…/onyx_w11?schema=public" \
//     npx vitest run src/tests/w11a-pattern-slab-sizes.integration.test.ts
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const DB_URL = process.env.DATABASE_URL;

const S = vi.hoisted(() => ({ actorId: null as string | null }));

vi.mock("@/lib/session", () => ({
  getCapabilities: async () => ({
    canManageWarehouse: true,
    canSeePrices: false,
    canEditBatchQuantity: false,
  }),
  currentActorId: async () => S.actorId,
}));
vi.mock("@/lib/i18n/server", () => ({ getLocale: async () => "ru" }));
vi.mock("@/lib/warehouse-grid", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/warehouse-grid")>();
  return {
    ...actual,
    validateLocationsAgainstGrid: async () => ({}),
    findUnknownLocations: async () => [],
  };
});
vi.mock("@/lib/telegram", () => ({ sendMessage: vi.fn() }));
vi.mock("@/lib/min-stock-hook", () => ({ checkMinStockSafe: vi.fn() }));
vi.mock("@/lib/traits-hook", () => ({ scheduleTraitsRefresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  RedirectType: { push: "push", replace: "replace" },
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));

describe.skipIf(!DB_URL)("W11-A — узор с разными размерами плит (БД)", () => {
  let db: typeof import("@/lib/db").db;
  let batchId: string | null = null;
  const mutationId = randomUUID();

  beforeAll(async () => {
    db = (await import("@/lib/db")).db;
  });

  afterAll(async () => {
    if (!db || !batchId) return;
    await db.auditLog.deleteMany({ where: { entityType: "Batch", entityId: batchId } });
    await db.mutationReceipt.deleteMany({ where: { mutationId } });
    await db.batchLocation.deleteMany({ where: { batchId } });
    await db.batchPattern.deleteMany({ where: { batchId } });
    await db.batch.deleteMany({ where: { id: batchId } });
  });

  it("приёмка: 280×160 + 278×158 → один узор, 2 плиты, 8,87 м², размеры в БД", async () => {
    const { submitIntake } = await import("@/app/priemka/actions");
    const st = await db.stoneType.findFirst({
      where: { name: "Оникс Медовый" }, // «Onyx Honey»
      select: { id: true },
    });
    expect(st).not.toBeNull();

    const fd = new FormData();
    const set = (k: string, v: string) => fd.append(k, v);
    set("stoneTypeId", st!.id);
    set("mutationId", mutationId);
    set("arrivedAt", "2026-12-06");
    set("supplierNote", "W11-A integration");
    set("slabsTotal", "2");
    set("areaTotalM2", "8,87");
    set("lengthMm", "");
    set("widthMm", "");
    set("thicknessMm", "");
    set("patternsEnabled", "1");
    set("patDescription", "книжка W11");
    set("patThickness", "2");
    set("patLength", "280");
    set("patWidth", "160");
    set("patSlabs", "2");
    set("patArea", "");
    set("patAreaManual", "0");
    set(
      "patSizes",
      JSON.stringify([
        { lengthMm: "280", widthMm: "160" },
        { lengthMm: "278", widthMm: "158" },
      ]),
    );
    set("locBlock", "A");
    set("locLandmark", "");
    set("locSlabsHere", "");
    set("locAreaHereM2", "");
    set("locPattern", "");

    let url = "";
    try {
      await submitIntake({ errors: {} }, fd);
    } catch (e) {
      url = (e as { url?: string }).url ?? "";
      if (!url) throw e;
    }
    const params = new URLSearchParams(url.split("?")[1] ?? "");
    expect(params.get("ok")).toBe("1");
    batchId = params.get("batch");
    expect(batchId).toBeTruthy();

    const batch = await db.batch.findUniqueOrThrow({
      where: { id: batchId! },
      include: { patterns: true, locations: true },
    });
    expect(batch.slabsTotal).toBe(2);
    expect(Number(batch.areaTotalM2)).toBe(8.87); // 4,48 + 4,3924 = 8,8724 → 8,87
    expect(batch.patterns).toHaveLength(1);
    const p = batch.patterns[0];
    expect(p.slabsCount).toBe(2);
    expect(Number(p.areaM2)).toBe(8.87);
    expect(p.areaManual).toBe(false);
    expect([p.lengthMm, p.widthMm]).toEqual([280, 160]); // первая плита
    expect(p.slabSizes).toEqual([
      { lengthMm: 280, widthMm: 160 },
      { lengthMm: 278, widthMm: 158 },
    ]);
    expect(batch.locations).toHaveLength(1);
    expect(batch.locations[0].batchPatternId).toBeNull();
  });

  it("правка склада: размер плиты 2 → 276×158, м² пересчитаны; плит больше — нельзя", async () => {
    expect(batchId).toBeTruthy();
    const { applyBatchEdit, BatchEditError } = await import("@/lib/batch-edit");
    const user = await db.user.findFirst({
      where: { email: "warehouse@onyx.local" },
      select: { id: true },
    });
    const b = await db.batch.findUniqueOrThrow({
      where: { id: batchId! },
      include: { patterns: true, locations: true },
    });
    const p = b.patterns[0];
    const baseInput = {
      batchId: b.id,
      expected: {
        slabsTotal: b.slabsTotal,
        areaTotalM2: Number(b.areaTotalM2),
        slabsSoldDirect: 0,
        areaSoldDirectM2: 0,
        lengthMm: null,
        widthMm: null,
        thicknessMm: null,
        supplierNote: b.supplierNote,
        arrivedAtIso: "2026-12-06",
      },
      slabsTotal: b.slabsTotal,
      areaTotalM2: Number(b.areaTotalM2),
      lengthMm: null,
      widthMm: null,
      thicknessMm: null,
      supplierNote: b.supplierNote,
      arrivedAt: b.arrivedAt,
      actorId: user!.id,
    };
    const loc = {
      id: b.locations[0].id,
      block: "A",
      landmark: "",
      slabsHere: null,
      areaHereM2: null,
      batchPatternId: null,
    };

    // Склад (не владелец): плит больше — строк размеров не столько, сколько
    // плит у узора → понятный отказ, ничего не записано.
    await expect(
      applyBatchEdit({
        ...baseInput,
        canEditQuantity: false,
        locations: [loc],
        patterns: [
          {
            id: p.id,
            description: p.description,
            thicknessMm: 2,
            lengthMm: 280,
            widthMm: 160,
            slabsCount: 2,
            areaM2: 8.87,
            slabSizes: [
              { lengthMm: 280, widthMm: 160 },
              { lengthMm: 278, widthMm: 158 },
              { lengthMm: 278, widthMm: 158 },
            ],
          },
        ],
      }),
    ).rejects.toBeInstanceOf(BatchEditError);

    // Склад правит размер плиты 2: авто-м² узора и партии следуют.
    const res = await applyBatchEdit({
      ...baseInput,
      canEditQuantity: false,
      locations: [loc],
      patterns: [
        {
          id: p.id,
          description: p.description,
          thicknessMm: 2,
          lengthMm: 280,
          widthMm: 160,
          slabsCount: 2,
          areaM2: 8.84,
          slabSizes: [
            { lengthMm: 280, widthMm: 160 },
            { lengthMm: 276, widthMm: 158 },
          ],
        },
      ],
    });
    expect(res.changes.map((c) => c.field)).toContain(`pattern.${p.id}.slabSizes`);
    const after = await db.batch.findUniqueOrThrow({
      where: { id: b.id },
      include: { patterns: true },
    });
    // 4,48 + 2,76 × 1,58 = 4,48 + 4,3608 = 8,8408 → 8,84
    expect(Number(after.patterns[0].areaM2)).toBe(8.84);
    expect(Number(after.areaTotalM2)).toBe(8.84);
    expect(after.slabsTotal).toBe(2);
    expect(after.patterns[0].slabSizes).toEqual([
      { lengthMm: 280, widthMm: 160 },
      { lengthMm: 276, widthMm: 158 },
    ]);
  });

  it("правка владельца: 3 плиты со своими размерами; «один размер» → null", async () => {
    expect(batchId).toBeTruthy();
    const { applyBatchEdit } = await import("@/lib/batch-edit");
    const user = await db.user.findFirst({
      where: { email: "owner@onyx.local" },
      select: { id: true },
    });
    const load = () =>
      db.batch.findUniqueOrThrow({
        where: { id: batchId! },
        include: { patterns: true, locations: true },
      });
    const input = (b: Awaited<ReturnType<typeof load>>) => ({
      batchId: b.id,
      expected: {
        slabsTotal: b.slabsTotal,
        areaTotalM2: Number(b.areaTotalM2),
        slabsSoldDirect: 0,
        areaSoldDirectM2: 0,
        lengthMm: null,
        widthMm: null,
        thicknessMm: null,
        supplierNote: b.supplierNote,
        arrivedAtIso: "2026-12-06",
      },
      slabsTotal: b.slabsTotal,
      areaTotalM2: Number(b.areaTotalM2),
      lengthMm: null,
      widthMm: null,
      thicknessMm: null,
      supplierNote: b.supplierNote,
      arrivedAt: b.arrivedAt,
      actorId: user!.id,
      canEditQuantity: true,
      locations: [
        {
          id: b.locations[0].id,
          block: "A",
          landmark: "",
          slabsHere: null,
          areaHereM2: null,
          batchPatternId: null,
        },
      ],
    });

    let b = await load();
    const three = [
      { lengthMm: 280, widthMm: 160 },
      { lengthMm: 276, widthMm: 158 },
      { lengthMm: 275, widthMm: 157 },
    ];
    await applyBatchEdit({
      ...input(b),
      patterns: [
        {
          id: b.patterns[0].id,
          description: b.patterns[0].description,
          thicknessMm: 2,
          lengthMm: 280,
          widthMm: 160,
          slabsCount: 3,
          // 4,48 + 4,3608 + 4,3175 = 13,1583 → 13,16
          areaM2: 13.16,
          areaManual: false,
          slabSizes: three,
        },
      ],
    });
    b = await load();
    expect(b.patterns[0].slabsCount).toBe(3);
    expect(Number(b.patterns[0].areaM2)).toBe(13.16);
    expect(b.slabsTotal).toBe(3);
    expect(b.patterns[0].slabSizes).toEqual(three);

    // «Один размер на все плиты» → slabSizes = NULL, размер узора — как ввели.
    await applyBatchEdit({
      ...input(b),
      patterns: [
        {
          id: b.patterns[0].id,
          description: b.patterns[0].description,
          thicknessMm: 2,
          lengthMm: 280,
          widthMm: 160,
          slabsCount: 3,
          areaM2: 13.44,
          areaManual: false,
          slabSizes: null,
        },
      ],
    });
    b = await load();
    expect(b.patterns[0].slabSizes).toBeNull();
    expect(Number(b.patterns[0].areaM2)).toBe(13.44);
  });
});
