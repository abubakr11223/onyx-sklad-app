// «Разбить» — submitBreak после слияния с «Боем по фото»: контур + стороны →
// чертёж куска, фото → Photo(PIECE), честный photoWarn, защита от двойной
// отправки (mutationId). Доменная запись (breaking.ts) замокана — её учёт
// проверяют breaking-mutators.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { serializeOutline } from "@/lib/piece-outline";

const M = vi.hoisted(() => ({
  getCapabilities: vi.fn(),
  currentActorId: vi.fn(),
  registerDirectPiecesMany: vi.fn(),
  breakSlabFromBatch: vi.fn(),
  breakSlab: vi.fn(),
  splitSlab: vi.fn(),
  pieceFindMany: vi.fn(),
  photoCreate: vi.fn(),
  warehouseBlockFindMany: vi.fn(),
  checkMinStockSafe: vi.fn(),
  receipts: new Map<string, { entityId: string; resultJson: unknown }>(),
}));

vi.mock("@/lib/session", () => ({
  getCapabilities: (...a: unknown[]) => M.getCapabilities(...a),
  currentActorId: (...a: unknown[]) => M.currentActorId(...a),
}));

vi.mock("@/lib/min-stock-hook", () => ({
  checkMinStockSafe: (...a: unknown[]) => M.checkMinStockSafe(...a),
}));

vi.mock("@/lib/db", () => ({
  db: {
    piece: { findMany: (...a: unknown[]) => M.pieceFindMany(...a) },
    photo: { create: (...a: unknown[]) => M.photoCreate(...a) },
    warehouseBlock: {
      findMany: (...a: unknown[]) => M.warehouseBlockFindMany(...a),
    },
    mutationReceipt: {
      findUnique: async ({ where }: { where: { mutationId: string } }) =>
        M.receipts.get(where.mutationId) ?? null,
      create: async (args: { data: { mutationId: string; entityId: string } }) => {
        if (M.receipts.has(args.data.mutationId)) {
          throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
        }
        M.receipts.set(args.data.mutationId, {
          entityId: args.data.entityId,
          resultJson: null,
        });
        return args.data;
      },
      update: async ({
        where,
        data,
      }: {
        where: { mutationId: string };
        data: { entityId: string; resultJson: unknown };
      }) => {
        M.receipts.set(where.mutationId, data);
        return data;
      },
      delete: async ({ where }: { where: { mutationId: string } }) => {
        M.receipts.delete(where.mutationId);
        return {};
      },
    },
  },
}));

vi.mock("@/lib/breaking", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/breaking")>();
  return {
    ...actual,
    registerDirectPiecesMany: (...a: unknown[]) => M.registerDirectPiecesMany(...a),
    breakSlabFromBatch: (...a: unknown[]) => M.breakSlabFromBatch(...a),
    breakSlab: (...a: unknown[]) => M.breakSlab(...a),
    splitSlab: (...a: unknown[]) => M.splitSlab(...a),
  };
});

vi.mock("next/navigation", () => ({
  RedirectType: { push: "push", replace: "replace" },
  redirect: (url: string) => {
    const err = new Error(`NEXT_REDIRECT:${url}`);
    (err as { digest?: string }).digest = `NEXT_REDIRECT;replace;${url}`;
    throw err;
  },
}));

import { submitBreak, type BreakFormState } from "@/app/razbit/actions";
import { BreakError } from "@/lib/breaking";

const EMPTY: BreakFormState = { errors: {} };
const MUT = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const PHOTO = "local:pieces/0f8fad5b-d9cb-469f-a165-70867728950e.jpg";
const QUAD = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 0.8, y: 1 },
  { x: 0, y: 0.9 },
];

type Row = Partial<{
  kind: string;
  sides: string;
  len: string;
  width: string;
  thickness: string;
  area: string;
  block: string;
  landmark: string;
  photo: string;
  outline: string;
}>;

