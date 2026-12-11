// T-17 — дефекты, списание, массовая правка плит поштучной партии.
import { describe, expect, it } from "vitest";
import {
  addDefectInTx,
  parseSlabEditRows,
  removeDefectInTx,
  updateTrackedSlabsInTx,
  validateDefect,
  validateWriteOffReason,
  writeOffUnitInTx,
} from "@/lib/slab-units";
import { trackBatchSlabsInTx } from "@/lib/slab-tracking";
import { computeFreeRemainder } from "@/lib/inventory";
import { emptyState, fakeTx, type FakeState } from "./t17-fake-tx";

function trackedState(): FakeState {
  const s = emptyState();
  s.batches.push({
    id: "b1",
    stoneTypeId: "st1",
    slabsTotal: 3,
    areaTotalM2: 13.44,
    slabsAdjusted: 0,
    areaAdjustedM2: 0,
    slabsSoldDirect: 0,
    areaSoldDirectM2: 0,
    lengthMm: 280,
    widthMm: 160,
    thicknessMm: 2,
    trackSlabs: false,
  });
  s.locations.push({
    id: "L1",
    batchId: "b1",
    block: "A1",
    landmark: "",
    slabsHere: 3,
    areaHereM2: null,
    batchPatternId: null,
  });
  return s;
}

async function tracked(): Promise<FakeState> {
  const s = trackedState();
  await trackBatchSlabsInTx(fakeTx(s), { batchId: "b1", actorId: "u1", source: "INTAKE" });
  s.audit = [];
  s.locks = [];
  return s;
}

const free = (s: FakeState) =>
  computeFreeRemainder(
    s.batches[0],
    s.slabs.map((x) => ({ areaM2: x.areaM2 })),
    [],
  );

