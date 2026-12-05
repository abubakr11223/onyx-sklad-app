// Страница «Продажа и списание» (S2-B; TZ §5.4, §6.1 шаг 8, §6.2, §7.6).
// Server component: продаваемые цели + фильтруемая/пагинируемая история
// продаж (W8-B). Флоу продажи — в клиентском SaleForm.

import { loadLeadSalePrefill } from "@/lib/partners";
import { formatPriceHint } from "@/lib/price-hint";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { showroomSellHref } from "@/lib/showroom-sell-link";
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
import {
  SALE_HISTORY_PAGE_SIZE,
  fetchSaleHistoryPage,
  filtersFromSearchParams,
  saleHistoryAccess,
} from "@/lib/sale-history";
import { getCapabilities, currentActorId } from "@/lib/session";
import { formatTashkentDate, formatTashkentDateTime } from "@/lib/datetime";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import Button, { buttonClass } from "@/components/ui/Button";
import { inputClass } from "@/components/ui/Field";
import SaleForm, {
  type SaleFormInitialPick,
  type StoneTypeGroup,
} from "./SaleForm";
import { confirmReturnAction, returnSaleAction } from "./actions";
import ReturnSaleForm from "./ReturnSaleForm";
import { formatReturnQty, partialReturnLabel } from "@/lib/sale-returns";
import {
  parseSalePreselectQuery,
  resolveSalePreselect,
  salePreselectAlert,
  type SalePreselectUnitRow,
} from "./sale-preselect";
import { formatSaleListPrice } from "./format-sale-price";
import {
  deriveShipmentStatus,
  shipmentStatusLabelRu,
  formatShipmentPlan,
} from "@/lib/shipments";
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
} from "@/lib/pattern-stock";
import { formatStockQty, formatThreshold, loadLowStock } from "@/lib/min-stock";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import prodazhaDict from "@/i18n/prodazha";
import common from "@/i18n/common";
import salesLabels from "@/i18n/sales-labels";

export async function generateMetadata(): Promise<Metadata> {
  return { title: prodazhaDict[await getLocale()].metaTitle };
}

// Наличие должно быть актуальным на каждый запрос.
export const dynamic = "force-dynamic";

/**
 * W3-T4 — узоры (ТЗ №3) показывают СВОЙ остаток: count − sold по узору.
 * Объёмные продажи и брони партии по узорам не раскладываются, поэтому сумма
 * остатков узоров может быть больше свободного нетто партии. Новой математики
 * остатков не вводим (её нет) — честно предупреждаем текстом, и только когда
 * такой объём действительно есть МИМО узоров: продажа из узора тоже поднимает
 * счётчики партии, но в остатке узора она уже учтена (см. sales.ts).
 */
export const PATTERNS_VOLUME_NOTE = prodazhaDict.ru.patternsNote;

/**
 * Export — для unit-теста (page.tsx Next module; тест берёт чистую функцию).
 * volumeSold* — объём, проданный МИМО узоров (продажи из узора уже учтены в
 * остатке самого узора, приписка про них была бы ложной).
 */
export function patternsVolumeNote(args: {
  hasPatterns: boolean;
  volumeSoldSlabs: number;
  volumeSoldAreaM2: number;
  holdSlabs: number;
  holdAreaM2: number;
  locale?: Locale;
}): string {
  if (!args.hasPatterns) return "";
  const hasVolume =
    args.volumeSoldSlabs > 0 ||
    args.volumeSoldAreaM2 > 0.0005 ||
    args.holdSlabs > 0 ||
    args.holdAreaM2 > 0.0005;
  return hasVolume ? prodazhaDict[args.locale ?? "ru"].patternsNote : "";
}

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/** Prisma Decimal | null → number | null. */
function toNum(d: { toString(): string } | null): number | null {
  return d === null ? null : Number(d.toString());
}

