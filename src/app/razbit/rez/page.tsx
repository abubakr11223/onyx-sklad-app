// Тендер ТЗ T-19 (§4.2.2) — «Разрез по чертежу»: /razbit/rez?slab=<id> |
// ?piece=<id>. Права: склад режет (KEEP / BREAK), продать часть — canSell.
// После записи — /razbit/rez?done=1&p=<pieceId>… (список новых кусков).

import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import Alert from "@/components/ui/Alert";
import EmptyState from "@/components/ui/EmptyState";
import { ListRow, ListSection } from "@/components/ui/List";
import { buttonClass } from "@/components/ui/Button";
import ShapeSvg from "@/components/shape/ShapeSvg";
import { formatLocation } from "@/lib/locations";
import { ensureCCW } from "@/lib/geometry";
import { cutPolygonForUnit } from "@/lib/razbit-shape-plan";
import shapeDict from "@/i18n/shape";
import common from "@/i18n/common";
import kamen from "@/i18n/kamen";
import CutForm from "./CutForm";
import { codeParam, loadUnitForShape, parseUnitRef, unitQuery, unitRefByCode } from "../unit-ref";
import UnitEntry from "../UnitEntry";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: shapeDict[await getLocale()].rez.metaTitle };
}

const CUTTABLE = new Set(["AVAILABLE", "RESERVED", "RETURNED"]);
const MAIN = "max-w-[760px] p-4 pb-32 md:p-6 xl:p-8";

export default async function RezPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [caps, locale, sp] = await Promise.all([getCapabilities(), getLocale(), searchParams]);
  const t = shapeDict[locale];
  const c = common[locale];
  if (!caps.canManageWarehouse && !caps.canSell) {
    return (
      <main className={MAIN}>
        <NoAccess />
      </main>
    );
  }

  // ── Итог разреза ──
  if (sp.done === "1") {
    const ids = (Array.isArray(sp.p) ? sp.p : sp.p ? [sp.p] : []).slice(0, 12);
    const pieces = ids.length
      ? await db.piece.findMany({
          where: { id: { in: ids } },
          select: {
            id: true,
            code: true,
            kind: true,
            status: true,
            shape: true,
            sidesMm: true,
            areaM2: true,
            boundingLengthMm: true,
            boundingWidthMm: true,
            block: true,
            landmark: true,
          },
        })
      : [];
    const order = new Map(ids.map((id, i) => [id, i]));
    pieces.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    const sold = sp.purpose === "SELL";
    const rest = pieces.filter((p) => p.status !== "SOLD").length;
    return (
      <main className={MAIN}>
        <PageHeader title={t.rez.title} />
        <Alert variant="success" title={t.rez.done} className="mb-6">
          {sold ? t.rez.doneSold(String(rest)) : t.rez.doneParts(String(pieces.length))}
        </Alert>
        <ListSection title={t.rez.parts}>
          {pieces.map((p) => {
            const poly = cutPolygonForUnit({
              shape: p.shape,
              length: p.boundingLengthMm,
              width: p.boundingWidthMm,
              sidesMm: p.sidesMm,
            });
            return (
              <ListRow
                key={p.id}
                href={`/k/${p.code}`}
                media={poly ? <ShapeSvg points={poly} size={56} sideLabels={false} title={p.code} /> : undefined}
                title={
                  <span className="tnum">
                    {kamen[locale].pieceKind[p.kind] ?? ""} · {p.boundingLengthMm}×{p.boundingWidthMm} {c.cm} ·{" "}
                    {String(p.areaM2).replace(".", ",")} {c.m2}
                  </span>
                }
                subtitle={
                  <>
                    <span className="font-mono">{p.code}</span>
                    {p.status === "SOLD" ? ` · ${t.rez.soldTag}` : ""} · {formatLocation(p.block, p.landmark, locale)}
                  </>
                }
              />
            );
          })}
        </ListSection>
      </main>
    );
  }

  const ref = parseUnitRef(sp);
  const code = codeParam(sp);
  // Вход по коду с этикетки (?code=) — сразу на нужную плиту / кусок.
  if (!ref && code) {
    const byCode = await unitRefByCode(code);
    if (byCode) redirect(`/razbit/rez?${unitQuery(byCode)}`);
  }
  const hasRef = sp.slab !== undefined || sp.piece !== undefined;
  const unit = ref ? await loadUnitForShape(ref) : null;
  if (!ref || !unit) {
    return (
      <main className={MAIN}>
        <PageHeader title={t.rez.title} />
        <UnitEntry path="/razbit/rez" code={code} notFound={code !== "" || hasRef} locale={locale} />
      </main>
    );
  }
  const title = unit.label
    ? t.rez.unitTitleSlab(unit.label)
    : `${t.rez.unitTitlePiece} ${unit.pieceKind ? (kamen[locale].pieceKind[unit.pieceKind] ?? "") : ""}`.trim();

  return (
    <main className={MAIN}>
      <PageHeader
        title={t.rez.title}
        subtitle={
          <>
            {unit.stoneName} · {title} · <span className="font-mono">{unit.code}</span> ·{" "}
            {formatLocation(unit.block, unit.landmark, locale)}
          </>
        }
        actions={
          <>
            <Link href={`/k/${unit.code}`} className={buttonClass("ghost", "sm")}>
              {t.forma.backToCard}
            </Link>
            {caps.canManageWarehouse && (
              <Link href={`/razbit/forma?${unitQuery(ref)}`} className={buttonClass("secondary", "sm")}>
                {t.card.editShape}
              </Link>
            )}
          </>
        }
      />
      {!CUTTABLE.has(unit.status) ? (
        <Alert variant="warning">{t.dom.badStatus}</Alert>
      ) : !caps.canManageWarehouse && unit.needsCheck ? (
        <Alert variant="warning">{t.dom.needsCheck}</Alert>
      ) : !unit.polygon ? (
        <EmptyState
          title={t.dom.noShape}
          action={
            caps.canManageWarehouse ? (
              <Link href={`/razbit/forma?${unitQuery(ref)}`} className={buttonClass("primary", "md")}>
                {t.card.editShape}
              </Link>
            ) : undefined
          }
        />
      ) : (
        <>
          {unit.status === "RESERVED" && (
            <Alert variant="warning" className="mb-6">
              {t.rez.reservedWarn}
            </Alert>
          )}
          <CutForm
            unitType={ref.type}
            unitId={ref.id}
            polygon={ensureCCW(unit.polygon)}
            canSell={caps.canSell && !unit.needsCheck}
            canManage={caps.canManageWarehouse}
          />
        </>
      )}
    </main>
  );
}
