// «Разбить камень» (TZ §5.5, §5.6, §6.4) — server component: загружает плиты
// (AVAILABLE/RESERVED — переходы 3 и 6, data-model.md §2) и партии для
// прямого боя, показывает уведомление о результате.
//
// Одно место для боя: фото куска, контур от ИИ и замеры — прямо здесь
// (BreakForm → PiecePhoto). Бывший «Бой по фото» (/singan, вход из Telegram)
// влит сюда; /singan перенаправляет на эту страницу.
//
// Bounds (audit round2): slabs/batches capped with take+1; visible «N of M»
// notice — never silent truncate. Optional ?q= narrows by stone type name.

import type { Metadata } from "next";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { formatTashkentDate } from "@/lib/datetime";
import {
  CATALOG_BATCHES_CAP,
  CATALOG_SLABS_CAP,
  isCapNoticeVisible,
  stoneNameContainsFilter,
  takeCapPlusOne,
  takeForCap,
} from "@/lib/catalog-bounds";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import Field from "@/components/ui/Field";
import Button from "@/components/ui/Button";
import BreakForm, { type BatchOption, type SlabOption } from "./BreakForm";
import { formatArea2, thicknessToNumber } from "@/lib/dimensions";
import {
  EMPTY_AGGREGATE,
  freeRemainderFromAggregate,
  getBatchRemainders,
} from "@/lib/batch-remainders";
import {
  formatLocationsShort,
  formatSourceLine,
  loadPatternStock,
  patternsOfBatch,
} from "@/lib/pattern-stock";
import { sortBlockOptions, sortLandmarks } from "@/lib/warehouse-grid";
import { BREAK_CAUSES, breakCauseLabel } from "@/lib/breaking";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import razbit from "@/i18n/razbit";
import common from "@/i18n/common";

export async function generateMetadata(): Promise<Metadata> {
  return { title: razbit[await getLocale()].metaTitle };
}

// Списки плит/партий должны отражать текущее состояние БД.
export const dynamic = "force-dynamic";
// U2 — server action фото куска ждёт ИИ-контур (до 20 с × 2 попытки,
// lib/ai-shape.ts) плюс загрузку снимка: дефолтного лимита функции мало.
export const maxDuration = 60;

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/**
 * Причина в URL успеха — русская подпись (URL не меняется); на экране —
 * подпись на языке интерфейса по коду причины. Неизвестное — как пришло.
 */
function causeText(raw: string, locale: Locale): string {
  const cause = BREAK_CAUSES.find((c) => c.labelRu === raw);
  return cause ? breakCauseLabel(cause.code, locale) : raw;
}

