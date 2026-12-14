"use server";

// «Разбить камень» — server actions (TZ §5.5, §5.6, §6.4).
// Тонкий слой: чтение формы + чистая валидация (src/lib/breaking.ts) +
// вызов доменной логики. Вся запись боя — одной транзакцией внутри breaking.ts.
//
// Сюда же влился «Бой по фото» (/singan): у каждого куска может быть фото и
// контур (photo-actions.ts → outlinePiecePhoto). Контур с измеренными сторонами
// становится чертежом куска (Piece.drawingUrl, внутри той же транзакции), фото —
// записью Photo(PIECE) сразу после неё. Двойная отправка гасится квитанцией
// mutationId (break-receipt.ts), как раньше в «Бое по фото».

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { purgeRouterCache } from "@/lib/router-cache";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import {
  BreakError,
  breakSlab,
  breakSlabFromBatch,
  parseBreakCause,
  parsePieceRow,
  splitSlab,
  type BreakCause,
  type PieceInput,
  type RawPieceRow,
} from "@/lib/breaking";
import { parsePositiveDecimal } from "@/lib/validators/intake";
import { strOf, allOf } from "@/lib/form";
import { findUnknownLocations } from "@/lib/warehouse-grid";
import { ensureFormError } from "@/lib/form-errors";
import { checkMinStockSafe } from "@/lib/min-stock-hook";
import { parseMutationId } from "@/lib/intake-receipt";
import {
  isPiecePhotoKey,
  outlineDrawingDataUri,
  parseOutline,
} from "@/lib/piece-outline";
import { claimBreak, completeBreak, releaseBreak } from "./break-receipt";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import razbit from "@/i18n/razbit";
import shapeDict from "@/i18n/shape";
import { parseShapeInput, pieceFieldsFromShape, resolveShapeInput } from "@/lib/razbit-shape-plan";

export type BreakFormErrors = Record<string, string>;

export interface BreakFormState {
  errors: BreakFormErrors;
}

/** Строка формы: поля куска + фото и контур (скрытые поля, могут быть пусты). */
interface FormPieceRow extends RawPieceRow {
  photoKey: string;
  outline: string;
  /** Тендер T-18: JSON формы по сторонам и углам или пусто. */
  shape: string;
}

function readPieceRows(formData: FormData): FormPieceRow[] {
  const all = allOf(formData);
  const kinds = all("pKind");
  const sides = all("pSides");
  const lens = all("pBoundLen");
  const widths = all("pBoundWidth");
  const thicknesses = all("pThickness");
  const areas = all("pArea");
  const blocks = all("pBlock");
  const landmarks = all("pLandmark");
  const photos = all("pPhoto");
  const outlines = all("pOutline");
  const shapes = all("pShape");
  return kinds.map((kind, i) => ({
    kind,
    sidesMm: sides[i] ?? "",
    boundingLengthMm: lens[i] ?? "",
    boundingWidthMm: widths[i] ?? "",
    thicknessMm: thicknesses[i] ?? "",
    areaM2: areas[i] ?? "",
    block: blocks[i] ?? "",
    landmark: landmarks[i] ?? "",
    photoKey: (photos[i] ?? "").trim(),
    outline: outlines[i] ?? "",
    shape: shapes[i] ?? "",
  }));
}

interface ParsedRows {
  pieces: PieceInput[];
  /** Ключ фото для каждого куска (выровнено с pieces), "" — без фото. */
  photoKeys: string[];
}

function parseRows(
  rows: FormPieceRow[],
  errors: BreakFormErrors,
  locale: Locale,
): ParsedRows {
  const m = razbit[locale];
  const pieces: PieceInput[] = [];
  const photoKeys: string[] = [];
  if (rows.length === 0) {
    errors.pieces = m.errNoPieces;
    return { pieces, photoKeys };
  }
  rows.forEach((row, i) => {
    const parsed = parsePieceRow(row, locale);
    const outline = parseOutline(row.outline);
    const rowErrors: Record<string, string> = parsed.ok ? {} : { ...parsed.errors };

    if (row.photoKey && !isPiecePhotoKey(row.photoKey)) {
      rowErrors.photo = m.errPhotoMissing;
    }
    if (outline === "invalid") {
      rowErrors.photo = m.errOutlineBroken;
    }
    // Есть контур → нужна длина КАЖДОЙ его стороны (номера — как на чертеже).
    let drawingUrl: string | null = null;
    if (Array.isArray(outline)) {
      const sides = parsed.ok ? parsed.data.sidesMm : null;
      if (
        row.sidesMm.trim() === "" ||
        rowErrors.sidesMm ||
        !sides ||
        sides.length !== outline.length
      ) {
        rowErrors.sidesMm = m.errSidesForOutline(outline.length);
      } else {
        drawingUrl = outlineDrawingDataUri(outline, sides);
      }
    }

    // Тендер T-18 — форма по сторонам и углам: габарит, стороны и площадь
    // берутся из построенного контура (сервер пересчитывает сам).
    let shaped: Partial<PieceInput> = {};
    if (row.shape.trim() !== "") {
      const resolved = resolveShapeInput(parseShapeInput(row.shape));
      if (!resolved.ok || !resolved.shape) {
        rowErrors.shape = shapeDict[locale].dom.badShape;
      } else {
        shaped = { shape: resolved.shape, ...pieceFieldsFromShape(resolved.shape.points) };
      }
    }

    if (parsed.ok && Object.keys(rowErrors).length === 0) {
      const data = { ...parsed.data, ...shaped };
      pieces.push(drawingUrl ? { ...data, drawingUrl } : data);
      photoKeys.push(row.photoKey);
    } else {
      for (const [field, msg] of Object.entries(rowErrors)) {
        errors[`p-${i}-${field}`] = msg;
      }
    }
  });
  return { pieces, photoKeys };
}

