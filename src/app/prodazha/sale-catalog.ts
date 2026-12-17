// U2-C — каталог продаваемого для формы продажи (и выдачи образца): виды
// камня → плиты / куски / партии / узоры со «свободно» из единых helper'ов.
// Вынесено из prodazha/page.tsx без изменения логики, чтобы тот же список
// служил /prodazha и /obraztsy/vydat (выдача образца живёт в «Образцах»).
import { formatPriceHint } from "@/lib/price-hint";
import { db } from "@/lib/db";
import {
  EMPTY_AGGREGATE,
  freeRemainderFromAggregate,
  getBatchRemainders,
} from "@/lib/batch-remainders";
import {
  computeBatchVolumeHolds,
  findOwnActiveVolumeReservations,
  formatHoldQty,
} from "@/lib/volume-holds";
import { computeFreeHint } from "@/app/bron/free-hint";
import { sortNeedsCheckLast } from "@/lib/checks";
import { sortByLabelNatural } from "@/lib/natural-sort";
import { formatTashkentDate } from "@/lib/datetime";
import {
  CATALOG_BATCHES_CAP,
  CATALOG_PIECES_CAP,
  CATALOG_SLABS_CAP,
  CATALOG_STONE_TYPES_CAP,
  isCapNoticeVisible,
  stoneNameContainsFilter,
  takeCapPlusOne,
  takeForCap,
} from "@/lib/catalog-bounds";
import { formatLocation } from "@/lib/locations";
import {
  formatLocationsShort,
  formatSourceLine,
  loadPatternStock,
  patternsOfBatch,
  physicalBatchFree,
} from "@/lib/pattern-stock";
import { homogeneousUnitAreaM2 } from "@/lib/sales";
import { formatLowStockShort, loadLowStock } from "@/lib/min-stock";
import type { Capabilities } from "@/lib/permissions";
import type { Locale } from "@/lib/i18n/locale";
import prodazhaDict from "@/i18n/prodazha";
import salesLabels from "@/i18n/sales-labels";
import type { StoneTypeGroup } from "./SaleForm";
import { patternsVolumeNote } from "./patterns-note";

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

/** Prisma Decimal | null → number | null. */
function toNum(d: { toString(): string } | null): number | null {
  return d === null ? null : Number(d.toString());
}

export type SaleCatalog = {
  stoneTypes: StoneTypeGroup[];
  /** Показ обрезан по лимиту (видов или вложенных списков) — нужен баннер. */
  catalogTruncated: boolean;
  nestedTruncated: boolean;
  typesShown: number;
  stoneTypesTotal: number;
};