export default async function RazbitPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // R2 — rol gate: разбить/бой делает склад (canManageWarehouse: OWNER/WAREHOUSE).
  // TZ §3: MANAGER складом не управляет — теперь тоже видит <NoAccess/>.
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const m = razbit[locale];
  if (!caps.canManageWarehouse) {
    return (
      <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const sp = await searchParams;
  const q = (first(sp.q) ?? "").trim();
  const nameFilter = stoneNameContainsFilter(q);

  // Mutable array — Prisma EnumUnitStatusFilter rejects readonly tuples.
  const slabWhere = {
    status: { in: ["AVAILABLE", "RESERVED"] as Array<"AVAILABLE" | "RESERVED"> },
    ...(nameFilter ? { stoneType: nameFilter } : {}),
  };
  const batchWhere = nameFilter ? { stoneType: nameFilter } : undefined;

  const [slabRowsRaw, batchRowsRaw, slabTotal, batchTotal, gridBlocks] =
    await Promise.all([
      db.slab.findMany({
        where: slabWhere,
        orderBy: [{ stoneType: { name: "asc" } }, { label: "asc" }, { id: "asc" }],
        take: takeForCap(CATALOG_SLABS_CAP),
        select: {
          id: true,
          label: true,
          status: true,
          block: true,
          landmark: true,
          lengthMm: true,
          widthMm: true,
          thicknessMm: true,
          areaM2: true,
          stoneType: { select: { name: true } },
          photos: {
            select: { id: true },
            orderBy: { createdAt: "desc" },
            take: 1,
          },
        },
      }),
      db.batch.findMany({
        where: batchWhere,
        orderBy: [
          { stoneType: { name: "asc" } },
          { arrivedAt: "desc" },
          { id: "desc" },
        ],
        take: takeForCap(CATALOG_BATCHES_CAP),
        select: {
          id: true,
          arrivedAt: true,
          slabsTotal: true,
          areaTotalM2: true,
          slabsAdjusted: true,
          areaAdjustedM2: true,
          slabsSoldDirect: true,
          areaSoldDirectM2: true,
          thicknessMm: true,
          stoneType: { select: { name: true } },
        },
      }),
      db.slab.count({ where: slabWhere }),
      db.batch.count({ where: batchWhere ?? {} }),
      // ТЗ №7 §2 (BUG-01) — подсказка буквы блока из сетки склада (datalist).
      db.warehouseBlock.findMany({
        orderBy: { sortOrder: "asc" },
        select: { letter: true, landmarks: { select: { number: true } } },
      }),
    ]);

  const slabsCap = takeCapPlusOne(slabRowsRaw, CATALOG_SLABS_CAP);
  const batchesCap = takeCapPlusOne(batchRowsRaw, CATALOG_BATCHES_CAP);

  // ТЗ №18 §6 — тот же порядок блоков, что на карте и в приёмке.
  const blocks = sortBlockOptions(
    gridBlocks.map((b) => ({
      letter: b.letter,
      landmarks: sortLandmarks(b.landmarks.map((l) => l.number)),
    })),
  );

  const slabs: SlabOption[] = slabsCap.items.map((s) => ({
    id: s.id,
    label: s.label,
    stoneName: s.stoneType.name,
    reserved: s.status === "RESERVED",
    block: s.block,
    landmark: s.landmark,
    lengthMm: s.lengthMm,
    widthMm: s.widthMm,
    thicknessMm: thicknessToNumber(s.thicknessMm),
    areaM2: s.areaM2 != null ? Number(s.areaM2) : null,
    photoId: s.photos[0]?.id ?? null,
  }));

  // ТЗ №19 B3 — список показывает СВОБОДНЫЙ остаток (не принятый) и узоры
  // партии с их «свободно» из единого расчёта.
  const batchIds = batchesCap.items.map((b) => b.id);
  const [remainders, patternStock] = await Promise.all([
    getBatchRemainders(db, batchIds),
    loadPatternStock(db, batchIds),
  ]);
  const batches: BatchOption[] = batchesCap.items.map((b) => {
    const free = freeRemainderFromAggregate(
      {
        slabsTotal: b.slabsTotal,
        areaTotalM2: b.areaTotalM2 === null ? null : Number(b.areaTotalM2),
        slabsAdjusted: b.slabsAdjusted,
        areaAdjustedM2: Number(b.areaAdjustedM2),
        slabsSoldDirect: b.slabsSoldDirect,
        areaSoldDirectM2: Number(b.areaSoldDirectM2),
      },
      remainders.get(b.id) ?? EMPTY_AGGREGATE,
    );
    return {
      id: b.id,
      stoneName: b.stoneType.name,
      arrived: formatTashkentDate(b.arrivedAt),
      qty: m.freeQty(
        [
          free.slabsFree !== null && m.slabs(Math.max(0, free.slabsFree)),
          free.areaFreeM2 !== null &&
            `${formatArea2(Math.max(0, free.areaFreeM2))} ${common[locale].m2}`,
        ]
          .filter(Boolean)
          .join(" / "),
      ),
      thicknessMm: thicknessToNumber(b.thicknessMm),
      patterns: patternsOfBatch(patternStock, b.id).map((ps) => ({
        id: ps.id,
        label: formatSourceLine({
          description: ps.description,
          lengthMm: ps.lengthMm,
          widthMm: ps.widthMm,
          thicknessMm: ps.thicknessMm,
          slabsFree: ps.slabsFree,
          areaFreeM2: ps.areaFreeM2,
          locationText: formatLocationsShort(ps.locations, locale),
          locale,
        }),
        thicknessMm: ps.thicknessMm,
        hasFree: ps.slabsFree > 0,
      })),
    };
  });

  const ok = first(sp.ok) === "1";
  const okText = m.ok[first(sp.action) ?? ""];
  const pieceCount = first(sp.pieces);
  const label = first(sp.label);
  const causeRaw = first(sp.cause);
  const causeLabel = causeRaw ? causeText(causeRaw, locale) : causeRaw;
  const reserveCancelled = first(sp.reserveCancelled) === "1";
  const photoWarn = first(sp.photoWarn) === "1";
  const formKey = first(sp.r) ?? "new";

  const showSlabNotice = isCapNoticeVisible(
    slabsCap.truncated,
    slabTotal,
    slabsCap.shown,
  );
  const showBatchNotice = isCapNoticeVisible(
    batchesCap.truncated,
    batchTotal,
    batchesCap.shown,
  );
  // U2 — список партий/плит и так сгруппирован по виду камня: отдельная
  // строка поиска нужна, только когда список урезан (или поиск уже задан —
  // чтобы его можно было поменять или сбросить).
  const showSearch = q !== "" || showSlabNotice || showBatchNotice;

  return (
    <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:max-w-[1104px] xl:p-8">
      <header className="mb-4">
        <h1 className="text-display font-semibold text-ink">{m.title}</h1>
      </header>

      <BreakForm
        // Новый бой — новая форма (и новый mutationId): ?r= меняется на каждый успех.
        key={formKey}
        slabs={slabs}
        batches={batches}
        blocks={blocks}
        before={
          <>
      {ok && okText && (
        <Alert
          variant={photoWarn ? "warning" : "success"}
          title={okText}
          className="mb-6"
        >
          <p>
            {label && `${label} — `}
            {pieceCount && m.piecesCount(pieceCount)}
          </p>
          {causeLabel && (
            <p className="mt-1 text-sm text-ink-2">
              {m.causeLabel} <span className="font-medium text-ink">{causeLabel}</span>
            </p>
          )}
          {reserveCancelled && (
            <p className="mt-1 font-medium text-amber">
              {m.reserveCancelled}
            </p>
          )}
          {photoWarn && (
            <p className="mt-1 font-medium">
              {m.photoWarn}
            </p>
          )}
        </Alert>
      )}

      {/* Catalog bound: name filter + explicit cap notice (picker, never silent). */}
      {showSearch && (
      <form
        method="get"
        action="/razbit"
        className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end"
      >
        <div className="min-w-0 flex-1">
          <Field
            id="q"
            name="q"
            label={m.searchLabel}
            defaultValue={q}
            placeholder={m.searchPlaceholder}
          />
        </div>
        <Button type="submit" variant="secondary">
          {m.find}
        </Button>
      </form>
      )}

      {(showSlabNotice || showBatchNotice) && (
        <Alert variant="warning" title={m.capTitle} className="mb-4">
          {showSlabNotice && (
            <p>
              {m.capSlabs(slabsCap.shown, slabTotal)}
            </p>
          )}
          {showBatchNotice && (
            <p className={showSlabNotice ? "mt-1" : undefined}>
              {m.capBatches(batchesCap.shown, batchTotal)}
            </p>
          )}
        </Alert>
      )}

          </>
        }
      />
    </main>
  );
}