function fd(rows: Row[], extra: Record<string, string> = {}): FormData {
  const f = new FormData();
  f.set("mode", "direct");
  f.set("batchId", "batch1");
  f.set("breakCause", "MOVE_BREAK");
  f.set("mutationId", MUT);
  for (const r of rows) {
    f.append("pKind", r.kind ?? "BROKEN");
    f.append("pSides", r.sides ?? "");
    f.append("pBoundLen", r.len ?? "118");
    f.append("pBoundWidth", r.width ?? "64");
    f.append("pThickness", r.thickness ?? "2");
    f.append("pArea", r.area ?? "");
    f.append("pBlock", r.block ?? "A");
    f.append("pLandmark", r.landmark ?? "2");
    f.append("pPhoto", r.photo ?? "");
    f.append("pOutline", r.outline ?? "");
  }
  for (const [k, v] of Object.entries(extra)) f.set(k, v);
  return f;
}

async function expectRedirect(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (e) {
    const m = (e instanceof Error ? e.message : String(e)).match(/^NEXT_REDIRECT:(.+)$/);
    if (m) return m[1]!;
    throw e;
  }
  throw new Error("expected redirect");
}

const svgOf = (uri: string) =>
  Buffer.from(uri.split(",")[1] ?? "", "base64").toString("utf8");

beforeEach(() => {
  Object.values(M).forEach((v) => {
    if (typeof v === "function" && "mockReset" in v) v.mockReset();
  });
  M.receipts.clear();
  M.getCapabilities.mockResolvedValue({ canManageWarehouse: true });
  M.currentActorId.mockResolvedValue("wh1");
  M.warehouseBlockFindMany.mockResolvedValue([
    { letter: "A", landmarks: [{ number: "2" }] },
  ]);
  M.registerDirectPiecesMany.mockImplementation(async (p: { rows: unknown[] }) => ({
    pieceIds: p.rows.map((_, i) => `piece${i + 1}`),
    slabsFreeAfter: 3,
    areaFreeM2After: 10,
  }));
  M.breakSlabFromBatch.mockImplementation(async (p: { pieces: unknown[] }) => ({
    slabId: "slabX",
    slabLabel: "Плита №21",
    previousStatus: "AVAILABLE",
    pieceIds: p.pieces.map((_, i) => `piece${i + 1}`),
    cancelledReservationId: null,
    slabsFreeAfter: 19,
  }));
  M.pieceFindMany.mockImplementation(
    async (args: { where: { id: { in: string[] } } }) =>
      args.where.id.in.map((id) => ({ id, stoneTypeId: "stone1" })),
  );
  M.photoCreate.mockResolvedValue({ id: "photo1" });
  M.checkMinStockSafe.mockResolvedValue(null);
});

