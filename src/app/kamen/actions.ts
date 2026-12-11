"use server";

// SK-1 — Правка локации партии: server action (TZ §5.7 «отметить/изменить
// локацию»). Чистая логика валидации/дельты — src/lib/locations.ts (kelajakdagi
// bot ham qayta ishlatadi); bu yerda faqat forma razbor, defense-in-depth
// avtorizatsiya, DB-tranzaksiya (update + AuditLog(MOVE)) va xatoni UI ga
// yo'naltirish. Domen o'zgarishi + AuditLog — ОДНОЙ транзакцией (data-model §1.10).
//
// SK-1b — реализовано ниже: addLocation (добавить локацию к партии), moveQty
// (перенос количества A→B в пределах одной партии, с FOR UPDATE замком) и
// updateSlabLocation (локация на уровне плиты). Те же принципы: чистая логика в
// src/lib/locations.ts, defense-in-depth canManageWarehouse, изменение + AuditLog
// одной транзакцией, redirect с ?locOk/?locErr.

import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { findUnknownLocations } from "@/lib/warehouse-grid";
import common from "@/i18n/common";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import {
  getCapabilities,
  currentActorId,
  getRealSessionUser,
  requireCapabilityOrRedirect,
} from "@/lib/session";
import { validateStoneEdit } from "@/lib/stone-edit";
import { capabilitiesForUser } from "@/lib/permissions";
import { parsePositiveDecimal, parsePositiveInt } from "@/lib/validators/intake";
import { formatThreshold } from "@/lib/min-stock";
import { formatPriceHint, parsePriceHint } from "@/lib/price-hint";
import { checkMinStockSafe } from "@/lib/min-stock-hook";
import { safeLocalPath } from "@/lib/safe-path";
import { getLocale } from "@/lib/i18n/server";
import kamen from "@/i18n/kamen";
import {
  buildMovePayload,
  isNoopMove,
  validateLocationEdit,
  validateNewLocation,
  validateQtyMove,
  areaForMovedSlabs,
  validateSlabLocation,
} from "@/lib/locations";
import {
  buildCheckPayload,
  isValidCheckEntity,
  parseCheckValue,
  type CheckEntity,
} from "@/lib/checks";

/**
 * Куда вернуться после правки. По умолчанию /poisk (как и в poisk/actions).
 * Защита от open-redirect — общий `safeLocalPath` (только локальный путь).
 */
function safeNext(raw: unknown): string {
  return safeLocalPath(raw, "/poisk");
}

export async function updateLocation(formData: FormData): Promise<void> {
  const next = safeNext(formData.get("next"));
  // Текст ошибки — на языке сотрудника (?locErr / ?checkErr показываются как есть).
  const locale = await getLocale();
  const ae = kamen[locale].actErr;

  // R2 — DEFENSE-IN-DEPTH (первый оператор): править локацию может только склад
  // (canManageWarehouse: OWNER/WAREHOUSE). Сайт открыт («kodsiz»), поэтому прямой
  // POST от менеджера/партнёра блокируется на сервере, а не только скрытием UI.
  await requireCapabilityOrRedirect(
    "canManageWarehouse",
    `${next}?locErr=${encodeURIComponent(ae.locOnlyWarehouse)}`,
  );

  const locationId = String(formData.get("locationId") ?? "").trim();
  if (!locationId) {
    redirect(`${next}?locErr=${encodeURIComponent(ae.locMissing)}`);
  }

  const result = validateLocationEdit({
    block: String(formData.get("block") ?? ""),
    landmark: String(formData.get("landmark") ?? ""),
    note: String(formData.get("note") ?? ""),
  }, locale);
  if (!result.ok) {
    redirect(`${next}?locErr=${encodeURIComponent(result.error)}`);
  }
  const after = result.data;

  // Действующий пользователь — ДО транзакции (как actorId в priemka).
  // userId в AuditLog nullable → пустая база не ломает правку.
  const actorId = await currentActorId();

  await db.$transaction(async (tx) => {
    const before = await tx.batchLocation.findUnique({
      where: { id: locationId },
      select: { block: true, landmark: true, note: true },
    });
    if (!before) {
      // 404: транзакция откатится, наружу — дружелюбный locErr (не throw).
      redirect(`${next}?locErr=${encodeURIComponent(ae.locNotFound)}`);
    }

    const payload = buildMovePayload(
      { block: before.block, landmark: before.landmark, note: before.note },
      after,
    );

    // No-op: «Сохранить» без реальных правок → пустая дельта. Не трогаем строку
    // и НЕ пишем аудит MOVE, чтобы не засорять журнал пустыми записями. Сохранение
    // тихо «успешно» (fall through к locOk=1).
    if (isNoopMove(payload)) return;

    await tx.batchLocation.update({
      where: { id: locationId },
      data: { block: after.block, landmark: after.landmark, note: after.note },
    });

    await tx.auditLog.create({
      data: {
        userId: actorId,
        action: "MOVE",
        entityType: "BatchLocation",
        entityId: locationId,
        // buildMovePayload — sof Record; Prisma Json input tipiga keltiramiz.
        payload: payload as Prisma.InputJsonValue,
      },
    });
  });

  redirect(`${next}?locOk=1`);
}

