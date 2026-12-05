// W8-A — серверный экшен правки партии: новые узоры (patId «new:…»),
// убранные (patRemove), «Что здесь» = новый узор; склад — отказ до домена.
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({
  applyBatchEdit: vi.fn(),
  caps: { canManageWarehouse: true, canEditBatchQuantity: true },
}));

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/session", () => ({
  getCapabilities: async () => M.caps,
  currentActorId: async () => "u-1",
}));
vi.mock("@/lib/batch-edit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/batch-edit")>();
  return { ...actual, applyBatchEdit: M.applyBatchEdit };
});
vi.mock("@/lib/warehouse-grid", () => ({ findUnknownLocations: async () => [] }));
vi.mock("@/lib/photo-blob", () => ({ putPhotoBlob: vi.fn() }));
vi.mock("@/lib/min-stock-hook", () => ({ checkMinStockSafe: vi.fn() }));
vi.mock("@/lib/traits-hook", () => ({ scheduleTraitsRefresh: vi.fn() }));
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
  expectedAreaTotalM2: "71.68",
  expectedSlabsSoldDirect: "0",
  expectedAreaSoldDirectM2: "0",
  expectedLengthMm: "",
  expectedWidthMm: "",
  expectedThicknessMm: "",
  expectedSupplierNote: "",
  expectedArrivedAt: "2026-12-01",
  slabsTotal: "16",
  areaTotalM2: "71,68",
  lengthMm: "",
  widthMm: "",
  thicknessMm: "",
  arrivedAt: "2026-12-01",
  supplierNote: "",
  // p2 убран; new:1 — новый (размер с запятой в толщине, м² — авто).
  patId: ["p1", "new:1"],
  patDesc: ["светлый", ""],
  patThickness: ["2", "1,8"],
  patLength: ["280", "280"],
  patWidth: ["160", "160"],
  patSlabs: ["10", "5"],
  patArea: ["", ""],
  patAreaManual: ["0", "0"],
  patRemove: "p2",
  locId: ["l1", ""],
  locBlock: ["A", "C"],
  locLandmark: ["", ""],
  locSlabs: ["10", "5"],
  locArea: ["", ""],
  locPattern: ["p1", "new:1"],
};

beforeEach(() => {
  M.applyBatchEdit.mockReset();
  M.applyBatchEdit.mockResolvedValue({ batchId: "b1", changes: [{ field: "x", old: 1, new: 2 }] });
  M.caps = { canManageWarehouse: true, canEditBatchQuantity: true };
});

describe("W8-A — submitBatchEdit: добавить / убрать узор", () => {
  it("владелец: новый узор → newPatterns (м² авто, «Узор N»), patRemove → removePatternIds", async () => {
    await expect(submitBatchEdit({ errors: {} }, form(base))).rejects.toMatchObject({
      url: expect.stringContaining("/priemka?edited=1"),
    });
    const arg = M.applyBatchEdit.mock.calls[0][0];
    expect(arg.patterns.map((p: { id: string }) => p.id)).toEqual(["p1"]);
    expect(arg.newPatterns).toEqual([
      {
        key: "new:1",
        description: "Узор 2",
        thicknessMm: 1.8,
        lengthMm: 280,
        widthMm: 160,
        slabsCount: 5,
        areaM2: 22.4,
        areaManual: false,
      },
    ]);
    expect(arg.removePatternIds).toEqual(["p2"]);
    expect(arg.locations[1]).toMatchObject({
      block: "C",
      batchPatternId: null,
      newPatternKey: "new:1",
    });
    expect(arg.locations[0]).toMatchObject({ batchPatternId: "p1", newPatternKey: null });
  });

  it("новый узор с ошибкой плит → ошибка у его поля (pat-1-slabs), домен не вызван", async () => {
    const r = await submitBatchEdit({ errors: {} }, form({ ...base, patSlabs: ["10", "2,5"] }));
    expect(r.errors["pat-1-slabs"]).toBeTruthy();
    expect(M.applyBatchEdit).not.toHaveBeenCalled();
  });

  it("склад: добавить или убрать — отказ, домен не вызван", async () => {
    M.caps = { canManageWarehouse: true, canEditBatchQuantity: false };
    const r1 = await submitBatchEdit({ errors: {} }, form(base));
    expect(r1.errors.patterns).toBe("Добавлять и убирать узоры может только владелец");
    const r2 = await submitBatchEdit(
      { errors: {} },
      form({ ...base, patId: ["p1"], patDesc: ["светлый"], patThickness: ["2"], patLength: ["280"], patWidth: ["160"], patSlabs: ["10"], patArea: [""], patAreaManual: ["0"] }),
    );
    expect(r2.errors.patterns).toBeTruthy();
    expect(M.applyBatchEdit).not.toHaveBeenCalled();
  });
});
