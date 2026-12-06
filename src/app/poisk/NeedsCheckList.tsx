// U1-B (баг 4) — /poisk?check=1: всё, что помечено «требует проверки».
// Тот же набор, что счётчик плитки на главной (src/lib/poisk-check.ts).
// Пометку снимают на карточке камня — каждая строка ведёт туда.
import Link from "next/link";
import { db } from "@/lib/db";
import { loadNeedsCheck } from "@/lib/poisk-check";
import { formatLocation } from "@/lib/locations";
import { formatTashkentDate } from "@/lib/datetime";
import type { Locale } from "@/lib/i18n/locale";
import poisk from "@/i18n/poisk";
import common from "@/i18n/common";
import Badge from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";

const rowClass =
  "flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-[17px] " +
  "transition-colors duration-150 active:bg-ink/[0.06] hover:bg-stone-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold";

export default async function NeedsCheckList({ locale }: { locale: Locale }) {
  const m = poisk[locale];
  const k = m.check;
  const c = common[locale];
  const list = await loadNeedsCheck(db);
  const { counts } = list;

  const block = (title: string, shown: number, total: number, rows: React.ReactNode) =>
    total > 0 ? (
      <section className="mt-6" data-check-block>
        <h2 className="px-4 pb-2 text-[15px] font-semibold text-ink-2">
          {title} <span className="tnum font-normal">{total}</span>
        </h2>
        <ul className="divide-y divide-line overflow-hidden rounded-card bg-marble">{rows}</ul>
        {total > shown && <p className="px-4 pt-2 text-[13px] text-ink-2">{k.firstN(shown, total)}</p>}
      </section>
    ) : null;

  return (
    <section id="check" className="scroll-mt-4">
      <div className="flex flex-wrap items-start justify-between gap-2 rounded-card bg-marble p-4">
        <div className="min-w-0">
          <p className="text-[17px] font-semibold text-ink">
            {k.title} <span className="tnum" data-testid="check-total">{counts.total}</span>
          </p>
          <p className="mt-1 text-[15px] text-ink-2">{k.intro}</p>
        </div>
        <Link href="/poisk" className={buttonClass("ghost", "md")}>
          {k.allSearch}
        </Link>
      </div>

      {counts.total === 0 && <p className="mt-4 px-4 text-[17px] text-ink-2">{k.empty}</p>}

      {block(
        k.batches,
        list.batches.length,
        counts.batches,
        list.batches.map((b) => (
          <li key={b.id}>
            <Link href={`/kamen/${b.stoneType.id}`} className={rowClass}>
              <span className="font-medium text-ink">{b.stoneType.name}</span>
              <span className="text-sm text-ink-2">{k.batchFrom(formatTashkentDate(b.arrivedAt))}</span>
              <span className="tnum font-mono text-xs text-ink-2">{b.code}</span>
              <Badge variant="warning">{m.needsCheck}</Badge>
            </Link>
          </li>
        )),
      )}

      {block(
        k.slabs,
        list.slabs.length,
        counts.slabs,
        list.slabs.map((s) => (
          <li key={s.id}>
            <Link href={`/kamen/${s.stoneType.id}`} className={rowClass}>
              <span className="font-medium text-ink">{s.stoneType.name}</span>
              <Badge variant="neutral">{s.label}</Badge>
              <span className="font-mono text-sm text-ink">{formatLocation(s.block, s.landmark, locale)}</span>
              <span className="tnum font-mono text-xs text-ink-2">{s.code}</span>
            </Link>
          </li>
        )),
      )}

      {block(
        k.pieces,
        list.pieces.length,
        counts.pieces,
        list.pieces.map((p) => (
          <li key={p.id}>
            <Link href={`/kamen/${p.stoneType.id}`} className={rowClass}>
              <span className="font-medium text-ink">{p.stoneType.name}</span>
              <Badge variant="neutral">{m.pieceKind[p.kind] ?? p.kind}</Badge>
              <span className="tnum font-mono text-sm text-ink">
                {p.boundingLengthMm}×{p.boundingWidthMm} {c.cm}
              </span>
              <span className="font-mono text-sm text-ink">{formatLocation(p.block, p.landmark, locale)}</span>
            </Link>
          </li>
        )),
      )}
    </section>
  );
}