/**
 * SK-1b (1) — Добавить НОВУЮ локацию к партии (TZ §5.7). Складчик заводит ещё
 * одну точку хранения (block/landmark, опционально ~плиты/≈м²/примечание) для
 * существующей партии. Чистая валидация — validateNewLocation; здесь разбор
 * формы, defense-in-depth авторизация и транзакция create + AuditLog(MOVE).
 */
export async function addLocation(formData: FormData): Promise<void> {
  const next = safeNext(formData.get("next"));
  // Текст ошибки — на языке сотрудника (?locErr / ?checkErr показываются как есть).
  const locale = await getLocale();
  const ae = kamen[locale].actErr;

  // R2 — DEFENSE-IN-DEPTH (первый оператор): локацию заводит только склад.
  await requireCapabilityOrRedirect(
    "canManageWarehouse",
    `${next}?locErr=${encodeURIComponent(ae.locOnlyWarehouse)}`,
  );

  const batchId = String(formData.get("batchId") ?? "").trim();
  if (!batchId) {
    redirect(`${next}?locErr=${encodeURIComponent(ae.batchMissing)}`);
  }

  const result = validateNewLocation({
    block: String(formData.get("block") ?? ""),
    landmark: String(formData.get("landmark") ?? ""),
    slabsHere: String(formData.get("slabsHere") ?? ""),
    areaHereM2: String(formData.get("areaHereM2") ?? ""),
    note: String(formData.get("note") ?? ""),
  }, locale);
  if (!result.ok) {
    redirect(`${next}?locErr=${encodeURIComponent(result.error)}`);
  }
  const data = result.data;

  const actorId = await currentActorId();

  await db.$transaction(async (tx) => {
    // Партия должна существовать (иначе FK 500 → отдаём дружелюбный locErr).
    const batch = await tx.batch.findUnique({
      where: { id: batchId },
      select: { id: true },
    });
    if (!batch) {
      redirect(`${next}?locErr=${encodeURIComponent(ae.batchNotFound)}`);
    }

    const created = await tx.batchLocation.create({
      data: {
        batchId,
        block: data.block,
        landmark: data.landmark,
        slabsHere: data.slabsHere,
        areaHereM2: data.areaHereM2,
        note: data.note,
      },
      select: { id: true },
    });

    await tx.auditLog.create({
      data: {
        userId: actorId,
        action: "MOVE",
        entityType: "BatchLocation",
        entityId: created.id,
        payload: {
          created: {
            block: data.block,
            landmark: data.landmark,
            slabsHere: data.slabsHere,
            areaHereM2: data.areaHereM2,
            note: data.note,
          },
        } as Prisma.InputJsonValue,
      },
    });
  });

  redirect(`${next}?locOk=1`);
}

/**
 * SK-1b (2) — Перенос количества между двумя локациями ОДНОЙ партии (A→B).
 *
 * REMAINDER-НЕЙТРАЛЬНО: slabsHere/areaHereM2 — физическое распределение, НЕ вход
 * формулы свободного остатка §3 (batch totals − sold − adjusted), поэтому
 * batch-lock ADR-007 здесь не требуется. Но локация не должна уйти в минус под
 * гонкой, поэтому ПЕРВЫМ оператором транзакции берём row-lock FOR UPDATE на обе
 * строки (источник И приёмник) в порядке id — это сериализует параллельные
 * переносы из одного источника (защита от отрицательного slabsHere) и
 * одновременно исключает потерю инкремента у приёмника (lost update), а
 * фиксированный порядок id исключает дедлок при встречных переносах A→B / B→A.
 * (mirror src/lib/batch-lock.ts — tagged-template $queryRaw, bind-параметры.)
 */
