// G2 — тексты карточки /k/<код> для сотрудника (чисто, без БД):
//   • unitNote   — одна строка «почему продать нельзя» (продано, чужая бронь,
//                  образец, бой, проверка) или «ваша бронь до …»;
//   • rowsSummary — сводка длинного списка узоров/партий: «12 позиций ·
//                  160–280 × 120–190 см · свободно 40 пл. / 180 м²».
import type { StaffCardView, StaffStockRow } from "@/lib/public-card";
import type { Locale } from "@/lib/i18n/locale";
import { formatDim } from "@/lib/dimensions";
import { formatTashkentDate } from "@/lib/datetime";
import kamen from "@/i18n/kamen";
import common from "@/i18n/common";
import slabsDict from "@/i18n/slabs";

/** Сколько строк узоров/партий видно сразу; остальное — под «Все узоры (N)». */
export const STAFF_ROWS_VISIBLE = 3;

export type UnitNote = { text: string; tone: "danger" | "info" };

export function unitNote(
  view: Pick<StaffCardView, "kind" | "availability" | "unitStatus" | "unitNeedsCheck" | "unitHold">,
  locale: Locale,
): UnitNote | null {
  const m = kamen[locale].byCode;
  if (view.kind === "SLAB" || view.kind === "PIECE") {
    switch (view.unitStatus) {
      case "SOLD":
        return { text: m.unitSold, tone: "danger" };
      case "RESERVED": {
        const h = view.unitHold;
        if (!h) return null;
        const date = formatTashkentDate(h.expiresAt);
        return h.mine
          ? { text: m.unitHeldMine(date), tone: "info" }
          : { text: m.unitHeldBy(h.managerName, date), tone: "danger" };
      }
      case "SAMPLE":
        return { text: m.unitSample, tone: "danger" };
      case "BROKEN_OFFCUT":
        return { text: m.unitBroken, tone: "danger" };
      case "RETURNED":
        return { text: m.unitReturned, tone: "danger" };
      // T-17 / T-19 — списана / разделена: в наличии нет, в истории остаётся.
      case "WRITTEN_OFF":
        return { text: slabsDict[locale].writtenOffNote, tone: "danger" };
      case "SPLIT":
        return { text: slabsDict[locale].splitNote, tone: "danger" };
      case "AVAILABLE":
        return view.unitNeedsCheck ? { text: m.unitNeedsCheck, tone: "danger" } : null;
      default:
        return null;
    }
  }
  return view.availability === "OUT_OF_STOCK" ? { text: m.noneFree, tone: "danger" } : null;
}

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

function span(values: number[]): string | null {
  if (values.length === 0) return null;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  return Math.round(lo) === Math.round(hi) ? formatDim(lo) : `${formatDim(lo)}–${formatDim(hi)}`;
}

/** «160–280 × 120–190 см» по строкам с размером; null — размеров нет. */
export function sizeRange(rows: Pick<StaffStockRow, "lengthCm" | "widthCm">[], locale: Locale): string | null {
  const sized = rows.filter(
    (r) => r.lengthCm != null && r.widthCm != null && Number.isFinite(r.lengthCm) && Number.isFinite(r.widthCm),
  );
  const l = span(sized.map((r) => r.lengthCm!));
  const w = span(sized.map((r) => r.widthCm!));
  return l && w ? `${l} × ${w} ${common[locale].cm}` : null;
}

/** Одна строка-сводка списка узоров/партий. */
export function rowsSummary(
  rows: Pick<StaffStockRow, "lengthCm" | "widthCm" | "freeSlabs" | "freeAreaM2">[],
  locale: Locale,
): string {
  const km = kamen[locale];
  const slabs = rows.reduce((s, r) => s + r.freeSlabs, 0);
  const area = rows.reduce((s, r) => s + r.freeAreaM2, 0);
  return [
    km.byCode.rowsCount(rows.length),
    sizeRange(rows, locale),
    km.byCode.freeShort(km.card.slabsAbbr(slabs), `${m2Fmt.format(area)} ${common[locale].m2}`),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** «Все узоры (N)» — если все строки узоры; иначе «Все узоры и партии (N)». */
export function allRowsLabel(rows: Pick<StaffStockRow, "id" | "batchId">[], locale: Locale): string {
  const m = kamen[locale].byCode;
  return rows.every((r) => r.id !== r.batchId) ? m.allPatterns(rows.length) : m.allRows(rows.length);
}
