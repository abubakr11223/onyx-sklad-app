// ТЗ №14 §3 — страница правки одной партии.

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import {
  EMPTY_AGGREGATE,
  EMPTY_HOLD,
  freeRemainderFromAggregate,
  physicalSlabsRemaining,
  getBatchRemainders,
  getBatchReservationHolds,
} from "@/lib/batch-remainders";
import {
  batchHasMovements,
  freeAfterVolumeHolds,
  minSlabsTotalFloor,
  patternLinkKindsText,
  patternRemovalBlocks,
} from "@/lib/batch-edit";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import { buttonClass } from "@/components/ui/Button";
import BatchEditForm from "../../BatchEditForm";
import { thicknessToNumber } from "@/lib/dimensions";
import { slabSizesFromJson } from "@/lib/slab-sizes";
import { loadPatternStock } from "@/lib/pattern-stock";
import { homogeneousUnitAreaM2 } from "@/lib/sales";
import { sortBlockOptions, sortLandmarks } from "@/lib/warehouse-grid";
import { getLocale } from "@/lib/i18n/server";
import priemka from "@/i18n/priemka";
import BatchExtras, { type BatchExtrasFlags } from "./BatchExtras";
import slabsDict from "@/i18n/slabs";
import Badge from "@/components/ui/Badge";
import { ListRow, ListSection } from "@/components/ui/List";

export const dynamic = "force-dynamic";

/** ?docOk / ?docDel / ?docErr — флаги блока «Документы поставки». */
function extrasFlags(sp: Record<string, string | string[] | undefined>): BatchExtrasFlags {
  const one = (k: string) => {
    const v = sp[k];
    return ((Array.isArray(v) ? v[0] : v) ?? "").trim();
  };
  const n = Number.parseInt(one("docOk"), 10);
  return {
    docOk: Number.isFinite(n) && n > 0 ? n : 0,
    docDel: one("docDel") === "1",
    docErr: one("docErr"),
  };
}

export async function generateMetadata(): Promise<Metadata> {
  return { title: priemka[await getLocale()].editMetaTitle };
}

