// Правки 9 / 43 — «Применение» по породе и приёмка боя (без БД).
import { describe, expect, it, vi } from "vitest";
import {
  matchRockType,
  rockTypeOptions,
  suggestApplications,
} from "@/lib/stone-applications";
import {
  createIntakePiecesWithReceipt,
  parseIntakePieces,
  type RawIntakePiece,
} from "@/lib/intake-pieces";
import type { IntakeReceiptTx } from "@/lib/intake-receipt";
import { validateIntake, validateIntakeStone, type IntakeInput } from "@/lib/validators/intake";
import { intakeDraftHasData } from "@/app/priemka/intake-draft";
import { capabilitiesFor } from "@/lib/permissions";

describe("правка 9 — применение по породе", () => {
  it("гранит — всё, мрамор — пол/стены/влажные/столешница, оникс — только стены", () => {
    expect(suggestApplications("гранит")).toEqual([
      "FLOOR",
      "WALL",
      "FACADE",
      "WET_AREA",
      "COUNTERTOP",
      "STAIRS",
      "OUTDOOR",
    ]);
    expect(suggestApplications("Мрамор ")).toEqual(["FLOOR", "WALL", "WET_AREA", "COUNTERTOP"]);
    const onyx = suggestApplications("оникс");
    expect(onyx).toEqual(["WALL"]);
    expect(onyx).not.toContain("OUTDOOR");
    expect(onyx).not.toContain("WET_AREA");
  });

  it("латиница / узбекский / опечатка начала распознаются; неизвестная — пусто", () => {
    expect(matchRockType("marmar")).toBe("мрамор");
    expect(matchRockType("Onyx")).toBe("оникс");
    expect(matchRockType("granit")).toBe("гранит");
    expect(suggestApplications("туф")).toEqual([]);
    expect(suggestApplications("")).toEqual([]);
  });

  it("список пород: справочник + свои из базы без дублей по написанию", () => {
    const opts = rockTypeOptions(["Мрамор", "туф", "marmar", "", "туф"]);
    expect(opts.slice(0, 3)).toEqual(["мрамор", "гранит", "оникс"]);
    expect(opts.filter((r) => r.toLowerCase() === "мрамор")).toHaveLength(1);
    expect(opts).toContain("туф");
    expect(opts.filter((r) => r === "туф")).toHaveLength(1);
    expect(opts).not.toContain("marmar");
  });

  it("валидатор: применение нового вида — только известные коды, в порядке чипов", () => {
    const errors = {};
    const st = validateIntakeStone(
      {
        stoneTypeId: "",
        newStoneType: true,
        newName: "[A2] Тест",
        newRockType: "мрамор",
        newColor: "",
        newDescription: "",
        newBasePrice: "",
        newApplications: ["WALL", "BOGUS", "FLOOR", "WALL"],
      },
      errors,
    );
    expect(errors).toEqual({});
    expect(st).toMatchObject({ kind: "new", applications: ["FLOOR", "WALL"] });
  });

  it("старый клиент без поля применения — пусто, приёмка не ломается", () => {
    const input: IntakeInput = {
      stoneTypeId: "",
      newStoneType: true,
      newName: "Вид",
      newRockType: "гранит",
      newColor: "",
      newDescription: "",
      newBasePrice: "",
      slabsTotal: "2",
      areaTotalM2: "",
      lengthMm: "100",
      widthMm: "50",
      thicknessMm: "2",
      supplierNote: "",
      arrivedAt: "",
      locations: [{ block: "A", landmark: "", slabsHere: "", areaHereM2: "", pattern: "" }],
      patternsEnabled: false,
      patterns: [],
    };
    const r = validateIntake(input);
    expect(r.ok).toBe(true);
    if (r.ok && r.data.stoneType.kind === "new") expect(r.data.stoneType.applications ?? []).toEqual([]);
  });

  it("право править применение: владелец, менеджер, зав. складом — да; складчик, партнёр — нет", () => {
    expect(capabilitiesFor("OWNER", { canSeePurchasePrice: false }).canEditStoneApplications).toBe(true);
    expect(capabilitiesFor("MANAGER", { canSeePurchasePrice: false }).canEditStoneApplications).toBe(true);
    expect(capabilitiesFor("WAREHOUSE_LEAD", { canSeePurchasePrice: false }).canEditStoneApplications).toBe(true);
    expect(capabilitiesFor("WAREHOUSE", { canSeePurchasePrice: false }).canEditStoneApplications).toBe(false);
    expect(capabilitiesFor("PARTNER", { canSeePurchasePrice: false }).canEditStoneApplications).toBe(false);
  });
});

const row = (o: Partial<RawIntakePiece> = {}): RawIntakePiece => ({
  lengthCm: "120",
  widthCm: "60",
  sides: "",
  thickness: "2",
  area: "",
  block: "A",
  landmark: "1",
  ...o,
});

