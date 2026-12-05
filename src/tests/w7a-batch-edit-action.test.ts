// W7-A B5/B7 — серверный экшен правки партии: ошибки ключуются полем строки
// (inline у поля), производная ошибка «м² узора» не дублирует ошибку размера.
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({ applyBatchEdit: vi.fn() }));

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/session", () => ({
  getCapabilities: async () => ({ canManageWarehouse: true, canEditBatchQuantity: true }),
  currentActorId: async () => "u-owner",
}));
vi.mock("@/lib/batch-edit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/batch-edit")>();
  return { ...actual, applyBatchEdit: M.applyBatchEdit };
});
vi.mock("@/lib/warehouse-grid", () => ({ findUnknownLocations: async () => [] }));
vi.mock("@/lib/photo-blob", () => ({ putPhotoBlob: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  },
}));

import { submitBatchEdit } from "@/app/priemka/edit-actions";

function form(fields: Record<string, string | string[]>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    for (const one of Array.isArray(v) ? v : [v]) fd.append(k, one);
  }
  return fd;
}

const base = {
  batchId: "b1",
  expectedSlabsTotal: "16",
  expectedAreaTotalM2: "67.3",
  expectedSlabsSoldDirect: "0",
  expectedAreaSoldDirectM2: "0",
  expectedLengthMm: "",
  expectedWidthMm: "",
  expectedThicknessMm: "",
  expectedSupplierNote: "",
  expectedArrivedAt: "2026-12-01",
  slabsTotal: "16",
  areaTotalM2: "67,30",
  lengthMm: "",
  widthMm: "",
  thicknessMm: "",
  arrivedAt: "2026-12-01",
  supplierNote: "",
  patId: ["p1", "p2"],
  patDesc: ["светлый", "тёмный"],
  patThickness: ["2", "3"],
  patLength: ["280", "250"],
  patWidth: ["160", "150"],
  patSlabs: ["10", "6"],
  patArea: ["", ""],
  patAreaManual: ["0", "0"],
};

beforeEach(() => {
  M.applyBatchEdit.mockReset();
});

describe("W7-A — submitBatchEdit: ошибки у своих полей", () => {
  it("узор 2 «Авто» с дробной длиной → только ошибка длины, без «укажите площадь»", async () => {
    const r = await submitBatchEdit(
      { errors: {} },
      form({ ...base, patLength: ["280", "25,5"], locBlock: "A", locLandmark: "", locSlabs: "", locArea: "", locId: "", locPattern: "" }),
    );
    expect(r.errors["pat-1-len"]).toBeTruthy();
    expect(r.errors["pat-1-area"]).toBeUndefined();
    expect(M.applyBatchEdit).not.toHaveBeenCalled();
  });

  it("узор «Вручную» с пустой площадью — ошибка площади остаётся", async () => {
    const r = await submitBatchEdit(
      { errors: {} },
      form({ ...base, patAreaManual: ["0", "1"], patArea: ["", "-1"], locBlock: "A", locLandmark: "", locSlabs: "", locArea: "", locId: "", locPattern: "" }),
    );
    expect(r.errors["pat-1-area"]).toBeTruthy();
  });

  it("строка локации: плиты / м² с ошибкой → loc-N-slabs / loc-N-area (inline), блок → loc-N", async () => {
    const r = await submitBatchEdit(
      { errors: {} },
      form({
        ...base,
        locBlock: ["A", "A"],
        locLandmark: ["", ""],
        locSlabs: ["2,5", "3"],
        locArea: ["", "-4"],
        locId: ["", ""],
        locPattern: ["", ""],
      }),
    );
    expect(r.errors["loc-0-slabs"]).toBeTruthy();
    expect(r.errors["loc-1-area"]).toBeTruthy();
    expect(r.errors["loc-0"]).toBeUndefined();
  });
});
