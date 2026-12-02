// ТЗ №19 A3 — толщина обязательна и в ПРАВКЕ партии (ТЗ №14): старые партии
// без толщины нельзя сохранить, пока её не указали. Однородная партия —
// толщина партии; партия с узорами — толщина каждого узора.
// Сервер-экшен submitBatchEdit с замоканными session / applyBatchEdit (без БД).
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({
  applyBatchEdit: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/session", () => ({
  getCapabilities: async () => ({
    canManageWarehouse: true,
    canEditBatchQuantity: true,
  }),
  currentActorId: async () => "u-owner",
}));
vi.mock("@/lib/batch-edit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/batch-edit")>();
  return { ...actual, applyBatchEdit: M.applyBatchEdit };
});
vi.mock("@/lib/warehouse-grid", () => ({
  findUnknownLocations: async () => [],
}));
vi.mock("@/lib/photo-blob", () => ({ putPhotoBlob: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));

import { submitBatchEdit } from "@/app/priemka/edit-actions";
import { THICKNESS_REQUIRED_MSG } from "@/lib/validators/intake";

function form(fields: Record<string, string | string[]>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    for (const one of Array.isArray(v) ? v : [v]) fd.append(k, one);
  }
  return fd;
}

const base = {
  batchId: "b1",
  expectedSlabsTotal: "10",
  expectedAreaTotalM2: "50",
  expectedSlabsSoldDirect: "0",
  expectedAreaSoldDirectM2: "0",
  expectedLengthMm: "280",
  expectedWidthMm: "160",
  expectedThicknessMm: "",
  expectedSupplierNote: "",
  expectedArrivedAt: "2026-09-09",
  slabsTotal: "10",
  areaTotalM2: "50",
  lengthMm: "280",
  widthMm: "160",
  arrivedAt: "2026-09-09",
  supplierNote: "",
  locBlock: "A1",
  locLandmark: "",
  locSlabs: "10",
  locArea: "",
  locId: "",
  locPattern: "",
};

const pattern = (thickness: string) => ({
  patId: "p1",
  patDesc: "светлый",
  patThickness: thickness,
  patLength: "280",
  patWidth: "160",
  patSlabs: "10",
  patArea: "50",
});

beforeEach(() => {
  M.applyBatchEdit.mockReset();
  M.applyBatchEdit.mockResolvedValue({ batchId: "b1", changes: [] });
});

describe("submitBatchEdit — ТЗ №19 A3 толщина обязательна", () => {
  it("однородная партия без толщины → ошибка thicknessMm, правка не применяется", async () => {
    const r = await submitBatchEdit(
      { errors: {} },
      form({ ...base, thicknessMm: "" }),
    );
    expect(r.errors.thicknessMm).toBe(THICKNESS_REQUIRED_MSG);
    expect(M.applyBatchEdit).not.toHaveBeenCalled();
  });

  it("однородная партия с толщиной → сохраняется", async () => {
    await expect(
      submitBatchEdit({ errors: {} }, form({ ...base, thicknessMm: "2" })),
    ).rejects.toMatchObject({ message: "NEXT_REDIRECT" });
    expect(M.applyBatchEdit).toHaveBeenCalledTimes(1);
    expect(M.applyBatchEdit.mock.calls[0][0].thicknessMm).toBe(2);
  });

  it("ТЗ №22 B4 — узор без толщины сохраняется (толщина null), пустое описание → «Узор 1»", async () => {
    await expect(
      submitBatchEdit(
        { errors: {} },
        form({ ...base, thicknessMm: "", ...pattern(""), patDesc: "" }),
      ),
    ).rejects.toMatchObject({ message: "NEXT_REDIRECT" });
    const p = M.applyBatchEdit.mock.calls[0][0].patterns[0];
    expect(p.thicknessMm).toBeNull();
    expect(p.description).toBe("Узор 1");
  });

  it("узор с толщиной, партия без → сохраняется", async () => {
    await expect(
      submitBatchEdit(
        { errors: {} },
        form({ ...base, thicknessMm: "", ...pattern("1,8") }),
      ),
    ).rejects.toMatchObject({ message: "NEXT_REDIRECT" });
    expect(M.applyBatchEdit.mock.calls[0][0].patterns[0].thicknessMm).toBe(1.8);
  });
});

describe("submitBatchEdit — ТЗ №22 авто/ручная площадь", () => {
  it("«Авто» — площадь пересчитана из плит × размера, признак false", async () => {
    await expect(
      submitBatchEdit(
        { errors: {} },
        form({ ...base, thicknessMm: "2", slabsTotal: "40", areaTotalM2: "1", areaManual: "0" }),
      ),
    ).rejects.toMatchObject({ message: "NEXT_REDIRECT" });
    const call = M.applyBatchEdit.mock.calls[0][0];
    expect([call.areaTotalM2, call.areaManual]).toEqual([179.2, false]);
  });

  it("«Вручную» — площадь как ввели, признак true", async () => {
    await expect(
      submitBatchEdit(
        { errors: {} },
        form({ ...base, thicknessMm: "2", slabsTotal: "40", areaTotalM2: "175", areaManual: "1" }),
      ),
    ).rejects.toMatchObject({ message: "NEXT_REDIRECT" });
    const call = M.applyBatchEdit.mock.calls[0][0];
    expect([call.areaTotalM2, call.areaManual]).toEqual([175, true]);
  });

  it("узор «Авто» — м² из плит × размера", async () => {
    await expect(
      submitBatchEdit(
        { errors: {} },
        form({ ...base, thicknessMm: "", ...pattern("2"), patArea: "", patAreaManual: "0" }),
      ),
    ).rejects.toMatchObject({ message: "NEXT_REDIRECT" });
    const p = M.applyBatchEdit.mock.calls[0][0].patterns[0];
    expect([p.areaM2, p.areaManual]).toEqual([44.8, false]);
  });
});

describe("submitBatchEdit — ТЗ №22 округление ручной площади", () => {
  it("старая площадь с 3 знаками не меняется, если её не правили", async () => {
    await expect(
      submitBatchEdit(
        { errors: {} },
        form({ ...base, thicknessMm: "2", expectedAreaTotalM2: "50.125", areaTotalM2: "50,125", areaManual: "1" }),
      ),
    ).rejects.toMatchObject({ message: "NEXT_REDIRECT" });
    expect(M.applyBatchEdit.mock.calls[0][0].areaTotalM2).toBe(50.125);
  });

  it("новая ручная площадь сохраняется с 2 знаками", async () => {
    await expect(
      submitBatchEdit(
        { errors: {} },
        form({ ...base, thicknessMm: "2", areaTotalM2: "51,456", areaManual: "1" }),
      ),
    ).rejects.toMatchObject({ message: "NEXT_REDIRECT" });
    expect(M.applyBatchEdit.mock.calls[0][0].areaTotalM2).toBe(51.46);
  });
});
