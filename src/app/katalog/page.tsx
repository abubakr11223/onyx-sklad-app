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
import { parseWantedTraits } from "@/lib/stone-traits";
import type { Metadata } from "next";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { DENY_ALL, capabilitiesForUser } from "@/lib/permissions";
import { viewerForRole } from "@/lib/public-card";
import {
  catalogQueryString,
  hasSizeFilter,
  loadCatalog,
  parseCatalogFilters,
} from "@/lib/catalog";
import {
  aiFilterChips,
  hrefWithParams,
  isStockOnly,
  rockChipLabel,
  sameRock,
  stockChips,
} from "@/lib/catalog-chips";
import {
  PUBLIC_LOCALE_COOKIE,
  htmlLangOf,
  publicDict,
  resolvePublicLocale,
  type PublicLocale,
} from "@/lib/public-i18n";
import { formatThickness } from "@/lib/dimensions";
import { getLocale } from "@/lib/i18n/server";
import poisk from "@/i18n/poisk";
import LocaleSwitch from "@/components/public/LocaleSwitch";
import StoneTile from "@/components/public/StoneTile";
import PublicShell from "@/components/public/PublicShell";
import Alert from "@/components/ui/Alert";
import { buttonClass } from "@/components/ui/Button";
import { chipClass } from "@/components/ui/Badge";
import EmptyState from "@/components/ui/EmptyState";
import PageHeader from "@/components/ui/PageHeader";
import PhotoGrid from "@/components/ui/PhotoGrid";
import { parseListLimit } from "@/lib/list-paging";
import { DisclosureChevron, summaryClass } from "@/components/ui/Icons";
import {
  SEARCH_INPUT,
  SearchGlyph,
  Section,
} from "@/app/kamen/_ui/ios-blocks";
import CatalogFilterSheet from "./_ui/CatalogFilterSheet";
import specsDict from "@/i18n/specs";
import { STONE_APPLICATIONS, isStoneApplication, sameTagName } from "@/lib/stone-specs";

export const dynamic = "force-dynamic";

/**
 * Ряд чипов каталога — ОДНА строка с горизонтальной прокруткой на любой
 * ширине (общий CHIP_SCROLLER с 768px переносит чипы в несколько рядов).
 */
const CATALOG_CHIP_ROW =
  "-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:px-0 desk:[scrollbar-width:thin] [&::-webkit-scrollbar]:hidden desk:[&::-webkit-scrollbar]:block desk:[&::-webkit-scrollbar]:h-1.5";

