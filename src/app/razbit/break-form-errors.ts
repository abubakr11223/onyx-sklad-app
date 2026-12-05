// BreakForm error surface — leftovers for unmounted soldPart / unknown keys.

import {
  leftoverErrorMessages,
  orderedErrorMessages,
} from "@/lib/form-errors";

/** Static preferred keys (piece rows are dynamic p-${i}-*). */
export const BREAK_FORM_STATIC_KEYS = [
  "form",
  "pieces",
  "slabId",
  "batchId",
  "breakCause",
  "soldCustomerName",
  "soldPrice",
] as const;

const PIECE_FIELDS = [
  "kind",
  "boundingLengthMm",
  "boundingWidthMm",
  "thicknessMm",
  "areaM2",
  "block",
  "landmark",
  "sidesMm",
  "photo",
] as const;

/**
 * Keys currently claimed by mounted Fields (depends on mode / soldPart / rows).
 */
export function breakRenderedKeys(args: {
  mode: "slab" | "direct";
  soldPart: boolean;
  pieceRowCount: number;
}): string[] {
  const keys: string[] = ["form", "pieces", "breakCause"];
  if (args.mode === "slab") {
    keys.push("slabId");
    if (args.soldPart) {
      keys.push("soldCustomerName", "soldPrice");
    }
  } else {
    keys.push("batchId", "batchPatternId");
  }
  for (let i = 0; i < args.pieceRowCount; i++) {
    for (const f of PIECE_FIELDS) {
      keys.push(`p-${i}-${f}`);
    }
  }
  return keys;
}

/** Messages for keys not on currently mounted fields (soldPart edge, drift). */
export function breakLeftoverItems(
  errors: Readonly<Record<string, string | undefined>>,
  rendered: readonly string[],
): string[] {
  return leftoverErrorMessages(errors, rendered);
}

/** Full ordered list for tests / optional top banner. */
export function breakErrorItems(
  errors: Readonly<Record<string, string | undefined>>,
): string[] {
  return orderedErrorMessages(errors, BREAK_FORM_STATIC_KEYS);
}

// ── U2 — «Продолжить» не уходит молча на подтверждение с пустыми полями ──

export interface BreakMissingPiece {
  len: string;
  width: string;
  block: string;
  /** Есть контур от ИИ — длины его сторон обязательны. */
  outlineSides: string[] | null;
}

export interface BreakMissingInput {
  mode: "slab" | "direct";
  slabId: string;
  batchId: string;
  /** У выбранной партии есть узоры → узор обязателен. */
  batchHasPatterns: boolean;
  batchPatternId: string;
  pieces: BreakMissingPiece[];
  breakCause: string;
}

export interface BreakMissingMessages {
  slab: string;
  batch: string;
  pattern: string;
  length: string;
  width: string;
  block: string;
  sides: (n: number) => string;
  cause: string;
}

export interface BreakMissing {
  /** Ключ ошибки поля (тот же, что у сервера). */
  key: string;
  /** id элемента для фокуса. */
  fieldId: string;
  message: string;
}

/**
 * Первое пустое обязательное поле по порядку экрана: что разбиваем → узор →
 * куски (длина, ширина, стороны контура, блок) → причина. null — можно на
 * подтверждение (форматы и остаток проверяет сервер).
 */
export function firstMissingBreakField(
  input: BreakMissingInput,
  msg: BreakMissingMessages,
): BreakMissing | null {
  if (input.mode === "slab") {
    if (!input.slabId) return { key: "slabId", fieldId: "slabId", message: msg.slab };
  } else {
    if (!input.batchId) return { key: "batchId", fieldId: "batchId", message: msg.batch };
    if (input.batchHasPatterns && !input.batchPatternId) {
      return { key: "batchPatternId", fieldId: "batchPatternId", message: msg.pattern };
    }
  }
  for (let i = 0; i < input.pieces.length; i++) {
    const p = input.pieces[i];
    if (!p.len.trim()) {
      return { key: `p-${i}-boundingLengthMm`, fieldId: `pBoundLen-${i}`, message: msg.length };
    }
    if (!p.width.trim()) {
      return { key: `p-${i}-boundingWidthMm`, fieldId: `pBoundWidth-${i}`, message: msg.width };
    }
    if (p.outlineSides) {
      const empty = p.outlineSides.findIndex((x) => !x.trim());
      if (empty >= 0) {
        return {
          key: `p-${i}-sidesMm`,
          fieldId: `pSide-${i}-${empty + 1}`,
          message: msg.sides(p.outlineSides.length),
        };
      }
    }
    if (!p.block.trim()) {
      return { key: `p-${i}-block`, fieldId: `locBlock-${i}`, message: msg.block };
    }
  }
  if (!input.breakCause) {
    return { key: "breakCause", fieldId: "breakCause", message: msg.cause };
  }
  return null;
}
