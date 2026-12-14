"use server";

// ТЗ №14 §3 — server actions: сохранить правку партии.

import { revalidatePath } from "next/cache";
import { scheduleTraitsRefresh } from "@/lib/traits-hook";
import { redirect } from "next/navigation";
import {
  applyBatchEdit,
  BatchEditError,
  parseDateOnly,
  parseLocationRow,
  parseOptionalCm,
  type BatchEditInput,
} from "@/lib/batch-edit";
import {
  parseQuantityField,
  parsePositiveInt,
  parsePositiveDecimal,
} from "@/lib/validators/intake";
import { getCapabilities, currentActorId } from "@/lib/session";
import { parseThicknessCm, roundArea2, computeAreaM2 } from "@/lib/dimensions";
import {
  decodeSlabSizesField,
  MAX_SLAB_SIZE_ROWS,
  normalizeSlabSizes,
  patternAutoAreaM2,
  type SlabSize,
} from "@/lib/slab-sizes";
import { strOf, allOf } from "@/lib/form";
import { MAX_BATCH_PHOTOS } from "@/lib/photos";
import { ensureFormError } from "@/lib/form-errors";
import { findUnknownLocations } from "@/lib/warehouse-grid";
import { putPhotoBlob } from "@/lib/photo-blob";
import { checkMinStockSafe } from "@/lib/min-stock-hook";
import { getLocale } from "@/lib/i18n/server";
import priemka from "@/i18n/priemka";

export type BatchEditFormState = {
  errors: Record<string, string>;
};

/** W8-A — patId / locPattern нового узора (ещё нет id в БД): «new:<n>». */
const NEW_PAT_PREFIX = "new:";

/** Same limit as intake pattern photo (priemka/actions). */
const MAX_PATTERN_PHOTO_BYTES = 15 * 1024 * 1024;

