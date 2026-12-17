"use server";

// Тендер ТЗ T-18 / T-19 — server actions «Изменить форму» и «Разрез по
// чертежу». Тонкий слой: права, разбор полей, вызов src/lib/razbit-shape.ts
// (вся запись — одной транзакцией там). Права на сервере (deny by default):
// форма — склад (canManageWarehouse); разрез — склад, а продажа части —
// только canSell. Двойное касание разреза гасится квитанцией mutationId.

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { purgeRouterCache } from "@/lib/router-cache";
import { db } from "@/lib/db";
import { currentActorId, getCapabilities } from "@/lib/session";
import { ShapeOpError, cutUnit, saveUnitShape, type CutSaleInput } from "@/lib/razbit-shape";
import { parseCutRequest, parseShapeInput, resolveShapeInput } from "@/lib/razbit-shape-plan";
import { validateSalePayment } from "@/lib/validators/sale-payment";
import { validateSaleClientLink } from "@/lib/validators/sale-client";
import { parseMutationId } from "@/lib/intake-receipt";
import { notifyWarehouseSafe } from "@/lib/shipment-notify-hook";
import { checkMinStockSafe } from "@/lib/min-stock-hook";
import { notifySaleSafe } from "@/lib/notify-events";
import { strOf } from "@/lib/form";
import { storePhotoBlob } from "@/lib/photo-blob";
import { isPiecePhotoMime, PIECE_PHOTO_MAX_BYTES } from "@/lib/piece-outline";
import { getLocale } from "@/lib/i18n/server";
import shapeDict from "@/i18n/shape";
import { claimBreak, completeBreak, releaseBreak } from "./break-receipt";
import { unitQuery, unitRefFromForm } from "./unit-ref";

export interface ShapeFormState {
  errors: Record<string, string>;
}

export async function saveShapeAction(_prev: ShapeFormState, formData: FormData): Promise<ShapeFormState> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const locale = await getLocale();
  const t = shapeDict[locale];
  if (!(await getCapabilities()).canManageWarehouse) return { errors: { form: t.forma.errDenied } };
  const str = strOf(formData);
  const ref = unitRefFromForm(str("unitType"), str("unitId"));
  if (!ref) return { errors: { form: t.forma.errStale } };
  const resolved = resolveShapeInput(parseShapeInput(str("shape")));
  if (!resolved.ok) return { errors: { shape: t.dom.badShape } };
  const byUserId = await currentActorId();
  if (!byUserId) return { errors: { form: t.forma.errDenied } };
  // Правка 44 — фото плиты с отмеченными углами (необязательно). Проверка до записи формы.
  const photo = formData.get("slabPhoto");
  const photoFile = ref.type === "SLAB" && photo instanceof File && photo.size > 0 ? photo : null;
  const photoType = photoFile ? (photoFile.type === "image/jpg" ? "image/jpeg" : photoFile.type) : "";
  if (photoFile && (!isPiecePhotoMime(photoType) || photoFile.size > PIECE_PHOTO_MAX_BYTES)) {
    return { errors: { form: t.forma.errPhoto } };
  }
  try {
    await saveUnitShape({ unit: ref, shape: resolved.shape, rect: resolved.rect, byUserId, locale });
  } catch (e) {
    if (e instanceof ShapeOpError) return { errors: { form: e.message } };
    throw e;
  }
  // Фото — тем же хранилищем и записью Photo (SLAB), что у приёмки. Вне
  // транзакции формы: сбой фото не откатывает размер, но виден на экране.
  let photoWarn = false;
  if (photoFile) {
    try {
      const slab = await db.slab.findUnique({ where: { id: ref.id }, select: { batchId: true, stoneTypeId: true } });
      const now = new Date();
      await storePhotoBlob({
        pathPrefix: `slabs/${slab?.batchId ?? "x"}/${ref.id}-corners-${now.getTime()}`,
        bytes: Buffer.from(await photoFile.arrayBuffer()),
        mediaType: photoType,
        kind: "SLAB",
        takenAt: now,
        takenById: byUserId,
        stoneTypeId: slab?.stoneTypeId ?? null,
        slabId: ref.id,
      });
    } catch (err) {
      console.error("[razbit/forma] фото плиты не сохранилось:", err);
      photoWarn = true;
    }
  }
  redirect(`/razbit/forma?${unitQuery(ref)}&ok=1${photoWarn ? "&photoWarn=1" : ""}`);
}

export interface CutFormState {
  errors: Record<string, string>;
}

