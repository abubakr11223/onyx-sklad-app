// Итог продажи для экрана успеха — «что, сколько» (вынесено из actions.ts,
// чтобы им пользовались и одиночная продажа, и продажа-чек, правка №34).
import { SLAB_NAME_SELECT, stoneSlabName } from "@/lib/slab-name";
import { db } from "@/lib/db";
import type { Locale } from "@/lib/i18n/locale";
import prodazhaDict from "@/i18n/prodazha";
import salesLabels from "@/i18n/sales-labels";
import { formatSaleArea } from "./format-sale-price";

/** Итог продажи для баннера успеха — «что, сколько, кому». */
export async function saleSummary(saleId: string, locale: Locale): Promise<string> {
  const t = prodazhaDict[locale];
  const sl = salesLabels[locale];
  const sale = await db.saleRecord.findUnique({
    where: { id: saleId },
    include: {
      slab: { select: { ...SLAB_NAME_SELECT, stoneType: { select: { name: true } } } },
      piece: { select: { kind: true, stoneType: { select: { name: true } } } },
      batch: { select: { stoneType: { select: { name: true } } } },
      batchPattern: { select: { description: true } },
    },
  });
  if (!sale) return t.okTitle;
  if (sale.slab) return stoneSlabName(sale.slab.stoneType.name, sale.slab, locale);
  if (sale.piece) {
    const kindRu = sl.pieceKind[sale.piece.kind] ?? sale.piece.kind;
    return `${sale.piece.stoneType.name} — ${kindRu}`;
  }
  if (sale.batch) {
    const qty = [
      sale.qtySlabs !== null && sl.slabsShort(sale.qtySlabs),
      sale.qtyAreaM2 !== null && formatSaleArea(Number(sale.qtyAreaM2), locale),
    ]
      .filter(Boolean)
      .join(" / ");
    const what = sale.batchPattern
      ? t.act.summaryPattern(sale.batchPattern.description)
      : t.volumeFromBatch;
    return `${sale.batch.stoneType.name} — ${what}${qty ? ` (${qty})` : ""}`;
  }
  return t.okTitle;
}