/** Итог доменной записи — для фото, квитанции и экрана успеха. */
interface BreakOutcome {
  action: "break" | "split" | "direct";
  label: string | null;
  pieceIds: string[];
  cancelledReservationId: string | null;
  minStock: Parameters<typeof checkMinStockSafe>[0];
}

/**
 * Фото кусков — записи Photo(PIECE) после транзакции боя (как было в «Бое по
 * фото»): сбой фото не откатывает кусок. Возвращает false, если хоть одно фото
 * не легло — тогда экран успеха честно скажет об этом (photoWarn).
 */
async function attachPiecePhotos(
  pieceIds: string[],
  photoKeys: string[],
  byUserId: string,
): Promise<boolean> {
  const pairs = pieceIds
    .map((pieceId, i) => ({ pieceId, storageKey: photoKeys[i] ?? "" }))
    .filter((p) => p.storageKey !== "");
  if (pairs.length === 0) return true;
  try {
    const owners = await db.piece.findMany({
      where: { id: { in: pairs.map((p) => p.pieceId) } },
      select: { id: true, stoneTypeId: true },
    });
    const stoneOf = new Map(owners.map((o) => [o.id, o.stoneTypeId]));
    const takenAt = new Date();
    for (const p of pairs) {
      await db.photo.create({
        data: {
          storageKey: p.storageKey,
          kind: "PIECE",
          takenAt,
          takenById: byUserId,
          stoneTypeId: stoneOf.get(p.pieceId) ?? null,
          pieceId: p.pieceId,
        },
      });
    }
    return true;
  } catch (err) {
    console.error("[razbit] фото куска не записалось (кусок сохранён):", err);
    return false;
  }
}