export async function loadSaleCatalog(args: {
  caps: Pick<Capabilities, "canSeeAllReservations" | "canSeePriceHint">;
  actorId: string | null;
  locale: Locale;
  /** Фильтр по названию вида (?catalogQ=, глубокие ссылки из заявок/карточки). */
  catalogQ: string;
  now: Date;
  /**
   * Единый выбор камня: вид выбирают в StonePicker (сервер, по страницам), а
   * сюда приходят только id нужных видов — цели продажи одного вида, а не весь
   * каталог. Пустой массив → пустой каталог.
   */
  stoneTypeIds?: readonly string[];
  /** Вернуть вид, даже если продать у него нечего (форма скажет об этом сама). */
  keepEmpty?: boolean;
}): Promise<SaleCatalog> {
  const { caps, actorId, locale, now } = args;
  const t = prodazhaDict[locale];
  const sl = salesLabels[locale];
  const nameFilter = stoneNameContainsFilter(args.catalogQ);
  const stoneTypeWhere = {
    isArchived: false,
    ...(nameFilter ?? {}),
    ...(args.stoneTypeIds ? { id: { in: [...args.stoneTypeIds] } } : {}),
  };
  if (args.stoneTypeIds && args.stoneTypeIds.length === 0) {
    return { stoneTypes: [], catalogTruncated: false, nestedTruncated: false, typesShown: 0, stoneTypesTotal: 0 };
  }

  const [stoneTypesRawAll, stoneTypesTotal] = await Promise.all([
    db.stoneType.findMany({
      where: stoneTypeWhere,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: takeForCap(CATALOG_STONE_TYPES_CAP),
      select: {
        id: true,
        name: true,
        rockType: true,
        // ТЗ №20 H — «Ориентир цены»: только подсказка у поля цены.
        priceHintUzsM2: true,
        priceHintUsdM2: true,
        batches: {
          orderBy: { arrivedAt: "asc" },
          take: takeForCap(CATALOG_BATCHES_CAP),
          select: {
            id: true,
            arrivedAt: true,
            needsCheck: true,
            thicknessMm: true,
            slabsTotal: true,
            areaTotalM2: true,
            slabsAdjusted: true,
            areaAdjustedM2: true,
            slabsSoldDirect: true,
            areaSoldDirectM2: true,
            // Пикер: только продаваемые плиты (не весь исторический хвост).
            slabs: {
              where: { status: { in: ["AVAILABLE", "RESERVED"] } },
              orderBy: [{ label: "asc" }, { id: "asc" }],
              take: takeForCap(CATALOG_SLABS_CAP),
              select: {
                id: true,
                label: true,
                status: true,
                needsCheck: true,
                lengthMm: true,
                widthMm: true,
                areaM2: true,
                isAreaEstimated: true,
                block: true,
                landmark: true,
                // T-17 — бейдж «Дефект» в пикере.
                _count: { select: { defects: true } },
                reservations: {
                  where: { status: "ACTIVE" },
                  select: { manager: { select: { name: true } } },
                  take: 1,
                },
                // F2-B — миниатюра в списке продажи (последний снимок плиты).
                photos: {
                  where: { kind: "SLAB" },
                  orderBy: [{ takenAt: "desc" }, { id: "desc" }],
                  take: 1,
                  select: { id: true },
                },
              },
            },
            // ТЗ №3 — узоры партии (для продажи из узора).
            patterns: {
              orderBy: { createdAt: "asc" },
              select: {
                id: true,
                description: true,
                slabsCount: true,
                slabsSold: true,
                areaM2: true,
                areaSoldM2: true,
              },
            },
          },
        },
        pieces: {
          // W1-T1: RESERVED boy ham pickerga kiradi — lekin faqat O'Z broni
          // (yoki owner) uchun; filtr quyida, activeReservation bo'yicha.
          where: { status: { in: ["AVAILABLE", "RESERVED"] } },
          orderBy: [{ id: "asc" }],
          take: takeForCap(CATALOG_PIECES_CAP),
          select: {
            id: true,
            kind: true,
            status: true,
            needsCheck: true,
            batchId: true,
            thicknessMm: true,
            boundingLengthMm: true,
            boundingWidthMm: true,
            areaM2: true,
            block: true,
            landmark: true,
            _count: { select: { defects: true } },
            reservations: {
              where: { status: "ACTIVE" },
              select: {
                managerId: true,
                customerName: true,
                expiresAt: true,
              },
              take: 1,
            },
          },
        },
      },
    }),
    db.stoneType.count({ where: stoneTypeWhere }),
  ]);

  // Apply caps (take was cap+1): never silent truncate — flag for UI notice.
  const typesCap = takeCapPlusOne(stoneTypesRawAll, CATALOG_STONE_TYPES_CAP);
  // Флаг «вложенный список обрезан» ВЫВОДИМ из результата map, а не копим
  // мутацией внешней переменной внутри колбэка (react-hooks/immutability).
  // Поведение то же: обрезка на любом уровне (партии / остатки / плиты)
  // обязана зажечь уведомление — тихое усечение здесь запрещено.
  const cappedTypes = typesCap.items.map((st) => {
    const batchesCap = takeCapPlusOne(st.batches, CATALOG_BATCHES_CAP);
    const piecesCap = takeCapPlusOne(st.pieces, CATALOG_PIECES_CAP);
    const capped = batchesCap.items.map((b) => {
      const slabsCap = takeCapPlusOne(b.slabs, CATALOG_SLABS_CAP);
      return { truncated: slabsCap.truncated, batch: { ...b, slabs: slabsCap.items } };
    });
    return {
      truncated:
        batchesCap.truncated ||
        piecesCap.truncated ||
        capped.some((c) => c.truncated),
      item: {
        ...st,
        batches: capped.map((c) => c.batch),
        pieces: piecesCap.items,
      },
    };
  });
  const stoneTypesRaw = cappedTypes.map((r) => r.item);
  const nestedTruncated = cappedTypes.some((r) => r.truncated);
  const catalogTruncated =
    isCapNoticeVisible(typesCap.truncated, stoneTypesTotal, typesCap.shown) ||
    nestedTruncated;

  const batchIdsForRemainders = stoneTypesRaw.flatMap((st) =>
    st.batches.map((b) => b.id),
  );

  const [remainders, volReservations, volSamples, patternStock, batchLocs, lowStockItems] =
    await Promise.all([
    getBatchRemainders(db, batchIdsForRemainders),
    batchIdsForRemainders.length > 0
      ? db.reservation.findMany({
          where: {
            status: "ACTIVE",
            targetType: "BATCH_VOLUME",
            batchId: { in: batchIdsForRemainders },
            expiresAt: { gt: now },
          },
          select: {
            id: true,
            batchId: true,
            managerId: true,
            customerName: true,
            clientId: true,
            qtySlabs: true,
            qtyAreaM2: true,
            expiresAt: true,
          },
        })
      : Promise.resolve([]),
    batchIdsForRemainders.length > 0
      ? db.sample.findMany({
          where: {
            status: "ACTIVE",
            targetType: "BATCH_VOLUME",
            batchId: { in: batchIdsForRemainders },
          },
          select: { batchId: true, qtySlabs: true, qtyAreaM2: true },
        })
      : Promise.resolve([]),
    // ТЗ №19 §D — остаток узора из единого расчёта (pattern-stock).
    loadPatternStock(db, batchIdsForRemainders, now),
    // ТЗ №19 B1 — места однородных партий («откуда брать»).
    batchIdsForRemainders.length > 0
      ? db.batchLocation.findMany({
          where: { batchId: { in: batchIdsForRemainders } },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { id: true, batchId: true, block: true, landmark: true, slabsHere: true },
        })
      : Promise.resolve([]),
    // ТЗ №20 C — пометка «мало» (вид ниже «Минимального остатка»).
    loadLowStock(
      db,
      stoneTypesRaw.map((st) => st.id),
      now,
    ).catch(() => []),
  ]);
  const lowStockById = new Map(lowStockItems.map((x) => [x.stoneTypeId, x]));
  const locsByBatch = new Map<string, typeof batchLocs>();
  for (const l of batchLocs) {
    const list = locsByBatch.get(l.batchId) ?? [];
    list.push(l);
    locsByBatch.set(l.batchId, list);
  }
  const locationOption = (l: { id: string; block: string; landmark: string; slabsHere: number | null }) => ({
    id: l.id,
    label: `${formatLocation(l.block, l.landmark, locale)}${l.slabsHere !== null ? ` · ${sl.slabsShort(l.slabsHere)}` : ""}`,
  });

  // batchId → строки (Decimal → number сразу, как в batch-remainders).
  const volResByBatch = new Map<
    string,
    {
      id: string;
      managerId: string;
      customerName: string;
      clientId: string | null;
      qtySlabs: number | null;
      qtyAreaM2: number | null;
      expiresAt: Date;
    }[]
  >();
  for (const r of volReservations) {
    if (r.batchId === null) continue;
    const list = volResByBatch.get(r.batchId) ?? [];
    list.push({
      id: r.id,
      managerId: r.managerId,
      customerName: r.customerName,
      clientId: r.clientId,
      qtySlabs: r.qtySlabs,
      qtyAreaM2: toNum(r.qtyAreaM2),
      expiresAt: r.expiresAt,
    });
    volResByBatch.set(r.batchId, list);
  }
  const volSamplesByBatch = new Map<
    string,
    { qtySlabs: number | null; qtyAreaM2: number | null }[]
  >();
  for (const s of volSamples) {
    if (s.batchId === null) continue;
    const list = volSamplesByBatch.get(s.batchId) ?? [];
    list.push({ qtySlabs: s.qtySlabs, qtyAreaM2: toNum(s.qtyAreaM2) });
    volSamplesByBatch.set(s.batchId, list);
  }

  const stoneTypes: StoneTypeGroup[] = stoneTypesRaw
    .map((st) => {
      const slabs = sortNeedsCheckLast(
        st.batches
          .flatMap((b) => sortByLabelNatural(b.slabs))
          .filter((s) => s.status === "AVAILABLE" || s.status === "RESERVED")
          .map((s) => ({
            id: s.id,
            label: s.label,
            status: s.status as "AVAILABLE" | "RESERVED",
            needsCheck: s.needsCheck,
            detail: [
              s.lengthMm !== null && s.widthMm !== null && sl.dims(s.lengthMm, s.widthMm),
              s.areaM2 !== null &&
                `${s.isAreaEstimated ? "≈" : ""}${m2Fmt.format(Number(s.areaM2))} ${sl.m2}`,
            ]
              .filter(Boolean)
              .join(" · ") || t.noDims,
            // U2-C — площадь отдельной строкой на подтверждении.
            areaText:
              s.areaM2 !== null
                ? `${s.isAreaEstimated ? "≈" : ""}${m2Fmt.format(Number(s.areaM2))} ${sl.m2}`
                : null,
            place: formatLocation(s.block, s.landmark, locale),
            photoId: s.photos[0]?.id ?? null,
            areaM2: s.areaM2 !== null ? Number(s.areaM2) : null,
            reservedBy: s.reservations[0]?.manager.name ?? null,
            defects: s._count?.defects ?? 0,
          })),
      );

      // W1-T1: RESERVED boy — faqat O'Z faol broni bo'lsa (owner hammasini
      // ko'radi); boshqa menejer broni ro'yxatga KIRMAYDI (server ham rad etadi).
      const pieces = sortNeedsCheckLast(
        st.pieces
          .filter((p) => {
            if (p.status !== "RESERVED") return true;
            const r = p.reservations[0];
            if (!r || r.expiresAt.getTime() <= now.getTime()) return false;
            return caps.canSeeAllReservations || r.managerId === actorId;
          })
          .map((p) => ({
            id: p.id,
            kindRu: sl.pieceKind[p.kind] ?? p.kind,
            needsCheck: p.needsCheck,
            defects: p._count?.defects ?? 0,
            detail: [
              t.gabarit(sl.dims(p.boundingLengthMm, p.boundingWidthMm)),
              p.areaM2 !== null && `≈${m2Fmt.format(Number(p.areaM2))} ${sl.m2}`,
            ]
              .filter(Boolean)
              .join(" · "),
            areaText: p.areaM2 !== null ? `≈${m2Fmt.format(Number(p.areaM2))} ${sl.m2}` : null,
            place: formatLocation(p.block, p.landmark, locale),
            reservedFor:
              p.status === "RESERVED"
                ? (p.reservations[0]?.customerName ?? null)
                : null,
            batchId: p.batchId,
            areaM2: p.areaM2 !== null ? Number(p.areaM2) : null,
            thicknessCm: p.thicknessMm !== null ? Number(p.thicknessMm) : null,
            available: p.status === "AVAILABLE",
            dimsText: sl.dims(p.boundingLengthMm, p.boundingWidthMm),
          })),
      );

      const batches = st.batches.map((b) => {
        // §3: те же числа, что и раньше, но через SQL-агрегат (плиты любого статуса
        // + куски напрямую из партии originSlabId IS NULL) — без row-fetch.
        const rawFree = freeRemainderFromAggregate(
          {
            slabsTotal: b.slabsTotal,
            areaTotalM2: toNum(b.areaTotalM2),
            slabsAdjusted: b.slabsAdjusted,
            areaAdjustedM2: Number(b.areaAdjustedM2),
            slabsSoldDirect: b.slabsSoldDirect,
            areaSoldDirectM2: Number(b.areaSoldDirectM2),
          },
          remainders.get(b.id) ?? EMPTY_AGGREGATE,
        );
        // §2 п.4 (QA D) — то же число плит, что охраняет продажа: проданное
        // «только м²» плиты физически унесло (однородная: floor(м²/S); смешанная:
        // минус потерянное узорами по площади). Раньше «~14 пл.» при 11 на месте.
        const unitAreaM2 = homogeneousUnitAreaM2(b);
        const free = physicalBatchFree(
          rawFree,
          patternsOfBatch(patternStock, b.id),
          unitAreaM2,
        );
        // W1-T1: «свободно» = §3-остаток МИНУС активные брони и образцы
        // (единая формула volume-holds; та же, что в охране продажи/брони).
        const resRows = volResByBatch.get(b.id) ?? [];
        const samRows = volSamplesByBatch.get(b.id) ?? [];
        const holds = computeBatchVolumeHolds({
          reservations: resRows,
          samples: samRows,
          now,
        });
        const netSlabs =
          free.slabsFree === null ? null : free.slabsFree - holds.totalSlabs;
        const netAreaM2 =
          free.areaFreeM2 === null
            ? null
            : free.areaFreeM2 - holds.totalAreaM2;
        // W3-T4 — ПОКАЗ клампится в 0 (та же функция, что подсказка /bron):
        // «~-2 плит» пользователю не выводим. Охрана продажи и `hasFree`
        // считают по сырым net* — их не трогаем.
        const shown = computeFreeHint({
          slabsFree: free.slabsFree,
          areaFreeM2: free.areaFreeM2,
          reservations: resRows,
          samples: samRows,
          now,
        });
        const freeParts = [
          shown.freeSlabs !== null &&
            (locale === "ru" ? `~${shown.freeSlabs} пл.` : t.approxSlabs(shown.freeSlabs)),
          shown.freeAreaM2 !== null &&
            `≈${m2Fmt.format(shown.freeAreaM2)} ${sl.m2}`,
        ]
          .filter(Boolean)
          .join(" · ");
        const holdsSuffix =
          holds.totalSlabs > 0 || holds.totalAreaM2 > 0
            ? t.holdsSuffix(
                formatHoldQty(holds.reservationSlabs, holds.reservationAreaM2, locale),
                formatHoldQty(holds.sampleSlabs, holds.sampleAreaM2, locale),
              )
            : "";
        // W1-T1: своя бронь погашаема продажей (чекбокс) — партия остаётся
        // выбираемой, даже если весь остаток «съеден» собственной бронью.
        const myReservations = (
          actorId
            ? findOwnActiveVolumeReservations(resRows, actorId, now)
            : []
        ).map((r) => ({
          id: r.id,
          clientId: r.clientId,
          customerName: r.customerName,
          label: t.myReservation(
            r.customerName,
            formatHoldQty(r.qtySlabs ?? 0, r.qtyAreaM2 ?? 0, locale),
          ),
        }));
        const hasFree =
          (netSlabs !== null && netSlabs > 0) ||
          (netAreaM2 !== null && netAreaM2 > 0) ||
          myReservations.length > 0;
        // ТЗ №19 — узоры партии: «свободно» из единого расчёта (продажи,
        // выделенные плиты, бой, брони и образцы узора), строка источника §B.
        const patterns = patternsOfBatch(patternStock, b.id).map((ps) => ({
          id: ps.id,
          description: ps.description,
          remainText: formatSourceLine({
            lengthMm: ps.lengthMm,
            widthMm: ps.widthMm,
            thicknessMm: ps.thicknessMm,
            slabsFree: ps.availableSlabs,
            areaFreeM2: ps.availableAreaM2,
            locationText: formatLocationsShort(ps.locations, locale),
          }),
          hasFree: ps.availableSlabs > 0 || ps.availableAreaM2 > 0.0005,
          locations: ps.locations
            .filter((l) => l.slabsHere === null || l.slabsHere > 0)
            .map(locationOption),
          unitAreaM2: ps.unitAreaM2 > 0 ? ps.unitAreaM2 : null,
          thicknessCm: ps.thicknessMm ?? null,
        }));
        // Объём, ушедший МИМО узоров (legacy до ТЗ №19), — честная приписка.
        const patternsSoldSlabs = b.patterns.reduce((s, p) => s + p.slabsSold, 0);
        const patternsSoldAreaM2 = b.patterns.reduce(
          (s, p) => s + Number(p.areaSoldM2),
          0,
        );
        const patternsNote = patternsVolumeNote({
          hasPatterns: patterns.length > 0,
          volumeSoldSlabs: Math.max(0, b.slabsSoldDirect - patternsSoldSlabs),
          volumeSoldAreaM2: Math.max(
            0,
            Number(b.areaSoldDirectM2) - patternsSoldAreaM2,
          ),
          holdSlabs: 0,
          holdAreaM2: 0,
          locale,
        });
        return {
          id: b.id,
          title: t.batchFrom(formatTashkentDate(b.arrivedAt)),
          freeText: `${t.freeLabel(freeParts || t.noData)}${holdsSuffix}${patternsNote}`,
          freeAreaText:
            shown.freeAreaM2 !== null ? `≈${m2Fmt.format(shown.freeAreaM2)} ${sl.m2}` : null,
          needsCheck: b.needsCheck,
          hasFree,
          patterns,
          locations: (locsByBatch.get(b.id) ?? [])
            .filter((l) => l.slabsHere === null || l.slabsHere > 0)
            .map(locationOption),
          myReservations,
          unitAreaM2: unitAreaM2 > 0 ? unitAreaM2 : null,
          thicknessCm: b.thicknessMm !== null ? Number(b.thicknessMm) : null,
          freeAreaM2: shown.freeAreaM2,
        };
      });

      const low = lowStockById.get(st.id);
      return {
        id: st.id,
        name: st.name,
        rockType: st.rockType,
        slabs,
        pieces,
        batches,
        // F2-B — миниатюра вида: фото первой плиты с фото (или заглушка).
        photoId: slabs.find((s) => s.photoId)?.photoId ?? null,
        lowStock: low ? formatLowStockShort(low, locale) : null,
        priceHint: caps.canSeePriceHint
          ? formatPriceHint(st.priceHintUzsM2, st.priceHintUsdM2, locale)
          : null,
        priceUzsM2:
          caps.canSeePriceHint && st.priceHintUzsM2 !== null ? Number(st.priceHintUzsM2) : null,
        priceUsdM2:
          caps.canSeePriceHint && st.priceHintUsdM2 !== null ? Number(st.priceHintUsdM2) : null,
      };
    })
    .filter(
      (st) =>
        args.keepEmpty ||
        st.slabs.length > 0 ||
        st.pieces.length > 0 ||
        st.batches.some((b) => b.hasFree),
    )
    .map((st) => ({ ...st, batches: st.batches.filter((b) => b.hasFree || b.needsCheck) }));

  return {
    stoneTypes,
    catalogTruncated,
    nestedTruncated,
    typesShown: typesCap.shown,
    stoneTypesTotal,
  };
}