export async function moveQty(formData: FormData): Promise<void> {
  const next = safeNext(formData.get("next"));
  // Текст ошибки — на языке сотрудника (?locErr / ?checkErr показываются как есть).
  const locale = await getLocale();
  const ae = kamen[locale].actErr;

  // R2 — DEFENSE-IN-DEPTH (первый оператор): перенос делает только склад.
  await requireCapabilityOrRedirect(
    "canManageWarehouse",
    `${next}?locErr=${encodeURIComponent(ae.locOnlyWarehouse)}`,
  );

  const sourceId = String(formData.get("sourceLocationId") ?? "").trim();
  const destId = String(formData.get("destLocationId") ?? "").trim();
  if (!sourceId || !destId) {
    redirect(`${next}?locErr=${encodeURIComponent(ae.pickDest)}`);
  }
  if (sourceId === destId) {
    redirect(`${next}?locErr=${encodeURIComponent(ae.pickOtherDest)}`);
  }

  const qtySlabsRaw = String(formData.get("qtySlabs") ?? "");
  const qtyAreaM2Raw = String(formData.get("qtyAreaM2") ?? "");

  const actorId = await currentActorId();

  await db.$transaction(async (tx) => {
    // Row-lock FOR UPDATE на обе локации в порядке id (см. док-комментарий выше).
    await tx.$queryRaw`SELECT id FROM "BatchLocation" WHERE id IN (${sourceId}, ${destId}) ORDER BY id FOR UPDATE`;

    // Читаем ПОСЛЕ замка → авторитетное наличие для проверки «не в минус».
    const [source, dest] = await Promise.all([
      tx.batchLocation.findUnique({
        where: { id: sourceId },
        select: { id: true, batchId: true, block: true, landmark: true, slabsHere: true, areaHereM2: true },
      }),
      tx.batchLocation.findUnique({
        where: { id: destId },
        select: { id: true, batchId: true, block: true, landmark: true, slabsHere: true, areaHereM2: true },
      }),
    ]);
    if (!source || !dest) {
      redirect(`${next}?locErr=${encodeURIComponent(ae.locNotFound)}`);
    }
    // Перенос ТОЛЬКО в пределах одной партии (иначе исказится распределение).
    if (source.batchId !== dest.batchId) {
      redirect(`${next}?locErr=${encodeURIComponent(ae.sameBatchOnly)}`);
    }

    const sourceSlabs = source.slabsHere;
    const sourceArea = source.areaHereM2 === null ? null : Number(source.areaHereM2);
    const result = validateQtyMove(
      { qtySlabs: qtySlabsRaw, qtyAreaM2: qtyAreaM2Raw },
      { slabsHere: sourceSlabs, areaHereM2: sourceArea },
      locale,
    );
    if (!result.ok) {
      redirect(`${next}?locErr=${encodeURIComponent(result.error)}`);
    }
    const { qtySlabs } = result.data;
    // Указаны только плиты → их м² едут вместе с ними (доля площади источника).
    const qtyAreaM2 =
      result.data.qtyAreaM2 ??
      (qtySlabs === null
        ? null
        : areaForMovedSlabs(qtySlabs, { slabsHere: sourceSlabs, areaHereM2: sourceArea }));

    // Считаем новые значения из свежепрочитанных под замком строк. null у
    // приёмника → 0 (появляется количество). Источник не уйдёт в минус —
    // validateQtyMove это уже проверил против прочитанного наличия.
    const destSlabs = dest.slabsHere;
    const destArea = dest.areaHereM2 === null ? null : Number(dest.areaHereM2);

    const sourceUpdate: { slabsHere?: number; areaHereM2?: number } = {};
    const destUpdate: { slabsHere?: number; areaHereM2?: number } = {};
    if (qtySlabs !== null) {
      sourceUpdate.slabsHere = (sourceSlabs ?? 0) - qtySlabs;
      destUpdate.slabsHere = (destSlabs ?? 0) + qtySlabs;
    }
    if (qtyAreaM2 !== null) {
      sourceUpdate.areaHereM2 = (sourceArea ?? 0) - qtyAreaM2;
      destUpdate.areaHereM2 = (destArea ?? 0) + qtyAreaM2;
    }

    await tx.batchLocation.update({ where: { id: sourceId }, data: sourceUpdate });
    await tx.batchLocation.update({ where: { id: destId }, data: destUpdate });

    await tx.auditLog.create({
      data: {
        userId: actorId,
        action: "MOVE",
        entityType: "BatchLocation",
        entityId: sourceId,
        payload: {
          from: { locationId: sourceId, block: source.block, landmark: source.landmark },
          to: { locationId: destId, block: dest.block, landmark: dest.landmark },
          qtySlabs,
          qtyAreaM2,
        } as Prisma.InputJsonValue,
      },
    });
  });

  redirect(`${next}?locOk=1`);
}

