// ТЗ №14 §3 — «Принятые партии» на /priemka?list=1 (server component list).
// Поиск по виду / поставщику / дате; «Редактировать» → /priemka/edit/[id].
// U2 — отдельный вид страницы: заголовок — h1 страницы, здесь только счётчик.

import Link from "next/link";
import { formatTashkentDate } from "@/lib/datetime";
import { formatGabarit, thicknessUnknownLabel } from "@/lib/dimensions";
import { formatPatternGabarit, type SlabSize } from "@/lib/slab-sizes";
import { formatQtyParts, patternSummaryLine } from "@/lib/list-summary";
import type { Locale } from "@/lib/i18n/locale";
import priemka from "@/i18n/priemka";
import common from "@/i18n/common";
import CollapsibleList from "@/components/ui/CollapsibleList";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import Badge from "@/components/ui/Badge";
import Button, { buttonClass } from "@/components/ui/Button";
import Field from "@/components/ui/Field";

export type BatchListItem = {
  id: string;
  stoneName: string;
  arrivedAt: Date;
  slabsTotal: number | null;
  areaTotalM2: number | null;
  lengthMm: number | null;
  widthMm: number | null;
  thicknessMm: number | null;
  supplierNote: string | null;
  /** Узоры партии, как приняты (не остаток). Пусто — однородная партия. */
  patterns: BatchListPattern[];
};

export type BatchListPattern = {
  id: string;
  description: string;
  thicknessMm: number | null;
  lengthMm: number | null;
  widthMm: number | null;
  /** W11-A — размеры плит, если разные (null/нет — один размер). */
  slabSizes?: SlabSize[] | null;
  slabsCount: number;
  areaM2: number;
};

/**
 * «светлый · 280×160×2 см · 10 пл. · 44,8 м²» — одна строка узора.
 * W11-A — плиты разных размеров: «светлый · 280×160, 278×158 см · толщина 2 см · 2 пл. · 8,87 м²».
 */
