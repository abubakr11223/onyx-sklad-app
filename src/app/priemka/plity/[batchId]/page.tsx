// T-17 — плиты партии (поштучный учёт): список с массовой правкой размера,
// толщины, места; дефекты — на карточке плиты (/k/<код>). Здесь же «Перевести
// в поштучный учёт» (владелец / зав. складом) для партии, которая ведётся
// объёмом, и «Завести оставшиеся плиты», если в свободном остатке что-то есть.
//
// Партия может быть на 10 000 плит — список постраничный (ключ createdAt + id,
// 50 на страницу), итоги — по всей партии (агрегат в SQL, не по странице).

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Prisma, UnitStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { formatArea2, thicknessToNumber, formatThickness } from "@/lib/dimensions";
import { previewSlabTracking } from "@/lib/slab-tracking";
import { EDITABLE_STATUSES } from "@/lib/slab-units";
import slabsDict from "@/i18n/slabs";
import priemka from "@/i18n/priemka";
import { qrPrintHref } from "@/lib/qr";
import common from "@/i18n/common";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import EmptyState from "@/components/ui/EmptyState";
import { buttonClass } from "@/components/ui/Button";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import { FormGroup } from "@/app/_components/ios-form";
import { inputClass } from "@/components/ui/Field";
import SlabsBulkForm, { type BulkSlabRow } from "../SlabsBulkForm";
import { convertBatchToSlabs } from "../actions";

export const dynamic = "force-dynamic";

const PAGE = 50;
const FILTER_STATUSES: UnitStatus[] = ["AVAILABLE", "RESERVED", "SOLD", "RETURNED", "WRITTEN_OFF", "SPLIT"];
const MAX_Q = 60;

export async function generateMetadata(): Promise<Metadata> {
  return { title: slabsDict[await getLocale()].listMetaTitle };
}

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? ""));