export async function submitBatchEdit(
  _prev: BatchEditFormState,
  formData: FormData,
): Promise<BatchEditFormState> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const ea = priemka[locale].ea;
  const v = priemka[locale].val;
  if (!caps.canManageWarehouse) {
    return { errors: { form: ea.denied } };
  }

  const actorId = await currentActorId();
  if (!actorId) {
    return { errors: { form: ea.noUser } };
  }

  // Access placeholder (ТЗ №14 §3.2): quantity → OWNER only; dims/details → warehouse.
  // canSeeHistory is OWNER-only in permissions.ts — use as owner proxy without new cap.
  // Согласовано 2026-08-12: владелец + зав. складом (см. комментарий на
  // странице редактирования). Домен `applyBatchEdit` всё равно перепроверяет
  // этот флаг и отдельно держит защиту «не ниже проданного/забронированного».
  const canEditQuantity = caps.canEditBatchQuantity;

  const str = strOf(formData);
  const all = allOf(formData);
  const batchId = str("batchId");
  if (!batchId) return { errors: { form: ea.noBatch } };

  const errors: Record<string, string> = {};

  const expSlabs = parseQuantityField(str("expectedSlabsTotal"), "int");
  const expArea = parseQuantityField(str("expectedAreaTotalM2"), "decimal");
  // expected sold: integers/decimals as stored (0 ok)
  const expSoldSlabsRaw = str("expectedSlabsSoldDirect");
  const expSoldSlabs = /^\d+$/.test(expSoldSlabsRaw)
    ? Number(expSoldSlabsRaw)
    : NaN;
  const expSoldArea = parsePositiveDecimal(str("expectedAreaSoldDirectM2"));
  const expSoldAreaVal =
    str("expectedAreaSoldDirectM2").trim() === "" ||
    str("expectedAreaSoldDirectM2").trim() === "0" ||
    str("expectedAreaSoldDirectM2").trim() === "0,0"
      ? 0
      : expSoldArea === null || expSoldArea === undefined
        ? NaN
        : expSoldArea;

  if (!Number.isSafeInteger(expSoldSlabs) || Number.isNaN(expSoldAreaVal)) {
    return {
      errors: {
        form: ea.stale,
      },
    };
  }

  const slabsTotal = parseQuantityField(str("slabsTotal"), "int");
  if (slabsTotal === undefined) {
    errors.slabsTotal = ea.slabs;
  }
  let areaTotalM2 = parseQuantityField(str("areaTotalM2"), "decimal");
  if (areaTotalM2 === undefined) {
    errors.areaTotalM2 = ea.area;
  }
  // ТЗ №22 — "0" = «Авто» (площадь = плит × размер, пересчитываем здесь),
  // "1" = «Вручную». Нет поля (старая форма) — признак не трогаем.
  const rawAreaManual = formData.get("areaManual");
  let areaManual: boolean | undefined =
    rawAreaManual === "0" ? false : rawAreaManual === "1" ? true : undefined;

  const lengthMm = parseOptionalCm(str("lengthMm"));
  if (lengthMm === undefined) errors.lengthMm = ea.length;
  const widthMm = parseOptionalCm(str("widthMm"));
  if (widthMm === undefined) errors.widthMm = ea.width;
  // ТЗ №12 + решение владельца 2026-08-10: толщина ДРОБНАЯ (18 мм = 1,8 см).
  // ТЗ №19 A3 — толщина обязательна при сохранении: однородная партия — на
  // уровне партии; партия с узорами — в каждом узоре (ниже), партия может
  // остаться пустой (как в приёмке).
  const hasPatterns = all("patId").some((id) => id.trim() !== "");
  const thicknessMm = parseThicknessCm(str("thicknessMm"));
  if (thicknessMm === undefined) {
    errors.thicknessMm = v.thicknessRequired;
  } else if (thicknessMm === null && !hasPatterns) {
    errors.thicknessMm = v.thicknessRequired;
  }

  // ТЗ №22 A — авто или пустая площадь при известных плитах и размере → считаем.
  if (!hasPatterns && canEditQuantity && (areaManual === false || areaTotalM2 === null)) {
    const auto =
      typeof slabsTotal === "number" && typeof lengthMm === "number" && typeof widthMm === "number"
        ? computeAreaM2(lengthMm, widthMm, slabsTotal)
        : null;
    if (auto !== null) {
      areaTotalM2 = roundArea2(auto);
      areaManual = false;
      delete errors.areaTotalM2;
    } else if (areaTotalM2 !== null) {
      // Посчитать не из чего — значит, введено руками.
      areaManual = true;
    }
  }
  // ТЗ №22 — ручная площадь хранится с 2 знаками. Только НОВОЕ значение:
  // старую партию с 3 знаками правка даты/поставщика не меняет.
  if (
    canEditQuantity &&
    typeof areaTotalM2 === "number" &&
    areaManual !== false &&
    (expArea == null || Math.abs(areaTotalM2 - expArea) > 1e-9)
  ) {
    areaTotalM2 = roundArea2(areaTotalM2);
    if (areaTotalM2 <= 0) errors.areaTotalM2 = ea.areaMin;
  }

  const arrivedAt = parseDateOnly(str("arrivedAt"));
  if (!arrivedAt) errors.arrivedAt = ea.arrivedAt;

  const supplierNote = str("supplierNote").trim() || null;

  // Locations. locId — id существующей строки BatchLocation (пусто = новая):
  // строка с id правится на месте, чтобы пережили привязка «Что здесь»
  // (ТЗ №18 §3) и ссылки фотозапросов. locPattern — id узора («» = весь приход).
  const locIds = all("locId");
  const locBlocks = all("locBlock");
  const locLms = all("locLandmark");
  const locSlabs = all("locSlabs");
  const locAreas = all("locArea");
  const locPatterns = all("locPattern");
  const locations: BatchEditInput["locations"] = [];
  // U2 — номер строки формы для каждой принятой локации: пустые и ошибочные
  // строки пропускаются, и без этого ошибка «блока нет в карте» уходила в
  // соседнюю строку («Локация 1» вместо «Локация 2»).
  const locFormIndex: number[] = [];
  for (let i = 0; i < Math.max(locBlocks.length, 1); i++) {
    const block = locBlocks[i] ?? "";
    const landmark = locLms[i] ?? "";
    if (!block.trim() && !landmark.trim()) continue;
    const parsed = parseLocationRow(
      {
        block,
        landmark,
        slabsHere: locSlabs[i] ?? "",
        areaHereM2: locAreas[i] ?? "",
      },
      locale,
    );
    if (!parsed.ok) {
      // W7-A B5 — ошибка у своего поля строки (блок / плиты / м²).
      const key =
        parsed.field === "slabs"
          ? `loc-${i}-slabs`
          : parsed.field === "area"
            ? `loc-${i}-area`
            : `loc-${i}`;
      errors[key] = parsed.message;
      continue;
    }
    // W8-A — «Что здесь» = новый узор этой же правки: value «new:…».
    const pat = (locPatterns[i] ?? "").trim();
    locFormIndex.push(i);
    locations.push({
      ...parsed.data,
      id: (locIds[i] ?? "").trim() || null,
      batchPatternId: pat && !pat.startsWith(NEW_PAT_PREFIX) ? pat : null,
      newPatternKey: pat.startsWith(NEW_PAT_PREFIX) ? pat : null,
    });
  }

  // Patterns (text) + optional photo ops (aligned by index with patId).
  const pIds = all("patId");
  const pDesc = all("patDesc");
  const pTh = all("patThickness");
  const pLen = all("patLength");
  const pWid = all("patWidth");
  const pSlabs = all("patSlabs");
  const pArea = all("patArea");
  const pAreaManual = all("patAreaManual");
  // W11-A — «Размер у каждой плиты свой»: JSON строк или "" (один размер).
  const pSizes = all("patSizes");
  const patPhotoFiles = formData.getAll("patPhoto");
  const patterns: BatchEditInput["patterns"] = [];
  // W8-A — новые узоры (patId «new:…») и убранные (patRemove). Только у
  // владельца; домен (applyBatchEdit) перепроверяет и отказывает сам.
  const newPatterns: NonNullable<BatchEditInput["newPatterns"]> = [];
  const removePatternIds = all("patRemove")
    .map((x) => x.trim())
    .filter(Boolean);
  type PhotoOp = NonNullable<BatchEditInput["patternPhotoOps"]>[number];
  if (
    !canEditQuantity &&
    (removePatternIds.length > 0 || pIds.some((x) => x.trim().startsWith(NEW_PAT_PREFIX)))
  ) {
    const msg = priemka[locale].be.ownerPatternAddRemove;
    return { errors: { patterns: msg, form: msg } };
  }

  const photoOps: PhotoOp[] = [];
  const newPhotoByKey = new Map<string, { storageKey: string; takenAt: Date }>();

  for (let i = 0; i < pIds.length; i++) {
    const id = (pIds[i] ?? "").trim();
    if (!id) continue;
    // ТЗ №22 B3 — пустое описание → «Узор N» (N — номер строки в партии).
    const description = (pDesc[i] ?? "").trim() || `Узор ${i + 1}`;
    // Толщина узор-подгруппы — дробная (ТЗ №12); ТЗ №22 B4 — необязательна.
    const th = parseThicknessCm(pTh[i] ?? "");
    if (th === undefined) {
      errors[`pat-${i}-th`] = ea.patThickness;
    }
    const sc = parsePositiveInt(pSlabs[i] ?? "");
    if (sc === null || sc === undefined) {
      errors[`pat-${i}-slabs`] = ea.patSlabs;
    }
    // W11-A — свой размер у каждой плиты: каждая строка обязательна (как в
    // приёмке), строк — сколько плит; размер узора = первая плита.
    const sizeRows = decodeSlabSizesField(pSizes[i]);
    let len: number | null | undefined;
    let wid: number | null | undefined;
    let sizes: SlabSize[] | null = null;
    if (sizeRows !== undefined) {
      const parsed: SlabSize[] = [];
      sizeRows.slice(0, MAX_SLAB_SIZE_ROWS).forEach((r, j) => {
        const l = parsePositiveInt(r.lengthMm);
        const w = parsePositiveInt(r.widthMm);
        if (typeof l !== "number") errors[`pat-${i}-size-${j}-len`] = v.patLength;
        if (typeof w !== "number") errors[`pat-${i}-size-${j}-wid`] = v.patWidth;
        if (typeof l === "number" && typeof w === "number") {
          parsed.push({ lengthMm: l, widthMm: w });
        }
      });
      let countOk = true;
      if (sizeRows.length > MAX_SLAB_SIZE_ROWS || (typeof sc === "number" && sc > MAX_SLAB_SIZE_ROWS)) {
        errors[`pat-${i}-sizes`] = v.slabSizesMax(MAX_SLAB_SIZE_ROWS);
        countOk = false;
      } else if (sizeRows.length === 0 || (typeof sc === "number" && sizeRows.length !== sc)) {
        errors[`pat-${i}-sizes`] = v.patSizesCount(typeof sc === "number" ? sc : 0);
        countOk = false;
      }
      if (countOk && parsed.length === sizeRows.length) {
        sizes = parsed;
        len = parsed[0].lengthMm;
        wid = parsed[0].widthMm;
      }
    } else {
      len = parseOptionalCm(pLen[i] ?? "");
      if (len === undefined) errors[`pat-${i}-len`] = ea.patLength;
      wid = parseOptionalCm(pWid[i] ?? "");
      if (wid === undefined) errors[`pat-${i}-wid`] = ea.patWidth;
    }
    // ТЗ №22 B2 — м² узора: «Авто» ("0") или пусто → плит × длина × ширина.
    let patManual: boolean | undefined =
      pAreaManual[i] === "0" ? false : pAreaManual[i] === "1" ? true : undefined;
    let ar = parsePositiveDecimal(pArea[i] ?? "");
    if (canEditQuantity && (patManual === false || ar === null)) {
      const auto =
        typeof sc === "number" && typeof len === "number" && typeof wid === "number"
          ? patternAutoAreaM2(len, wid, sc, sizes)
          : null;
      if (auto !== null) {
        ar = roundArea2(auto);
        patManual = false;
      } else if (ar !== null && ar !== undefined) {
        patManual = true;
      }
    }
    // W7-A B7 — «Авто» не из чего посчитать, потому что ошибка в размере или
    // плитах: настоящая ошибка — там, вторую строку про м² не показываем.
    const areaDerived =
      patManual === false &&
      (len === undefined || wid === undefined || sc === null || sc === undefined);
    if ((ar === null || ar === undefined) && !areaDerived) {
      errors[`pat-${i}-area`] = ea.patArea;
    }
    const isNew = id.startsWith(NEW_PAT_PREFIX);
    if (
      description &&
      th !== undefined &&
      len !== undefined &&
      wid !== undefined &&
      sc !== null &&
      sc !== undefined &&
      ar !== null &&
      ar !== undefined &&
      isNew
    ) {
      newPatterns.push({
        key: id,
        description,
        thicknessMm: th,
        lengthMm: len,
        widthMm: wid,
        slabsCount: sc,
        areaM2: ar,
        areaManual: patManual,
        // Нет поля (старая открытая вкладка) — размеры плит не трогаем.
        slabSizes: pSizes[i] === undefined ? undefined : normalizeSlabSizes(sizes),
      });
    } else if (
      description &&
      th !== undefined &&
      len !== undefined &&
      wid !== undefined &&
      sc !== null &&
      sc !== undefined &&
      ar !== null &&
      ar !== undefined
    ) {
      patterns.push({
        id,
        description,
        thicknessMm: th,
        lengthMm: len,
        widthMm: wid,
        slabsCount: sc,
        areaM2: ar,
        areaManual: patManual,
        // Нет поля (старая открытая вкладка) — размеры плит не трогаем.
        slabSizes: pSizes[i] === undefined ? undefined : normalizeSlabSizes(sizes),
      });
    }

    // Photo: clear checkbox wins over new file if both set (explicit remove).
    const clear = !isNew && formData.get(`patPhotoClear-${id}`) === "1";
    const file = patPhotoFiles[i];
    const hasFile =
      file instanceof File && file.size > 0 && file.type.startsWith("image/");
    if (clear) {
      photoOps.push({ patternId: id, op: "clear" });
    } else if (hasFile && file instanceof File) {
      if (file.size > MAX_PATTERN_PHOTO_BYTES) {
        errors[`pat-${i}-photo`] =
          ea.patPhotoSize;
      } else if (!file.type.startsWith("image/")) {
        errors[`pat-${i}-photo`] = ea.patPhotoType;
      } else {
        // Blob put BEFORE domain TX (network). DB Photo.create is inside applyBatchEdit.
        try {
          const buf = Buffer.from(await file.arrayBuffer());
          const { storageKey } = await putPhotoBlob({
            pathPrefix: `patterns/${batchId}/${isNew ? `new-${Date.now()}-${i}` : `${id}-${Date.now()}`}`,
            bytes: buf,
            mediaType: file.type || "image/jpeg",
          });
          if (isNew) {
            newPhotoByKey.set(id, { storageKey, takenAt: new Date() });
          } else {
            photoOps.push({
              patternId: id,
              op: "set",
              storageKey,
              takenAt: new Date(),
            });
          }
        } catch {
          errors[`pat-${i}-photo`] =
            ea.patPhotoUpload;
        }
      }
    }
  }

  // ТЗ №17 §6 — локация только из карты склада: правка партии не должна
  // заводить блоки в обход «Карты» так же, как и приёмка.
  for (const u of await findUnknownLocations(locations)) {
    errors[`loc-${locFormIndex[u.index] ?? u.index}`] =
      u.reason === "block"
        ? ea.unknownBlock(u.block)
        : ea.unknownLandmark(u.block, u.landmark);
  }

  if (Object.keys(errors).length > 0) {
    return { errors: ensureFormError(errors, undefined, locale) };
  }
  if (slabsTotal === undefined || areaTotalM2 === undefined) {
    return { errors: { form: ea.checkQty } };
  }
  if (
    lengthMm === undefined ||
    widthMm === undefined ||
    thicknessMm === undefined ||
    !arrivedAt
  ) {
    return { errors: { form: ea.checkDims } };
  }

  // ТЗ №16 B / §106 — «фото партии должно быть доступно и в редактировании».
  // Отбираем годные файлы ДО доменной правки: фото партии — само по себе
  // изменение, и правка «только фото» не должна упираться в NO_CHANGES.
  const batchPhotoFiles = formData
    .getAll("batchPhoto")
    .filter(
      (f): f is File =>
        f instanceof File &&
        f.size > 0 &&
        f.type.startsWith("image/") &&
        f.size <= MAX_PATTERN_PHOTO_BYTES,
    )
    .slice(0, MAX_BATCH_PHOTOS);
  let photoOnly = false;

  try {
    const result = await applyBatchEdit({
      batchId,
      expected: {
        slabsTotal: expSlabs ?? null,
        areaTotalM2: expArea ?? null,
        slabsSoldDirect: expSoldSlabs,
        areaSoldDirectM2: expSoldAreaVal,
        lengthMm: parseOptionalCm(str("expectedLengthMm")) ?? null,
        widthMm: parseOptionalCm(str("expectedWidthMm")) ?? null,
        thicknessMm: parseThicknessCm(str("expectedThicknessMm")) ?? null,
        supplierNote: str("expectedSupplierNote").trim() || null,
        arrivedAtIso: str("expectedArrivedAt"),
      },
      slabsTotal: slabsTotal ?? null,
      areaTotalM2: areaTotalM2 ?? null,
      areaManual,
      lengthMm,
      widthMm,
      thicknessMm,
      supplierNote,
      arrivedAt,
      locations,
      patterns,
      patternPhotoOps: photoOps.length > 0 ? photoOps : undefined,
      newPatterns:
        newPatterns.length > 0
          ? newPatterns.map((np) => {
              const photo = newPhotoByKey.get(np.key);
              return photo ? { ...np, photo } : np;
            })
          : undefined,
      removePatternIds: removePatternIds.length > 0 ? removePatternIds : undefined,
      actorId,
      canEditQuantity,
      locale,
    }).catch((e: unknown) => {
      // Поля не менялись, но есть новое фото партии — это валидная правка:
      // домен всё проверил и ничего не записал (TX откатилась), фото сохраним ниже.
      if (
        e instanceof BatchEditError &&
        e.code === "NO_CHANGES" &&
        batchPhotoFiles.length > 0
      ) {
        photoOnly = true;
        return { batchId, changes: [] };
      }
      throw e;
    });

    // ПОСЛЕ доменной транзакции: партия уже изменена, а загрузка в Blob — сеть,
    // и её сбой не должен откатывать правку. Фото только добавляются: §1.9
    // «фото хранится вечно, DELETE нет».
    let storedPhotos = 0;
    if (batchPhotoFiles.length > 0) {
      const { storePhotoBlob } = await import("@/lib/photo-blob");
      const now = new Date();
      for (let i = 0; i < batchPhotoFiles.length; i++) {
        const file = batchPhotoFiles[i];
        try {
          await storePhotoBlob({
            pathPrefix: `batches/${batchId}/${now.getTime()}-${i}`,
            bytes: Buffer.from(await file.arrayBuffer()),
            mediaType: file.type,
            kind: "BATCH",
            takenAt: now,
            takenById: actorId,
            batchId,
          });
          storedPhotos++;
        } catch (err) {
          console.error("[priemka/edit] фото партии загрузка упала:", err);
        }
      }
    }

    // Правка «только фото», а ни одно фото не сохранилось — это не успех.
    if (photoOnly && storedPhotos === 0) {
      return { errors: { form: ea.batchPhotoUpload } };
    }

    // ТЗ №20 C — правка количества меняет остаток: пересчитать порог вида.
    await checkMinStockSafe({ batchIds: [batchId] });
    // ТЗ №20 K (§12.1) — новое фото узора → признаки (в фоне, после ответа).
    scheduleTraitsRefresh([batchId]);

    // Фото партии считается одним изменённым полем.
    const changedN = result.changes.length + (storedPhotos > 0 ? 1 : 0);
    redirect(
      `/priemka?edited=1&list=1&batch=${encodeURIComponent(result.batchId)}&n=${changedN}`,
    );
  } catch (e) {
    if (e instanceof BatchEditError) {
      if (e.field) {
        return { errors: { [e.field]: e.message, form: e.message } };
      }
      return { errors: { form: e.message } };
    }
    throw e;
  }
}
