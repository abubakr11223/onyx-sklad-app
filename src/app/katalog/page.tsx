// ТЗ №20 I (§10.1) — онлайн-каталог /katalog.
//
// Публичная витрина видов камня (вне login-gate: gated-request /katalog).
// Кто смотрит — решает сессия (как /k): без входа — клиент, PARTNER —
// партнёр, остальные — сотрудник. Что показать — loadCatalog/buildCatalogItem
// (src/lib/catalog.ts): клиенту без цифр, партнёру со свободным остатком,
// сотруднику всё + виды без фото / скрытые флагом (с пометкой).
//
// Фильтры (GET, в адресной строке — ссылкой можно поделиться): название или
// код ONX-… (тот же поиск, что «Поиск»), порода, цвет, толщина, нужный размер
// L×W — та же логика, что «Поиск» (poisk-size-fit.ts: запас 2 см, поворот).
// Сортировка: в наличии → по названию. noindex — metadata + X-Robots-Tag.
//
// F2-A (iOS): поиск — одна белая строка; чипы «Фильтры» (лист с породой,
// цветом, толщиной и размером — та же GET-форма), «В наличии», породы; фото
// сеткой 2 / 3 / 4 колонки (PhotoGrid). Параметры адреса прежние (+ stock=1).
import AiSearchBox from "@/components/public/AiSearchBox";
import { PATTERN_RU, PATTERN_UZ, TONE_RU, TONE_UZ, parseWantedTraits } from "@/lib/stone-traits";
import type { Metadata } from "next";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { DENY_ALL, capabilitiesFor } from "@/lib/permissions";
import { viewerForRole } from "@/lib/public-card";
import {
  catalogQueryString,
  hasSizeFilter,
  loadCatalog,
  parseCatalogFilters,
} from "@/lib/catalog";
import {
  PUBLIC_LOCALE_COOKIE,
  htmlLangOf,
  publicDict,
  resolvePublicLocale,
  type PublicLocale,
} from "@/lib/public-i18n";
import { CUTTING_MARGIN_CM, formatThickness } from "@/lib/dimensions";
import { getLocale } from "@/lib/i18n/server";
import poisk from "@/i18n/poisk";
import LocaleSwitch from "@/components/public/LocaleSwitch";
import StoneTile from "@/components/public/StoneTile";
import Alert from "@/components/ui/Alert";
import { buttonClass } from "@/components/ui/Button";
import { chipClass } from "@/components/ui/Badge";
import EmptyState from "@/components/ui/EmptyState";
import PageHeader from "@/components/ui/PageHeader";
import PhotoGrid from "@/components/ui/PhotoGrid";
import { DisclosureChevron, summaryClass } from "@/components/ui/Icons";
import {
  CHIP_SCROLLER,
  SEARCH_INPUT,
  SearchGlyph,
  Section,
} from "@/app/kamen/_ui/ios-blocks";
import CatalogFilterSheet from "./_ui/CatalogFilterSheet";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const [cookieStore, h] = await Promise.all([cookies(), headers()]);
  const locale = resolvePublicLocale({
    cookie: cookieStore.get(PUBLIC_LOCALE_COOKIE)?.value,
    acceptLanguage: h.get("accept-language"),
  });
  return {
    title: `${publicDict(locale).catalogTitle} — Onyx`,
    // §9.3 — публичные страницы закрыты от поисковиков.
    robots: { index: false, follow: false },
  };
}