describe("правка 43 — разбор кусков боя", () => {
  it("площадь не указана → длина × ширина; стороны пусто → прямоугольник", () => {
    const r = parseIntakePieces([row()]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pieces[0]).toMatchObject({
      kind: "BROKEN",
      boundingLengthMm: 120,
      boundingWidthMm: 60,
      sidesMm: [120, 60, 120, 60],
      thicknessMm: 2,
      areaM2: 0.72,
      block: "A",
      landmark: "1",
    });
  });

  it("ошибки — по строке и полю: piece-<i>-<поле>", () => {
    const r = parseIntakePieces([row(), row({ lengthCm: "", block: "" }), row({ thickness: "abc" })]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors).sort()).toEqual(
      ["piece-1-block", "piece-1-length", "piece-2-thickness"].sort(),
    );
  });

  it("нет кусков — ошибка pieces", () => {
    const r = parseIntakePieces([]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.pieces).toBeTruthy();
  });

  it("черновик с куском в режиме боя — есть данные; в режиме плит куски не считаются", () => {
    const pcs = { 0: { lengthCm: "120", widthCm: "", sides: "", thickness: "", area: "", block: "", landmark: "" } };
    expect(intakeDraftHasData({ mode: "pieces", pcs }, "2026-12-17")).toBe(true);
    expect(intakeDraftHasData({ mode: "slabs", pcs }, "2026-12-17")).toBe(false);
  });
});

function makeTx() {
  const receipts = new Map<string, { entityId: string; resultJson: unknown }>();
  let seq = 0;
  const pieceCreate = vi.fn(async (args: { data: Record<string, unknown> }) => {
    void args;
    seq += 1;
    return { id: `piece-${seq}` };
  });
  const auditCreate = vi.fn(async (args: unknown) => args);
  const stCreate = vi.fn(async (args: { data: { name: string } }) => ({ id: "st-new", name: args.data.name }));
  const tx = {
    mutationReceipt: {
      findUnique: vi.fn(async ({ where }: { where: { mutationId: string } }) => receipts.get(where.mutationId) ?? null),
      create: vi.fn(async (args: { data: { mutationId: string; entityId: string; resultJson: unknown } }) => {
        receipts.set(args.data.mutationId, { entityId: args.data.entityId, resultJson: args.data.resultJson });
        return args.data;
      }),
    },
    stoneType: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; name?: string } }) =>
        where.id === "st1" ? { id: "st1", name: "Оникс", isArchived: false } : null,
      ),
      create: stCreate,
    },
    piece: { create: pieceCreate },
    auditLog: { create: auditCreate },
  };
  return { tx: tx as unknown as IntakeReceiptTx, pieceCreate, auditCreate, stCreate };
}

const MUT = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

describe("правка 43 — приёмка боя в транзакции", () => {
  const parsed = parseIntakePieces([row(), row({ lengthCm: "80", widthCm: "40", block: "B", landmark: "" })]);
  if (!parsed.ok) throw new Error("fixture");
  const base = {
    mutationId: MUT,
    actorId: "u1",
    pieces: parsed.pieces,
    arrivedAt: new Date("2026-12-17T00:00:00Z"),
    supplierNote: null,
    canSeePrices: false,
    slugify: (s: string) => s,
    randomSuffix: () => "x",
  };

  it("куски без партии (batchId null, originSlabId null), BROKEN; одна запись INTAKE", async () => {
    const { tx, pieceCreate, auditCreate } = makeTx();
    const r = await createIntakePiecesWithReceipt(tx, { ...base, stoneType: { kind: "existing", id: "st1" } });
    expect(r).toMatchObject({ stoneName: "Оникс", stoneTypeId: "st1", pieceIds: ["piece-1", "piece-2"], replay: false });
    expect(pieceCreate).toHaveBeenCalledTimes(2);
    for (const call of pieceCreate.mock.calls) {
      expect(call[0].data).toMatchObject({ stoneTypeId: "st1", batchId: null, originSlabId: null, kind: "BROKEN" });
    }
    expect(pieceCreate.mock.calls[1][0].data).toMatchObject({ areaM2: "0.320", block: "B", landmark: "" });
    expect(auditCreate).toHaveBeenCalledTimes(1);
    expect((auditCreate.mock.calls[0][0] as { data: { action: string; payload: Record<string, unknown> } }).data).toMatchObject({
      action: "INTAKE",
      payload: { kind: "intake.pieces", pieceCount: 2, locationBlocks: ["A", "B"], stoneName: "Оникс" },
    });
  });

  it("повтор той же формы (mutationId) — ничего не пишет второй раз", async () => {
    const { tx, pieceCreate } = makeTx();
    await createIntakePiecesWithReceipt(tx, { ...base, stoneType: { kind: "existing", id: "st1" } });
    const again = await createIntakePiecesWithReceipt(tx, { ...base, stoneType: { kind: "existing", id: "st1" } });
    expect(again.replay).toBe(true);
    expect(again.pieceIds).toEqual(["piece-1", "piece-2"]);
    expect(pieceCreate).toHaveBeenCalledTimes(2);
  });

  it("новый вид — заводится с применением, отмеченным на приёмке", async () => {
    const { tx, stCreate } = makeTx();
    await createIntakePiecesWithReceipt(tx, {
      ...base,
      stoneType: {
        kind: "new",
        name: "[A2] Новый оникс",
        rockType: "оникс",
        color: null,
        description: null,
        basePrice: null,
        applications: ["WALL"],
      },
    });
    expect(stCreate.mock.calls[0][0].data).toMatchObject({ name: "[A2] Новый оникс", applications: ["WALL"] });
  });

  it("без автора — ошибка формы, ничего не создано", async () => {
    const { tx, pieceCreate } = makeTx();
    await expect(
      createIntakePiecesWithReceipt(tx, { ...base, actorId: null, stoneType: { kind: "existing", id: "st1" } }),
    ).rejects.toThrow();
    expect(pieceCreate).not.toHaveBeenCalled();
  });
});
