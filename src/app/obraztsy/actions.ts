"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { notifyWarehouseSafe } from "@/lib/shipment-notify-hook";
import { checkMinStockSafe } from "@/lib/min-stock-hook";
import {
  returnSample,
  extendSampleDueDate,
  sellSample,
  issueSample,
} from "@/lib/samples";
import { strOf } from "@/lib/form";
import type { IssueSampleFormState } from "./issue-sample-state";
import { validateSellSampleFields } from "./sell-sample-state";
import type { SellSampleFormState } from "./sell-sample-state";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import obraztsyDict from "@/i18n/obraztsy";
import common from "@/i18n/common";
import salesLabels from "@/i18n/sales-labels";

function revalidateSamples() {
  revalidatePath("/obraztsy");
  revalidatePath("/klienty");
  revalidatePath("/prodazha");
  revalidatePath("/poisk");
}

/**
 * Field errors that must also surface as `errors.form` (or step-4 list).
 * SaleForm historically only rendered conflict + errors.form — clientId /
 * returnDueDate-only returns were silent (TZ14 BUG-01 warehouse demo).
 * Local helper — not exported (would break "use server" export rules).
 */
function failFields(
  fieldErrors: Record<string, string>,
  locale: Locale = "ru",
): IssueSampleFormState {
  const first = Object.values(fieldErrors)[0] ?? salesLabels[locale].formCheck;
  return {
    errors: { ...fieldErrors, form: fieldErrors.form ?? first },
    conflict: null,
  };
}

export async function returnSampleAction(formData: FormData): Promise<void> {
  const locale = await getLocale();
  const t = obraztsyDict[locale];
  const caps = await getCapabilities();
  if (!caps.canSell) redirect("/obraztsy?err=" + encodeURIComponent(common[locale].noAccess));
  const managerId = await currentActorId();
  if (!managerId) redirect("/obraztsy?err=" + encodeURIComponent(t.errNoManager));
  const sampleId = String(formData.get("sampleId") ?? "").trim();
  const res = await returnSample({ sampleId, managerId, locale });
  if (!res.ok) redirect("/obraztsy?err=" + encodeURIComponent(res.error.message));
  // ТЗ №20 C — образец вернулся: пересчитать порог (снять «мало»).
  await checkMinStockSafe({ sampleIds: [sampleId] });
  revalidateSamples();
  redirect("/obraztsy?ok=returned");
}

export async function extendSampleAction(formData: FormData): Promise<void> {
  const locale = await getLocale();
  const t = obraztsyDict[locale];
  const caps = await getCapabilities();
  if (!caps.canSell) redirect("/obraztsy?err=" + encodeURIComponent(common[locale].noAccess));
  const managerId = await currentActorId();
  if (!managerId) redirect("/obraztsy?err=" + encodeURIComponent(t.errNoManager));
  const sampleId = String(formData.get("sampleId") ?? "").trim();
  const raw = String(formData.get("returnDueDate") ?? "").trim();
  const returnDueDate = new Date(`${raw}T23:59:59.999+05:00`);
  const res = await extendSampleDueDate({ sampleId, managerId, returnDueDate, locale });
  if (!res.ok) redirect("/obraztsy?err=" + encodeURIComponent(res.error.message));
  revalidateSamples();
  redirect("/obraztsy?ok=extended");
}

/**
 * Продажа образца (useActionState в SellSampleForm).
 * W1-T2: раньше цена шла через Number(replace(",", ".")) — «1,500» → 1.5
 * (занижение в 1000×, утекало в сводку и долги). Теперь валидация через
 * validateSellSampleFields — тот же parseBoundedDecimal/семантика, что у
 * главной формы продажи (validateSalePayment). Валюта и способ оплаты
 * обязательны — БЕЗ тихого дефолта в UZS/CASH.
 * Failure → state с errors.form (форма держит введённые значения),
 * success → redirect /obraztsy?ok=sold.
 */
