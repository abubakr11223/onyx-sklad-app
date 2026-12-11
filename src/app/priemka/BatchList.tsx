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
import slabsDict from "@/i18n/slabs";
import Badge from "@/components/ui/Badge";
import common from "@/i18n/common";
import CollapsibleList from "@/components/ui/CollapsibleList";
import { ListRow, ListSection, sectionTitleClass } from "@/components/ui/List";
import EmptyState from "@/components/ui/EmptyState";
import { SearchInput } from "@/app/_components/ios-form";
import Button, { buttonClass } from "@/components/ui/Button";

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
  /** Тендер ТЗ T-21 — поставщик из справочника (старые партии — только supplierNote). */
  supplierName?: string | null;
  /** T-17 — партия ведётся поштучно. */
  tracked?: boolean;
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

/** Количество партии: «12 плит / 60 м²». */
function qtyText(b: BatchListItem, locale: Locale): string {
  const c = common[locale];
  return [
    b.slabsTotal !== null && c.slabs(b.slabsTotal),
    b.areaTotalM2 !== null && `${m2Fmt.format(b.areaTotalM2)} ${c.m2}`,
  ]
    .filter(Boolean)
    .join(" / ");
}

export default function BatchList({
  batches,
  q,
  locale = "ru",
  moreHref = null,
}: {
  batches: BatchListItem[];
  q: string;
  locale?: Locale;
  /** Есть ещё партии — ссылка «Показать ещё» (тот же поиск, больше строк). */
  moreHref?: string | null;
}) {
  const m = priemka[locale];
  const trackedBadge = <Badge variant="info">{slabsDict[locale].trackedBadge}</Badge>;
  const c = common[locale];
  return (
    <>
      {/* F2-C — поиск iOS: поле с лупой, «Найти» и «Сброс» рядом. */}
      <form method="get" action="/priemka" role="search" className="mb-6 flex items-center gap-1">
        <input type="hidden" name="list" value="1" />
        <SearchInput id="q" name="q" label={c.search} defaultValue={q} placeholder={m.searchPlaceholder} />
        <Button type="submit" variant="ghost" className="px-3">
          {m.find}
        </Button>
        {q ? (
          <Link href="/priemka?list=1" className={buttonClass("ghost", "md", "px-3")}>
            {m.resetShort}
          </Link>
        ) : null}
      </form>

      {batches.length === 0 ? (
        <EmptyState title={q ? m.nothingFound : m.noBatches} />
      ) : (
        <>
          {/* ≥1280px — плотная таблица (ТЗ №20 §8); уже — список iOS. */}
          <section aria-label={m.inList(batches.length)} className="hidden xl:block">
            <p className={sectionTitleClass}>{m.inList(batches.length)}</p>
            <div className="onyx-table-wrap">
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
                    const qty = qtyText(b, locale);
                    const gab = formatGabarit(b.lengthMm, b.widthMm, b.thicknessMm, locale);
                    return (
                      <tr key={b.id} className="align-top">
                        <td className="py-2 pl-3 pr-2">
                          <p className="font-medium text-ink">
                            {b.stoneName}
                            {b.tracked && <span className="ml-2 align-middle">{trackedBadge}</span>}
                          </p>
                          {b.supplierName && (
                            <p className="max-w-xs truncate text-xs text-ink">{b.supplierName}</p>
                          )}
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
                            className={buttonClass("ghost", "sm", "px-2")}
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
          </section>

          {/* Телефон и планшет — строки списка: вся строка открывает правку. */}
          <ListSection title={m.inList(batches.length)} className="xl:hidden">
            {batches.map((b) => {
              const qty = qtyText(b, locale);
              const gab = formatGabarit(b.lengthMm, b.widthMm, b.thicknessMm, locale);
              return (
                <ListRow
                  key={b.id}
                  href={`/priemka/edit/${b.id}`}
                  title={<span className="font-semibold">{b.stoneName}</span>}
                  after={<span className="text-[15px] text-ink-2">{formatTashkentDate(b.arrivedAt)}</span>}
                  subtitle={
                    <span className="flex flex-col gap-0.5">
                      <span className="tnum">
                        {qty}
                        {gab !== "—" ? <span className="font-mono">{`${qty ? " · " : ""}${gab}`}</span> : null}
                      </span>
                      {b.patterns.map((p) => (
                        <span key={p.id} className="tnum text-[13px]">
                          {patternLine(p, locale)}
                        </span>
                      ))}
                      {b.tracked && <span>{trackedBadge}</span>}
                      {b.supplierName && <span className="truncate text-[13px] text-ink">{b.supplierName}</span>}
                      {b.supplierNote && <span className="truncate text-[13px]">{b.supplierNote}</span>}
                      <span className="sr-only">{m.edit}</span>
                    </span>
                  }
                />
              );
            })}
          </ListSection>
          {moreHref && (
            <div className="mt-4 flex justify-center">
              <Link href={moreHref} scroll={false} className={buttonClass("secondary", "md")}>
                {m.showMore}
              </Link>
            </div>
          )}
        </>
      )}
    </>
  );
}
