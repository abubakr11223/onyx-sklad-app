// U2-A — правка партии: ошибка «блока нет в карте» у СВОЕЙ строки формы.
// Пустая строка локации пропускается, и раньше индекс в списке принятых
// локаций (0) уходил в ключ ошибки — «Локация 1» вместо «Локация 2».
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({
  applyBatchEdit: vi.fn(),
  findUnknownLocations: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/session", () => ({
  getCapabilities: async () => ({ canManageWarehouse: true, canEditBatchQuantity: true }),
  currentActorId: async () => "u-owner",
}));
vi.mock("@/lib/batch-edit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/batch-edit")>();
  return { ...actual, applyBatchEdit: M.applyBatchEdit };
});
vi.mock("@/lib/warehouse-grid", () => ({
  findUnknownLocations: M.findUnknownLocations,
}));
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
};

beforeEach(() => {
  M.applyBatchEdit.mockReset();
  M.findUnknownLocations.mockReset();
});

describe("U2-A — submitBatchEdit: неизвестный блок у своей строки", () => {
  it("строка 1 пустая, строка 2 с чужим блоком → ошибка loc-1, не loc-0", async () => {
    // Принятые локации: [строка 2] → индекс 0 в списке.
    M.findUnknownLocations.mockResolvedValue([
      { index: 0, reason: "block", block: "Z" },
    ]);
    const r = await submitBatchEdit(
      { errors: {} },
      form({
        ...base,
        locBlock: ["", "Z"],
        locLandmark: ["", ""],
        locSlabs: ["", ""],
        locArea: ["", ""],
        locId: ["", ""],
        locPattern: ["", ""],
      }),
    );
    expect(r.errors["loc-1"]).toBeTruthy();
    expect(r.errors["loc-0"]).toBeUndefined();
    expect(M.applyBatchEdit).not.toHaveBeenCalled();
  });

  it("без пропусков индексы совпадают (строка 1 → loc-0)", async () => {
    M.findUnknownLocations.mockResolvedValue([
      { index: 0, reason: "block", block: "Z" },
    ]);
    const r = await submitBatchEdit(
      { errors: {} },
      form({
        ...base,
        locBlock: ["Z", "A"],
        locLandmark: ["", ""],
        locSlabs: ["", ""],
        locArea: ["", ""],
        locId: ["", ""],
        locPattern: ["", ""],
      }),
    );
    expect(r.errors["loc-0"]).toBeTruthy();
    expect(r.errors["loc-1"]).toBeUndefined();
  });
});