/**
 * SK-1b (3) — Правка локации на уровне ПЛИТЫ (Slab): block/landmark. У Slab нет
 * поля note (schema), поэтому валидируем через validateSlabLocation и пишем
 * аудит MOVE с той же delta-структурой buildMovePayload (note всегда null).
 */
export async function updateSlabLocation(formData: FormData): Promise<void> {
  const next = safeNext(formData.get("next"));
  // Текст ошибки — на языке сотрудника (?locErr / ?checkErr показываются как есть).
  const locale = await getLocale();
  const ae = kamen[locale].actErr;

  // R2 — DEFENSE-IN-DEPTH (первый оператор): локацию плиты правит только склад.
  await requireCapabilityOrRedirect(
    "canManageWarehouse",
    `${next}?locErr=${encodeURIComponent(ae.locOnlyWarehouse)}`,
  );

  const slabId = String(formData.get("slabId") ?? "").trim();
  if (!slabId) {
    redirect(`${next}?locErr=${encodeURIComponent(ae.slabMissing)}`);
  }

  const result = validateSlabLocation({
    block: String(formData.get("block") ?? ""),
    landmark: String(formData.get("landmark") ?? ""),
  }, locale);
  if (!result.ok) {
    redirect(`${next}?locErr=${encodeURIComponent(result.error)}`);
  }
  const after = result.data;

  const actorId = await currentActorId();

  await db.$transaction(async (tx) => {
    const before = await tx.slab.findUnique({
      where: { id: slabId },
      select: { block: true, landmark: true },
    });
    if (!before) {
      redirect(`${next}?locErr=${encodeURIComponent(ae.slabNotFound)}`);
    }

    // buildMovePayload переиспользуем с note=null (у Slab note нет).
    const payload = buildMovePayload(
      { block: before.block, landmark: before.landmark, note: null },
      { block: after.block, landmark: after.landmark, note: null },
    );

    // No-op: «Сохранить» без правок → пустая дельта, не трогаем строку/аудит.
    if (isNoopMove(payload)) return;

    // ТЗ №17 §6 — новое место только из карты склада (как приёмка и список
    // плит партии): опечатка в блоке не заводит «блок-призрак» на карте.
    const [unknown] = await findUnknownLocations([after]);
    if (unknown) {
      const c = common[locale];
      redirect(
        `${next}?locErr=${encodeURIComponent(
          unknown.reason === "block"
            ? c.locGridNoBlock(unknown.block)
            : c.locGridNoLandmark(unknown.block, unknown.landmark),
        )}`,
      );
    }

    await tx.slab.update({
      where: { id: slabId },
      data: { block: after.block, landmark: after.landmark },
    });

    await tx.auditLog.create({
      data: {
        userId: actorId,
        action: "MOVE",
        entityType: "Slab",
        entityId: slabId,
        payload: payload as Prisma.InputJsonValue,
      },
    });
  });

  redirect(`${next}?locOk=1`);
}

/**
 * SK-2 — Ручная пометка «проверить» (пересорт): server action. TZ, обработка
 * ошибок «Камень нашли, но по факту его нет → помечается «проверить»». Складчик
 * вручную ставит/снимает needsCheck на партии/плите/обрезке, когда физически
 * обнаружил расхождение — это независимый toggle, НЕ трогает авто-пометку из
 * логики продажи/брони (src/lib/sales.ts, reservations.ts). Чистая логика
 * (allowlist/payload) — src/lib/checks.ts; здесь только разбор формы,
 * defense-in-depth авторизация и транзакция update + AuditLog(STATUS_CHANGE).
 *
 * Track B (ОТЛОЖЕНО): пометка со стороны менеджера (canManageWarehouse=false).
 * Пока переключает только склад (OWNER/WAREHOUSE); остальные видят read-only.
 */