describe("submitBreak — фото и контур куска", () => {
  it("контур + 4 стороны → чертёж с измерениями в куске, Photo(PIECE) привязано", async () => {
    const url = await expectRedirect(() =>
      submitBreak(
        EMPTY,
        fd([
          { sides: "118, 64, 95, 61", photo: PHOTO, outline: serializeOutline(QUAD) },
          {}, // второй кусок — без фото
        ]),
      ),
    );

    // Элёр (в.3): 2 куска из партии = одна плита разбита, а не 2 прямых боя.
    expect(M.registerDirectPiecesMany).not.toHaveBeenCalled();
    const call = M.breakSlabFromBatch.mock.calls[0][0];
    expect(call.pieces).toHaveLength(2);
    expect(call.pieces[0].sidesMm).toEqual([118, 64, 95, 61]);
    const svg = svgOf(call.pieces[0].drawingUrl);
    for (const s of ["118", "64", "95", "61"]) expect(svg).toContain(`>${s}</text>`);
    expect(call.pieces[1].drawingUrl).toBeUndefined();

    expect(M.photoCreate).toHaveBeenCalledTimes(1);
    expect(M.photoCreate.mock.calls[0][0].data).toMatchObject({
      storageKey: PHOTO,
      kind: "PIECE",
      takenById: "wh1",
      stoneTypeId: "stone1",
      pieceId: "piece1",
    });

    expect(url).toMatch(/^\/razbit\?ok=1&action=break&/);
    expect(url).toContain("pieces=2");
    expect(url).not.toMatch(/photoWarn/);
    expect(url).toContain(`r=${MUT}`);
  });

  it("фото без контура (ИИ недоступен) → кусок по размерам, фото всё равно привязано", async () => {
    await expectRedirect(() => submitBreak(EMPTY, fd([{ photo: PHOTO }])));
    // QA C: и один кусок из партии — разбитая плита (её площадь уходит из партии).
    expect(M.registerDirectPiecesMany).not.toHaveBeenCalled();
    const call = M.breakSlabFromBatch.mock.calls[0][0];
    expect(call.pieces[0].drawingUrl).toBeUndefined();
    expect(call.pieces[0].sidesMm).toEqual([118, 64, 118, 64]);
    expect(M.photoCreate).toHaveBeenCalledTimes(1);
  });

  it("контур есть, а сторон не хватает → ошибка на сторонах, ничего не пишется", async () => {
    const state = await submitBreak(
      EMPTY,
      fd([{ sides: "118, 64, , 61", outline: serializeOutline(QUAD) }]),
    );
    expect(state.errors["p-0-sidesMm"]).toMatch(/каждой стороны \(4\)/);
    expect(M.breakSlabFromBatch).not.toHaveBeenCalled();

    const state2 = await submitBreak(
      EMPTY,
      fd([{ sides: "118, 64, 95", outline: serializeOutline(QUAD) }]),
    );
    expect(state2.errors["p-0-sidesMm"]).toBeDefined();
    expect(M.breakSlabFromBatch).not.toHaveBeenCalled();
  });

  it("подменённый ключ фото или битый контур → ошибка фото у куска", async () => {
    const s1 = await submitBreak(EMPTY, fd([{ photo: "https://evil.test/x.jpg" }]));
    expect(s1.errors["p-0-photo"]).toMatch(/Фото не найдено/);
    const s2 = await submitBreak(EMPTY, fd([{ outline: "[1,2" }]));
    expect(s2.errors["p-0-photo"]).toMatch(/Контур/);
    expect(M.breakSlabFromBatch).not.toHaveBeenCalled();
  });

  it("Photo не записалось → кусок сохранён, но экран успеха честный (photoWarn=1)", async () => {
    M.photoCreate.mockRejectedValue(new Error("db photo down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const url = await expectRedirect(() =>
      submitBreak(EMPTY, fd([{ photo: PHOTO }])),
    );
    expect(M.breakSlabFromBatch).toHaveBeenCalledTimes(1);
    expect(url).toMatch(/photoWarn=1/);
    err.mockRestore();
  });

  it("плита: чертёж уходит в breakSlab", async () => {
    M.breakSlab.mockResolvedValue({
      slabId: "slab1",
      slabLabel: "Плита №1",
      previousStatus: "AVAILABLE",
      pieceIds: ["p1"],
      cancelledReservationId: null,
    });
    const url = await expectRedirect(() =>
      submitBreak(
        EMPTY,
        fd(
          [{ sides: "10, 20, 30, 40", outline: serializeOutline(QUAD) }],
          { mode: "slab", slabId: "slab1" },
        ),
      ),
    );
    expect(M.breakSlab.mock.calls[0][0].pieces[0].drawingUrl).toMatch(
      /^data:image\/svg\+xml;base64,/,
    );
    expect(url).toMatch(/action=break/);
  });
});

describe("submitBreak — двойная отправка (mutationId)", () => {
  it("повтор того же боя → тот же экран успеха, второй записи нет", async () => {
    const first = await expectRedirect(() => submitBreak(EMPTY, fd([{}])));
    const second = await expectRedirect(() => submitBreak(EMPTY, fd([{}])));
    expect(second).toBe(first);
    expect(M.breakSlabFromBatch).toHaveBeenCalledTimes(1);
  });

  it("доменная ошибка → заявка снята: исправленный повтор записывается", async () => {
    M.breakSlabFromBatch.mockRejectedValueOnce(
      new BreakError("INSUFFICIENT_REMAINDER", "В партии не осталось свободных плит"),
    );
    const state = await submitBreak(EMPTY, fd([{}]));
    expect(state.errors.form).toMatch(/не осталось/);

    await expectRedirect(() => submitBreak(EMPTY, fd([{}])));
    expect(M.breakSlabFromBatch).toHaveBeenCalledTimes(2);
  });

  it("без mutationId → отказ, запись не идёт", async () => {
    const state = await submitBreak(EMPTY, fd([{}], { mutationId: "" }));
    expect(state.errors.form).toMatch(/обновите/);
    expect(M.breakSlabFromBatch).not.toHaveBeenCalled();
  });
});