export function patternLine(p: BatchListPattern, locale: Locale = "ru"): string {
  const gab = formatPatternGabarit(p.lengthMm, p.widthMm, p.thicknessMm, p.slabSizes, locale);
  return [
    p.description,
    gab !== "—" ? gab : null,
    p.thicknessMm === null ? thicknessUnknownLabel(locale) : null,
    formatQtyParts(p.slabsCount, p.areaM2, locale),
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * W1-B — узоры партии в списке приёмки: один узор — его строка; несколько —
 * сводка «5 узоров · толщина 1,8; 2 и 3 см» и полный список по шеврону.
 * Количество партии уже в соседней колонке — в сводке его не повторяем.
 */
function BatchPatterns({
  patterns,
  className,
  locale,
}: {
  patterns: BatchListPattern[];
  className?: string;
  locale: Locale;
}) {
  if (patterns.length === 1) {
    return (
      <p className={`tnum text-sm text-ink ${className ?? ""}`}>{patternLine(patterns[0], locale)}</p>
    );
  }
  return (
    <CollapsibleList
      className={className}
      count={patterns.length}
      summary={patternSummaryLine(
        patterns.map((p) => ({ thicknessCm: p.thicknessMm, slabs: null, areaM2: null })),
        undefined,
        locale,
      )}
    >
      <ul className="space-y-1 text-[13px] leading-[18px] text-ink-2">
        {patterns.map((p) => (
          <li key={p.id} className="tnum">
            {patternLine(p, locale)}
          </li>
        ))}
      </ul>
    </CollapsibleList>
  );
}

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

export default function BatchList({
  batches,
  q,
  locale = "ru",
}: {
  batches: BatchListItem[];
  q: string;
  locale?: Locale;
}) {
  const m = priemka[locale];
  const c = common[locale];
  return (
    <Card>
      <form method="get" action="/priemka" className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end">
        <input type="hidden" name="list" value="1" />
        <div className="min-w-0 flex-1">
          <Field
            id="q"
            name="q"
            label={c.search}
            defaultValue={q}
            placeholder={m.searchPlaceholder}
          />
        </div>
        <div className="flex gap-2">
          <Button type="submit" variant="secondary">
            {m.find}
          </Button>
          {q ? (
            <Link href="/priemka?list=1" className={buttonClass("ghost", "md")}>
              {m.resetShort}
            </Link>
          ) : null}
        </div>
      </form>

      <div className="mb-3">
        <Badge variant="neutral">{m.inList(batches.length)}</Badge>
      </div>
      {batches.length === 0 ? (
        <EmptyState
          bare
          title={q ? m.nothingFound : m.noBatches}
        />
      ) : (
        <>
          {/* ≥768px — плотная таблица (ТЗ №20 §8); телефон — карточки (§9). */}
          <div className="onyx-table-wrap hidden lg:block">
            <table className="onyx-table">
              <thead>
                <tr>
                  <th className="py-2 pl-3 pr-2">{m.colStone}</th>
                  <th className="py-2 pr-2">{m.colDate}</th>
                  <th className="py-2 pr-2 text-right">{m.colQty}</th>
                  <th className="py-2 pr-2">{m.colGabarit}</th>
                  <th className="py-2 pr-2">{m.colPatterns}</th>
                  <th className="py-2 pr-3" />
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => {
                  const qty = [
                    b.slabsTotal !== null && c.slabs(b.slabsTotal),
                    b.areaTotalM2 !== null && `${m2Fmt.format(b.areaTotalM2)} ${c.m2}`,
                  ]
                    .filter(Boolean)
                    .join(" / ");
                  const gab = formatGabarit(b.lengthMm, b.widthMm, b.thicknessMm, locale);
                  return (
                    <tr key={b.id} className="align-top">
                      <td className="py-2 pl-3 pr-2">
                        <p className="font-medium text-ink">{b.stoneName}</p>
                        {b.supplierNote && (
                          <p className="max-w-xs truncate text-xs text-ink-2">{b.supplierNote}</p>
                        )}
                      </td>
                      <td className="py-2 pr-2 text-ink-2">{formatTashkentDate(b.arrivedAt)}</td>
                      <td className="tnum whitespace-nowrap py-2 pr-2 text-right">{qty || "—"}</td>
                      <td className="py-2 pr-2 font-mono">{gab}</td>
                      <td className="py-2 pr-2">
                        {b.patterns.length > 0 ? <BatchPatterns patterns={b.patterns} locale={locale} /> : "—"}
                      </td>
                      <td className="py-2 pr-3 text-right">
                        <Link
                          href={`/priemka/edit/${b.id}`}
                          className="text-sm text-honey-ink hover:underline"
                        >
                          {m.edit}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        <ul className="flex flex-col gap-3 lg:hidden">
          {batches.map((b) => {
            const qty = [
              b.slabsTotal !== null && c.slabs(b.slabsTotal),
              b.areaTotalM2 !== null &&
                `${m2Fmt.format(b.areaTotalM2)} ${c.m2}`,
            ]
              .filter(Boolean)
              .join(" / ");
            const gab = formatGabarit(b.lengthMm, b.widthMm, b.thicknessMm, locale);
            return (
              <li
                key={b.id}
                className="flex flex-col gap-2 rounded-card border border-line bg-marble p-3"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-ink">{b.stoneName}</p>
                  <p className="mt-0.5 text-sm text-ink-2">
                    {formatTashkentDate(b.arrivedAt)}
                    {qty ? ` · ${qty}` : ""}
                    {gab !== "—" ? <span className="font-mono">{` · ${gab}`}</span> : ""}
                  </p>
                  {b.patterns.length > 0 && (
                    <BatchPatterns patterns={b.patterns} className="mt-1" locale={locale} />
                  )}
                  {b.supplierNote && (
                    <p className="mt-0.5 truncate text-xs text-ink-2">
                      {b.supplierNote}
                    </p>
                  )}
                </div>
                <Link
                  href={`/priemka/edit/${b.id}`}
                  className={buttonClass("secondary", "md", "w-full")}
                >
                  {m.edit}
                </Link>
              </li>
            );
          })}
        </ul>
        </>
      )}
    </Card>
  );
}
