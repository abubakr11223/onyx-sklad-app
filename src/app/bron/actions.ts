"use server";

// S2-A — бронь: server actions (TZ §4.4, §6.6). Логика — в src/lib/reservations.ts
// (переиспользуется будущим Telegram-ботом); здесь только разбор формы,
// стаб-авторизация и маршрутизация ошибок в UI.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCapabilities, currentActorId } from "@/lib/session";
import {
  ReservationError,
  cancelReservation,
  extendReservation,
  findReservationAlternatives,
  reserveBatchVolume,
  reserveUnit,
  type ReservationAlternative,
} from "@/lib/reservations";
import { parsePositiveDecimal, parsePositiveInt } from "@/lib/validators/intake";
import { strOf } from "@/lib/form";
import { ensureFormError } from "@/lib/form-errors";
import { db } from "@/lib/db";
import { checkMinStockSafe } from "@/lib/min-stock-hook";
import { getLocale } from "@/lib/i18n/server";
import bronDict from "@/i18n/bron";
import salesLabels from "@/i18n/sales-labels";

export interface ReserveFormState {
  errors: Record<string, string>;
  /**
   * TZ §7: bron rad etilganda («камень уже занят») — o'xshash AVAILABLE
   * variantlar. Bron o'zi FAIL qoladi; bu faqat suhbatni davom ettirish uchun.
   */
  alternatives: ReservationAlternative[];
}

// A7: строгие парсеры из validators/intake — «12,5» плит и «3x» дней больше не
// молча усекаются parseInt-ом до 12/3, а дают ошибку поля (undefined). Пустое →
// null (срок берётся из конфига; количество проверяется отдельно).

const emptyAlts = (): ReservationAlternative[] => [];

export async function createReservation(
  _prev: ReserveFormState,
  formData: FormData,
): Promise<ReserveFormState> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  // R2 — DEFENSE-IN-DEPTH: бронь доступна OWNER/MANAGER (canReserve). Прямой POST
  // склада/партнёра блокируется на сервере, не только скрытием UI.
  const locale = await getLocale();
  const t = bronDict[locale];
  const formCheck = salesLabels[locale].formCheck;
  const caps = await getCapabilities();
  if (!caps.canReserve) {
    return {
      errors: { form: t.errNoAccess },
      alternatives: emptyAlts(),
    };
  }

  const str = strOf(formData);

  // "SLAB:<id>" | "PIECE:<id>" | "BATCH:<id>" | "PATTERN:<id>" (ТЗ №19 B2)
  const target = str("target");
  const daysRaw = parsePositiveInt(str("days"));

  const errors: Record<string, string> = {};
  const [targetKind, targetId] = target.split(":", 2);
  if (!targetId || !["SLAB", "PIECE", "BATCH", "PATTERN"].includes(targetKind)) {
    errors.target = t.errTarget;
  }
  // ТЗ №19 B2 — клиент из справочника (ТЗ №11): бронь попадает в его карточку.
  const clientId = str("clientId");
  const client = clientId
    ? await db.client.findUnique({
        where: { id: clientId },
        select: { id: true, name: true, phone: true },
      })
    : null;
  if (!client) {
    errors.customerName = t.errClient;
  }
  const customerName = client?.name ?? "";
  const customerContact = client?.phone ?? null;
  if (daysRaw === undefined) {
    errors.days = t.errDays;
  }

  let qtySlabs: number | null = null;
  let qtyAreaM2: number | null = null;
  const isVolume = targetKind === "BATCH" || targetKind === "PATTERN";
  if (isVolume) {
    const qs = parsePositiveInt(str("qtySlabs"));
    const qa = parsePositiveDecimal(str("qtyAreaM2"));
    if (qs === undefined) errors.qtySlabs = t.errSlabsInt;
    if (qa === undefined) errors.qtyAreaM2 = t.errAreaNum;
    qtySlabs = qs ?? null;
    qtyAreaM2 = qa ?? null;
    // ТЗ №19 B2 — «Сколько плит» обязательно (м² — дополнительно).
    if (qtySlabs === null && !errors.qtySlabs) {
      errors.qtySlabs = salesLabels[locale].res.slabsHowMany;
    }
  }

  if (Object.keys(errors).length > 0) {
    return { errors: ensureFormError(errors, formCheck), alternatives: emptyAlts() };
  }

  const managerId = await currentActorId();
  if (!managerId) {
    return {
      errors: { form: t.errManager },
      alternatives: emptyAlts(),
    };
  }

  try {
    if (isVolume) {
      const pattern =
        targetKind === "PATTERN"
          ? await db.batchPattern.findUnique({
              where: { id: targetId },
              select: { id: true, batchId: true },
            })
          : null;
      if (targetKind === "PATTERN" && !pattern) {
        throw new ReservationError("NOT_FOUND", t.errPatternGone);
      }
      await reserveBatchVolume({
        batchId: pattern?.batchId ?? targetId,
        batchPatternId: pattern?.id ?? null,
        clientId: client?.id ?? null,
        qtySlabs,
        qtyAreaM2,
        customerName,
        customerContact,
        days: daysRaw ?? null,
        managerId,
        locale,
      });
    } else {
      await reserveUnit({
        targetType: targetKind as "SLAB" | "PIECE",
        unitId: targetId,
        customerName,
        customerContact,
        clientId: client?.id ?? null,
        days: daysRaw ?? null,
        managerId,
        locale,
      });
    }
  } catch (e) {
    if (e instanceof ReservationError) {
      // Поле — из ReservationError.field (текст локализован, его не парсим).
      const field =
        e.code === "VALIDATION" && e.field
          ? e.field
          : e.code === "VOLUME_EXCEEDED"
            ? "qtySlabs"
            : "form";

      // §7: only when the stone/volume is unavailable — suggest similar stock.
      // Failure itself is unchanged (no auto-reserve of an alternative).
      let alternatives: ReservationAlternative[] = emptyAlts();
      if (
        (e.code === "UNIT_UNAVAILABLE" || e.code === "VOLUME_EXCEEDED") &&
        targetId &&
        (targetKind === "SLAB" ||
          targetKind === "PIECE" ||
          targetKind === "BATCH")
      ) {
        try {
          alternatives = await findReservationAlternatives({
            targetType: targetKind,
            unitId: targetId,
            // Match /poisk aa1b517 gate — never leak exact place/free if false.
            canSeeExactRemainder: caps.canSeeExactRemainder,
            locale,
          });
        } catch {
          // Alternatives are best-effort; the refusal message still stands.
          alternatives = emptyAlts();
        }
      }

      return {
        errors: ensureFormError({ [field]: e.message }, formCheck),
        alternatives,
      };
    }
    throw e;
  }

  // ТЗ №20 C — бронь уменьшает свободный остаток: проверить порог вида.
  await checkMinStockSafe(
    isVolume
      ? targetKind === "PATTERN"
        ? { batchPatternIds: [targetId] }
        : { batchIds: [targetId] }
      : targetKind === "SLAB"
        ? { slabIds: [targetId] }
        : { pieceIds: [targetId] },
  );

  redirect("/bron?ok=1");
}

