"use server";

// Приёмка партии — server action (TZ §5.1, §6.3).
// Вся запись — ОДНОЙ транзакцией: StoneType (если новый) + Batch +
// BatchLocation[] + AuditLog(INTAKE) — правило data-model.md §1.10.

import { revalidatePath } from "next/cache";
import { parseSupplierChoice } from "@/lib/suppliers";
import specsDict from "@/i18n/specs";
import { scheduleTraitsRefresh } from "@/lib/traits-hook";
import { Prisma } from "@prisma/client";
import { redirect, RedirectType } from "next/navigation";
import { purgeRouterCache } from "@/lib/router-cache";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { sendMessage } from "@/lib/telegram";
import {
  createAndDispatchPhotoRequest,
  PhotoRequestError,
} from "@/lib/photo-requests";
import {
  validateIntake,
  validateIntakeDate,
  validateIntakeStone,
  type IntakeErrors,
  type IntakeInput,
} from "@/lib/validators/intake";
import {
  createIntakePiecesWithReceipt,
  parseIntakePieces,
  type IntakePiecesSummary,
} from "@/lib/intake-pieces";
import { BreakError } from "@/lib/breaking";
import { strOf, allOf } from "@/lib/form";
import { decodeSlabSizesField } from "@/lib/slab-sizes";
import { validateLocationsAgainstGrid } from "@/lib/warehouse-grid";
import { MAX_BATCH_PHOTOS } from "@/lib/photos";
import { ensureFormError } from "@/lib/form-errors";
import {
  createIntakeWithReceipt,
  IntakeConcurrentClaimError,
  IntakeFieldError,
  parseMutationId,
} from "@/lib/intake-receipt";
import { checkMinStockSafe } from "@/lib/min-stock-hook";
import { notifyPhotoRequestSafe, notifyStockInSafe } from "@/lib/notify-events";
import { planIntakeStorage } from "@/lib/intake-separate";
import { getLocale } from "@/lib/i18n/server";
import priemka from "@/i18n/priemka";
import slabsDict from "@/i18n/slabs";
import { SlabTrackingError } from "@/lib/slab-tracking";

export interface IntakeFormState {
  errors: IntakeErrors;
}

/** ТЗ №7 §3 — предел размера фото узора (телефонный снимок ≈ до 15 МБ). */
const MAX_PATTERN_PHOTO_BYTES = 15 * 1024 * 1024;

// Простая транслитерация RU → latin для qrSlug (StoneType.qrSlug unique).
const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh",
  з: "z", и: "i", й: "j", к: "k", л: "l", м: "m", н: "n", о: "o",
  п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c",
  ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e",
  ю: "yu", я: "ya",
};

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .split("")
    .map((ch) => TRANSLIT[ch] ?? ch)
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || "vid";
}

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 7);
}