/** Плиток на «страницу» каталога (кратно 2, 3 и 4 колонкам сетки). */
const CATALOG_PAGE = 24;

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
    ? capabilitiesForUser(user)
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
  // Чипы: каждый — ссылка на тот же каталог без этого фильтра. Подписи —
  // на языке интерфейса (тон, рисунок, цвета палитры), значения в адресе прежние.
  const chipDefs = aiFilterChips({ sp, filters, wanted, locale, names: t, withQuery: aiMode });
  const chipHref = (drop: string[]) =>
    hrefWithParams("/katalog", sp, Object.fromEntries(drop.map((k) => [k, null])), "#results");
  const back = `/katalog${catalogQueryString(filters)}`;
  const anyFilter =
    !!filters.q || !!filters.rock || !!filters.color || filters.thickness !== null || !!filters.tag || !!filters.app ||
    filters.lengthCm !== null || filters.widthCm !== null;
  const halfSize = (filters.lengthCm === null) !== (filters.widthCm === null);
  // F2-A — «В наличии» (чип): фильтр по наличию словом той же функцией, что у
  // плиток (catalogAvailability) — без новых формул; итоги — по отобранному.
  // Дизайнеру/партнёру наличие не показываем (правка 48) — и фильтра «В наличии» нет.
  // Клиенту тоже: камня может не быть у нас, но его можно взять у партнёров.
  const stockOnly = viewer === "staff" && isStockOnly(sp);
  const stock = stockChips(sp);
  const items = stockOnly ? result.items.filter((i) => i.availability !== "OUT_OF_STOCK") : result.items;
  // Сотни видов не рисуем одной простынёй: «Показать ещё» = тот же адрес с
  // большим limit (фильтры и итоги — по всему отобранному, не по странице).
  const limit = parseListLimit(sp.limit, CATALOG_PAGE);
  const shown = items.slice(0, limit);
  const inStockCount = result.items.filter((i) => i.availability !== "OUT_OF_STOCK").length;
  // Порода из адреса может отличаться регистром («оникс») от подписи в
  // списке («Оникс») — активный чип и пункт листа ищем без регистра.
  const activeRock = result.options.rocks.find((r) => sameRock(r, filters.rock)) ?? filters.rock;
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
    (filters.lengthCm !== null || filters.widthCm !== null ? 1 : 0) +
    (filters.app ? 1 : 0) +
    (filters.tag ? 1 : 0);
  // Тендер T-03 — применение и тег живут в листе «Фильтры» (раньше — ещё два
  // ряда чипов под породами); активные видны снимаемыми чипами.
  const specT = specsDict[locale] ?? specsDict.ru;
  const sheetTags =
    filters.tag && !result.options.tags.some((x) => sameTagName(x, filters.tag))
      ? [filters.tag, ...result.options.tags]
      : result.options.tags;
  const specChips = [
    ...(filters.app && isStoneApplication(filters.app)
      ? [{ keys: ["app"], label: specT.app[filters.app] }]
      : []),
    ...(filters.tag ? [{ keys: ["tag"], label: filters.tag }] : []),
  ];
  // Порода снимается своим чипом в ряду — в снимаемых не дублируем.
  const activeChips = [...chipDefs.filter((c) => !c.keys.includes("rock")), ...specChips];
  // Активная порода — первой в ряду: не прячется за прокруткой.
  const rocksRow = [...result.options.rocks].sort(
    (a, b) => Number(sameRock(b, filters.rock)) - Number(sameRock(a, filters.rock)),
  );
  const chip = (active: boolean) => chipClass(active, "min-h-11 shrink-0 px-4 desk:min-h-9");
  const aiPhotoFailed = aiPhoto === "0" || aiPhoto === "bad" || aiPhoto === "big";
  const aiTextFailed = aiQuery !== "" && one("aiFail") === "1";
  // Гость (не вошёл) — премиальная витрина: шапка/подвал PublicShell, на
  // «чистом» каталоге — герой с фото камня. Вошедшие видят прежний экран.
  const guest = !user;
  const landing = guest && !anyFilter && !aiMode && !stockOnly && !sp.limit;
  const featured = landing ? (result.items.find((i) => i.photoId) ?? null) : null;

  const page = (
    <main
      lang={htmlLangOf(locale)}
      className={
        guest
          ? "mx-auto w-full max-w-[1360px] px-5 pb-8 pt-10 md:px-10 md:pt-16"
          : "mx-auto w-full max-w-[1200px] px-4 pb-12 pt-4 md:p-6 xl:p-8"
      }
    >
      {guest ? (
        <div id="collection" className="mb-8 scroll-mt-28 md:mb-10">
          <p className="pub-eyebrow">{t.collectionTitle}</p>
          {landing ? (
            <h2 className="mt-3 font-display text-[40px] font-medium leading-[1.05] text-ink md:text-[60px]">
              {t.catalogTitle}
            </h2>
          ) : (
            <h1 className="mt-3 font-display text-[40px] font-medium leading-[1.05] text-ink md:text-[60px]">
              {t.catalogTitle}
            </h1>
          )}
        </div>
      ) : viewer !== "staff" && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[15px] font-medium text-ink-2">{t.brand}</p>
          <LocaleSwitch locale={locale} back={back} t={t} />
        </div>
      )}
      {!guest && (
      <PageHeader
        title={t.catalogTitle}
        subtitle={viewer === "staff" ? undefined : t.catalogSubtitle}
        actions={
          viewer === "staff" && caps.canManageCollections ? (
            <Link href="/podborki" className={buttonClass("ghost", "md", "-ms-3 md:ms-0")}>
              {ps.myCollections}
            </Link>
          ) : undefined
        }
      />
      )}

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

      {/* Чипы: «Фильтры» (лист) · «В наличии» | «Все» (наличие: активен ровно
          один) · породы (повторное нажатие снимает породу). */}
      <div className={CATALOG_CHIP_ROW + " mb-4"}>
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
            applyFilters: t.applyFilters,
            resetFilters: t.resetFilters,
            cm: t.cm,
            application: specT.filter.application,
            tag: specT.filter.tag,
          }}
          apps={STONE_APPLICATIONS.map((a) => [a, specT.app[a]])}
          tags={sheetTags}
          rocks={result.options.rocks}
          colors={result.options.colors}
          thicknesses={result.options.thicknesses.map((x) => [String(x), `${formatThickness(x)} ${t.cm}`])}
          values={{
            rock: activeRock,
            color: filters.color,
            t: filters.thickness !== null ? String(filters.thickness) : "",
            l: filters.lengthCm !== null ? String(filters.lengthCm) : "",
            w: filters.widthCm !== null ? String(filters.widthCm) : "",
            app: filters.app,
            tag: filters.tag,
          }}
          hidden={hiddenExcept(["rock", "color", "t", "l", "w", "app", "tag", "limit"])}
          activeCount={sheetCount}
          resetHref="/katalog"
          defaultOpen={halfSize}
        />
        {viewer === "staff" && (
          <>
            <Link
              href={stock.inStock.href}
              aria-current={stock.inStock.active ? "true" : undefined}
              className={chip(stock.inStock.active)}
            >
              {t.inStock}
            </Link>
            <Link
              href={stock.all.href}
              aria-current={stock.all.active ? "true" : undefined}
              className={chip(stock.all.active)}
            >
              {t.filterAny}
            </Link>
          </>
        )}
        {rocksRow.map((r) => {
          const on = sameRock(r, filters.rock);
          return (
            <Link
              key={r}
              href={hrefWithParams("/katalog", sp, { rock: on ? null : r })}
              aria-current={on ? "true" : undefined}
              className={chip(on)}
            >
              {rockChipLabel(r)}
            </Link>
          );
        })}
      </div>

      {/* Активные фильтры листа — снимаемые чипы (в режиме ИИ они в блоке
          «Что ищем» ниже). */}
      {!aiMode && activeChips.length > 0 && (
        <div className="-mt-2 mb-4 flex flex-wrap gap-2" role="group" aria-label={t.filters}>
          {activeChips.map((c) => (
            <Link key={c.keys.join("+")} href={chipHref(c.keys)} className={chip(true) + " gap-1.5"}>
              {c.label}
              <span aria-hidden>✕</span>
            </Link>
          ))}
        </div>
      )}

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
        >
          {aiPhotoFailed && (
            <p className="mb-2 text-[15px] text-ink-2">{aiPhoto === "0" ? t.aiPhotoFail : t.aiPhotoBad}</p>
          )}
          {aiTextFailed && <p className="mb-2 text-[15px] text-ink-2">{t.aiFallback}</p>}
          {chipDefs.length + specChips.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {[...chipDefs, ...specChips].map((c) => (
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

      <h2
        className={
          guest
            ? "mb-6 border-b border-line pb-4 text-[12px] font-medium uppercase tracking-[0.22em] text-ink-3"
            : "mb-3 px-1 text-[17px] font-semibold text-ink-2"
        }
      >
        <span className="tnum">
          {t.stonesCount}: {stockOnly ? items.length : result.total}
        </span>
        {viewer === "staff" && !stockOnly && inStockCount > 0 && inStockCount < result.items.length && (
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
        <PhotoGrid
          label={t.catalogTitle}
          className={guest ? "gap-x-4 gap-y-12 md:gap-x-8 md:gap-y-16" : "gap-x-4 gap-y-6"}
        >
          {shown.map((item) => (
            <li key={item.code} className="min-w-0">
              <StoneTile item={item} t={t} locale={locale}>
                {item.traitMatch !== undefined && item.traitMatch >= 2 && (
                  <p className="text-[13px] font-semibold text-honey-ink">{t.aiMatch}</p>
                )}
                {/* Клиенту и партнёру — всегда заявка (о наличии ни слова). */}
                {viewer === "partner" && (
                  <Link href={`/k/${item.code}#zayavka`} className={buttonClass("secondary", "md", "w-full")}>
                    {t.volumeRequest}
                  </Link>
                )}
                {viewer === "client" && (
                  <Link
                    href={`/k/${item.code}#zayavka`}
                    className="group/req inline-flex min-h-11 items-center gap-2 self-start whitespace-nowrap text-[11px] font-medium uppercase tracking-[0.12em] text-honey-ink transition-colors hover:text-ink sm:text-[12px] sm:tracking-[0.22em]"
                  >
                    {t.leaveRequest}
                    <span aria-hidden className="transition-transform duration-300 group-hover/req:translate-x-1">
                      →
                    </span>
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
      {items.length > shown.length && (
        <Link
          href={hrefWithParams("/katalog", sp, { limit: String(limit + CATALOG_PAGE) })}
          scroll={false}
          className={buttonClass("secondary", "lg", (guest ? "mt-14" : "mt-6") + " w-full md:mx-auto md:flex md:w-auto md:px-10")}
        >
          {t.showMore}
        </Link>
      )}
    </main>
  );

  if (!guest) return page;
  return (
    <PublicShell locale={locale} back={back} t={t} current="collection">
      {landing && (
        <section className="relative isolate flex min-h-[calc(100svh-4rem)] items-end overflow-hidden md:min-h-[min(calc(100svh-5rem),900px)]">
          {featured?.photoId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/api/photo/${featured.photoId}`}
              alt=""
              aria-hidden="true"
              fetchPriority="high"
              className="absolute inset-0 -z-20 size-full object-cover"
            />
          ) : null}
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-[radial-gradient(120%_80%_at_80%_10%,rgba(212,162,76,0.16),transparent_60%),linear-gradient(90deg,rgba(14,12,9,0.7)_0%,rgba(14,12,9,0.15)_65%),linear-gradient(180deg,rgba(14,12,9,0.25)_0%,rgba(14,12,9,0.55)_45%,#0e0c09_100%)]"
          />
          <div className="mx-auto w-full max-w-[1360px] px-5 pb-14 md:px-10 md:pb-20">
            <p className="pub-eyebrow">{t.heroEyebrow}</p>
            <h1 className="mt-5 max-w-[15ch] font-display text-[48px] font-medium leading-[0.98] tracking-[-0.01em] text-ink sm:text-[64px] md:text-[92px]">
              {t.heroTitle}
            </h1>
            <p className="mt-6 max-w-[46ch] text-[16px] leading-relaxed text-ink-2 md:text-[18px]">{t.heroLead}</p>
            <div className="mt-10 flex flex-wrap items-center justify-between gap-6">
              <a
                href="#collection"
                className="inline-flex min-h-13 items-center gap-3 rounded-full bg-honey px-8 text-[13px] font-semibold uppercase tracking-[0.2em] text-on-gold transition-colors duration-200 hover:bg-honey-press focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40"
              >
                {t.heroCta}
                <span aria-hidden>↓</span>
              </a>
              {featured && (
                <Link
                  href={`/k/${featured.code}`}
                  className="group/f inline-flex min-h-11 items-center gap-3 text-[12px] uppercase tracking-[0.22em] text-ink-2 transition-colors hover:text-ink"
                >
                  <span className="h-px w-10 bg-honey/60 transition-all duration-300 group-hover/f:w-14" aria-hidden />
                  <span className="font-medium">{featured.name}</span>
                </Link>
              )}
            </div>
          </div>
        </section>
      )}
      {page}
    </PublicShell>
  );
}