export async function cutAction(_prev: CutFormState, formData: FormData): Promise<CutFormState> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const locale = await getLocale();
  const t = shapeDict[locale];
  const caps = await getCapabilities();
  if (!caps.canManageWarehouse && !caps.canSell) return { errors: { form: t.rez.errDenied } };
  const str = strOf(formData);
  const ref = unitRefFromForm(str("unitType"), str("unitId"));
  const req = parseCutRequest(str("cut"));
  if (!ref || !req) return { errors: { form: t.rez.errStale } };
  // Продать часть — canSell; отрезать/разбить без продажи — склад.
  if (req.purpose === "SELL" && !caps.canSell) return { errors: { form: t.rez.errSellDenied } };
  if (req.purpose !== "SELL" && !caps.canManageWarehouse) return { errors: { form: t.rez.errDenied } };
  if (req.purpose !== "BREAK" && req.part === null) return { errors: { part: t.dom.badPart } };

  const errors: Record<string, string> = {};
  let sale: CutSaleInput | null = null;
  if (req.purpose === "SELL") {
    // Те же проверки, что у /prodazha: клиент из справочника, способ, валюта, цена.
    const link = validateSaleClientLink(
      { clientId: str("clientId"), siteId: str("siteId"), siteMode: str("siteMode") },
      locale,
    );
    if (!link.ok) Object.assign(errors, link.errors);
    const pay = validateSalePayment(
      {
        paymentMethod: str("paymentMethod"),
        currency: str("currency"),
        price: str("price"),
        customerContact: str("customerContact"),
        debtDueDate: str("debtDueDate"),
        debtComment: str("debtComment"),
      },
      locale,
    );
    if (!pay.ok) Object.assign(errors, pay.errors);
    if (link.ok && pay.ok) {
      const client = await db.client.findUnique({
        where: { id: link.data.clientId },
        select: { id: true, name: true, phone: true },
      });
      if (!client) {
        errors.clientId = t.dom.notFound;
      } else {
        sale = {
          customerName: client.name,
          customerContact: pay.data.customerContact?.trim() || client.phone.trim() || null,
          price: pay.data.price,
          paymentMethod: pay.data.paymentMethod,
          currency: pay.data.currency,
          debtDueDate: pay.data.debtDueDate,
          debtComment: pay.data.debtComment,
          clientId: client.id,
          siteId: link.data.siteId,
        };
      }
    }
  }
  const mutationId = parseMutationId(formData.get("mutationId"));
  if (!mutationId) errors.form = t.rez.errStale;
  if (Object.keys(errors).length > 0 || !mutationId) return { errors };

  const byUserId = await currentActorId();
  if (!byUserId) return { errors: { form: t.rez.errDenied } };

  const claim = await claimBreak(db, { mutationId, userId: byUserId });
  if (claim.status === "done") redirect(claim.result.successUrl, RedirectType.replace);
  if (claim.status === "in_flight") return { errors: { form: t.rez.errInFlight } };

  let result: Awaited<ReturnType<typeof cutUnit>>;
  try {
    result = await cutUnit({
      unit: ref,
      lines: req.lines,
      purpose: req.purpose,
      part: req.part,
      sale,
      byUserId,
      locale,
    });
  } catch (e) {
    await releaseBreak(db, mutationId);
    if (e instanceof ShapeOpError) return { errors: { form: e.message } };
    throw e;
  }

  const params = new URLSearchParams({ done: "1", purpose: req.purpose, n: String(result.parts.length) });
  for (const p of result.parts) params.append("p", p.pieceId);
  const url = `/razbit/rez?${params.toString()}`;
  try {
    await completeBreak(db, { mutationId, entityId: result.parts[0]?.pieceId ?? mutationId, result: { successUrl: url } });
  } catch (err) {
    console.error("[razbit/rez] квитанцию не удалось закрыть (разрез записан):", err);
  }
  if (result.sale) {
    // После коммита: Telegram складчику и порог «Минимальный остаток».
    await notifyWarehouseSafe(result.sale.shipmentId, byUserId);
    await notifySaleSafe(db, result.sale.saleId, byUserId);
    await checkMinStockSafe({ saleRecordIds: [result.sale.saleId] });
  }
  // «Назад» после записи не должен показывать форму из кэша роутера (плита
  // уже разбита / партия уже принята): кэш сбрасываем, а запись истории с
  // формой заменяем итогом.
  purgeRouterCache("/razbit/rez");
  redirect(url, RedirectType.replace);
}