export async function cancelReservationAction(formData: FormData): Promise<void> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const locale = await getLocale();
  const t = bronDict[locale];
  // R2 — DEFENSE-IN-DEPTH: снятие брони тоже требует canReserve (OWNER/MANAGER).
  if (!(await getCapabilities()).canReserve) {
    redirect(`/bron?err=${encodeURIComponent(t.errNoAccess)}`);
  }

  const id = String(formData.get("reservationId") ?? "");
  if (!id) redirect("/bron");

  const managerId = await currentActorId();
  if (!managerId) {
    redirect(`/bron?err=${encodeURIComponent(t.errManager)}`);
  }

  let errMsg: string | null = null;
  try {
    await cancelReservation(id, managerId, locale);
  } catch (e) {
    if (e instanceof ReservationError) errMsg = e.message;
    else throw e;
  }

  if (errMsg) redirect(`/bron?err=${encodeURIComponent(errMsg)}`);
  // ТЗ №20 C — бронь снята, остаток вырос: снять пометку «мало», если выше порога.
  await checkMinStockSafe({ reservationIds: [id] });
  redirect("/bron?cancelled=1");
}

/**
 * «Продлить» на /bron: новый день срока из date-picker. Права — как у снятия
 * (canReserve на входе; в lib — только её менеджер или владелец).
 */
export async function extendReservationAction(formData: FormData): Promise<void> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const locale = await getLocale();
  const t = bronDict[locale];
  if (!(await getCapabilities()).canReserve) {
    redirect(`/bron?err=${encodeURIComponent(t.errNoAccess)}`);
  }

  const id = String(formData.get("reservationId") ?? "");
  if (!id) redirect("/bron");

  const managerId = await currentActorId();
  if (!managerId) {
    redirect(`/bron?err=${encodeURIComponent(t.errManager)}`);
  }

  let errMsg: string | null = null;
  try {
    await extendReservation({
      id,
      byUserId: managerId,
      newDate: String(formData.get("newDate") ?? ""),
      locale,
    });
  } catch (e) {
    if (e instanceof ReservationError) errMsg = e.message;
    else throw e;
  }

  if (errMsg) redirect(`/bron?err=${encodeURIComponent(errMsg)}`);
  redirect("/bron?extended=1");
}
