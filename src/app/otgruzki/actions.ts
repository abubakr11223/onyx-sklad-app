"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import {
  confirmShipment,
  lineIsFullyShipped,
  parseShipQtyInput,
  shipQtyInputError,
  ShipmentError,
} from "@/lib/shipments";
import { attachShipmentFactPhoto } from "@/lib/shipment-photo";
import { putPhotoBlob } from "@/lib/photo-blob";
import { strOf } from "@/lib/form";
import { parseMutationId } from "@/lib/intake-receipt";
import { claimMutation, completeMutation, releaseMutation } from "@/lib/mutation-claim";
import { acceptSaleReturn } from "@/lib/sale-returns";
import { checkMinStockSafe } from "@/lib/min-stock-hook";
import { getLocale } from "@/lib/i18n/server";
import otgruzki, { otgruzkiMessage } from "@/i18n/otgruzki";
import { returnTo } from "@/lib/return-to";

/** ТЗ №15 §3.3/§8.1 — фото факта отгрузки. Тот же предел, что у фото узора. */
const MAX_FACT_PHOTO_BYTES = 15 * 1024 * 1024;

export async function confirmShipmentAction(formData: FormData): Promise<void> {
  const locale = await getLocale();
  const t = otgruzki[locale];
  const caps = await getCapabilities();
  if (!caps.canConfirmShipment) {
    redirect("/otgruzki?err=" + encodeURIComponent(t.errors.confirmDenied));
  }
  const actorId = await currentActorId();
  if (!actorId) {
    redirect("/otgruzki?err=" + encodeURIComponent(t.errors.noUser));
  }
  const str = strOf(formData);
  const shipmentId = str("shipmentId");
  if (!shipmentId) {
    redirect("/otgruzki?err=" + encodeURIComponent(t.errors.noShipment));
  }
  // «Отгрузить часть»: пустое поле → null; «1,5» плит, «-1»/«abc» м² — ошибка
  // (раньше Number() давал NaN, и домен отгружал ВЕСЬ остаток). Проверяем до
  // загрузки фото; домен проверяет ещё раз.
  const qtySlabs = parseShipQtyInput(str("qtySlabs"));
  const qtyAreaM2 = parseShipQtyInput(str("qtyAreaM2"));
  const qtyErr = shipQtyInputError(qtySlabs, qtyAreaM2);
  if (qtyErr) {
    redirect("/otgruzki?err=" + encodeURIComponent(otgruzkiMessage(qtyErr, locale)));
  }

  // Офлайн-очередь / двойное касание: одна форма = один mutationId = одна
  // отгрузка. Повтор после записи не отгружает часть второй раз (и не грузит
  // фото дважды) — показывает тот же итог. Без mutationId — как раньше.
  const mutationId = parseMutationId(formData.get("mutationId"));
  if (mutationId) {
    const claim = await claimMutation(db, {
      mutationId,
      userId: actorId,
      kind: "SHIP",
      entityType: "Shipment",
      ownPrefixes: ["/otgruzki?"],
      fallbackUrl: "/otgruzki?ok=shipped",
    });
    if (claim.status === "done") redirect(claim.successUrl);
    if (claim.status === "in_flight") {
      redirect("/otgruzki?err=" + encodeURIComponent(t.errors.inFlight));
    }
  }

  // ТЗ №15 §3.3/§8.1 — «фото факта отгрузки: что именно выдали». Грузим в Blob
  // ДО доменной транзакции (сеть), как это уже сделано для фото узора в
  // приёмке. Пустой input — обычный случай: фото желательно, а не обязательно.
  const file = formData.get("factPhoto");
  let photoStorageKey: string | null = null;
  let photoWarn: string | null = null;
  if (file instanceof File && file.size > 0) {
    if (!file.type.startsWith("image/")) {
      photoWarn = t.warn.notImage;
    } else if (file.size > MAX_FACT_PHOTO_BYTES) {
      photoWarn = t.warn.tooBig;
    } else {
      try {
        const buf = Buffer.from(await file.arrayBuffer());
        const { storageKey } = await putPhotoBlob({
          pathPrefix: `shipments/${shipmentId}/${Date.now()}`,
          bytes: buf,
          mediaType: file.type || "image/jpeg",
        });
        photoStorageKey = storageKey;
      } catch {
        photoWarn = t.warn.uploadFailed;
      }
    }
  }

  try {
    if (str("allLines") === "1") {
      // Правка №40 — «Собрать» → «Отгрузить»: весь остаток по всем строкам
      // задачи разом (каждая строка — тот же доменный confirmShipment).
      const lines = await db.shipmentLine.findMany({
        where: { shipmentId },
        select: {
          id: true,
          targetType: true,
          qtyOrderedSlabs: true,
          qtyOrderedAreaM2: true,
          qtyShippedSlabs: true,
          qtyShippedAreaM2: true,
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      const open = lines.filter(
        (l) =>
          !lineIsFullyShipped({
            targetType: l.targetType,
            qtyOrderedSlabs: l.qtyOrderedSlabs,
            qtyOrderedAreaM2: l.qtyOrderedAreaM2 == null ? null : Number(l.qtyOrderedAreaM2),
            qtyShippedSlabs: l.qtyShippedSlabs,
            qtyShippedAreaM2: Number(l.qtyShippedAreaM2),
          }),
      );
      if (open.length === 0) throw new ShipmentError("ALREADY_DONE", "Уже отгружено полностью");
      for (const l of open) {
        await confirmShipment({ shipmentId, actorId, qtySlabs: null, qtyAreaM2: null, lineId: l.id });
      }
    } else {
      await confirmShipment({
        shipmentId,
        actorId,
        qtySlabs,
        qtyAreaM2,
        // ТЗ №19 C1 — строка задачи (узор · место), которую отмечает складчик.
        lineId: str("lineId") || null,
      });
    }
  } catch (e) {
    if (mutationId) await releaseMutation(db, mutationId);
    const msg =
      e instanceof ShipmentError
        ? otgruzkiMessage(e.message, locale)
        : t.errors.confirmFailed;
    redirect(await returnTo("/otgruzki", { err: msg }));
  }

  // Фото цепляем ПОСЛЕ подтверждения и никогда не роняем им отгрузку: камень
  // уже физически выдан, откатывать факт из-за картинки нельзя. Неудача
  // становится предупреждением в баннере, а не ошибкой.
  if (photoStorageKey) {
    try {
      await attachShipmentFactPhoto(
        { shipmentId, storageKey: photoStorageKey, takenById: actorId },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- deps описаны структурно; PrismaClient шире контракта
        { db: db as any },
      );
    } catch {
      photoWarn = t.warn.attachFailed;
    }
  }

  revalidatePath("/otgruzki");
  revalidatePath("/prodazha");
  // Правка 31 c — тот же список (фильтр), не голый /otgruzki.
  const successUrl = await returnTo("/otgruzki", photoWarn ? { ok: "shipped", warn: photoWarn } : { ok: "shipped" });
  if (mutationId) await completeMutation(db, { mutationId, entityId: shipmentId, successUrl });
  redirect(successUrl);
}

/**
 * ТЗ №15 §8.5 — пометить задачу срочной / снять пометку.
 *
 * Ставит тот, кто оформил (менеджер) или владелец: срочность — это сообщение
 * «клиент ждёт», и решает его тот, кто говорит с клиентом. Складчик пометку
 * видит, но не меняет — иначе очередь перестанет что-либо значить.
 */
export async function toggleShipmentUrgentAction(
  formData: FormData,
): Promise<void> {
  const t = otgruzki[await getLocale()];
  const caps = await getCapabilities();
  if (!caps.canSell) {
    redirect("/otgruzki?err=" + encodeURIComponent(t.errors.urgentDenied));
  }
  const actorId = await currentActorId();
  if (!actorId) {
    redirect("/otgruzki?err=" + encodeURIComponent(t.errors.noUser));
  }

  const shipmentId = String(formData.get("shipmentId") ?? "").trim();
  const next = String(formData.get("urgent") ?? "") === "1";
  if (!shipmentId) {
    redirect("/otgruzki?err=" + encodeURIComponent(t.errors.noShipment));
  }

  // Менеджер меняет только свои задачи; владелец — любые.
  const where = caps.canSeeAllClients
    ? { id: shipmentId }
    : { id: shipmentId, managerId: actorId };
  const res = await db.shipment.updateMany({ where, data: { isUrgent: next } });
  if (res.count === 0) {
    redirect(await returnTo("/otgruzki", { err: t.errors.notFound }));
  }

  revalidatePath("/otgruzki");
  redirect(await returnTo("/otgruzki", { ok: "urgent" }));
}

/**
 * ТЗ №20 B — менеджер меняет плановую дату / способ отгрузки после продажи
 * (свои продажи; владелец — любые). Изменение пишется в «Историю».
 */
export async function updateShipmentPlanAction(formData: FormData): Promise<void> {
  const t = otgruzki[await getLocale()];
  const caps = await getCapabilities();
  const actorId = await currentActorId();
  if (!caps.canSell || !actorId) {
    redirect("/otgruzki?err=" + encodeURIComponent(t.errors.planDenied));
  }
  const shipmentId = String(formData.get("shipmentId") ?? "").trim();
  const date = String(formData.get("plannedDate") ?? "").trim();
  const time = String(formData.get("plannedTime") ?? "").trim();
  const modeRaw = String(formData.get("deliveryMode") ?? "");
  let plannedAt: Date | null = null;
  if (date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || (time && !/^\d{2}:\d{2}$/.test(time))) {
      redirect(await returnTo("/otgruzki", { err: t.errors.badDate }));
    }
    plannedAt = new Date(`${date}T${time || "00:00"}:00+05:00`);
  }
  const deliveryMode = modeRaw === "PICKUP" || modeRaw === "DELIVERY" ? modeRaw : null;
  const where = caps.canSeeAllClients
    ? { id: shipmentId }
    : { id: shipmentId, managerId: actorId! };
  const before = await db.shipment.findFirst({
    where,
    select: { id: true, plannedAt: true, plannedHasTime: true, deliveryMode: true },
  });
  if (!before) {
    redirect(await returnTo("/otgruzki", { err: t.errors.notFound }));
  }
  // Форма показывает текущую дату (defaultValue), так что пустое поле — это
  // «снять дату». Если поля даты в запросе нет вовсе — дату не трогаем.
  let plannedHasTime = Boolean(plannedAt && time);
  if (!formData.has("plannedDate")) {
    plannedAt = before!.plannedAt;
    plannedHasTime = before!.plannedHasTime;
  }
  await db.$transaction([
    db.shipment.update({
      where: { id: before!.id },
      data: { plannedAt, plannedHasTime, deliveryMode },
    }),
    db.auditLog.create({
      data: {
        userId: actorId!,
        action: "ADJUSTMENT",
        entityType: "Shipment",
        entityId: before!.id,
        payload: {
          kind: "shipment.plan",
          changes: [
            { field: "plannedAt", old: before!.plannedAt?.toISOString() ?? null, new: plannedAt?.toISOString() ?? null },
            { field: "deliveryMode", old: before!.deliveryMode, new: deliveryMode },
          ],
        },
      },
    }),
  ]);
  revalidatePath("/otgruzki");
  redirect(await returnTo("/otgruzki", { ok: "plan" }));
}

/**
 * ТЗ №20 F — «Принять возврат»: отгруженный камень по возврату продажи
 * физически вернулся на склад. Владелец, зав. склада, складчик (§15) — то же
 * право, что у подтверждения отгрузки. Остаток растёт только здесь.
 */
export async function acceptSaleReturnAction(formData: FormData): Promise<void> {
  const locale = await getLocale();
  const t = otgruzki[locale];
  const caps = await getCapabilities();
  if (!caps.canConfirmShipment) {
    redirect("/otgruzki?err=" + encodeURIComponent(t.errors.returnDenied));
  }
  const actorId = await currentActorId();
  if (!actorId) {
    redirect("/otgruzki?err=" + encodeURIComponent(t.errors.noUser));
  }
  const saleReturnId = String(formData.get("saleReturnId") ?? "").trim();
  if (!saleReturnId) {
    redirect("/otgruzki?err=" + encodeURIComponent(t.errors.noReturn));
  }
  const res = await acceptSaleReturn({ saleReturnId, actorId: actorId! });
  if (!res.ok) {
    redirect(await returnTo("/otgruzki", { err: otgruzkiMessage(res.error.message, locale) }));
  }
  // ТЗ №20 C — камень снова в наличии: пересчитать порог вида.
  await checkMinStockSafe({ saleRecordIds: [res.ok ? res.saleId : null] });
  revalidatePath("/otgruzki");
  revalidatePath("/prodazha");
  redirect(await returnTo("/otgruzki", { ok: "return" }));
}
