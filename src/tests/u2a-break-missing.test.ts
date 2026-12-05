// U2-A — «Разбить»: «Продолжить» не молчит. Первое пустое обязательное поле
// по порядку экрана → сообщение + id для фокуса.
import { describe, expect, it } from "vitest";
import {
  breakRenderedKeys,
  firstMissingBreakField,
  type BreakMissingInput,
  type BreakMissingPiece,
  type BreakMissingMessages,
} from "@/app/razbit/break-form-errors";

const MSG: BreakMissingMessages = {
  slab: "slab",
  batch: "batch",
  pattern: "pattern",
  length: "length",
  width: "width",
  block: "block",
  sides: (n) => `sides ${n}`,
  cause: "cause",
};

const piece: BreakMissingPiece = { len: "118", width: "64", block: "A", outlineSides: null };

const full: BreakMissingInput = {
  mode: "direct",
  slabId: "",
  batchId: "b1",
  batchHasPatterns: false,
  batchPatternId: "",
  pieces: [piece],
  breakCause: "TRANSPORT",
};

describe("firstMissingBreakField", () => {
  it("всё заполнено → null", () => {
    expect(firstMissingBreakField(full, MSG)).toBeNull();
    expect(
      firstMissingBreakField({ ...full, mode: "slab", slabId: "s1", batchId: "" }, MSG),
    ).toBeNull();
  });

  it("плита не выбрана (режим плиты) → slabId", () => {
    expect(
      firstMissingBreakField({ ...full, mode: "slab", batchId: "" }, MSG),
    ).toEqual({ key: "slabId", fieldId: "slabId", message: "slab" });
  });

  it("партия → узор (если у партии узоры)", () => {
    expect(firstMissingBreakField({ ...full, batchId: "" }, MSG)?.key).toBe("batchId");
    expect(
      firstMissingBreakField({ ...full, batchHasPatterns: true }, MSG),
    ).toEqual({ key: "batchPatternId", fieldId: "batchPatternId", message: "pattern" });
    expect(
      firstMissingBreakField(
        { ...full, batchHasPatterns: true, batchPatternId: "p1" },
        MSG,
      ),
    ).toBeNull();
  });

  it("куски по порядку: длина → ширина → стороны контура → блок", () => {
    const at = (p: Partial<BreakMissingPiece>) =>
      firstMissingBreakField({ ...full, pieces: [piece, { ...piece, ...p }] }, MSG);
    expect(at({ len: " " })).toEqual({
      key: "p-1-boundingLengthMm",
      fieldId: "pBoundLen-1",
      message: "length",
    });
    expect(at({ width: "" })).toEqual({
      key: "p-1-boundingWidthMm",
      fieldId: "pBoundWidth-1",
      message: "width",
    });
    expect(at({ outlineSides: ["40", "", "30"] })).toEqual({
      key: "p-1-sidesMm",
      fieldId: "pSide-1-2",
      message: "sides 3",
    });
    expect(at({ block: "" })).toEqual({
      key: "p-1-block",
      fieldId: "locBlock-1",
      message: "block",
    });
    expect(at({ outlineSides: ["40", "50", "30"] })).toBeNull();
  });

  it("причина — последней", () => {
    expect(firstMissingBreakField({ ...full, breakCause: "" }, MSG)).toEqual({
      key: "breakCause",
      fieldId: "breakCause",
      message: "cause",
    });
    // Пустая длина важнее пустой причины (порядок экрана).
    expect(
      firstMissingBreakField(
        { ...full, breakCause: "", pieces: [{ ...piece, len: "" }] },
        MSG,
      )?.key,
    ).toBe("p-0-boundingLengthMm");
  });
});

describe("breakRenderedKeys — прямой бой", () => {
  it("batchId и batchPatternId рисуются у полей (не в общем списке)", () => {
    const keys = breakRenderedKeys({ mode: "direct", soldPart: false, pieceRowCount: 1 });
    expect(keys).toContain("batchId");
    expect(keys).toContain("batchPatternId");
  });
});