export async function submitBreak(
  _prev: BreakFormState,
  formData: FormData,
): Promise<BreakFormState> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const locale = await getLocale();
  const m = razbit[locale];
  // R2 — DEFENSE-IN-DEPTH: бой/распил делает склад (canManageWarehouse:
  // OWNER/WAREHOUSE). TZ §3: MANAGER складом не управляет. Прямой POST блокируется.
  if (!(await getCapabilities()).canManageWarehouse) {
    return { errors: { form: m.errDenied } };
  }

  const str = strOf(formData);
  const mode = str("mode");
  const errors: BreakFormErrors = {};
  const { pieces, photoKeys } = parseRows(readPieceRows(formData), errors, locale);

  // ТЗ №17 §6 — локация куска только из карты склада (свободный ввод убран).
  for (const u of await findUnknownLocations(pieces)) {
    errors[`p-${u.index}-${u.reason}`] =
      u.reason === "block"
        ? m.errUnknownBlock(u.block)
        : m.errUnknownLandmark(u.block, u.landmark);
  }

  // TZ §5.6 — cause required.
  const causeParsed = parseBreakCause(str("breakCause"), str("breakCauseNote"), locale);
  if (!causeParsed.ok) {
    errors.breakCause = causeParsed.message;
  }

  // Один логический бой = один mutationId (клиентский UUID). Пусто/мусор →
  // отказ: серверный id молча отключил бы защиту от дубля при повторе.
  const mutationId = parseMutationId(formData.get("mutationId"));
  if (!mutationId) {
    errors.form = m.errStale;
  }

  const byUserId = await currentActorId();
  if (!byUserId) {
    return { errors: { form: m.errNoActor } };
  }

  let run: (cause: BreakCause) => Promise<BreakOutcome>;
  if (mode === "slab") {
    const slabId = str("slabId");
    if (!slabId) errors.slabId = m.errPickSlab;

    // «Часть ушла клиенту / в изделие» ⇒ это распил (TZ §6.4 случай Б).
    const hasSoldPart = formData.get("soldPart") === "1";
    let soldCustomerName = "";
    let soldPrice: number | null = null;
    if (hasSoldPart) {
      soldCustomerName = str("soldCustomerName");
      if (!soldCustomerName) {
        errors.soldCustomerName = m.errSoldTo;
      }
      const parsedPrice = parsePositiveDecimal(str("soldPrice"));
      if (parsedPrice === undefined) {
        errors.soldPrice = m.errSoldPrice;
      } else {
        soldPrice = parsedPrice;
      }
    }

    run = async (cause) => {
      const result = hasSoldPart
        ? await splitSlab({
            slabId,
            soldPart: { customerName: soldCustomerName, price: soldPrice },
            remainderPieces: pieces,
            byUserId,
            cause,
            locale,
          })
        : await breakSlab({ slabId, pieces, byUserId, cause, locale });
      return {
        action: hasSoldPart ? "split" : "break",
        label: result.slabLabel,
        pieceIds: result.pieceIds,
        cancelledReservationId: result.cancelledReservationId,
        // ТЗ №20 C — плита ушла в бой/распил: проверить порог вида.
        minStock: { slabIds: [slabId] },
      };
    };
  } else if (mode === "direct") {
    const batchId = str("batchId");
    if (!batchId) errors.batchId = m.errPickBatch;
    // ТЗ №19 B3 — узор (обязательность проверяет breaking.ts по партии).
    const batchPatternId = str("batchPatternId") || null;

    run = async (cause) => {
      // Элёр (в.3): одна плита из партии → N кусков, у каждого свой размер:
      // выделяем плиту и бьём её — −1 плита, а не −N.
      // QA C: и при ОДНОМ куске — прямой бой списывал плиту, но только площадь
      // куска, и свободные м² партии завышались («0 плит / 33,66 м²»).
      const result = await breakSlabFromBatch({
        pieces,
        batchId,
        batchPatternId,
        byUserId,
        cause,
        locale,
      });
      return {
        action: "break",
        label: result.slabLabel,
        pieceIds: result.pieceIds,
        cancelledReservationId: null,
        // ТЗ №20 C — бой из партии списывает плиту: проверить порог вида.
        minStock: { batchIds: [batchId] },
      };
    };
  } else {
    return { errors: { form: m.errMode } };
  }

  if (Object.keys(errors).length > 0 || !causeParsed.ok || !mutationId) {
    return { errors: ensureFormError(errors, undefined, locale) };
  }

  // ── Идемпотентность: двойное касание не должно записать бой дважды ──
  const claim = await claimBreak(db, { mutationId, userId: byUserId });
  if (claim.status === "done") redirect(claim.result.successUrl, RedirectType.replace);
  if (claim.status === "in_flight") {
    return {
      errors: { form: m.errInFlight },
    };
  }

  let outcome: BreakOutcome;
  try {
    outcome = await run(causeParsed.cause);
  } catch (e) {
    // Заявку снимаем — иначе исправленный повтор с тем же mutationId
    // навсегда считался бы дублем и бой не записался бы никогда.
    await releaseBreak(db, mutationId);
    if (e instanceof BreakError) {
      return { errors: { form: e.message } };
    }
    throw e;
  }

  const photosSaved = await attachPiecePhotos(outcome.pieceIds, photoKeys, byUserId);
  const url = successUrl({
    action: outcome.action,
    label: outcome.label,
    pieceCount: outcome.pieceIds.length,
    cancelledReservationId: outcome.cancelledReservationId,
    causeLabel: causeParsed.cause.labelRu,
    photoWarn: !photosSaved,
    mutationId,
  });

  // Квитанция закрывается ПОСЛЕ записи: повтор покажет тот же экран, а не
  // запишет второй бой. Сбой отметки не откатывает бой — он уже записан.
  try {
    await completeBreak(db, {
      mutationId,
      entityId: outcome.pieceIds[0] ?? mutationId,
      result: { successUrl: url },
    });
  } catch (err) {
    console.error("[razbit] квитанцию не удалось закрыть (бой записан):", err);
  }

  await checkMinStockSafe(outcome.minStock);
  // «Назад» после записи не должен показывать форму из кэша роутера (плита
  // уже разбита / партия уже принята): кэш сбрасываем, а запись истории с
  // формой заменяем итогом.
  purgeRouterCache("/razbit");
  redirect(url, RedirectType.replace);
}

function successUrl(args: {
  action: string;
  label: string | null;
  pieceCount: number;
  cancelledReservationId: string | null;
  causeLabel: string;
  photoWarn: boolean;
  /** Ключ формы на странице: новый успех → свежая форма с новым mutationId. */
  mutationId: string;
}): string {
  const params = new URLSearchParams({
    ok: "1",
    action: args.action,
    pieces: String(args.pieceCount),
    cause: args.causeLabel,
  });
  if (args.label) params.set("label", args.label);
  if (args.cancelledReservationId) params.set("reserveCancelled", "1");
  // Никогда не «чистый ok», если фото не легло — зелёный баннер не врёт.
  if (args.photoWarn) params.set("photoWarn", "1");
  params.set("r", args.mutationId);
  return `/razbit?${params.toString()}`;
}