export default async function PriemkaEditBatchPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const m = priemka[locale];
  if (!caps.canManageWarehouse) {
    return (
      <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const { id } = await params;
  const batch = await db.batch.findUnique({
    where: { id },
    select: {
      id: true,
      arrivedAt: true,
      supplierNote: true,
      slabsTotal: true,
      areaTotalM2: true,
      areaManual: true,
      trackSlabs: true,
      slabsAdjusted: true,
      areaAdjustedM2: true,
      slabsSoldDirect: true,
      areaSoldDirectM2: true,
      lengthMm: true,
      widthMm: true,
      thicknessMm: true,
      stoneType: { select: { name: true } },
      // ТЗ №16 B — уже приложенные фото партии (общий вид поставки).
      photos: {
        where: { kind: "BATCH" },
        select: { id: true },
        orderBy: { createdAt: "desc" },
        take: 8,
      },
      patterns: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          description: true,
          thicknessMm: true,
          lengthMm: true,
          widthMm: true,
          // W11-A — размеры плит узора, если разные.
          slabSizes: true,
          slabsCount: true,
          areaM2: true,
          areaManual: true,
          slabsSold: true,
          areaSoldM2: true,
          code: true,
          photos: {
            where: { kind: "SAMPLE" },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { id: true },
          },
        },
      },
      locations: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          block: true,
          landmark: true,
          slabsHere: true,
          areaHereM2: true,
          // ТЗ №18 §3 — «Что здесь»: привязка узора к строке локации.
          batchPatternId: true,
        },
      },
    },
  });
  if (!batch) notFound();

  // W8-A — добавить / убрать узор: тот же признак, что и количество.
  const canEditQuantity = caps.canEditBatchQuantity;
  const [remMap, holdMap, gridBlocks, removalBlocks, patStock] = await Promise.all([
    getBatchRemainders(db, [batch.id]),
    getBatchReservationHolds(db, [batch.id]),
    db.warehouseBlock.findMany({
      orderBy: { sortOrder: "asc" },
      select: { letter: true, landmarks: { select: { number: true } } },
    }),
    // Что держит каждый узор (продажи, брони, бой…) — кнопка «Убрать» гаснет
    // с причиной; сервер всё равно проверит заново под замком партии.
    canEditQuantity && batch.patterns.length > 0
      ? patternRemovalBlocks(db, batch.patterns)
      : Promise.resolve(new Map<string, never[]>()),
    // W10-A — остаток узоров (то, что ещё лежит в локациях).
    batch.patterns.length > 0
      ? loadPatternStock(db, [batch.id])
      : Promise.resolve(new Map<string, never>()),
  ]);
  const agg = remMap.get(batch.id) ?? EMPTY_AGGREGATE;
  const hold = holdMap.get(batch.id) ?? EMPTY_HOLD;
  const totals = {
    slabsTotal: batch.slabsTotal,
    areaTotalM2:
      batch.areaTotalM2 === null ? null : Number(batch.areaTotalM2),
    slabsAdjusted: batch.slabsAdjusted,
    areaAdjustedM2: Number(batch.areaAdjustedM2),
    slabsSoldDirect: batch.slabsSoldDirect,
    areaSoldDirectM2: Number(batch.areaSoldDirectM2),
  };
  const free = freeRemainderFromAggregate(totals, agg);
  const freeNet = freeAfterVolumeHolds(free, hold);
  const hasMovements = batchHasMovements(totals, agg, hold);
  const minSlabs = minSlabsTotalFloor(totals, agg, hold);
  // W10-A — сколько уже ушло со склада (продано, бой, выделено): локации
  // держат «итог − ушло». Форма пересчитывает остаток при правке итога.
  const physSlabs = physicalSlabsRemaining(
    free,
    homogeneousUnitAreaM2({
      lengthMm: batch.lengthMm,
      widthMm: batch.widthMm,
      slabsTotal: batch.slabsTotal,
      areaTotalM2: batch.areaTotalM2,
    }),
  );
  const goneSlabs =
    totals.slabsTotal === null || physSlabs === null
      ? null
      : totals.slabsTotal - physSlabs;
  const goneArea =
    totals.areaTotalM2 === null || free.areaFreeM2 === null
      ? null
      : totals.areaTotalM2 - free.areaFreeM2;
  // OWNER-only quantity (placeholder access policy).
  // Согласовано 2026-08-12: количество меняют владелец и зав. складом
  // (canEditQuantity выше). Раньше здесь стояло `caps.canSeeHistory === true`
  // — обходной признак «значит владелец». С появлением зав. складом он стал
  // неверным: журнал действий ему не нужен, а количество — нужно.

  const arrivedAtIso = batch.arrivedAt.toISOString().slice(0, 10);
  // ТЗ №18 §6 — тот же порядок блоков, что на карте и в приёмке.
  const blocks = sortBlockOptions(
    gridBlocks.map((b) => ({
      letter: b.letter,
      landmarks: sortLandmarks(b.landmarks.map((l) => l.number)),
    })),
  );

  return (
    <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
      <PageHeader
        title={m.editTitle}
        actions={
          // U2 — назад к списку, откуда открыли партию (не к пустой форме).
          <Link href="/priemka?list=1" className={buttonClass("ghost", "md", "-mx-3 px-3")}>
            {m.backToList}
          </Link>
        }
      />
      {batch.trackSlabs && (
        <ListSection>
          <ListRow
            href={`/priemka/plity/${batch.id}`}
            title={slabsDict[locale].openList}
            after={<Badge variant="info">{slabsDict[locale].trackedBadge}</Badge>}
          />
        </ListSection>
      )}

      <BatchEditForm
        batchId={batch.id}
        stoneName={batch.stoneType.name}
        batchPhotos={batch.photos.map((p) => ({ id: p.id }))}
        canEditQuantity={canEditQuantity}
        hasMovements={hasMovements}
        minSlabsHint={minSlabs}
        freeSlabs={freeNet.slabsFree}
        freeArea={freeNet.areaFreeM2}
        reservedSlabs={hold.reservedSlabs}
        reservedArea={hold.reservedAreaM2}
        slabsTotal={batch.slabsTotal}
        areaTotalM2={
          batch.areaTotalM2 === null ? null : Number(batch.areaTotalM2)
        }
        areaManual={batch.areaManual}
        tracked={batch.trackSlabs}
        goneSlabs={goneSlabs}
        goneArea={goneArea}
        slabsSoldDirect={batch.slabsSoldDirect}
        areaSoldDirectM2={Number(batch.areaSoldDirectM2)}
        lengthMm={batch.lengthMm}
        widthMm={batch.widthMm}
        thicknessMm={thicknessToNumber(batch.thicknessMm)}
        supplierNote={batch.supplierNote}
        arrivedAtIso={arrivedAtIso}
        patterns={batch.patterns.map((p) => ({
          id: p.id,
          description: p.description,
          thicknessMm: thicknessToNumber(p.thicknessMm),
          lengthMm: p.lengthMm,
          widthMm: p.widthMm,
          slabSizes: slabSizesFromJson(p.slabSizes),
          slabsCount: p.slabsCount,
          areaM2: Number(p.areaM2),
          areaManual: p.areaManual,
          slabsSold: p.slabsSold,
          areaSoldM2: Number(p.areaSoldM2),
          photoId: p.photos[0]?.id ?? null,
          ...(() => {
            const ps = patStock.get(p.id);
            return ps
              ? {
                  goneSlabs: ps.slabsCount - ps.slabsFree,
                  goneArea: ps.areaM2 - ps.areaFreeM2,
                }
              : { goneSlabs: 0, goneArea: 0 };
          })(),
          removeBlockedText: (() => {
            const kinds = removalBlocks.get(p.id) ?? [];
            return kinds.length > 0
              ? m.removeBlocked(patternLinkKindsText(kinds, locale))
              : null;
          })(),
        }))}
        locations={batch.locations.map((l) => ({
          id: l.id,
          block: l.block,
          landmark: l.landmark,
          slabsHere: l.slabsHere,
          areaHereM2:
            l.areaHereM2 === null || l.areaHereM2 === undefined
              ? null
              : Number(l.areaHereM2),
          batchPatternId: l.batchPatternId,
        }))}
        blocks={blocks}
      />

      {/* Тендер ТЗ T-21 — поставщик из справочника и документы поставки. */}
      <BatchExtras batchId={batch.id} locale={locale} flags={extrasFlags(await (searchParams ?? Promise.resolve({})))} />
    </main>
  );
}
