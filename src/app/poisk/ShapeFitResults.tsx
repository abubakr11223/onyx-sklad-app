// Тендер ТЗ T-20 (§4.2.3) — блок «Под форму заказа» на /poisk.
// SQL — грубый фильтр по габариту (+ запас на рез, индексы bounding*/length*),
// затем точная проверка «влезает» с поворотами 0/90/180/270° и ранжирование
// по отходу (poisk-shape.ts). Остатки и бой — первыми, затем целые плиты.
// Строка: размер, миниатюра с положением заказа, дефекты, место, «Забронировать».

import Link from "next/link";
import { db } from "@/lib/db";
import type { Locale } from "@/lib/i18n/locale";
import { ListRow, ListSection } from "@/components/ui/List";
import EmptyState from "@/components/ui/EmptyState";
import { buttonClass } from "@/components/ui/Button";
import ShapeSvg from "@/components/shape/ShapeSvg";
import { formatLocation } from "@/lib/locations";
import { piecesWhere, slabsWhere } from "@/lib/poisk-search";
import {
  SHAPE_FIT_MAX_CANDIDATES,
  SHAPE_FIT_PAGE_SIZE,
  orderNeed,
  rankShapeFits,
  type ShapeCandidate,
} from "@/lib/poisk-shape";
import { polygonArea, type Pt } from "@/lib/geometry";
import shapeDict from "@/i18n/shape";
import kamen from "@/i18n/kamen";
import common from "@/i18n/common";

const fmt = (n: number, d = 2) => (Math.round(n * 10 ** d) / 10 ** d).toString().replace(".", ",");

type Cand = ShapeCandidate & {
  code: string;
  title: string;
  stoneName: string;
  block: string;
  landmark: string;
  defects: string[];
  ownShape: boolean;
};

export default async function ShapeFitResults({
  q,
  order,
  locale,
  shown,
  canReserve,
  moreHref,
}: {
  q: string;
  order: Pt[];
  locale: Locale;
  shown: number;
  canReserve: boolean;
  /** Ссылка «Показать ещё» (страница сама знает свои параметры). */
  moreHref: (nextShown: number) => string;
}) {
  const t = shapeDict[locale];
  const c = common[locale];
  const { needMax, needMin } = orderNeed(order);
  const defectSel = {
    select: { kind: true },
    orderBy: { createdAt: "asc" as const },
  };

  const [pieces, slabs] = await Promise.all([
    db.piece.findMany({
      where: piecesWhere(q, needMax, needMin),
      select: {
        id: true,
        code: true,
        kind: true,
        shape: true,
        sidesMm: true,
        boundingLengthMm: true,
        boundingWidthMm: true,
        block: true,
        landmark: true,
        stoneType: { select: { name: true } },
        defects: defectSel,
      },
      orderBy: [{ boundingAreaMm2: "asc" }, { id: "asc" }],
      take: SHAPE_FIT_MAX_CANDIDATES,
    }),
    db.slab.findMany({
      where: slabsWhere(q, needMax, needMin),
      select: {
        id: true,
        code: true,
        label: true,
        shape: true,
        lengthMm: true,
        widthMm: true,
        block: true,
        landmark: true,
        stoneType: { select: { name: true } },
        defects: defectSel,
      },
      // Меньше площадь — меньше отход: в точную проверку идут самые подходящие
      // плиты, а не просто самые короткие.
      orderBy: [{ areaM2: { sort: "asc", nulls: "last" } }, { lengthMm: "asc" }, { widthMm: "asc" }, { id: "asc" }],
      take: SHAPE_FIT_MAX_CANDIDATES,
    }),
  ]);

  const dk = t.defect as Record<string, string>;
  const cands: Cand[] = [
    ...pieces.map((p) => ({
      id: p.id,
      unit: "PIECE" as const,
      shape: p.shape,
      length: p.boundingLengthMm,
      width: p.boundingWidthMm,
      sidesMm: p.sidesMm,
      code: p.code,
      title: kamen[locale].pieceKind[p.kind] ?? "",
      stoneName: p.stoneType.name,
      block: p.block,
      landmark: p.landmark,
      defects: p.defects.map((d) => dk[d.kind] ?? d.kind),
      ownShape: p.shape !== null,
    })),
    ...slabs.map((s) => ({
      id: s.id,
      unit: "SLAB" as const,
      shape: s.shape,
      length: s.lengthMm,
      width: s.widthMm,
      code: s.code,
      title: s.label,
      stoneName: s.stoneType.name,
      block: s.block,
      landmark: s.landmark,
      defects: s.defects.map((d) => dk[d.kind] ?? d.kind),
      ownShape: s.shape !== null,
    })),
  ];
  const fits = rankShapeFits(order, cands);
  const visible = fits.slice(0, shown);
  const orderArea = polygonArea(order) / 10_000;

  return (
    <ListSection
      id="forma"
      title={t.poisk.shapeTitle}
      titleAfter={
        <span className="tnum text-[13px] font-normal text-ink-2">
          {fmt(orderArea, 3)} {c.m2} · {fits.length}
        </span>
      }
    >
      {fits.length === 0 ? (
        <li>
          <EmptyState bare title={t.poisk.noFit} />
        </li>
      ) : (
        visible.map((f) => {
          const u = f.candidate;
          return (
            <ListRow
              key={`${u.unit}-${u.id}`}
              media={
                <ShapeSvg
                  points={f.polygon}
                  parts={[{ points: f.placement.points, active: true }]}
                  size={64}
                  sideLabels={false}
                  title={u.code}
                />
              }
              // Отход, место и дефекты — в блоке названия: «subtitle» строки
              // обрезается до двух строк, и на телефоне дефекты пропадали.
              title={
                <>
                  <Link href={`/k/${u.code}`} className="tnum font-semibold text-ink hover:underline">
                    {u.stoneName} · {u.title} · {u.length}×{u.width} {c.cm}
                    {u.ownShape ? ` · ${t.poisk.shapeKind}` : ""}
                  </Link>
                  <div className="mt-0.5 text-[15px] leading-snug text-ink-2">
                    <span className="tnum">{t.poisk.waste(fmt(f.wasteM2))}</span> ·{" "}
                    {formatLocation(u.block, u.landmark, locale)}
                    {u.defects.length > 0 && (
                      <span className="text-carnelian">
                        {" "}
                        · {t.poisk.defects}: {u.defects.join(", ")}
                      </span>
                    )}
                  </div>
                  {/* Телефон: кнопка под строкой — справа она сжимала название в столбик. */}
                  {canReserve && (
                    <Link
                      href={`/bron?catalogQ=${encodeURIComponent(u.stoneName)}`}
                      className={buttonClass("secondary", "sm", "mt-2 flex w-fit md:hidden")}
                    >
                      {t.poisk.reserve}
                    </Link>
                  )}
                </>
              }
              after={
                canReserve ? (
                  <Link
                    href={`/bron?catalogQ=${encodeURIComponent(u.stoneName)}`}
                    className={buttonClass("secondary", "sm", "hidden md:inline-flex")}
                  >
                    {t.poisk.reserve}
                  </Link>
                ) : undefined
              }
            />
          );
        })
      )}
      {fits.length > visible.length && (
        <li className="px-4 py-3">
          <Link href={moreHref(visible.length + SHAPE_FIT_PAGE_SIZE)} className={buttonClass("secondary", "md")}>
            {c.showMore}
          </Link>
        </li>
      )}
    </ListSection>
  );
}
