// Тендер ТЗ T-18 — чертёж своей (непрямоугольной) формы на карточке плиты /
// куска (/k/<code>). У прямоугольника формы нет — блок не показывается:
// «Размер» в фактах уже всё сказал.

import { db } from "@/lib/db";
import ShapeSvg from "@/components/shape/ShapeSvg";
import { ensureCCW, parseShape, polygonArea } from "@/lib/geometry";
import type { Locale } from "@/lib/i18n/locale";
import shapeDict from "@/i18n/shape";
import common from "@/i18n/common";

export default async function ShapeCard({
  unitKind,
  unitId,
  locale,
}: {
  unitKind: "SLAB" | "PIECE";
  unitId: string;
  locale: Locale;
}) {
  const row =
    unitKind === "SLAB"
      ? await db.slab.findUnique({
          where: { id: unitId },
          select: { shape: true },
        })
      : await db.piece.findUnique({
          where: { id: unitId },
          select: { shape: true },
        });
  const shape = parseShape(row?.shape);
  if (!shape) return null;
  const pts = ensureCCW(shape.points);
  const t = shapeDict[locale];
  const area = (Math.round(polygonArea(pts) / 10) / 1000).toString().replace(".", ",");
  return (
    <section className="mb-6">
      <h2 className="px-4 pb-2 text-[17px] font-semibold text-ink-2 desk:text-[15px]">{t.editor.modeLabel}</h2>
      <div className="rounded-card bg-marble p-4">
        <ShapeSvg points={pts} title={t.editor.previewTitle} className="mx-auto max-w-[420px]" />
        <p className="tnum mt-2 text-[15px] text-ink-2">
          {t.editor.area} {area} {common[locale].m2}
        </p>
      </div>
    </section>
  );
}
