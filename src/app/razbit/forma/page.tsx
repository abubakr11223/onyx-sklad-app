// Тендер ТЗ T-18 (§4.2.1) — «Изменить форму» плиты или куска:
// /razbit/forma?slab=<id> | ?piece=<id>. Склад вводит стороны и углы (или
// прямоугольник L × W), видит живой чертёж, сохраняет — габарит и площадь
// пересчитываются, правка пишется в журнал (SHAPE_EDIT).

import type { Metadata } from "next";
import Link from "next/link";
import { getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import Alert from "@/components/ui/Alert";
import { buttonClass } from "@/components/ui/Button";
import ShapeSvg from "@/components/shape/ShapeSvg";
import { draftFromShape } from "@/components/shape/shape-draft";
import { formatLocation } from "@/lib/locations";
import { polygonArea } from "@/lib/geometry";
import { cutsFromPolygon } from "@/lib/broken-corners";
import { outlineFromPolygon } from "@/lib/broken-outline";
import shapeDict from "@/i18n/shape";
import common from "@/i18n/common";
import kamen from "@/i18n/kamen";
import ShapeForm from "./ShapeForm";
import { codeParam, loadUnitForShape, parseUnitRef, unitQuery, unitRefByCode } from "../unit-ref";
import UnitEntry from "../UnitEntry";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: shapeDict[await getLocale()].forma.metaTitle };
}

const fmt = (n: number, d = 1) => (Math.round(n * 10 ** d) / 10 ** d).toString().replace(".", ",");

export default async function FormaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [caps, locale, sp] = await Promise.all([getCapabilities(), getLocale(), searchParams]);
  const t = shapeDict[locale];
  const c = common[locale];
  if (!caps.canManageWarehouse) {
    return (
      <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }
  const ref = parseUnitRef(sp);
  const code = codeParam(sp);
  // Вход по коду с этикетки (?code=) — сразу на нужную плиту / кусок.
  if (!ref && code) {
    const byCode = await unitRefByCode(code);
    if (byCode) redirect(`/razbit/forma?${unitQuery(byCode)}`);
  }
  const hasRef = sp.slab !== undefined || sp.piece !== undefined;
  const unit = ref ? await loadUnitForShape(ref) : null;
  if (!ref || !unit) {
    return (
      <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <PageHeader title={t.forma.title} />
        <UnitEntry path="/razbit/forma" code={code} notFound={code !== "" || hasRef} locale={locale} />
      </main>
    );
  }
  const ok = sp.ok === "1";
  const kindLabel = unit.pieceKind ? kamen[locale].pieceKind[unit.pieceKind] ?? "" : "";
  const title = unit.label ? t.forma.slab(unit.label) : `${t.forma.piece} ${kindLabel}`.trim();
  const poly = unit.polygon;
  // Правка 44 — «Сломанные углы» у плиты с размером: открыт сразу, если формы нет
  // или форма — прямоугольник со сломанными углами (иначе — «Стороны и углы»).
  const cuts = poly && unit.length && unit.width ? cutsFromPolygon(poly, unit.length, unit.width) : null;
  // Слом по диагонали / рваный (не «ступеньки») — та же форма как «Линия слома».
  const outline = poly && !cuts && unit.length && unit.width ? outlineFromPolygon(poly, unit.length, unit.width) : null;
  const cornerProps =
    ref.type === "SLAB" && unit.length && unit.width
      ? { length: unit.length, width: unit.width, cuts, outline, open: !poly || cuts !== null || outline !== null || sp.mode === "ugly" }
      : null;

  return (
    <main className="max-w-[760px] p-4 pb-32 md:p-6 xl:p-8">
      <PageHeader
        title={t.forma.title}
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
            <Link href={`/razbit/rez?${unitQuery(ref)}`} className={buttonClass("secondary", "sm")}>
              {t.forma.cutLink}
            </Link>
          </>
        }
      />
      {ok && (
        <Alert variant={sp.photoWarn === "1" ? "warning" : "success"} title={t.forma.saved} className="mb-6">
          {unit.length && unit.width ? `${t.editor.gabarit} ${unit.length}×${unit.width} ${c.cm}` : null}
          {sp.photoWarn === "1" && <p className="mt-1 font-medium">{t.forma.photoWarn}</p>}
        </Alert>
      )}
      {poly && (
        <section className="mb-6">
          <h2 className="px-4 pb-2 text-[17px] font-semibold text-ink-2 desk:text-[15px]">{t.forma.current}</h2>
          <div className="rounded-card bg-marble p-4">
            <ShapeSvg points={poly} title={t.editor.previewTitle} className="max-w-[420px]" />
            <p className="tnum mt-2 text-[15px] text-ink-2">
              {t.editor.area} {fmt(polygonArea(poly) / 10_000, 3)} {c.m2}
            </p>
          </div>
        </section>
      )}
      <ShapeForm
        // Новая форма после сохранения — свежий черновик из БД.
        key={JSON.stringify(unit.shape ?? [unit.length, unit.width])}
        unitType={ref.type}
        unitId={ref.id}
        initialDraft={draftFromShape(unit.shape, unit.length, unit.width)}
        corners={cornerProps}
      />
    </main>
  );
}
