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
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { formatArea2, thicknessToNumber, formatThickness } from "@/lib/dimensions";
import { previewSlabTracking } from "@/lib/slab-tracking";
import { EDITABLE_STATUSES } from "@/lib/slab-units";
import slabsDict from "@/i18n/slabs";
import common from "@/i18n/common";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import EmptyState from "@/components/ui/EmptyState";
import { buttonClass } from "@/components/ui/Button";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import { FormGroup } from "@/app/_components/ios-form";
import SlabsBulkForm, { type BulkSlabRow } from "../SlabsBulkForm";
import { convertBatchToSlabs } from "../actions";

export const dynamic = "force-dynamic";

const PAGE = 50;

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
  const cursor = after
    ? await db.slab.findFirst({ where: { id: after, batchId }, select: { id: true, createdAt: true } })
    : null;
  const where: Prisma.SlabWhereInput = {
    batchId,
    ...(cursor
      ? {
          OR: [
            { createdAt: { gt: cursor.createdAt } },
            { createdAt: cursor.createdAt, id: { gt: cursor.id } },
          ],
        }
      : {}),
  };
  const [slabsRaw, totals, preview] = await Promise.all([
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
    caps.canEditBatchQuantity ? previewSlabTracking(db, batchId, locale) : Promise.resolve(null),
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
  const nextHref = hasMore
    ? `/priemka/plity/${batch.id}?after=${encodeURIComponent(slabs[slabs.length - 1].id)}`
    : null;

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
            <form action={convertBatchToSlabs} className="flex flex-col gap-3">
              <input type="hidden" name="batchId" value={batch.id} />
              <p className="text-[15px] text-ink-2">{t.convertHint(preview.count)}</p>
              <div>
                <ConfirmSubmitButton
                  message={t.convertHint(preview.count)}
                  variant="primary"
                  size="md"
                >
                  {preview.trackSlabs ? t.convertMore : t.convertButton}
                </ConfirmSubmitButton>
              </div>
            </form>
          ) : (
            <p className="text-[15px] text-ink-2">{t.convertNothing}</p>
          )}
        </FormGroup>
      )}

      {total === 0 ? (
        <EmptyState title={t.listEmpty}>{t.listEmptyBody}</EmptyState>
      ) : (
        <>
          <p className="tnum mb-2 px-4 text-[15px] text-ink-2">
            {t.totals(total, formatArea2(totalArea))}
            {(hasMore || after) && ` · ${t.shownOf(slabs.length, total)}`}
          </p>
          <SlabsBulkForm
            key={after || "first"}
            batchId={batch.id}
            rows={rows}
            canEdit={caps.canManageWarehouse}
          />
          {nextHref && (
            <div className="mt-4 flex justify-center">
              <Link href={nextHref} className={buttonClass("secondary", "md")}>
                {t.showMore}
              </Link>
            </div>
          )}
        </>
      )}
    </main>
  );
}