export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [sp, user, cookieStore, h] = await Promise.all([
    searchParams,
    getCurrentUser().catch(() => null),
    cookies(),
    headers(),
  ]);
  const viewer = viewerForRole(user?.role);
  const caps = user
    ? capabilitiesFor(user.role, { canSeePurchasePrice: user.canSeePurchasePrice })
    : DENY_ALL;
  // Сотрудник — язык интерфейса (cookie → User.locale), как на /poisk.
  const locale: PublicLocale =
    viewer === "staff"
      ? await getLocale()
      : resolvePublicLocale({
          cookie: cookieStore.get(PUBLIC_LOCALE_COOKIE)?.value,
          acceptLanguage: h.get("accept-language"),
        });
  const t = publicDict(locale);
  const ps = poisk[locale];
  const filters = parseCatalogFilters(sp);
  // ТЗ №20 K — тон/рисунок/прожилки/цвет по признакам (ИИ-поиск) ранжируют.
  const wanted = parseWantedTraits(sp);
  const result = await loadCatalog(db, { viewer, filters, wanted });
  const one = (k: string) => {
    const v = sp[k];
    return ((Array.isArray(v) ? v[0] : v) ?? "").trim();
  };
  const aiQuery = one("ai");
  const aiPhoto = one("aiPhoto");
  const aiMode = aiQuery !== "" || aiPhoto !== "";
  const toneName = (x: string) => (locale === "uz" ? TONE_UZ : TONE_RU)[x as keyof typeof TONE_RU] ?? x;
  const patName = (x: string) => (locale === "uz" ? PATTERN_UZ : PATTERN_RU)[x as keyof typeof PATTERN_RU] ?? x;
  // Чипы: каждый — ссылка на тот же каталог без этого фильтра.
  const chipDefs: Array<{ keys: string[]; label: string }> = [];
  if (filters.rock) chipDefs.push({ keys: ["rock"], label: `${t.chipRock}: ${filters.rock}` });
  if (filters.color) chipDefs.push({ keys: ["color"], label: `${t.chipColor}: ${filters.color}` });
  if (one("tcolor")) chipDefs.push({ keys: ["tcolor"], label: `${t.chipColor}: ${one("tcolor")}` });
  if (wanted.tone) chipDefs.push({ keys: ["tone"], label: `${t.chipTone}: ${toneName(wanted.tone)}` });
  if (wanted.pattern) chipDefs.push({ keys: ["pat"], label: `${t.chipPattern}: ${patName(wanted.pattern)}` });
  if (wanted.veinColor) chipDefs.push({ keys: ["vein"], label: `${t.chipVein}: ${wanted.veinColor}` });
  if (hasSizeFilter(filters)) {
    chipDefs.push({ keys: ["l", "w"], label: `${t.chipSize}: ${filters.lengthCm} × ${filters.widthCm} ${t.cm}` });
  }
  if (filters.thickness !== null) {
    chipDefs.push({ keys: ["t"], label: `${t.chipThickness}: ${formatThickness(filters.thickness)} ${t.cm}` });
  }
  if (filters.q && aiMode) chipDefs.push({ keys: ["q"], label: `«${filters.q}»` });
  const chipHref = (drop: string[]) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) {
      const val = Array.isArray(v) ? v[0] : v;
      if (val && !drop.includes(k)) p.set(k, val);
    }
    const q = p.toString();
    return `/katalog${q ? `?${q}` : ""}#results`;
  };
  const back = `/katalog${catalogQueryString(filters)}`;
  const anyFilter =
    !!filters.q || !!filters.rock || !!filters.color || filters.thickness !== null ||
    filters.lengthCm !== null || filters.widthCm !== null;
  const halfSize = (filters.lengthCm === null) !== (filters.widthCm === null);
  // F2-A — «В наличии» (чип): фильтр по наличию словом той же функцией, что у
  // плиток (catalogAvailability) — без новых формул; итоги — по отобранному.
  const stockOnly = one("stock") === "1";
  const items = stockOnly ? result.items.filter((i) => i.availability !== "OUT_OF_STOCK") : result.items;
  const inStockCount = result.items.filter((i) => i.availability !== "OUT_OF_STOCK").length;
  // Ссылка каталога с заменой/удалением параметров (чипы породы и наличия).
  const withParams = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) {
      const val = Array.isArray(v) ? v[0] : v;
      if (val && !(k in patch)) p.set(k, val);
    }
    for (const [k, v] of Object.entries(patch)) if (v) p.set(k, v);
    const q = p.toString();
    return `/katalog${q ? `?${q}` : ""}`;
  };
  // Скрытые поля форм: всё, кроме того, что форма задаёт сама.
  const hiddenExcept = (own: string[]) => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(sp)) {
      const val = (Array.isArray(v) ? v[0] : v)?.trim();
      if (val && !own.includes(k)) out[k] = val;
    }
    return out;
  };
  const sheetCount =
    (filters.color ? 1 : 0) +
    (filters.thickness !== null ? 1 : 0) +
    (filters.lengthCm !== null || filters.widthCm !== null ? 1 : 0);
  const chip = (active: boolean) => chipClass(active, "min-h-11 shrink-0 px-4 desk:min-h-9");
  const aiPhotoFailed = aiPhoto === "0" || aiPhoto === "bad" || aiPhoto === "big";
  const aiTextFailed = aiQuery !== "" && one("aiFail") === "1";

  return (
    <main lang={htmlLangOf(locale)} className="mx-auto w-full max-w-[1200px] px-4 pb-12 pt-4 md:p-6 xl:p-8">
      {viewer !== "staff" && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[15px] font-medium text-ink-2">{t.brand}</p>
          <LocaleSwitch locale={locale} back={back} t={t} />
        </div>
      )}
      <PageHeader
        title={t.catalogTitle}
        subtitle={viewer === "staff" ? ps.staffCatalogSubtitle : t.catalogSubtitle}
        actions={
          viewer === "staff" && caps.canManageCollections ? (
            <Link href="/podborki" className={buttonClass("ghost", "md", "-ms-3 md:ms-0")}>
              {ps.myCollections}
            </Link>
          ) : undefined
        }
      />

      {/* Поиск по названию / коду — белая «пилюля» iOS. GET: остальные фильтры
          едут скрытыми полями, ссылкой можно поделиться. */}
      <form method="get" action="/katalog" role="search" className="relative mb-3">
        {Object.entries(hiddenExcept(["q"])).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <SearchGlyph />
        <input
          type="search"
          name="q"
          defaultValue={filters.q}
          placeholder={t.searchShort}
          aria-label={t.searchLabel}
          autoComplete="off"
          enterKeyHint="search"
          className={SEARCH_INPUT}
        />
      </form>

      {/* Чипы: «Фильтры» (лист) · «В наличии» · «Все» · породы. */}
      <div className={CHIP_SCROLLER + " mb-4"}>
        <CatalogFilterSheet
          labels={{
            filters: t.filters,
            rockType: t.rockType,
            color: t.color,
            thicknesses: t.thicknesses,
            filterAny: t.filterAny,
            filterSize: t.filterSize,
            lengthPlaceholder: t.lengthPlaceholder,
            widthPlaceholder: t.widthPlaceholder,
            sizeHint: viewer === "staff" ? ps.marginHint(CUTTING_MARGIN_CM) : t.sizeHint,
            applyFilters: t.applyFilters,
            resetFilters: t.resetFilters,
            cm: t.cm,
          }}
          rocks={result.options.rocks}
          colors={result.options.colors}
          thicknesses={result.options.thicknesses.map((x) => [String(x), `${formatThickness(x)} ${t.cm}`])}
          values={{
            rock: filters.rock,
            color: filters.color,
            t: filters.thickness !== null ? String(filters.thickness) : "",
            l: filters.lengthCm !== null ? String(filters.lengthCm) : "",
            w: filters.widthCm !== null ? String(filters.widthCm) : "",
          }}
          hidden={hiddenExcept(["rock", "color", "t", "l", "w"])}
          activeCount={sheetCount}
          resetHref="/katalog"
          defaultOpen={halfSize}
        />
        <Link
          href={withParams({ stock: stockOnly ? null : "1" })}
          aria-pressed={stockOnly}
          className={chip(stockOnly)}
        >
          {t.inStock}
        </Link>
        <Link
          href={withParams({ rock: null })}
          aria-current={!filters.rock ? "true" : undefined}
          className={chip(!filters.rock)}
        >
          {t.filterAny}
        </Link>
        {result.options.rocks.map((r) => (
          <Link
            key={r}
            href={withParams({ rock: filters.rock === r ? null : r })}
            aria-current={filters.rock === r ? "true" : undefined}
            className={chip(filters.rock === r)}
          >
            {r.charAt(0).toUpperCase() + r.slice(1)}
          </Link>
        ))}
      </div>

      {/* ТЗ №20 K — «Поиск по описанию» / «Найти по фото» → те же фильтры. */}
      <details open={aiMode} className="mb-6 rounded-card bg-marble">
        <summary className={`${summaryClass} min-h-11 justify-between px-4 py-3 text-[17px] text-ink`}>
          {t.aiOpen}
          <DisclosureChevron />
        </summary>
        <AiSearchBox
          defaultQuery={aiQuery}
          labels={{
            title: t.aiTitle,
            placeholder: t.aiPlaceholder,
            submit: t.aiSubmit,
            thinking: t.aiThinking,
            photo: t.aiPhoto,
            photoHint: t.aiPhotoHint,
            photoBad: t.aiPhotoBad,
          }}
        />
      </details>

      {halfSize && (
        <Alert variant="info" className="mb-4">
          {t.sizeNeedBoth}
        </Alert>
      )}

      {aiMode && (
        <Section
          id="results"
          title={aiPhoto || !aiQuery ? t.aiByPhoto : `${t.aiSearching}: «${aiQuery}»`}
          footer={chipDefs.length > 0 ? t.aiChipHint : undefined}
        >
          {aiPhotoFailed && (
            <p className="mb-2 text-[15px] text-ink-2">{aiPhoto === "0" ? t.aiPhotoFail : t.aiPhotoBad}</p>
          )}
          {aiTextFailed && <p className="mb-2 text-[15px] text-ink-2">{t.aiFallback}</p>}
          {chipDefs.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {chipDefs.map((c) => (
                <Link key={c.keys.join("+")} href={chipHref(c.keys)} className={chip(true) + " gap-1.5"}>
                  {c.label}
                  <span aria-hidden>✕</span>
                </Link>
              ))}
            </div>
          ) : (
            !aiPhotoFailed &&
            !aiTextFailed && (
              <p className="tnum text-[15px] text-ink-2">
                {t.catalogFound}: {result.total}
              </p>
            )
          )}
        </Section>
      )}

      <h2 className="mb-3 px-1 text-[17px] font-semibold text-ink-2">
        <span className="tnum">
          {t.stonesCount}: {stockOnly ? items.length : result.total}
        </span>
        {!stockOnly && inStockCount > 0 && inStockCount < result.items.length && (
          <span className="tnum">
            {" "}
            · {t.inStock.toLowerCase()}: {inStockCount}
          </span>
        )}
        {hasSizeFilter(filters) && (
          <span className="tnum font-normal">
            {" "}
            · {filters.lengthCm} × {filters.widthCm} {t.cm}
          </span>
        )}
      </h2>
      {result.truncated && (
        <Alert variant="info" className="mb-3">
          {t.catalogTruncated}
        </Alert>
      )}

      {items.length === 0 ? (
        <EmptyState
          title={viewer === "staff" ? t.catalogEmptyStaff : t.catalogEmpty}
          action={
            anyFilter || stockOnly ? (
              <Link href="/katalog" className={buttonClass("secondary", "md")}>
                {t.resetFilters}
              </Link>
            ) : undefined
          }
        />
      ) : (
        <PhotoGrid label={t.catalogTitle} className="gap-x-4 gap-y-6">
          {items.map((item) => (
            <li key={item.code} className="min-w-0">
              <StoneTile item={item} t={t}>
                {item.traitMatch !== undefined && item.traitMatch >= 2 && (
                  <p className="text-[13px] font-semibold text-honey-ink">{t.aiMatch}</p>
                )}
                {/* Нет в наличии → «Оставить заявку» (форма H на карточке). */}
                {viewer !== "staff" && item.availability === "OUT_OF_STOCK" && (
                  <Link href={`/k/${item.code}#zayavka`} className={buttonClass("secondary", "md", "w-full")}>
                    {viewer === "partner" ? t.volumeRequest : t.leaveRequest}
                  </Link>
                )}
                {viewer === "staff" && caps.canManageCollections && (
                  <Link
                    href={`/podborki/dobavit?code=${encodeURIComponent(item.code)}`}
                    className={buttonClass("secondary", "md", "w-full")}
                  >
                    {ps.addToCollection}
                  </Link>
                )}
              </StoneTile>
            </li>
          ))}
        </PhotoGrid>
      )}
    </main>
  );
}