export default async function ProdazhaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // R2 — rol gate: продажа доступна OWNER/MANAGER (canSell). Складчик — <NoAccess/>.
  // Nav layout'da qoladi; sahifa mazmuni bloklanadi (kosmetik emas — server-side).
  const caps = await getCapabilities();
  if (!caps.canSell) {
    return (
      <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const sp = await searchParams;
  const locale = await getLocale();
  const t = prodazhaDict[locale];
  const c = common[locale];
  const sl = salesLabels[locale];
  const ok = first(sp.ok) === "1";
  const what = first(sp.what);
  const customer = first(sp.customer);
  const retOk = first(sp.retOk);
  const retErr = first(sp.retErr);
  // Catalog bound: optional name filter for picker (never silent full dump).
  const catalogQ = (first(sp.catalogQ) ?? "").trim();
  // ТЗ №20 L (§13.3) — «Оформить продажу» из заявки партнёра.
  const leadClosed = first(sp.leadClosed) === "1";
  const leadPrefill = caps.canSell ? await loadLeadSalePrefill(db, first(sp.fromLead)) : null;
  const nameFilter = stoneNameContainsFilter(catalogQ);

  // W7-B / §6.1 шаг 8: ?slab= | ?piece= deep-link. Query ishonchsiz — DB + canSell.
  const preQ = parseSalePreselectQuery({
    slab: sp.slab,
    piece: sp.piece,
  });
  // Ikkala berilsa slab ustun (kamen «Купить» faqat slab yuboradi).
  const preKind = preQ.slabId ? ("SLAB" as const) : preQ.pieceId ? ("PIECE" as const) : null;
  const preId = preQ.slabId ?? preQ.pieceId;

  const stoneTypeWhere = {
    isArchived: false,
    ...(nameFilter ?? {}),
  };

  const [stoneTypesRawAll, stoneTypesTotal, actorId, preUnit] = await Promise.all([
    // BATCH-B (perf): счётчики партий + агрегаты; пикер — sellable units only.
    // Bounds: top-level stone types + nested unit caps (take+1) — visible N of M.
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
                reservations: {
                  where: { status: "ACTIVE" },
                  select: { manager: { select: { name: true } } },
                  take: 1,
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
            boundingLengthMm: true,
            boundingWidthMm: true,
            areaM2: true,
            block: true,
            landmark: true,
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
    currentActorId(),
    preKind === "SLAB" && preId
      ? db.slab.findUnique({
          where: { id: preId },
          select: {
            id: true,
            status: true,
            needsCheck: true,
            label: true,
            stoneTypeId: true,
            stoneType: { select: { name: true } },
            reservations: {
              where: { status: "ACTIVE" },
              select: { managerId: true },
              take: 1,
            },
          },
        })
      : preKind === "PIECE" && preId
        ? db.piece.findUnique({
            where: { id: preId },
            select: {
              id: true,
              status: true,
              needsCheck: true,
              kind: true,
              stoneTypeId: true,
              stoneType: { select: { name: true } },
              reservations: {
                where: { status: "ACTIVE" },
                select: { managerId: true },
                take: 1,
              },
            },
          })
        : Promise.resolve(null),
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

  // W8-B — sotuv tarixi: keyset + filtr (SQL where). Rol: OWNER hammasi,
  // MANAGER faqat o'ziniki (saleHistoryAccess).
  const histAccess = saleHistoryAccess({
    canSell: caps.canSell,
    canSeeHistory: caps.canSeeHistory,
    actorId,
  });
  const histFilters = histAccess.allowed
    ? filtersFromSearchParams(sp, histAccess.managerId)
    : null;
  const histAfter = first(sp.after) ?? null;
  const batchIdsForRemainders = stoneTypesRaw.flatMap((st) =>
    st.batches.map((b) => b.id),
  );

  // W1-T1: hold'lar (bron + obraztsy) «svobodno» ko'rsatkichini kesadi va
  // «zakryt' moyu bron'» checkbox'i uchun kerak. Bitta soat nuqtasi — now.
  const now = new Date();

  // History + remainder aggregates are independent after stoneTypesRaw — one RTT.
  const [salesPage, remainders, volReservations, volSamples, patternStock, batchLocs, lowStockItems] =
    await Promise.all([
    histFilters !== null
      ? fetchSaleHistoryPage(db, {
          filters: histFilters,
          after: histAfter,
          pageSize: SALE_HISTORY_PAGE_SIZE,
        })
      : Promise.resolve({
          rows: [] as Awaited<
            ReturnType<typeof fetchSaleHistoryPage>
          >["rows"],
          hasMore: false,
          nextCursor: null as string | null,
        }),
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
    label: `${formatLocation(l.block, l.landmark)}${l.slabsHere !== null ? ` · ${sl.slabsShort(l.slabsHere)}` : ""}`,
  });

  // batchId → строки (Decimal → number сразу, как в batch-remainders).
  const volResByBatch = new Map<
    string,
    {
      id: string;
      managerId: string;
      customerName: string;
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
  const recentSales = salesPage.rows;
  const canSeeSalePrice = caps.canSeePrices;

  // Deep-link preselect (sof resolve). Parametr yo'q → form oddiy ochiladi.
  let initialPick: SaleFormInitialPick | null = null;
  let preselectBanner: {
    variant: "danger" | "info";
    title: string;
    body: string;
  } | null = null;

  if (preKind && preId) {
    const row: SalePreselectUnitRow | null = preUnit
      ? {
          id: preUnit.id,
          status: preUnit.status,
          needsCheck: preUnit.needsCheck,
          stoneTypeId: preUnit.stoneTypeId,
          stoneName: preUnit.stoneType.name,
          unitLabel:
            "label" in preUnit
              ? preUnit.label
              : sl.pieceKind[(preUnit as { kind: string }).kind] ??
                (preUnit as { kind: string }).kind,
          activeReservationManagerId:
            preUnit.reservations[0]?.managerId ?? null,
        }
      : null;
    const resolved = resolveSalePreselect({
      canSell: caps.canSell,
      actorId,
      kind: preKind,
      requestedId: preId,
      unit: row,
      locale,
    });
    // W1-C — камень на витрине продаётся из шоу-рума (тот же диалог, что по
    // QR): старые ссылки ?slab=/?piece= на него ведут прямо в этот диалог.
    if (!resolved.ok && resolved.reason === "showroom") {
      redirect(showroomSellHref(preKind, preId));
    }
    preselectBanner = salePreselectAlert(resolved, locale);
    if (resolved.ok) {
      initialPick = {
        stoneTypeId: resolved.stoneTypeId,
        mode: resolved.kind,
        unitId: resolved.unitId,
        title: resolved.title,
        subtitle: resolved.subtitle,
      };
    }
  }

  const stoneTypes: StoneTypeGroup[] = stoneTypesRaw
    .map((st) => {
      const slabs = sortNeedsCheckLast(
        st.batches
          .flatMap((b) => b.slabs)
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
            place: formatLocation(s.block, s.landmark),
            reservedBy: s.reservations[0]?.manager.name ?? null,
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
            detail: [
              t.gabarit(sl.dims(p.boundingLengthMm, p.boundingWidthMm)),
              p.areaM2 !== null && `≈${m2Fmt.format(Number(p.areaM2))} ${sl.m2}`,
            ]
              .filter(Boolean)
              .join(" · "),
            place: formatLocation(p.block, p.landmark),
            reservedFor:
              p.status === "RESERVED"
                ? (p.reservations[0]?.customerName ?? null)
                : null,
          })),
      );

      const batches = st.batches.map((b) => {
        // §3: те же числа, что и раньше, но через SQL-агрегат (плиты любого статуса
        // + куски напрямую из партии originSlabId IS NULL) — без row-fetch.
        const free = freeRemainderFromAggregate(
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
            locationText: formatLocationsShort(ps.locations),
          }),
          hasFree: ps.availableSlabs > 0 || ps.availableAreaM2 > 0.0005,
          locations: ps.locations
            .filter((l) => l.slabsHere === null || l.slabsHere > 0)
            .map(locationOption),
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
          needsCheck: b.needsCheck,
          hasFree,
          patterns,
          locations: (locsByBatch.get(b.id) ?? [])
            .filter((l) => l.slabsHere === null || l.slabsHere > 0)
            .map(locationOption),
          myReservations,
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
        // = formatLowStockShort(low), но с языком (min-stock форматтеры locale-aware).
        lowStock: low
          ? `${formatStockQty(low.free, low.threshold.unit, locale)} / ${formatThreshold(low.threshold, locale)}`
          : null,
        priceHint: caps.canSeePriceHint
          ? formatPriceHint(st.priceHintUzsM2, st.priceHintUsdM2, locale)
          : null,
      };
    })
    .filter(
      (st) =>
        st.slabs.length > 0 || st.pieces.length > 0 || st.batches.some((b) => b.hasFree),
    )
    .map((st) => ({ ...st, batches: st.batches.filter((b) => b.hasFree || b.needsCheck) }));

  return (
    <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:max-w-[1168px] xl:p-8 xl:[&>*]:max-w-[760px]">
      <header className="mb-6">
        <h1 className="text-display font-semibold text-ink">
          {t.title}
        </h1>
      </header>

      {ok && what && (
        <Alert variant="success" title={t.okTitle} className="mb-6">
          {what}
          {customer && <> → {customer}</>}
        </Alert>
      )}

      {retOk && (
        <Alert variant="success" title={t.retTitle} className="mb-6">
          {retOk}
        </Alert>
      )}
      {retErr && (
        <Alert variant="danger" title={t.retErrTitle} className="mb-6">
          {retErr}
        </Alert>
      )}

      {preselectBanner && (
        <Alert
          variant={preselectBanner.variant}
          title={preselectBanner.title}
          className="mb-6"
        >
          {preselectBanner.body}
        </Alert>
      )}

      {/* Catalog bound: filter by stone name + explicit cap (picker). */}
      <form
        method="get"
        action="/prodazha"
        className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end"
      >
        <label className="min-w-0 flex-1 text-sm text-ink-2">
          {c.stoneType}
          <input
            name="catalogQ"
            defaultValue={catalogQ}
            placeholder={t.stonePlaceholder}
            className={inputClass + " mt-1"}
          />
        </label>
        <button type="submit" className={buttonClass("secondary", "md")}>
          {t.find}
        </button>
      </form>

      {catalogTruncated && (
        <Alert variant="warning" title={t.catalogLimited} className="mb-4">
          <p>
            {sl.capNotice(typesCap.shown, stoneTypesTotal, t.capWhatTypes)}
          </p>
          {nestedTruncated && (
            <p className="mt-1 text-sm">
              {t.nestedTruncated}
            </p>
          )}
        </Alert>
      )}

      {leadClosed && (
        <Alert variant="success" className="mb-3">
          {t.leadClosed}
        </Alert>
      )}
      <SaleForm stoneTypes={stoneTypes} initialPick={initialPick} leadPrefill={leadPrefill} />

      {/* W8-B — архив продаж: фильтр + keyset (TZ §5.4 «история: что, когда, кому»). */}
      <section id="sales" className="mt-8 scroll-mt-4">
        <h2 className="text-base font-semibold text-ink">{t.historyTitle}</h2>
        {!caps.canSeeHistory && (
          <p className="mt-1 text-sm text-ink-2">{t.onlyYours}</p>
        )}

        <form
          method="get"
          action="/prodazha"
          className="mt-3 space-y-3 rounded-card border border-line bg-marble p-3"
        >
          {/* Deep-link preselect saqlanmasin — filtr yangilansa toza tarix. */}
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-sm text-ink-2">
              {t.fromDate}
              <input
                type="date"
                name="from"
                defaultValue={first(sp.from) ?? ""}
                className={inputClass + " mt-1"}
              />
            </label>
            <label className="block text-sm text-ink-2">
              {t.toDate}
              <input
                type="date"
                name="to"
                defaultValue={first(sp.to) ?? ""}
                className={inputClass + " mt-1"}
              />
            </label>
          </div>
          <label className="block text-sm text-ink-2">
            {c.client}
            <input
              type="search"
              name="q"
              defaultValue={first(sp.q) ?? ""}
              autoComplete="off"
              className={inputClass + " mt-1"}
            />
          </label>
          <label className="block text-sm text-ink-2">
            {t.returnFilter}
            <select
              name="returned"
              defaultValue={first(sp.returned) ?? ""}
              className={inputClass + " mt-1"}
            >
              <option value="">{c.all}</option>
              <option value="no">{t.noReturn}</option>
              <option value="yes">{t.onlyReturns}</option>
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="secondary" size="sm">
              {c.show}
            </Button>
            <Link href="/prodazha#sales" className={buttonClass("ghost", "sm")}>
              {c.reset}
            </Link>
          </div>
        </form>

        {recentSales.length === 0 ? (
          <p className="mt-3 text-ink-2">
            {t.noSales}
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {recentSales.map((s) => {
              let title = t.saleFallback;
              let qty: string | null = null;
              if (s.slab) title = `${s.slab.stoneType.name} — ${s.slab.label}`;
              else if (s.piece)
                title = `${s.piece.stoneType.name} — ${sl.pieceKind[s.piece.kind] ?? s.piece.kind}`;
              else if (s.batch) {
                title = `${s.batch.stoneType.name} — ${t.volumeFromBatch}`;
                qty =
                  [
                    s.qtySlabs !== null && sl.slabsShort(s.qtySlabs),
                    s.qtyAreaM2 !== null &&
                      `${m2Fmt.format(Number(s.qtyAreaM2))} ${sl.m2}`,
                  ]
                    .filter(Boolean)
                    .join(" · ") || null;
              }
              const returned = s.returnedAt !== null;
              const unitStatus = s.slab?.status ?? s.piece?.status ?? null;
              const awaitingCheck = returned && unitStatus === "RETURNED";
              const confirmTarget = s.slab
                ? { type: "SLAB" as const, id: s.slab.id }
                : s.piece
                  ? { type: "PIECE" as const, id: s.piece.id }
                  : null;
              const returnable =
                !returned &&
                ((!s.slab && !s.piece) || unitStatus === "SOLD");
              // ТЗ №20 F — объёмная продажа: частичный возврат через форму.
              const isVolume = !s.slab && !s.piece && s.batch !== null;
              const partialLabel = returned ? null : partialReturnLabel(s, locale);
              const pendingQty = (s.returns ?? []).reduce(
                (a, r) => ({
                  slabs: a.slabs + r.pendingSlabs,
                  area: a.area + Number(r.pendingAreaM2.toString()),
                }),
                { slabs: 0, area: 0 },
              );
              const pendingText = formatReturnQty(pendingQty.slabs, pendingQty.area, locale);
              // TZ9: amount + sale's own currency. Prisma returns SaleRecord
              // scalars (incl. currency) even when SaleHistoryRow type omits it.
              const saleCurrency = (s as { currency?: string | null }).currency;
              const priceStr = canSeeSalePrice
                ? formatSaleListPrice(s.price, saleCurrency, m2Fmt, locale)
                : null;
              // TZ №15 — derived shipment status (legacy null → DONE).
              // Returned supersedes ship badge in UI.
              const shipStatus = returned
                ? null
                : deriveShipmentStatus(
                    s.shipment
                      ? {
                          cancelledAt: s.shipment.cancelledAt,
                          completedAt: s.shipment.completedAt,
                          lines: s.shipment.lines.map((l) => ({
                            targetType: l.targetType,
                            qtyOrderedSlabs: l.qtyOrderedSlabs,
                            qtyOrderedAreaM2:
                              l.qtyOrderedAreaM2 == null
                                ? null
                                : Number(l.qtyOrderedAreaM2.toString()),
                            qtyShippedSlabs: l.qtyShippedSlabs,
                            qtyShippedAreaM2: Number(
                              l.qtyShippedAreaM2.toString(),
                            ),
                          })),
                        }
                      : null,
                  );
              return (
                <li
                  key={s.id}
                  className={`rounded-card border p-3 text-sm ${
                    returned
                      ? "border-carnelian-line bg-carnelian-bg"
                      : "border-line bg-marble"
                  }`}
                >
                  <div className="font-semibold text-ink">
                    {title}
                    {qty && (
                      <span className="font-normal text-ink-2"> · {qty}</span>
                    )}
                    {returned && (
                      <Badge variant="danger" className="ml-2 align-middle">
                        {t.returnedBadge}
                      </Badge>
                    )}
                    {shipStatus && (
                      <Badge
                        variant={
                          shipStatus === "DONE"
                            ? "success"
                            : shipStatus === "PARTIAL"
                              ? "warning"
                              : shipStatus === "CANCELLED"
                                ? "neutral"
                                : "warning"
                        }
                        className="ml-2 align-middle"
                      >
                        {locale === "ru" ? shipmentStatusLabelRu(shipStatus) : t.shipStatus[shipStatus]}
                      </Badge>
                    )}
                  </div>
                  <div className="text-ink-2">
                    {t.clientLine} {s.customerName}
                    {s.customerContact && <> ({s.customerContact})</>}
                  </div>
                  <div className="text-ink-2">
                    {s.manager.name} · {formatTashkentDateTime(s.soldAt)}
                    {priceStr !== null && <> · {priceStr}</>}
                  </div>
                  {/* ТЗ №20 B — «план 05.11, 10:00 · выдано 05.11, 10:40». */}
                  {s.shipment && (s.shipment.plannedAt || s.shipment.deliveryMode) && (
                    <div className="text-ink-2">
                      {t.plan}{" "}
                      {formatShipmentPlan({
                        plannedAt: s.shipment.plannedAt ?? null,
                        plannedHasTime: s.shipment.plannedHasTime === true,
                        deliveryMode: s.shipment.deliveryMode ?? null,
                      })}
                      {s.shipment.completedAt && (
                        <> · {t.issued} {formatTashkentDateTime(s.shipment.completedAt)}</>
                      )}
                    </div>
                  )}
                  {returned && s.returnedAt && (
                    <div className="mt-1 text-carnelian/80">
                      {t.returnDone}{" "}
                      {formatTashkentDateTime(s.returnedAt)}
                    </div>
                  )}

                  {partialLabel && (
                    <div className="mt-1 font-medium text-amber">{partialLabel}</div>
                  )}
                  {pendingText && (
                    <div className="text-ink-2">
                      {t.pendingAccept} {pendingText}
                    </div>
                  )}

                  {returnable && isVolume && (
                    <ReturnSaleForm
                      saleId={s.id}
                      title={s.batch?.stoneType.name ?? t.saleFallback}
                      soldSlabs={s.qtySlabs}
                      soldAreaM2={s.qtyAreaM2 === null ? null : Number(s.qtyAreaM2.toString())}
                      remSlabs={s.qtySlabs === null ? null : s.qtySlabs - (s.returnedSlabs ?? 0)}
                      remAreaM2={
                        s.qtyAreaM2 === null
                          ? null
                          : Math.round(
                              (Number(s.qtyAreaM2.toString()) -
                                Number(s.returnedAreaM2?.toString() ?? 0)) *
                                1000,
                            ) / 1000
                      }
                      priceCents={
                        canSeeSalePrice && s.price !== null
                          ? Math.round(Number(s.price.toString()) * 100)
                          : null
                      }
                      returnedCents={Math.round(Number(s.returnedAmount?.toString() ?? 0) * 100)}
                      currency={
                        saleCurrency === "USD" || saleCurrency === "UZS" ? saleCurrency : null
                      }
                    />
                  )}

                  {returnable && !isVolume && (
                    <form action={returnSaleAction} className="mt-2">
                      <input type="hidden" name="saleRecordId" value={s.id} />
                      <Button type="submit" variant="ghost" size="sm">
                        {t.returnBtn}
                      </Button>
                    </form>
                  )}

                  {awaitingCheck && confirmTarget && (
                    <form action={confirmReturnAction} className="mt-2">
                      <input
                        type="hidden"
                        name="targetType"
                        value={confirmTarget.type}
                      />
                      <input
                        type="hidden"
                        name="unitId"
                        value={confirmTarget.id}
                      />
                      <Button type="submit" variant="secondary" size="sm">
                        {t.confirmChecked}
                      </Button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {salesPage.nextCursor && (
          <div className="mt-4">
            <Link
              href={(() => {
                const p = new URLSearchParams();
                const from = first(sp.from);
                const to = first(sp.to);
                const q = first(sp.q);
                const returned = first(sp.returned);
                if (from) p.set("from", from);
                if (to) p.set("to", to);
                if (q) p.set("q", q);
                if (returned) p.set("returned", returned);
                p.set("after", salesPage.nextCursor!);
                return `/prodazha?${p.toString()}#sales`;
              })()}
              className={buttonClass("secondary", "sm")}
            >
              {c.showMore} →
            </Link>
          </div>
        )}
      </section>
    </main>
  );
}