export async function sellSampleAction(
  _prev: SellSampleFormState,
  formData: FormData,
): Promise<SellSampleFormState> {
  const locale = await getLocale();
  const t = obraztsyDict[locale];
  const caps = await getCapabilities();
  if (!caps.canSell) {
    return failFields({ form: t.errSellNoAccess }, locale);
  }
  const managerId = await currentActorId();
  if (!managerId) {
    return failFields({ form: t.errNoManager }, locale);
  }
  const str = strOf(formData);
  const sampleId = str("sampleId");
  if (!sampleId) {
    return failFields({ form: t.errNotFoundRefresh }, locale);
  }
  const v = validateSellSampleFields({
    price: str("price"),
    currency: str("currency"),
    paymentMethod: str("paymentMethod"),
  }, locale);
  if (!v.ok) {
    return failFields(v.errors, locale);
  }
  const res = await sellSample({
    sampleId,
    managerId,
    price: v.data.price,
    paymentMethod: v.data.paymentMethod,
    currency: v.data.currency,
    // ru — прежний набор аргументов (sell-sample-action.test сверяет его точно).
    ...(locale === "ru" ? {} : { locale }),
  });
  if (!res.ok) {
    if (res.error.code === "CONFLICT" || res.error.code === "NOT_ACTIVE") {
      return { errors: {}, conflict: res.error.message };
    }
    return failFields({ form: res.error.message }, locale);
  }
  // ТЗ №20 C — продажа образца: проверить порог вида.
  await checkMinStockSafe({ sampleIds: [sampleId] });
  revalidateSamples();
  redirect("/obraztsy?ok=sold");
}

/**
 * Issue sample from sale form (prodazha).
 * Success → redirect /obraztsy (Sample row status ACTIVE).
 * Failure → always populates errors.form (and field keys) so step-4 is never silent.
 */