export async function setNeedsCheck(formData: FormData): Promise<void> {
  const next = safeNext(formData.get("next"));
  // Текст ошибки — на языке сотрудника (?locErr / ?checkErr показываются как есть).
  const locale = await getLocale();
  const ae = kamen[locale].actErr;

  // R2 — DEFENSE-IN-DEPTH (первый оператор): пометку ставит только склад
  // (canManageWarehouse: OWNER/WAREHOUSE). Сайт открыт («kodsiz»), поэтому
  // прямой POST от менеджера/партнёра блокируется на сервере, а не только UI.
  await requireCapabilityOrRedirect(
    "canManageWarehouse",
    `${next}?checkErr=${encodeURIComponent(ae.checkOnlyWarehouse)}`,
  );

  const entityTypeRaw = String(formData.get("entityType") ?? "").trim();
  if (!isValidCheckEntity(entityTypeRaw)) {
    redirect(`${next}?checkErr=${encodeURIComponent(ae.stoneUnknown)}`);
  }
  const entityType: CheckEntity = entityTypeRaw;

  const entityId = String(formData.get("entityId") ?? "").trim();
  if (!entityId) {
    redirect(`${next}?checkErr=${encodeURIComponent(ae.stoneUnknown)}`);
  }

  // Желаемое новое значение (скрытое поле несёт ПРОТИВОПОЛОЖНОЕ текущему).
  const after = parseCheckValue(formData.get("value"));

  // Действующий пользователь — ДО транзакции (как actorId в locations/priemka).
  // userId в AuditLog nullable → пустая база не ломает пометку.
  const actorId = await currentActorId();

  await db.$transaction(async (tx) => {
    // Делегат Prisma по типу сущности — маленький type-safe switch. Каждая
    // ветвь: load текущего needsCheck (404 → checkErr), update. Схема поля
    // одинакова у Batch/Slab/Piece, но делегаты разнотипны, поэтому ветвим.
    const loadBefore = async (): Promise<boolean | null> => {
      switch (entityType) {
        case "Batch": {
          const row = await tx.batch.findUnique({
            where: { id: entityId },
            select: { needsCheck: true },
          });
          return row?.needsCheck ?? null;
        }
        case "Slab": {
          const row = await tx.slab.findUnique({
            where: { id: entityId },
            select: { needsCheck: true },
          });
          return row?.needsCheck ?? null;
        }
        case "Piece": {
          const row = await tx.piece.findUnique({
            where: { id: entityId },
            select: { needsCheck: true },
          });
          return row?.needsCheck ?? null;
        }
      }
    };

    const before = await loadBefore();
    if (before === null) {
      // 404: транзакция откатится, наружу — дружелюбный checkErr (не throw).
      redirect(`${next}?checkErr=${encodeURIComponent(ae.stoneNotFound)}`);
    }

    // No-op: значение уже такое (двойной клик / гонка) → не трогаем строку и НЕ
    // пишем аудит STATUS_CHANGE, чтобы не засорять журнал. Тихо «успешно».
    if (before === after) return;

    switch (entityType) {
      case "Batch":
        await tx.batch.update({ where: { id: entityId }, data: { needsCheck: after } });
        break;
      case "Slab":
        await tx.slab.update({ where: { id: entityId }, data: { needsCheck: after } });
        break;
      case "Piece":
        await tx.piece.update({ where: { id: entityId }, data: { needsCheck: after } });
        break;
    }

    await tx.auditLog.create({
      data: {
        userId: actorId,
        action: "STATUS_CHANGE",
        entityType,
        entityId,
        // buildCheckPayload — sof Record; Prisma Json input tipiga keltiramiz.
        payload: buildCheckPayload(entityType, before, after) as Prisma.InputJsonValue,
      },
    });
  });

  redirect(`${next}?checkOk=1`);
}

/**
 * OWN-02 (ТЗ №2) — редактирование карточки камня. ТОЛЬКО OWNER: название, порода,
 * цвет, описание, свойства, база/закупочная цена. Владелец задаёт цены и правит
 * каталог из UI (раньше — только через seed/БД). Изменение + AuditLog одной
 * транзакцией. name @unique → P2002 → «имя занято».
 *
 * ⚠️ XAVFSIZLIK: FAQAT haqiqiy OWNER sessiyasi (getRealSessionUser) — demo-shim
 * EMAS, capability EMAS. Каталог/цены — самая чувствительная правка, поэтому
 * гейт строгий, как в /accounts.
 */