function readInput(formData: FormData): IntakeInput {
  const str = strOf(formData);
  const all = allOf(formData);
  const blocks = all("locBlock");
  const landmarks = all("locLandmark");
  const slabs = all("locSlabsHere");
  const areas = all("locAreaHereM2");
  // ТЗ №18 §3 — «Что здесь»: индекс узора ("" = весь приход).
  const locPatterns = all("locPattern");
  // ТЗ №3 — узор-подгруппы (параллельные массивы).
  const patDesc = all("patDescription");
  const patThick = all("patThickness");
  const patLen = all("patLength");
  const patWid = all("patWidth");
  const patSlabs = all("patSlabs");
  const patArea = all("patArea");
  // ТЗ №22 — "0" = м² посчитаны формой (авто), "1" = введены руками.
  const patAreaManual = all("patAreaManual");
  // W11-A — «Размер у каждой плиты свой»: JSON строк или "" (один размер).
  const patSizes = all("patSizes");
  // G3 — «Отдельная плита» (параллельные массивы; нет полей — нет плит).
  const sepLen = all("sepLength");
  const sepWid = all("sepWidth");
  const sepThick = all("sepThickness");
  const sepNote = all("sepPriceNote");
  return {
    stoneTypeId: str("stoneTypeId"),
    newStoneType: formData.get("newStoneType") === "1",
    newName: str("newName"),
    newRockType: str("newRockType"),
    newColor: str("newColor"),
    newDescription: str("newDescription"),
    newBasePrice: str("newBasePrice"),
    // Правка 9 — «Применение» нового вида (чипы, подставлены по породе).
    newApplications: all("newApplications"),
    slabsTotal: str("slabsTotal"),
    areaTotalM2: str("areaTotalM2"),
    // Нет поля (старый клиент) → ручная: сервер не перезапишет введённое.
    areaManual: formData.get("areaManual") !== "0",
    lengthMm: str("lengthMm"),
    widthMm: str("widthMm"),
    thicknessMm: str("thicknessMm"),
    supplierNote: str("supplierNote"),
    arrivedAt: str("arrivedAt"),
    locations: blocks.map((block, i) => ({
      block,
      landmark: landmarks[i] ?? "",
      slabsHere: slabs[i] ?? "",
      areaHereM2: areas[i] ?? "",
      pattern: locPatterns[i] ?? "",
    })),
    patternsEnabled: formData.get("patternsEnabled") === "1",
    patterns: patDesc.map((description, i) => ({
      description,
      thicknessMm: patThick[i] ?? "",
      lengthMm: patLen[i] ?? "",
      widthMm: patWid[i] ?? "",
      slabs: patSlabs[i] ?? "",
      areaM2: patArea[i] ?? "",
      areaManual: patAreaManual[i] !== "0",
      slabSizes: decodeSlabSizesField(patSizes[i]),
    })),
    separateSlabs: sepLen.map((lengthMm, i) => ({
      lengthMm,
      widthMm: sepWid[i] ?? "",
      thicknessMm: sepThick[i] ?? "",
      priceNote: sepNote[i] ?? "",
    })),
  };
}