export async function issueSampleAction(
  _prev: IssueSampleFormState,
  formData: FormData,
): Promise<IssueSampleFormState> {
  const locale = await getLocale();
  const t = obraztsyDict[locale];
  const ts = salesLabels[locale].sample;
  const caps = await getCapabilities();
  if (!caps.canSell) {
    return failFields({ form: t.errIssueNoAccess }, locale);
  }
  const managerId = await currentActorId();
  if (!managerId) {
    return failFields({ form: t.errNoManager }, locale);
  }
  const str = strOf(formData);
  const mode = str("mode");
  const fieldErrors: Record<string, string> = {};

  const clientId = str("clientId");
  if (!clientId) {
    fieldErrors.clientId = ts.pickClient;
  }
  const dueRaw = str("returnDueDate");
  if (!dueRaw) {
    fieldErrors.returnDueDate = ts.dueRequired;
  }
  let returnDueDate: Date | null = null;
  if (dueRaw) {
    returnDueDate = new Date(`${dueRaw}T23:59:59.999+05:00`);
    if (Number.isNaN(returnDueDate.getTime())) {
      fieldErrors.returnDueDate = t.errBadDue;
      returnDueDate = null;
    }
  }

  const depositRaw = str("depositAmount");
  let depositAmount: number | null = null;
  let depositCurrency: "UZS" | "USD" | null = null;
  if (depositRaw) {
    depositAmount = Number(depositRaw.replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(depositAmount) || depositAmount <= 0) {
      fieldErrors.depositAmount = t.errDeposit;
      depositAmount = null;
    } else {
      const cur = str("depositCurrency");
      depositCurrency = cur === "USD" ? "USD" : "UZS";
    }
  }

  // Map sale form modes → Sample.targetType (SaleTarget: SLAB|PIECE|BATCH_VOLUME).
  let targetType: "SLAB" | "PIECE" | "BATCH_VOLUME" | null = null;
  if (mode === "SLAB" || mode === "PIECE") {
    targetType = mode;
  } else if (
    mode === "BATCH_VOLUME" ||
    mode === "WHOLE_BATCH" ||
    mode === "PATTERN_VOLUME"
  ) {
    targetType = "BATCH_VOLUME";
  } else {
    fieldErrors.form = t.errUnknownType;
  }

  const unitId = str("unitId") || undefined;
  let batchId = str("batchId") || undefined;
  const batchPatternId =
    mode === "PATTERN_VOLUME" ? str("batchPatternId") || null : null;

  if (mode === "SLAB" || mode === "PIECE") {
    if (!unitId) {
      fieldErrors.unitId = ts.noStone;
    }
  } else if (mode === "PATTERN_VOLUME") {
    // Form sends batchPatternId (pattern row), not batchId. Resolve batch FK.
    const patternId = str("batchPatternId");
    if (!patternId) {
      fieldErrors.batchId = t.errNoPattern;
    } else {
      const pat = await db.batchPattern.findUnique({
        where: { id: patternId },
        select: { batchId: true },
      });
      if (!pat) {
        fieldErrors.batchId = t.errPatternGone;
      } else {
        batchId = pat.batchId;
      }
    }
  } else if (mode === "BATCH_VOLUME" || mode === "WHOLE_BATCH") {
    if (!batchId) {
      fieldErrors.batchId = ts.noBatch;
    }
  }

  // Volume sample needs qty (WHOLE_BATCH is not isVolume on the form — reject clearly).
  let qtySlabs: number | null = str("qtySlabs")
    ? Number(str("qtySlabs").replace(/\s/g, ""))
    : null;
  let qtyAreaM2: number | null = str("qtyAreaM2")
    ? Number(str("qtyAreaM2").replace(/\s/g, "").replace(",", "."))
    : null;
  if (qtySlabs != null && (!Number.isFinite(qtySlabs) || qtySlabs <= 0)) {
    fieldErrors.qtySlabs = t.errSlabsInt;
    qtySlabs = null;
  }
  if (qtyAreaM2 != null && (!Number.isFinite(qtyAreaM2) || qtyAreaM2 <= 0)) {
    fieldErrors.qtyAreaM2 = t.errAreaPos;
    qtyAreaM2 = null;
  }
  if (targetType === "BATCH_VOLUME") {
    if (mode === "WHOLE_BATCH") {
      fieldErrors.form = t.errWholeBatch;
    } else if (
      (qtySlabs == null || qtySlabs <= 0) &&
      (qtyAreaM2 == null || qtyAreaM2 <= 0)
    ) {
      fieldErrors.qty = ts.volumeRequired;
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    return failFields(fieldErrors, locale);
  }

  const res = await issueSample({
    targetType: targetType!,
    unitId,
    batchId,
    batchPatternId,
    qtySlabs,
    qtyAreaM2,
    clientId,
    managerId,
    returnDueDate: returnDueDate!,
    depositAmount,
    depositCurrency,
    comment: str("sampleComment") || null,
    locationNote: str("locationNote") || null,
    locale,
  });

  if (!res.ok) {
    if (
      res.error.code === "ALREADY_ISSUED" ||
      res.error.code === "UNIT_UNAVAILABLE" ||
      res.error.code === "INSUFFICIENT_REMAINDER" ||
      res.error.code === "CONFLICT"
    ) {
      return { errors: {}, conflict: res.error.message };
    }
    // INVALID_INPUT / NOT_FOUND / FORBIDDEN_ROLE — form + never silent
    return failFields({ form: res.error.message }, locale);
  }

  // ТЗ №15 §8.2 + §4 — образец идёт той же цепочкой отгрузки, с пометкой
  // «ОБРАЗЕЦ». Зовём складчика ПОСЛЕ коммита; сбой Telegram не отменяет выдачу.
  await notifyWarehouseSafe(res.shipmentId, managerId);
  // ТЗ №20 C — образец не свободный остаток: проверить порог вида.
  await checkMinStockSafe({ sampleIds: [res.sampleId] });

  revalidateSamples();
  redirect(`/obraztsy?ok=issued&id=${res.sampleId}`);
}