export async function editStoneType(formData: FormData): Promise<void> {
  const next = safeNext(formData.get("next"));
  const me = await getRealSessionUser();
  if (!me || me.role !== "OWNER") redirect(`${next}?cardErr=denied`);

  const stoneTypeId = String(formData.get("stoneTypeId") ?? "");
  if (!stoneTypeId) redirect(`${next}?cardErr=notfound`);

  const parsed = validateStoneEdit({
    name: String(formData.get("name") ?? ""),
    rockType: String(formData.get("rockType") ?? ""),
    color: String(formData.get("color") ?? ""),
    description: String(formData.get("description") ?? ""),
    basePrice: String(formData.get("basePrice") ?? ""),
    purchasePrice: String(formData.get("purchasePrice") ?? ""),
    properties: String(formData.get("properties") ?? ""),
  });
  if (!parsed.ok) redirect(`${next}?cardErr=${parsed.error}`);

  const v = parsed.value;
  try {
    await db.$transaction(async (tx) => {
      await tx.stoneType.update({
        where: { id: stoneTypeId },
        data: {
          name: v.name,
          rockType: v.rockType,
          color: v.color,
          description: v.description,
          basePrice: v.basePrice === null ? null : v.basePrice.toFixed(2),
          purchasePrice:
            v.purchasePrice === null ? null : v.purchasePrice.toFixed(2),
          // properties: null → очистить (JsonNull), иначе объект пар.
          properties: v.properties === null ? Prisma.JsonNull : v.properties,
        },
      });
      // enum'ga yangi a'zo qo'shmaslik uchun (migratsiya YO'Q) — STATUS_CHANGE +
      // entityType "StoneType" + payload.kind bilan (accounts pattern kabi).
      await tx.auditLog.create({
        data: {
          userId: me.id,
          action: "STATUS_CHANGE",
          entityType: "StoneType",
          entityId: stoneTypeId,
          payload: {
            kind: "stonetype.edit",
            name: v.name,
            rockType: v.rockType,
            basePrice: v.basePrice,
            purchasePrice: v.purchasePrice,
          },
        },
      });
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      redirect(`${next}?cardErr=name_taken`);
    }
    throw e;
  }

  revalidatePath(next);
  redirect(`${next}?cardOk=1`);
}

/**
 * ТЗ №20 C (§4) — «Минимальный остаток» вида: число + единица (плиты / м²).
 * Пустое число = не отслеживать (порог и пометка снимаются). Задают владелец и
 * зав. складом (canSetMinStock) — по РЕАЛЬНОЙ сессии, как карта склада.
 * После сохранения — та же проверка пересечения, что после списаний: новый
 * порог выше остатка сразу даёт один сигнал.
 */
export async function setMinStock(formData: FormData): Promise<void> {
  const next = safeNext(formData.get("next"));
  const me = await getRealSessionUser();
  if (
    !me ||
    !capabilitiesForUser(me).canSetMinStock
  ) {
    redirect(`${next}?minErr=denied`);
  }

  const stoneTypeId = String(formData.get("stoneTypeId") ?? "").trim();
  if (!stoneTypeId) redirect(`${next}?minErr=notfound`);

  const unitRaw = String(formData.get("minStockUnit") ?? "").trim();
  const qtyRaw = String(formData.get("minStockQty") ?? "").trim();
  let qty: number | null = null;
  let unit: "SLABS" | "AREA_M2" | null = null;
  if (qtyRaw !== "") {
    if (unitRaw !== "SLABS" && unitRaw !== "AREA_M2") {
      redirect(`${next}?minErr=unit`);
    }
    unit = unitRaw as "SLABS" | "AREA_M2";
    // Плиты — целое («10»), м² — десятичное («12,5»): общие парсеры приёмки.
    const parsed =
      unit === "SLABS" ? parsePositiveInt(qtyRaw) : parsePositiveDecimal(qtyRaw);
    if (parsed === undefined || parsed === null) {
      redirect(`${next}?minErr=${unit === "SLABS" ? "qtySlabs" : "qtyArea"}`);
    }
    qty = parsed;
  }

  const label =
    qty !== null && unit !== null ? formatThreshold({ qty, unit }) + (unit === "SLABS" ? " пл." : "") : null;
  const found = await db.stoneType.findUnique({
    where: { id: stoneTypeId },
    select: { id: true, name: true },
  });
  if (!found) redirect(`${next}?minErr=notfound`);

  await db.$transaction(async (tx) => {
    await tx.stoneType.update({
      where: { id: stoneTypeId },
      data: {
        minStockQty: qty === null ? null : qty.toFixed(3),
        minStockUnit: unit,
        // Порог снят — пометка «сигнал отправлен» больше не нужна.
        ...(qty === null ? { lowStockAlertedAt: null } : {}),
      },
    });
    await tx.auditLog.create({
      data: {
        userId: me!.id,
        action: "STATUS_CHANGE",
        entityType: "StoneType",
        entityId: stoneTypeId,
        payload: {
          kind: "stonetype.minstock",
          name: found!.name,
          minStockQty: qty,
          minStockUnit: unit,
          label,
        },
      },
    });
  });

  // ТЗ №20 C — после коммита; сбой проверки не отменяет сохранение порога.
  if (qty !== null) await checkMinStockSafe({ stoneTypeIds: [stoneTypeId] });

  revalidatePath(next);
  revalidatePath("/");
  redirect(`${next}?minOk=1`);
}

/**
 * ТЗ №20 H (§9.1) — «Ориентир цены» вида: сум/м² и $/м² (оба необязательны,
 * пусто = снять). Только владелец (canSetPriceHint) — по РЕАЛЬНОЙ сессии.
 * Изменение — в «Историю» (было → стало).
 */
export async function setPriceHint(formData: FormData): Promise<void> {
  const next = safeNext(formData.get("next"));
  const me = await getRealSessionUser();
  if (
    !me ||
    !capabilitiesForUser(me).canSetPriceHint
  ) {
    redirect(`${next}?hintErr=denied`);
  }

  const stoneTypeId = String(formData.get("stoneTypeId") ?? "").trim();
  if (!stoneTypeId) redirect(`${next}?hintErr=notfound`);
  const uzs = parsePriceHint(String(formData.get("priceHintUzsM2") ?? ""));
  const usd = parsePriceHint(String(formData.get("priceHintUsdM2") ?? ""));
  if (uzs === undefined) redirect(`${next}?hintErr=uzs`);
  if (usd === undefined) redirect(`${next}?hintErr=usd`);

  const found = await db.stoneType.findUnique({
    where: { id: stoneTypeId },
    select: { id: true, name: true, priceHintUzsM2: true, priceHintUsdM2: true },
  });
  if (!found) redirect(`${next}?hintErr=notfound`);

  await db.$transaction(async (tx) => {
    await tx.stoneType.update({
      where: { id: stoneTypeId },
      data: {
        priceHintUzsM2: uzs === null ? null : uzs!.toFixed(2),
        priceHintUsdM2: usd === null ? null : usd!.toFixed(2),
      },
    });
    await tx.auditLog.create({
      data: {
        userId: me!.id,
        action: "STATUS_CHANGE",
        entityType: "StoneType",
        entityId: stoneTypeId,
        payload: {
          kind: "stonetype.pricehint",
          name: found!.name,
          from: formatPriceHint(found!.priceHintUzsM2, found!.priceHintUsdM2),
          to: formatPriceHint(uzs, usd),
          priceHintUzsM2: uzs,
          priceHintUsdM2: usd,
        },
      },
    });
  });

  revalidatePath(next);
  redirect(`${next}?hintOk=1`);
}

/**
 * ТЗ №20 I (§10.1) — флаг вида «Показывать в каталоге» (show = "1" / "0").
 * Только владелец (canToggleCatalog) — по РЕАЛЬНОЙ сессии. В «Историю».
 */
export async function setShowInCatalog(formData: FormData): Promise<void> {
  const next = safeNext(formData.get("next"));
  const me = await getRealSessionUser();
  if (
    !me ||
    !capabilitiesForUser(me).canToggleCatalog
  ) {
    redirect(`${next}?catErr=denied`);
  }
  const stoneTypeId = String(formData.get("stoneTypeId") ?? "").trim();
  const show = String(formData.get("show") ?? "") === "1";
  const found = stoneTypeId
    ? await db.stoneType.findUnique({
        where: { id: stoneTypeId },
        select: { id: true, name: true, showInCatalog: true },
      })
    : null;
  if (!found) redirect(`${next}?catErr=notfound`);
  if (found!.showInCatalog !== show) {
    await db.$transaction(async (tx) => {
      await tx.stoneType.update({ where: { id: stoneTypeId }, data: { showInCatalog: show } });
      await tx.auditLog.create({
        data: {
          userId: me!.id,
          action: "STATUS_CHANGE",
          entityType: "StoneType",
          entityId: stoneTypeId,
          payload: {
            kind: "stonetype.catalog",
            name: found!.name,
            from: found!.showInCatalog,
            to: show,
          },
        },
      });
    });
  }
  revalidatePath(next);
  revalidatePath("/katalog");
  redirect(`${next}?catOk=1`);
}

/**
 * §6.7 «B» — сгенерировать AI-интерьеры камня (ресепшен/ванная/гостиная) по его
 * фото (image-to-image). ТОЛЬКО OWNER/MANAGER (стоит денег — по явному действию).
 * Берём последнее фото-образец камня как референс, генерим сцены, кладём в Vercel
 * Blob, создаём Photo(kind=INTERIOR_AI, storageKey=URL). Старые интерьеры вида
 * заменяются. Fail-closed: нет ключа/фото/результата → аккуратная ошибка в UI.
 */
export async function generateInteriors(formData: FormData): Promise<void> {
  const { generateInteriors: genInteriors } = await import("@/lib/interior-ai");
  const { getFile, downloadFile } = await import("@/lib/telegram");
  // Аудит ТЗ №7 #29 — общий helper storePhotoBlob (был локальный put+create).
  const { storePhotoBlob } = await import("@/lib/photo-blob");

  const me = await getRealSessionUser();
  const stoneTypeId = String(formData.get("stoneTypeId") ?? "");
  const back = stoneTypeId ? `/kamen/${stoneTypeId}` : "/poisk";
  // T-14 — интерьеры (в т.ч. AI) — право canUploadInterior (OWNER/MANAGER в базе).
  if (!me || !capabilitiesForUser(me).canUploadInterior) {
    redirect(`${back}?aiErr=denied`);
  }
  if (!stoneTypeId) redirect(`${back}?aiErr=notfound`);

  const stone = await db.stoneType.findUnique({
    where: { id: stoneTypeId },
    select: { id: true, name: true, rockType: true, color: true },
  });
  if (!stone) redirect(`${back}?aiErr=notfound`);

  // Референс — последнее «настоящее» фото камня (образец/плита), НЕ AI-интерьер.
  const ref = await db.photo.findFirst({
    where: {
      stoneTypeId,
      kind: { in: ["SAMPLE", "SLAB", "PIECE"] },
      storageKey: { not: { startsWith: "http" } }, // Telegram file_id, не blob
    },
    orderBy: { createdAt: "desc" },
    select: { storageKey: true },
  });
  if (!ref) redirect(`${back}?aiErr=nophoto`);

  // Тянем байты фото-референса из Telegram.
  let refBytes: Uint8Array | null = null;
  let refMime = "image/jpeg";
  try {
    const file = await getFile(ref.storageKey);
    if (file?.file_path) {
      const b = await downloadFile(file.file_path);
      if (b) {
        refBytes = b;
        if (file.file_path.endsWith(".png")) refMime = "image/png";
        else if (file.file_path.endsWith(".webp")) refMime = "image/webp";
      }
    }
  } catch {
    /* fall through — refBytes останется null */
  }
  if (!refBytes) redirect(`${back}?aiErr=nophoto`);

  const desc = [stone.name, stone.rockType, stone.color]
    .filter(Boolean)
    .join(", ");

  const { images: interiors, error: genErr } = await genInteriors(
    { bytes: refBytes, mediaType: refMime },
    desc,
  );
  if (interiors.length === 0) {
    // Точную причину (нет кредитов AI Gateway / ключа / модель) показываем в UI.
    const reason = genErr ? `failed:${genErr.slice(0, 180)}` : "failed";
    redirect(`${back}?aiErr=${encodeURIComponent(reason)}`);
  }

  // Кладём в Blob + пересоздаём Photo(INTERIOR_AI): сперва удаляем старые интерьеры.
  const now = new Date();
  const stamp = now.getTime();
  try {
    await db.photo.deleteMany({ where: { stoneTypeId, kind: "INTERIOR_AI" } });
    for (const it of interiors) {
      await storePhotoBlob({
        pathPrefix: `interiors/${stoneTypeId}/${it.scene}-${stamp}`,
        bytes: it.bytes as unknown as Buffer,
        mediaType: it.mediaType,
        kind: "INTERIOR_AI",
        takenAt: now,
        stoneTypeId,
      });
    }
  } catch (err) {
    console.error("[kamen] generateInteriors: сохранение упало:", err);
    redirect(`${back}?aiErr=failed`);
  }

  revalidatePath(back);
  redirect(`${back}?aiOk=${interiors.length}`);
}