describe("T-17 дефекты", () => {
  it("валидация: вид из списка, заметка ≤ 300", () => {
    expect(validateDefect({ defectKind: "CHIP", note: "" })).toBeNull();
    expect(validateDefect({ defectKind: "NOPE", note: "" })).toBe("Выберите вид дефекта");
    expect(validateDefect({ defectKind: "CHIP", note: "x".repeat(301) })).toMatch(/300/);
    expect(validateDefect({ defectKind: "NOPE", note: "" }, "uz")).toBe("Nuqson turini tanlang");
  });

  it("добавить и удалить — запись + AuditLog DEFECT_ADD (add / remove)", async () => {
    const s = await tracked();
    const tx = fakeTx(s);
    const slab = s.slabs[0];
    const id = await addDefectInTx(tx, {
      kind: "SLAB",
      unitId: slab.id,
      defectKind: "CRACK",
      note: "  трещина 5 см  ",
      photoUrl: "/api/photo/p1",
      actorId: "u1",
    });
    expect(s.defects).toEqual([
      { id, slabId: slab.id, pieceId: null, kind: "CRACK", note: "трещина 5 см" },
    ]);
    expect(s.audit[0]).toMatchObject({
      action: "DEFECT_ADD",
      entityType: "Slab",
      entityId: slab.id,
      payload: { op: "add", defectKind: "CRACK", hasPhoto: true },
    });
    await removeDefectInTx(tx, { defectId: id, actorId: "u1" });
    expect(s.defects).toEqual([]);
    expect(s.audit[1]).toMatchObject({ action: "DEFECT_ADD", payload: { op: "remove", defectId: id } });
    // Дефект не трогает остаток.
    expect(free(s).slabsFree).toBe(0);
  });

  it("плита не найдена — ошибка, ничего не записано", async () => {
    const s = await tracked();
    await expect(
      addDefectInTx(fakeTx(s), {
        kind: "SLAB",
        unitId: "nope",
        defectKind: "CHIP",
        note: "",
        photoUrl: null,
        actorId: "u1",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(s.defects).toEqual([]);
    expect(s.audit).toEqual([]);
  });
});

describe("T-17 списание", () => {
  it("причина обязательна", () => {
    expect(validateWriteOffReason("  ")).toBe("Укажите причину списания");
    expect(validateWriteOffReason("треснула")).toBeNull();
  });

  it("AVAILABLE → WRITTEN_OFF под batch-lock, условно; партия не «получает» плиту обратно", async () => {
    const s = await tracked();
    const before = free(s);
    const tx = fakeTx(s);
    const from = await writeOffUnitInTx(tx, {
      kind: "SLAB",
      unitId: s.slabs[1].id,
      reason: "треснула при погрузке",
      actorId: "u1",
    });
    expect(from).toBe("AVAILABLE");
    expect(s.locks).toEqual(["b1"]);
    expect(s.slabs[1].status).toBe("WRITTEN_OFF");
    // Условный updateMany: where status = ожидаемый.
    const call = (tx.slab.updateMany as unknown as { mock: { calls: { where: unknown }[][] } }).mock
      .calls[0][0];
    expect(call.where).toEqual({ id: s.slabs[1].id, status: "AVAILABLE" });
    expect(s.audit[0]).toMatchObject({
      action: "WRITE_OFF",
      entityType: "Slab",
      payload: { from: "AVAILABLE", to: "WRITTEN_OFF", reason: "треснула при погрузке" },
    });
    // §3: списанная плита остаётся выделенной — свободный остаток тот же.
    expect(free(s)).toEqual(before);
  });

  it("проданную / в брони списать нельзя; повтор — отказ", async () => {
    const s = await tracked();
    s.slabs[0].status = "SOLD";
    s.slabs[1].status = "RESERVED";
    for (const id of [s.slabs[0].id, s.slabs[1].id]) {
      await expect(
        writeOffUnitInTx(fakeTx(s), { kind: "SLAB", unitId: id, reason: "x", actorId: "u1" }),
      ).rejects.toMatchObject({ code: "NOT_WRITABLE_OFF" });
    }
    await writeOffUnitInTx(fakeTx(s), { kind: "SLAB", unitId: s.slabs[2].id, reason: "x", actorId: "u1" });
    await expect(
      writeOffUnitInTx(fakeTx(s), { kind: "SLAB", unitId: s.slabs[2].id, reason: "x", actorId: "u1" }),
    ).rejects.toMatchObject({ code: "NOT_WRITABLE_OFF" });
    expect(s.audit.filter((a) => a.action === "WRITE_OFF")).toHaveLength(1);
  });

  it("гонка: статус сменился между чтением и записью → CONFLICT, без AuditLog", async () => {
    const s = await tracked();
    const tx = fakeTx(s);
    const orig = tx.slab.updateMany;
    // Конкурент успел продать плиту — conditional update не находит строку.
    (tx.slab as unknown as { updateMany: unknown }).updateMany = async (args: {
      where: { id: string };
    }) => {
      s.slabs.find((x) => x.id === args.where.id)!.status = "SOLD";
      return (orig as unknown as (a: unknown) => Promise<{ count: number }>)(args);
    };
    await expect(
      writeOffUnitInTx(tx, { kind: "SLAB", unitId: s.slabs[0].id, reason: "x", actorId: "u1" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(s.audit).toEqual([]);
  });

  it("кусок без партии — без замка, тоже списывается", async () => {
    const s = emptyState();
    s.pieces.push({
      id: "pc",
      batchId: null,
      originSlabId: null,
      status: "RETURNED",
      areaM2: 1,
      batchPatternId: null,
      code: "ONX-P",
      kind: "OFFCUT",
    });
    await writeOffUnitInTx(fakeTx(s), { kind: "PIECE", unitId: "pc", reason: "мелкий", actorId: "u1" });
    expect(s.pieces[0].status).toBe("WRITTEN_OFF");
    expect(s.locks).toEqual([]);
    expect(s.audit[0]).toMatchObject({ entityType: "Piece", payload: { from: "RETURNED" } });
  });
});

describe("T-17 массовая правка плит", () => {
  it("разбор строк: ошибки по полям", () => {
    const r = parseSlabEditRows([
      { slabId: "s1", lengthMm: "280", widthMm: "", thicknessMm: "2,x", block: "", landmark: "" },
    ]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors).sort()).toEqual(["row-0-block", "row-0-thickness", "row-0-width"]);
    const ok = parseSlabEditRows([
      { slabId: "s1", lengthMm: "300", widthMm: "180", thicknessMm: "1,8", block: "a1", landmark: " 3 " },
    ]);
    expect(ok).toEqual({
      ok: true,
      rows: [{ slabId: "s1", lengthMm: 300, widthMm: 180, thicknessMm: 1.8, block: "A1", landmark: "3" }],
    });
  });

  it("новый размер = обмер: площадь плиты L×W, итог партии сдвигается, свободно не меняется", async () => {
    const s = await tracked();
    const [a, b] = s.slabs;
    const r = await updateTrackedSlabsInTx(fakeTx(s), {
      batchId: "b1",
      actorId: "u1",
      rows: [
        { slabId: a.id, lengthMm: 300, widthMm: 180, thicknessMm: 3, block: "A1", landmark: "" },
        { slabId: b.id, lengthMm: 280, widthMm: 160, thicknessMm: 2, block: "B2", landmark: "4" },
      ],
    });
    expect(r.changed).toBe(2);
    expect(s.locks).toEqual(["b1"]);
    expect(s.slabs[0]).toMatchObject({ lengthMm: 300, widthMm: 180, areaM2: 5.4, isAreaEstimated: false, thicknessMm: 3 });
    expect(s.slabs[1]).toMatchObject({ block: "B2", landmark: "4", areaM2: 4.48 });
    expect(s.batches[0].areaTotalM2).toBeCloseTo(13.44 + 0.92, 3);
    const f = free(s);
    expect(f.slabsFree).toBe(0);
    expect(Math.abs(f.areaFreeM2!)).toBeLessThan(0.001);
    expect(s.audit.map((x) => x.action)).toEqual(["ADJUSTMENT", "MOVE"]);
    expect(s.audit[0].payload).toMatchObject({ kind: "SLAB_EDIT", deltaAreaM2: 0.92 });
    expect(s.audit[1].payload).toMatchObject({ from: { block: "A1", landmark: "" }, to: { block: "B2", landmark: "4" } });
  });

  it("без изменений — ничего не пишет", async () => {
    const s = await tracked();
    const x = s.slabs[0];
    const r = await updateTrackedSlabsInTx(fakeTx(s), {
      batchId: "b1",
      actorId: "u1",
      rows: [{ slabId: x.id, lengthMm: 280, widthMm: 160, thicknessMm: 2, block: "A1", landmark: "" }],
    });
    expect(r.changed).toBe(0);
    expect(s.audit).toEqual([]);
  });

  it("проданную плиту не правим; объёмная партия — отказ", async () => {
    const s = await tracked();
    s.slabs[0].status = "SOLD";
    await expect(
      updateTrackedSlabsInTx(fakeTx(s), {
        batchId: "b1",
        actorId: "u1",
        rows: [{ slabId: s.slabs[0].id, lengthMm: 1, widthMm: 1, thicknessMm: null, block: "A1", landmark: "" }],
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    s.batches[0].trackSlabs = false;
    await expect(
      updateTrackedSlabsInTx(fakeTx(s), { batchId: "b1", actorId: "u1", rows: [] }),
    ).rejects.toMatchObject({ code: "NOT_TRACKED" });
  });
});