export async function submitIntake(
  _prev: IntakeFormState,
  formData: FormData,
): Promise<IntakeFormState> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  // R2 — DEFENSE-IN-DEPTH: приёмку делает склад (canManageWarehouse: OWNER/WAREHOUSE).
  // TZ §3: MANAGER складом не управляет. Прямой POST блокируется на сервере.
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const m = priemka[locale];
  if (!caps.canManageWarehouse) {
    return { errors: { form: m.actDenied } };
  }

  // Правка 43 — пришёл бой (куски), а не плиты: отдельный путь, партия не
  // заводится и не уменьшается.
  if (formData.get("intakeMode") === "pieces") {
    return submitPiecesIntake(formData, caps.canSeePrices, locale);
  }

  const result = validateIntake(readInput(formData), locale);
  if (!result.ok) {
    return { errors: ensureFormError({ ...result.errors }, undefined, locale) };
  }
  const data = result.data;

  // T-17 — «Учёт поштучно»: нужна каждая плита, значит — число плит партии.
  // Правка 44 — «есть плиты со сломанными углами»: углы отмечаются у каждой
  // плиты, значит партия сразу поштучно (после записи — список плит).
  const trackSlabs =
    formData.get("trackSlabs") === "1" || formData.get("brokenCorners") === "1";
  if (trackSlabs && planIntakeStorage(data).slabsTotal === null) {
    const msg = slabsDict[locale].trackNeedsCount;
    return { errors: ensureFormError({ slabsTotal: msg, trackSlabs: msg }, undefined, locale) };
  }

  // ТЗ №17 §6 — локация только из карты склада. Форма даёт селекты, но прямой
  // POST их обходит: без этой проверки справочник по-прежнему засорялся бы
  // блоками-опечатками, которые приёмка создаёт сама.
  // Тендер ТЗ T-21 — поставщик из справочника или «+ новый поставщик».
  const supplierChoice = parseSupplierChoice(
    String(formData.get("supplierId") ?? ""),
    String(formData.get("newSupplierName") ?? ""),
  );
  if (!supplierChoice.ok) {
    return {
      errors: ensureFormError({ supplierId: specsDict[locale].picker.newErr }, undefined, locale),
    };
  }

  const gridErrors = await validateLocationsAgainstGrid(data.locations, locale);
  if (Object.keys(gridErrors).length > 0) {
    return { errors: ensureFormError(gridErrors, undefined, locale) };
  }

  // W7-A2 — same logical intake must carry the same mutationId (client UUID).
  // Missing/invalid → refuse (do not silently mint server-side: that would
  // defeat de-dupe on retry).
  const mutationId = parseMutationId(formData.get("mutationId"));
  if (!mutationId) {
    return {
      errors: {
        form: m.actStale,
      },
    };
  }

  // userId в AuditLog nullable, поэтому пустая база не ломает приёмку.
  const actorId = await currentActorId();

  let summary: {
    stoneName: string;
    batchId: string;
    patternIds: string[];
    patternLocationIds: (string | null)[];
    separateSlabIds: string[];
    stoneTypeId: string | null;
    replay: boolean;
    trackedSlabs: number | null;
  };
  try {
    summary = await db.$transaction(
      async (tx) =>
        createIntakeWithReceipt(tx, {
          mutationId,
          actorId,
          data,
          canSeePrices: caps.canSeePrices,
          slugify,
          randomSuffix,
          locale,
          trackSlabs,
          supplier: supplierChoice.value,
        }),
      // T-17 — поштучная партия: тысячи плит одной транзакцией.
      trackSlabs ? { timeout: 60_000, maxWait: 10_000 } : undefined,
    );
  } catch (e) {
    // Concurrent race: this tx rolled back; winner's batch is committed.
    if (e instanceof IntakeConcurrentClaimError) {
      summary = e.winner;
    } else if (e instanceof SlabTrackingError) {
      return { errors: ensureFormError({ trackSlabs: e.message }, undefined, locale) };
    } else if (e instanceof IntakeFieldError) {
      return { errors: ensureFormError({ [e.field]: e.message }, undefined, locale) };
    } else if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      e.code === "P2002"
    ) {
      return {
        errors: {
          form: m.actSaveFailed,
        },
      };
    } else {
      throw e;
    }
  }

  // Replay / concurrent claim: domain already exists — skip Blob photos &
  // photo-requests (would duplicate side effects).

  // Side effects only on first successful create (not replay / concurrent claim).
  if (!summary.replay) {
    // ТЗ №7 §3 (BUG-02) — фото узор-подгрупп, загруженные ПРЯМО в форме приёмки.
    // Вне транзакции: партия уже сохранена, а put() в Blob — сетевая операция
    // (её сбой не должен откатывать приёмку). Индексы patPhoto выровнены с
    // data.patterns (валидация прошла → все строки на месте), а те — с patternIds.
    const patPhotoFiles = formData.getAll("patPhoto");
    const photographed = new Set<number>();
    if (summary.patternIds.length > 0) {
      // Аудит ТЗ №7 #29 — общий helper storePhotoBlob (put + Photo.create).
      const { storePhotoBlob } = await import("@/lib/photo-blob");
      const now = new Date();
      for (let i = 0; i < summary.patternIds.length; i++) {
        const file = patPhotoFiles[i];
        if (!(file instanceof File) || file.size === 0) continue; // фото не приложили
        if (!file.type.startsWith("image/") || file.size > MAX_PATTERN_PHOTO_BYTES) {
          continue; // не картинка / слишком большое — молча пропускаем (уйдёт в фотозапрос)
        }
        try {
          const buf = Buffer.from(await file.arrayBuffer());
          await storePhotoBlob({
            pathPrefix: `patterns/${summary.batchId}/${summary.patternIds[i]}-${now.getTime()}`,
            bytes: buf,
            mediaType: file.type,
            kind: "SAMPLE", // образец узора (не Telegram-file_id, а Blob-URL)
            takenAt: now, // «фиксация даты съёмки» — момент приёмки
            takenById: actorId,
            batchPatternId: summary.patternIds[i],
          });
          photographed.add(i);
        } catch (err) {
          // Фото не критично — партия сохранена; узор без фото уйдёт в фотозапрос ниже.
          console.error("[priemka] узор-фото загрузка упала:", err);
        }
      }
    }

    // ТЗ №16 B — общее фото партии. Отдельно от фото узора: узор — конкретный
    // рисунок для B2C, партия — как поставка пришла (паллета, состояние). Для
    // однородной партии без узоров это ЕДИНСТВЕННОЕ фото: раньше такой камень
    // был «слепым».
    //
    // Тот же принцип, что у фото узора: вне транзакции (партия уже сохранена),
    // сбой загрузки не откатывает приёмку, и на replay сюда не заходим —
    // повторная отправка формы не наплодит дублей в Blob.
    const batchPhotoFiles = formData
      .getAll("batchPhoto")
      .filter((f): f is File => f instanceof File && f.size > 0)
      .slice(0, MAX_BATCH_PHOTOS);
    if (batchPhotoFiles.length > 0) {
      const { storePhotoBlob } = await import("@/lib/photo-blob");
      const now = new Date();
      for (let i = 0; i < batchPhotoFiles.length; i++) {
        const file = batchPhotoFiles[i];
        if (
          !file.type.startsWith("image/") ||
          file.size > MAX_PATTERN_PHOTO_BYTES
        ) {
          continue; // не картинка / слишком большое — молча пропускаем
        }
        try {
          await storePhotoBlob({
            pathPrefix: `batches/${summary.batchId}/${now.getTime()}-${i}`,
            bytes: Buffer.from(await file.arrayBuffer()),
            mediaType: file.type,
            kind: "BATCH",
            takenAt: now, // «фиксируется дата съёмки» (ТЗ №16 §7)
            takenById: actorId,
            batchId: summary.batchId,
          });
        } catch (err) {
          // Не критично — партия сохранена, фото можно добавить в редактировании.
          console.error("[priemka] фото партии загрузка упала:", err);
        }
      }
    }

    // G3 — фото отдельной плиты (необязательно): Photo.SLAB этой плиты, как у
    // плиты, выделенной по фото. Вне транзакции, сбой не откатывает приёмку.
    const sepPhotoFiles = formData.getAll("sepPhoto");
    if (summary.separateSlabIds.length > 0) {
      const { storePhotoBlob } = await import("@/lib/photo-blob");
      const now = new Date();
      for (let i = 0; i < summary.separateSlabIds.length; i++) {
        const file = sepPhotoFiles[i];
        if (!(file instanceof File) || file.size === 0) continue;
        if (!file.type.startsWith("image/") || file.size > MAX_PATTERN_PHOTO_BYTES) {
          continue;
        }
        try {
          await storePhotoBlob({
            pathPrefix: `slabs/${summary.batchId}/${summary.separateSlabIds[i]}-${now.getTime()}`,
            bytes: Buffer.from(await file.arrayBuffer()),
            mediaType: file.type,
            kind: "SLAB",
            takenAt: now,
            takenById: actorId,
            stoneTypeId: summary.stoneTypeId,
            slabId: summary.separateSlabIds[i],
          });
        } catch (err) {
          console.error("[priemka] фото отдельной плиты загрузка упала:", err);
        }
      }
    }

    // ТЗ №3 — по узорам БЕЗ фото из формы АВТОМАТИЧЕСКИ ставим фотозапрос (Telegram).
    // ВНЕ транзакции: партия уже сохранена, сбой доставки НЕ откатывает приёмку.
    // Только когда есть actor (managerId — FK на User; в пустой базе actorId=null).
    if (summary.patternIds.length > 0 && actorId) {
      for (let i = 0; i < summary.patternIds.length; i++) {
        if (photographed.has(i)) continue; // фото уже приложено в форме — запрос не нужен
        try {
          const created = await createAndDispatchPhotoRequest(
            {
              managerId: actorId,
              batchId: summary.batchId,
              batchPatternId: summary.patternIds[i],
              // ТЗ №19 A4 — фотозапрос наследует локацию узора (блок ·
              // ориентир), а не «локация не указана».
              batchLocationId: summary.patternLocationIds[i] ?? null,
              comment: `Узор: ${data.patterns[i].description}`,
            },
            { db, sendMessage },
          );
          await notifyPhotoRequestSafe(db, created.request.id);
        } catch (err) {
          // Доставка не критична — партия сохранена. Логируем и продолжаем.
          if (!(err instanceof PhotoRequestError)) {
            console.error("[priemka] узор-фотозапрос ошибка:", err);
          }
        }
      }
    }
  }

  // Новая партия — владельцу и менеджерам в приложение (не повтор формы).
  if (!summary.replay) {
    const totals = planIntakeStorage(data);
    await notifyStockInSafe(db, {
      batchId: summary.batchId,
      stoneTypeId: summary.stoneTypeId,
      stoneName: summary.stoneName,
      slabs: totals.slabsTotal,
      areaM2: totals.areaTotalM2,
      actorId,
    });
  }
  // ТЗ №20 C — приёмка: остаток вырос → снять пометку «мало», если выше порога.
  await checkMinStockSafe({ batchIds: [summary.batchId] });
  // ТЗ №20 K (§12.1) — признаки узоров по новым фото: после ответа, в фоне.
  scheduleTraitsRefresh([summary.batchId]);

  // T-17 — поштучная партия: сразу список заведённых плит (массовая правка).
  // «Назад» после записи не должен показывать форму из кэша роутера (плита
  // уже разбита / партия уже принята): кэш сбрасываем, а запись истории с
  // формой заменяем итогом.
  purgeRouterCache("/priemka");
  if (summary.trackedSlabs !== null) {
    // Правка 44 — там же у каждой плиты «Сломанные углы».
    redirect(`/priemka/plity/${summary.batchId}?new=${summary.trackedSlabs}`, RedirectType.replace);
  }

  // W7-A — id партии: баннер успеха ведёт в карточку камня и к печати QR.
  const params = new URLSearchParams({
    ok: "1",
    stone: summary.stoneName,
    batch: summary.batchId,
  });
  // G3 — итог партии вместе с отдельными плитами (как записан в БД).
  const totals = planIntakeStorage(data);
  if (totals.slabsTotal !== null) params.set("slabs", String(totals.slabsTotal));
  if (totals.areaTotalM2 !== null) params.set("area", String(totals.areaTotalM2));
  if (totals.separate.length > 0) params.set("sep", String(totals.separate.length));
  redirect(`/priemka?${params.toString()}`, RedirectType.replace);
}