export default async function BatchSlabsPage({
  params,
  searchParams,
}: {
  params: Promise<{ batchId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ batchId }, sp, caps, locale] = await Promise.all([
    params,
    searchParams,
    getCapabilities(),
    getLocale(),
  ]);
  const t = slabsDict[locale];
  if (!caps.canManageWarehouse && !caps.canSeeExactRemainder) {
    return (
      <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const batch = await db.batch.findUnique({
    where: { id: batchId },
    select: {
      id: true,
      code: true,
      trackSlabs: true,
      stoneType: { select: { id: true, name: true } },
    },
  });
  if (!batch) notFound();

  const after = first(sp.after);
  const q = first(sp.q).trim().slice(0, MAX_Q);
  const st = first(sp.st);
  const statusFilter = (FILTER_STATUSES as string[]).includes(st) ? (st as UnitStatus) : null;
  const onlyDefects = st === "DEFECTS";
  // Фильтр — в SQL (по одной партии), не в JS.
  const filter: Prisma.SlabWhereInput = {
    batchId,
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(onlyDefects ? { defects: { some: {} } } : {}),
    ...(q
      ? {
          OR: [
            { label: { contains: q, mode: "insensitive" as const } },
            { code: { startsWith: q.toUpperCase() } },
          ],
        }
      : {}),
  };
  const filtered = Boolean(q || statusFilter || onlyDefects);
  const cursor = after
    ? await db.slab.findFirst({ where: { id: after, batchId }, select: { id: true, createdAt: true } })
    : null;
  const where: Prisma.SlabWhereInput = {
    AND: [filter],
    ...(cursor
      ? {
          OR: [
            { createdAt: { gt: cursor.createdAt } },
            { createdAt: cursor.createdAt, id: { gt: cursor.id } },
          ],
        }
      : {}),
  };
  const [slabsRaw, totals, filteredCount, preview, skipped] = await Promise.all([
    db.slab.findMany({
      where,
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: PAGE + 1,
      select: {
        id: true,
        code: true,
        label: true,
        status: true,
        lengthMm: true,
        widthMm: true,
        thicknessMm: true,
        areaM2: true,
        isAreaEstimated: true,
        block: true,
        landmark: true,
        _count: { select: { defects: true } },
      },
    }),
    db.slab.aggregate({ where: { batchId }, _count: { _all: true }, _sum: { areaM2: true } }),
    filtered ? db.slab.count({ where: filter }) : Promise.resolve(null),
    caps.canEditBatchQuantity ? previewSlabTracking(db, batchId, locale) : Promise.resolve(null),
    // Сколько плит до этой страницы — для «51–100 из 500».
    cursor
      ? db.slab.count({
          where: {
            AND: [filter],
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lte: cursor.id } },
            ],
          },
        })
      : Promise.resolve(0),
  ]);
  const hasMore = slabsRaw.length > PAGE;
  const slabs = slabsRaw.slice(0, PAGE);
  const total = totals._count._all;
  const totalArea = Number(totals._sum.areaM2 ?? 0);

  const rows: BulkSlabRow[] = slabs.map((s) => {
    const th = thicknessToNumber(s.thicknessMm);
    return {
      id: s.id,
      code: s.code,
      label: s.label,
      status: s.status,
      editable: (EDITABLE_STATUSES as readonly string[]).includes(s.status),
      lengthMm: s.lengthMm === null ? "" : String(s.lengthMm),
      widthMm: s.widthMm === null ? "" : String(s.widthMm),
      thicknessMm: th === null ? "" : formatThickness(th),
      block: s.block === "?" ? "" : s.block,
      landmark: s.landmark,
      areaText:
        s.areaM2 === null ? "" : `${s.isAreaEstimated ? "≈" : ""}${formatArea2(Number(s.areaM2))} ${common[locale].m2}`,
      defects: s._count.defects,
    };
  });

  const created = Number(first(sp.new) || first(sp.conv) || NaN);
  const convErr = first(sp.convErr);
  const qs = (extra: Record<string, string>) => {
    const u = new URLSearchParams();
    if (q) u.set("q", q);
    if (st && (statusFilter || onlyDefects)) u.set("st", st);
    for (const [k, v] of Object.entries(extra)) u.set(k, v);
    const s = u.toString();
    return `/priemka/plity/${batch.id}${s ? `?${s}` : ""}`;
  };
  const nextHref = hasMore ? qs({ after: slabs[slabs.length - 1].id }) : null;
  const shownTotal = filteredCount ?? total;

  return (
    <main className="max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
      <PageHeader
        title={t.listTitle}
        subtitle={
          <>
            <Link href={`/kamen/${batch.stoneType.id}`} className="text-honey-ink">
              {batch.stoneType.name}
            </Link>{" "}
            · <span className="font-mono">{batch.code}</span>
            {batch.trackSlabs && (
              <Badge variant="info" className="ml-2 align-middle">
                {t.trackedBadge}
              </Badge>
            )}
          </>
        }
      />

      {Number.isFinite(created) && (
        <Alert variant="success" className="mb-4">
          {created > 0
            ? first(sp.new)
              ? t.trackedCreated(created)
              : t.convertDone(created)
            : t.convertNothing}
        </Alert>
      )}
      {convErr && (
        <Alert variant="danger" className="mb-4">
          {convErr}
        </Alert>
      )}

      {/* Перевод / дозаведение — владелец и зав. складом. */}
      {preview && (preview.count > 0 || !preview.trackSlabs || preview.blocked) && (
        <FormGroup title={t.convertTitle} className="mb-5">
          {preview.blocked ? (
            <p className="text-[15px] text-carnelian">{preview.blocked}</p>
          ) : preview.count > 0 ? (
            <form data-offline-kind="slabsConvert" action={convertBatchToSlabs} className="flex flex-col gap-3">
              <input type="hidden" name="batchId" value={batch.id} />
              <div>
                <ConfirmSubmitButton
                  message={t.convertHint(preview.count)}
                  variant="primary"
                  size="md"
                >
                  {preview.trackSlabs ? t.convertMore : t.convertButton} · {t.slabsN(preview.count)}
                </ConfirmSubmitButton>
              </div>
            </form>
          ) : (
            <p className="text-[15px] text-ink-2">{t.convertNothing}</p>
          )}
        </FormGroup>
      )}

      {total === 0 ? (
        <EmptyState title={t.listEmpty} />
      ) : (
        <>
          <form method="get" action={`/priemka/plity/${batch.id}`} className="mb-3 flex flex-wrap gap-2">
            <input
              type="search"
              name="q"
              defaultValue={q}
              maxLength={MAX_Q}
              placeholder={t.searchPlaceholder}
              aria-label={t.searchPlaceholder}
              className={inputClass + " min-w-0 flex-1 basis-48"}
            />
            <select
              name="st"
              defaultValue={statusFilter || onlyDefects ? st : ""}
              aria-label={t.statusFilterLabel}
              className={inputClass + " w-auto"}
            >
              <option value="">{t.statusFilterAll}</option>
              {FILTER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t.status[s]}
                </option>
              ))}
              <option value="DEFECTS">{t.withDefects}</option>
            </select>
            <button type="submit" className={buttonClass("secondary", "md")}>
              {t.find}
            </button>
            {filtered && (
              <Link href={`/priemka/plity/${batch.id}`} className={buttonClass("ghost", "md")}>
                {t.reset}
              </Link>
            )}
          </form>
          <p className="tnum mb-2 px-4 text-[15px] text-ink-2">
            {t.totals(total, formatArea2(totalArea))}
            {(hasMore || cursor || filtered) &&
              slabs.length > 0 &&
              ` · ${t.rangeOf(skipped + 1, skipped + slabs.length, shownTotal)}`}
          </p>
          {/* Этикетки плит страницы (после приёмки их клеят на каждую плиту). */}
          {caps.canManageWarehouse && slabs.length > 0 && (
            <div className="mb-2 px-1">
              <Link
                href={qrPrintHref(slabs.map((x) => x.code))}
                className={buttonClass("ghost", "md", "px-3")}
              >
                {priemka[locale].printQr} · {t.slabsN(slabs.length)}
              </Link>
            </div>
          )}
          {slabs.length === 0 ? (
            <EmptyState title={t.filteredEmpty} />
          ) : (
            <SlabsBulkForm
              key={`${q}|${st}|${after || "first"}`}
              batchId={batch.id}
              rows={rows}
              canEdit={caps.canManageWarehouse}
            />
          )}
          {(nextHref || cursor) && (
            <div className="mt-4 flex justify-center gap-2">
              {cursor && (
                <Link href={qs({})} className={buttonClass("ghost", "md")}>
                  {t.toStart}
                </Link>
              )}
              {nextHref && (
                <Link href={nextHref} className={buttonClass("secondary", "md")}>
                  {t.showMore}
                </Link>
              )}
            </div>
          )}
        </>
      )}
    </main>
  );
}
