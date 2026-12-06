// U1-B — ответ «Поиска по описанию» / «Найти по фото» прямо на /poisk.
//
// Фильтры уже разобраны (ai-search.ts) и пришли в адресе; здесь — тот же
// loadCatalog, что у каталога, но под сотрудником и в виде списка /poisk:
// миниатюра, название, порода · цвет, свободно плит и м², карточка /kamen.
// «Ищем: …» + чипы — что именно ищем; чип убирает свой фильтр.
import Link from "next/link";
import { db } from "@/lib/db";
import { hasSizeFilter, loadCatalog, parseCatalogFilters } from "@/lib/catalog";
import {
  PATTERN_RU,
  PATTERN_UZ,
  TONE_RU,
  TONE_UZ,
  parseWantedTraits,
} from "@/lib/stone-traits";
import { formatThickness } from "@/lib/dimensions";
import { publicDict } from "@/lib/public-i18n";
import { DESCRIBE_RESULTS_LIMIT, describeHrefWithout } from "@/lib/poisk-describe";
import type { Locale } from "@/lib/i18n/locale";
import poisk from "@/i18n/poisk";
import Badge from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import PhotoThumb from "./PhotoThumb";

type SP = Record<string, string | string[] | undefined>;

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

function one(sp: SP, k: string): string {
  const v = sp[k];
  return ((Array.isArray(v) ? v[0] : v) ?? "").trim();
}

export default async function DescribeResults({ sp, locale }: { sp: SP; locale: Locale }) {
  const m = poisk[locale];
  const d = m.describe;
  const chipNames = publicDict(locale);
  const filters = parseCatalogFilters(sp);
  const wanted = parseWantedTraits(sp);
  const aiQuery = one(sp, "ai");
  const aiPhoto = one(sp, "aiPhoto");
  const photoBad = aiPhoto === "bad" || aiPhoto === "big";

  const result = photoBad
    ? { items: [], total: 0, truncated: false }
    : await loadCatalog(db, { viewer: "staff", filters, wanted });
  const items = result.items.slice(0, DESCRIBE_RESULTS_LIMIT);

  const toneName = (x: string) =>
    (locale === "uz" ? TONE_UZ : TONE_RU)[x as keyof typeof TONE_RU] ?? x;
  const patName = (x: string) =>
    (locale === "uz" ? PATTERN_UZ : PATTERN_RU)[x as keyof typeof PATTERN_RU] ?? x;
  const chips: Array<{ keys: string[]; label: string }> = [];
  if (filters.rock) chips.push({ keys: ["rock"], label: `${chipNames.chipRock}: ${filters.rock}` });
  if (filters.color) chips.push({ keys: ["color"], label: `${chipNames.chipColor}: ${filters.color}` });
  if (one(sp, "tcolor")) chips.push({ keys: ["tcolor"], label: `${chipNames.chipColor}: ${one(sp, "tcolor")}` });
  if (wanted.tone) chips.push({ keys: ["tone"], label: `${chipNames.chipTone}: ${toneName(wanted.tone)}` });
  if (wanted.pattern) chips.push({ keys: ["pat"], label: `${chipNames.chipPattern}: ${patName(wanted.pattern)}` });
  if (wanted.veinColor) chips.push({ keys: ["vein"], label: `${chipNames.chipVein}: ${wanted.veinColor}` });
  if (hasSizeFilter(filters)) {
    chips.push({
      keys: ["l", "w"],
      label: `${chipNames.chipSize}: ${filters.lengthCm} × ${filters.widthCm} ${chipNames.cm}`,
    });
  }
  if (filters.thickness !== null) {
    chips.push({
      keys: ["t"],
      label: `${chipNames.chipThickness}: ${formatThickness(filters.thickness)} ${chipNames.cm}`,
    });
  }
  if (filters.q) chips.push({ keys: ["q"], label: `«${filters.q}»` });

  return (
    <section id="results" className="mt-2 scroll-mt-4" aria-live="polite">
      <div className="rounded-card bg-marble p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p className="text-[17px] font-semibold text-ink" data-testid="describe-heading">
            {aiQuery ? d.searching(aiQuery) : d.searchingByPhoto}
          </p>
          <Link href="/poisk" className={buttonClass("ghost", "md")}>
            {d.reset}
          </Link>
        </div>
        {aiPhoto === "0" && <p className="mt-1 text-sm text-ink-2">{d.photoFail}</p>}
        {photoBad && (
          <p role="alert" className="mt-1 text-sm text-carnelian">
            {m.ai.photoBad}
          </p>
        )}
        {chips.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {chips.map((c) => (
              <li key={c.keys.join("+")}>
                <Link
                  href={describeHrefWithout(sp, c.keys)}
                  aria-label={d.removeFilter(c.label)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full bg-stone-100 px-4 text-[15px] text-ink transition-colors duration-150 active:bg-ink/[0.08] hover:bg-ink/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                >
                  {c.label}
                  <svg
                    viewBox="0 0 24 24"
                    width="14"
                    height="14"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    aria-hidden="true"
                    className="text-ink-2"
                  >
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      {!photoBad && result.total > 0 && (
        <p className="mt-5 px-4 text-[15px] font-semibold text-ink-2">
          <span className="tnum">{d.found(result.total)}</span>
        </p>
      )}

      {items.length === 0 ? (
        <p className="mt-3 px-4 text-[17px] text-ink-2" data-testid="describe-empty">
          {m.nothingFound}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-line overflow-hidden rounded-card bg-marble">
          {items.map((item) => {
            const staff = item.viewer === "staff" ? item : null;
            const href = staff ? `/kamen/${staff.stoneTypeId}` : `/k/${item.code}`;
            const inStock = item.availability === "IN_STOCK";
            return (
              <li key={item.code}>
                <Link
                  href={href}
                  className="group flex min-w-0 items-start gap-3.5 px-4 py-3 transition-colors duration-150 active:bg-ink/[0.06] hover:bg-stone-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold sm:gap-4"
                >
                  <PhotoThumb photoId={item.photoId} fallbackText={item.code} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <h3 className="text-[17px] font-semibold text-ink">{item.name}</h3>
                      <span className="text-[15px] text-ink-2">
                        {[item.rockType, item.color].filter(Boolean).join(" · ")}
                      </span>
                      <span className="tnum text-xs font-semibold tracking-wide text-ink-2">
                        {item.code}
                      </span>
                    </div>
                    {staff && inStock && (
                      <p className="tnum mt-1 text-[15px] text-ink-2">
                        {d.free(staff.freeSlabs, m2Fmt.format(staff.freeAreaM2))}
                        {staff.freePieces > 0 && <> · {d.pieces(staff.freePieces)}</>}
                      </p>
                    )}
                    {item.sizes.length > 0 && (
                      <p className="tnum mt-1 text-[15px] text-ink-2">{item.sizes.join(", ")}</p>
                    )}
                  </div>
                  <Badge variant={inStock ? "success" : "neutral"}>
                    {inStock
                      ? m.inStock
                      : item.availability === "IN_SHOWROOM"
                        ? d.inShowroom
                        : m.outOfStock}
                  </Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {result.total > items.length && items.length > 0 && (
        <p className="mt-2 px-4 text-[13px] text-ink-2">
          {d.firstN(items.length, result.total)}
        </p>
      )}
    </section>
  );
}