/**
 * Правка 43 — приёмка боя: вид (существующий / новый) + куски без партии.
 * Те же гейты, что у партии: роль (проверена выше), квитанция mutationId,
 * места только из карты склада, поставщик из справочника.
 */
async function submitPiecesIntake(
  formData: FormData,
  canSeePrices: boolean,
  locale: Awaited<ReturnType<typeof getLocale>>,
): Promise<IntakeFormState> {
  const m = priemka[locale];
  const input = readInput(formData);
  const errors: IntakeErrors = {};
  const stoneType = validateIntakeStone(input, errors, locale);
  const arrivedAt = validateIntakeDate(input.arrivedAt, errors, locale);
  const all = allOf(formData);
  const lens = all("pcLength");
  const wids = all("pcWidth");
  const sides = all("pcSides");
  const thick = all("pcThickness");
  const areas = all("pcArea");
  const blocks = all("pcBlock");
  const marks = all("pcLandmark");
  const parsed = parseIntakePieces(
    lens.map((lengthCm, i) => ({
      lengthCm,
      widthCm: wids[i] ?? "",
      sides: sides[i] ?? "",
      thickness: thick[i] ?? "",
      area: areas[i] ?? "",
      block: blocks[i] ?? "",
      landmark: marks[i] ?? "",
    })),
    locale,
  );
  if (!parsed.ok) Object.assign(errors, parsed.errors);
  if (Object.keys(errors).length > 0 || !stoneType || !parsed.ok) {
    return { errors: ensureFormError(errors, undefined, locale) };
  }

  const supplierChoice = parseSupplierChoice(
    String(formData.get("supplierId") ?? ""),
    String(formData.get("newSupplierName") ?? ""),
  );
  if (!supplierChoice.ok) {
    return {
      errors: ensureFormError({ supplierId: specsDict[locale].picker.newErr }, undefined, locale),
    };
  }
  // Место куска — только из карты склада (как у партии); ключи loc-i → piece-i.
  const gridErrors = await validateLocationsAgainstGrid(
    parsed.pieces.map((p) => ({ block: p.block, landmark: p.landmark })),
    locale,
  );
  if (Object.keys(gridErrors).length > 0) {
    const mapped: IntakeErrors = {};
    for (const [k, msg] of Object.entries(gridErrors)) {
      mapped[k.replace(/^loc-/, "piece-")] = msg;
    }
    return { errors: ensureFormError(mapped, undefined, locale) };
  }
  const mutationId = parseMutationId(formData.get("mutationId"));
  if (!mutationId) return { errors: { form: m.actStale } };
  const actorId = await currentActorId();

  let summary: IntakePiecesSummary;
  try {
    summary = await db.$transaction(async (tx) =>
      createIntakePiecesWithReceipt(tx, {
        mutationId,
        actorId,
        stoneType,
        pieces: parsed.pieces,
        arrivedAt,
        supplierNote: input.supplierNote.trim() || null,
        supplier: supplierChoice.value,
        canSeePrices,
        slugify,
        randomSuffix,
        locale,
      }),
    );
  } catch (e) {
    if (e instanceof IntakeConcurrentClaimError) {
      summary = { stoneName: e.winner.stoneName, stoneTypeId: null, pieceIds: [], replay: true };
    } else if (e instanceof IntakeFieldError) {
      return { errors: ensureFormError({ [e.field]: e.message }, undefined, locale) };
    } else if (e instanceof BreakError) {
      return { errors: ensureFormError({ pieces: e.message }, undefined, locale) };
    } else if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { errors: { form: m.actSaveFailed } };
    } else {
      throw e;
    }
  }

  // Фото кусков (необязательно) — вне транзакции, как фото партии: сбой
  // загрузки не откатывает приёмку, повтор формы (replay) фото не дублирует.
  if (!summary.replay) {
    const files = formData.getAll("pcPhoto");
    const { storePhotoBlob } = await import("@/lib/photo-blob");
    const now = new Date();
    for (let i = 0; i < summary.pieceIds.length; i++) {
      const file = files[i];
      if (!(file instanceof File) || file.size === 0) continue;
      if (!file.type.startsWith("image/") || file.size > MAX_PATTERN_PHOTO_BYTES) continue;
      try {
        await storePhotoBlob({
          pathPrefix: `pieces/${summary.pieceIds[i]}-${now.getTime()}`,
          bytes: Buffer.from(await file.arrayBuffer()),
          mediaType: file.type,
          kind: "PIECE",
          takenAt: now,
          takenById: actorId,
          stoneTypeId: summary.stoneTypeId,
          pieceId: summary.pieceIds[i],
        });
      } catch (err) {
        console.error("[priemka] фото куска загрузка упала:", err);
      }
    }
  }

  purgeRouterCache("/priemka");
  const params = new URLSearchParams({
    ok: "1",
    stone: summary.stoneName,
    pieces: String(summary.pieceIds.length || 1),
  });
  if (summary.stoneTypeId) params.set("st", summary.stoneTypeId);
  redirect(`/priemka?${params.toString()}`, RedirectType.replace);
}
