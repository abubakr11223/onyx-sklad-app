// TZ №10+11 §9 — сводка владельца: топ клиентов/объектов, B2B vs B2C, период.
// ТЗ №20 E — рейтинг клиентов (владелец — все, менеджер — свои) и «Продажи по
// менеджерам» (только владелец). UZS/USD никогда не смешиваются.

import { loadTopAiQueries, type TopAiQueryRow } from "@/lib/ai-search";
import { loadPartnerSummary, type PartnerSummaryRow } from "@/lib/partners";
import { partnerTypeLabel } from "@/lib/partner-labels";
import type { Metadata } from "next";
import { Children, type ReactNode } from "react";
import Link from "next/link";
import { getCapabilities, currentActorId } from "@/lib/session";
import { loadOwnerSummary } from "@/lib/owner-summary";
import { formatCurrencySummaryLine, formatDebtMoney } from "@/lib/debts-ui";
import { formatVolumeLine } from "@/lib/clients-directory";
import { db } from "@/lib/db";
import { loadTopScans, type TopScanRow } from "@/lib/stone-scans";
import NoAccess from "@/components/NoAccess";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import Button, { buttonClass } from "@/components/ui/Button";
import PageHeader from "@/components/ui/PageHeader";
import { sectionTitleClass } from "@/components/ui/List";
import { LIST_BLOCK } from "@/components/ui/ios";
import { FormRow, FormSection, LIST_MAIN, rowInputClass } from "@/app/_ui-office/ios";
import {
  RATING_PERIODS,
  loadClientRating,
  loadManagerSales,
  parseRatingCurrency,
  parseRatingPeriodKey,
  parseRatingSort,
  resolveRatingPeriod,
  type ClientRatingRow,
  type ManagerSalesRow,
  type PerCurrency,
  type RatingPeriod,
  type RatingPeriodKey,
  type RatingSort,
} from "@/lib/svodka-ratings";
import type { MoneyCurrency } from "@/lib/clients";
import type { Locale } from "@/lib/i18n/locale";
import { getLocale } from "@/lib/i18n/server";
import RatingControls from "./RatingControls";
import OwnerDashboard from "./OwnerDashboard";
import { RATING_SORT_OPTIONS, ratingSortOption, ratingSortParams } from "./rating-sort";
import svodka from "@/i18n/svodka";
import common from "@/i18n/common";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: svodka[await getLocale()].metaTitle };
}

type SvodkaT = (typeof svodka)["ru"];

/** «N плит · X м²» на языке интерфейса (ru — formatVolumeLine как раньше). */
function volumeLine(
  v: { qtySlabs: number; qtyAreaM2: string },
  locale: Locale,
): string | null {
  if (locale === "ru") return formatVolumeLine(v);
  const t = svodka[locale];
  const parts: string[] = [];
  if (v.qtySlabs > 0) parts.push(t.slabsCount(v.qtySlabs));
  const areaNum = Number((v.qtyAreaM2 ?? "").trim().replace(",", "."));
  if (Number.isFinite(areaNum) && areaNum > 0) {
    parts.push(t.area(areaNum.toFixed(3).replace(/\.?0+$/, "").replace(".", ",")));
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

type SP = Record<string, string | string[] | undefined>;
function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

function MoneyLines({
  rows,
  locale,
}: {
  rows: ReadonlyArray<{ currency: "UZS" | "USD"; amount: string; count: number }>;
  locale: Locale;
}) {
  if (rows.length === 0) return <span className="text-ink-2">—</span>;
  return (
    <span className="tnum font-semibold text-ink">
      {rows.map((r, i) => (
        <span key={r.currency}>
          {i > 0 && " · "}
          {formatDebtMoney(r.amount, r.currency, locale)}
        </span>
      ))}
    </span>
  );
}

/** Итог-KPI: первая валюта 28px Medium, следующая — отдельной строкой 14px.
 *  Валюты не складываются. */
/**
 * ТЗ №20 §8 / §3.4 — «B2B / B2C» горизонтальной полосой долей. По каждой
 * валюте отдельно (сумы и доллары не складываются); доли — из уже
 * посчитанных сумм сегментов. Цвета серий: оникс (B2B) → мёд (B2C).
 */
function SegmentShareBar({
  b2b,
  b2c,
  t,
}: {
  b2b: ReadonlyArray<{ currency: "UZS" | "USD"; amount: string }>;
  b2c: ReadonlyArray<{ currency: "UZS" | "USD"; amount: string }>;
  t: SvodkaT;
}) {
  const num = (rows: typeof b2b, cur: "UZS" | "USD") => {
    const r = rows.find((x) => x.currency === cur);
    const n = r ? Number(r.amount.replace(",", ".")) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const lines = (["UZS", "USD"] as const)
    .map((cur) => ({ cur, a: num(b2b, cur), c: num(b2c, cur) }))
    .filter((l) => l.a + l.c > 0);
  if (lines.length === 0) return null;
  return (
    <Card className="mb-6">
      <h2 className="text-[17px] font-semibold text-ink">B2B / B2C</h2>
      <div className="mt-3 flex flex-col gap-4">
        {lines.map((l) => {
          const pa = Math.round((l.a / (l.a + l.c)) * 100);
          const pc = 100 - pa;
          return (
            <div key={l.cur}>
              <div className="mb-1.5 flex justify-between text-[14px] font-medium text-ink-2">
                <span>
                  B2B <span className="tnum text-ink">{pa}%</span>
                </span>
                <span>{l.cur === "UZS" ? t.som : "$"}</span>
                <span>
                  B2C <span className="tnum text-ink">{pc}%</span>
                </span>
              </div>
              <div className="flex h-3 overflow-hidden rounded-badge bg-stone-100" aria-hidden="true">
                <div className="bg-onyx-800" style={{ width: `${pa}%` }} />
                <div className="bg-honey" style={{ width: `${pc}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function KpiMoney({
  rows,
  locale,
}: {
  rows: ReadonlyArray<{ currency: "UZS" | "USD"; amount: string; count: number }>;
  locale: Locale;
}) {
  if (rows.length === 0) {
    return <p className="mt-1 text-[34px] font-semibold leading-10 text-ink-2">—</p>;
  }
  return (
    <div className="mt-1">
      {rows.map((r, i) =>
        i === 0 ? (
          <p key={r.currency} className="tnum text-[34px] font-semibold leading-10 text-ink">
            {formatDebtMoney(r.amount, r.currency, locale)}
          </p>
        ) : (
          <p key={r.currency} className="tnum text-[17px] text-ink">
            {formatDebtMoney(r.amount, r.currency, locale)}
          </p>
        ),
      )}
    </div>
  );
}

const RATING_PAGE = 50;
/** Карточек в секции сводки на телефоне до «Показать все». */
const PHONE_TOP = 3;

/** Одна валюта — одна ячейка; ноль показываем прочерком. */
function MoneyCell({
  amount,
  currency,
  locale,
  negativeNote,
}: {
  amount: string;
  currency: MoneyCurrency;
  locale: Locale;
  /** Q1 — подпись под отрицательной суммой («Собрано» с возвратами). */
  negativeNote?: string;
}) {
  const zero = Number(amount) === 0;
  return (
    <td className="tnum whitespace-nowrap py-3 pl-4 text-right">
      {zero ? <span className="text-ink-2">—</span> : formatDebtMoney(amount, currency, locale)}
      {negativeNote && Number(amount) < 0 && (
        <span className="block text-[14px] text-ink-2">{negativeNote}</span>
      )}
    </td>
  );
}

function AreaCell({ areaM2 }: { areaM2: string }) {
  const n = Number(areaM2);
  return (
    <td className="tnum whitespace-nowrap py-3 pl-4 text-right">
      {n > 0 ? (
        n.toFixed(3).replace(/\.?0+$/, "").replace(".", ",")
      ) : (
        <span className="text-ink-2">—</span>
      )}
    </td>
  );
}

/** Долг — текущий, по валютам раздельно (строка на валюту). */
function DebtCell({ debt, locale }: { debt: PerCurrency; locale: Locale }) {
  const parts = (["UZS", "USD"] as const).filter((c) => Number(debt[c]) > 0);
  return (
    <td className="tnum whitespace-nowrap py-3 pl-4 text-right">
      {parts.length === 0 ? (
        <span className="text-ink-2">—</span>
      ) : (
        parts.map((c) => (
          <span key={c} className="block font-semibold text-carnelian">
            {formatDebtMoney(debt[c], c, locale)}
          </span>
        ))
      )}
    </td>
  );
}

/** Деньги одной валюты для карточки телефона; ноль — прочерк. */
function moneyText(amount: string, currency: MoneyCurrency, locale: Locale): string {
  return Number(amount) === 0 ? "—" : formatDebtMoney(amount, currency, locale);
}

/**
 * Q1 — «Собрано» = оплаты периода минус возвраты денег периода. Возврат по
 * продаже, оплаченной раньше, делает сумму отрицательной — тогда под ней
 * короткая подпись, почему.
 */
function collectedText(amount: string, currency: MoneyCurrency, locale: Locale): ReactNode {
  const text = moneyText(amount, currency, locale);
  if (!(Number(amount) < 0)) return text;
  return (
    <>
      {text}
      <span className="block text-[14px] text-ink-2">{svodka[locale].collectedNegative}</span>
    </>
  );
}

function areaText(areaM2: string): string {
  const n = Number(areaM2);
  return n > 0 ? n.toFixed(3).replace(/\.?0+$/, "").replace(".", ",") : "—";
}

function debtText(debt: PerCurrency, locale: Locale): ReactNode {
  const parts = (["UZS", "USD"] as const).filter((c) => Number(debt[c]) > 0);
  if (parts.length === 0) return "—";
  return (
    <span className="font-semibold text-carnelian">
      {parts.map((c) => formatDebtMoney(debt[c], c, locale)).join(" · ")}
    </span>
  );
}

/**
 * ТЗ №21 А11 — на телефоне (<768px) строки таблиц Сводки — карточками
 * (как «Клиенты» и «Должники»), без прокрутки вбок. Те же данные, что в таблице.
 */
function PhoneCards({
  children,
  moreLabel,
  limit = PHONE_TOP,
}: {
  children: ReactNode;
  /** Подпись «Показать все» (счётчик остатка дописывается). */
  moreLabel: string;
  /** Сколько карточек видно сразу; остальные — за «Показать все». */
  limit?: number;
}) {
  // Телефон: сводка — это верхушка каждого списка, а не 50 карточек подряд.
  // Остальное раскрывается на месте (<details>, без JS и перезагрузки).
  const all = Children.toArray(children);
  const head = all.slice(0, limit);
  const rest = all.slice(limit);
  return (
    <div className="xl:hidden">
      <ul className={LIST_BLOCK}>{head}</ul>
      {rest.length > 0 && (
        <details className="mt-2">
          <summary
            className={buttonClass(
              "secondary",
              "md",
              "w-full cursor-pointer list-none [&::-webkit-details-marker]:hidden [details[open]>&]:hidden",
            )}
          >
            {moreLabel} · {rest.length}
          </summary>
          <ul className={LIST_BLOCK}>{rest}</ul>
        </details>
      )}
    </div>
  );
}

function PhoneCard({
  title,
  meta,
  rows,
}: {
  title: ReactNode;
  meta?: ReactNode;
  rows: [string, ReactNode][];
}) {
  return (
    <li className="group/row ps-4">
      <div className="relative py-3 pe-4 hairline-b group-last/row:hairline-transparent">
        <div className="text-[17px] font-semibold leading-snug text-ink">{title}</div>
        {meta && <div className="mt-0.5 text-[15px] text-ink-2">{meta}</div>}
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[15px]">
          {rows
            // Пустые («—») строки на телефоне не показываем: карточка вдвое короче.
            .filter(([, value]) => value !== "—")
            .map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-ink-2">{label}</dt>
              <dd className="tnum text-right text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </li>
  );
}

/** «2026-11-01» → «01.11.2026» (ТЗ №21 А8: без служебного формата и часового пояса). */
function ruDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

function periodCaption(p: RatingPeriod, t: SvodkaT): string {
  if (!p.fromISO || !p.toISO) return t.periodAll;
  return `${ruDate(p.fromISO)} — ${ruDate(p.toISO)}`;
}

type HrefWith = (over: Record<string, string | null>) => string;

function RatingSection({
  rows,
  period,
  sort,
  currency,
  showAll,
  scopeOwn,
  hrefWith,
  locale,
}: {
  rows: ClientRatingRow[];
  period: RatingPeriod;
  sort: RatingSort;
  currency: MoneyCurrency;
  showAll: boolean;
  scopeOwn: boolean;
  hrefWith: HrefWith;
  locale: Locale;
}) {
  const t = svodka[locale];
  const c = common[locale];
  const visible = showAll ? rows : rows.slice(0, RATING_PAGE);
  return (
    <section id="reyting" className="mb-6 scroll-mt-4">
      <h2 className={sectionTitleClass}>
        {t.ratingTitle}{" "}
        <Link href="/klienty" className="relative after:absolute after:-inset-y-3 after:inset-x-0 after:content-[''] ml-2 text-[15px] font-normal text-honey-ink">
          {t.directory}
        </Link>
      </h2>
      <Card className="mb-3 flex flex-col gap-3">
        {/* U2-C — период (сегмент) + сортировка (список) вместо 11 чипов. */}
        <RatingControls
          period={period.key}
          sortValue={ratingSortOption(sort, currency)}
          periodHrefs={
            Object.fromEntries(
              RATING_PERIODS.map((p) => [
                p.key,
                hrefWith({ p: p.key === "month" ? null : p.key, all: null }),
              ]),
            ) as Record<RatingPeriodKey, string>
          }
          sortHrefs={
            Object.fromEntries(
              RATING_SORT_OPTIONS.map((o) => [o, hrefWith(ratingSortParams(o))]),
            ) as Record<(typeof RATING_SORT_OPTIONS)[number], string>
          }
        />
        <p className="text-[15px] text-ink-2">
          {t.period(periodCaption(period, t))}
          {scopeOwn ? t.ownOnly : ""}
          {t.ratingNote}
        </p>
      </Card>
      {rows.length === 0 ? (
        <p className="rounded-card bg-marble px-4 py-4 text-[15px] text-ink-2">{t.ratingEmpty}</p>
      ) : (
        <>
          <PhoneCards moreLabel={t.expandAll} limit={showAll ? Infinity : PHONE_TOP}>
            {visible.map((r) => (
              <PhoneCard
                key={r.clientId}
                title={
                  <>
                    <span className="tnum mr-1.5 text-ink-2">{r.place}.</span>
                    <Link href={`/klienty/${r.clientId}`} className="relative after:absolute after:-inset-y-3 after:inset-x-0 after:content-[''] text-honey-ink">
                      {r.name}
                    </Link>
                  </>
                }
                meta={r.type ? t.clientType[r.type] : undefined}
                rows={[
                  [t.colSumUzs, moneyText(r.sold.UZS, "UZS", locale)],
                  [t.colSumUsd, moneyText(r.sold.USD, "USD", locale)],
                  [t.colM2, areaText(r.areaM2)],
                  [t.colSales, r.saleCount],
                  [t.colDebt, debtText(r.debt, locale)],
                ]}
              />
            ))}
          </PhoneCards>
          <div className="onyx-table-wrap hidden xl:block">
            <table className="onyx-table text-[17px] [&_th]:text-[15px] [&_td:last-child]:pe-4 [&_th:last-child]:pe-4">
              <thead>
                <tr>
                  <th className="py-3 pl-4 text-right font-medium">#</th>
                  <th className="py-3 pl-4 font-medium">{c.client}</th>
                  <th className="py-3 pl-4 font-medium">{t.colType}</th>
                  <th className="py-3 pl-4 text-right font-medium">{t.colSumUzs}</th>
                  <th className="py-3 pl-4 text-right font-medium">{t.colSumUsd}</th>
                  <th className="py-3 pl-4 text-right font-medium">{t.colM2}</th>
                  <th className="py-3 pl-4 text-right font-medium">{t.colSales}</th>
                  <th className="py-3 px-4 text-right font-medium">{t.colDebt}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => (
                  <tr key={r.clientId} className="align-top">
                    <td className="tnum py-3 pl-4 text-right text-ink-2">{r.place}</td>
                    <td className="py-3 pl-4">
                      <Link
                        href={`/klienty/${r.clientId}`}
                        className="font-semibold text-honey-ink underline"
                      >
                        {r.name}
                      </Link>
                    </td>
                    <td className="py-3 pl-4">
                      {r.type ? (
                        <Badge variant="neutral">{t.clientType[r.type]}</Badge>
                      ) : (
                        "—"
                      )}
                    </td>
                    <MoneyCell amount={r.sold.UZS} currency="UZS" locale={locale} />
                    <MoneyCell amount={r.sold.USD} currency="USD" locale={locale} />
                    <AreaCell areaM2={r.areaM2} />
                    <td className="tnum py-3 pl-4 text-right">{r.saleCount}</td>
                    <DebtCell debt={r.debt} locale={locale} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 px-4 text-[15px] text-ink-2">
            {t.clientsCount(rows.length)}
            {!showAll && rows.length > RATING_PAGE && (
              <>
                {" · "}
                <Link href={hrefWith({ all: "1" })} className="relative after:absolute after:-inset-y-3 after:inset-x-0 after:content-[''] text-honey-ink">
                  {t.showAll}
                </Link>
              </>
            )}
          </p>
        </>
      )}
    </section>
  );
}

function ManagersSection({
  rows,
  period,
  locale,
}: {
  rows: ManagerSalesRow[];
  period: RatingPeriod;
  locale: Locale;
}) {
  const t = svodka[locale];
  const c = common[locale];
  return (
    <section className="mb-6">
      <h2 className={sectionTitleClass + " pb-1"}>{t.managersTitle}</h2>
      <p className="mb-2 px-4 text-[15px] text-ink-2">
        {t.period(periodCaption(period, t))} {t.managersNote}
      </p>
      {rows.length === 0 ? (
        <p className="rounded-card bg-marble px-4 py-4 text-[15px] text-ink-2">{t.managersEmpty}</p>
      ) : (
        <>
        <PhoneCards moreLabel={t.expandAll}>
          {rows.map((r) => (
            <PhoneCard
              key={r.managerId}
              title={r.name}
              meta={r.isActive ? undefined : t.inactive}
              rows={[
                [t.colSales, r.saleCount],
                [t.colSumUzs, moneyText(r.sold.UZS, "UZS", locale)],
                [t.colSumUsd, moneyText(r.sold.USD, "USD", locale)],
                [t.colCollectedUzs, collectedText(r.collected.UZS, "UZS", locale)],
                [t.colCollectedUsd, collectedText(r.collected.USD, "USD", locale)],
                [t.colM2, areaText(r.areaM2)],
                [t.colClientDebt, debtText(r.debt, locale)],
              ]}
            />
          ))}
        </PhoneCards>
        <div className="onyx-table-wrap hidden xl:block">
          <table className="onyx-table text-[17px] [&_th]:text-[15px] [&_td:last-child]:pe-4 [&_th:last-child]:pe-4">
            <thead>
              <tr>
                <th className="py-3 pl-4 font-medium">{c.manager}</th>
                <th className="py-3 pl-4 text-right font-medium">{t.colSales}</th>
                <th className="py-3 pl-4 text-right font-medium">{t.colSumUzs}</th>
                <th className="py-3 pl-4 text-right font-medium">{t.colSumUsd}</th>
                <th className="py-3 pl-4 text-right font-medium">{t.colCollectedUzs}</th>
                <th className="py-3 pl-4 text-right font-medium">{t.colCollectedUsd}</th>
                <th className="py-3 pl-4 text-right font-medium">{t.colM2}</th>
                <th className="py-3 px-4 text-right font-medium">{t.colClientDebt}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.managerId} className="align-top">
                  <td className="py-3 pl-4 font-semibold text-ink">
                    {r.name}
                    {!r.isActive && (
                      <Badge variant="neutral" className="ml-2">
                        {t.inactive}
                      </Badge>
                    )}
                  </td>
                  <td className="tnum py-3 pl-4 text-right">{r.saleCount}</td>
                  <MoneyCell amount={r.sold.UZS} currency="UZS" locale={locale} />
                  <MoneyCell amount={r.sold.USD} currency="USD" locale={locale} />
                  <MoneyCell
                    amount={r.collected.UZS}
                    currency="UZS"
                    locale={locale}
                    negativeNote={t.collectedNegative}
                  />
                  <MoneyCell
                    amount={r.collected.USD}
                    currency="USD"
                    locale={locale}
                    negativeNote={t.collectedNegative}
                  />
                  <AreaCell areaM2={r.areaM2} />
                  <DebtCell debt={r.debt} locale={locale} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </section>
  );
}

/** ТЗ №20 K (§12.4) — что ищут через ИИ и чего нет на складе. */
function AiQueriesSection({
  data,
  period,
  locale,
}: {
  data: { rows: TopAiQueryRow[]; photoCount: number; total: number };
  period: RatingPeriod;
  locale: Locale;
}) {
  const t = svodka[locale];
  return (
    <section className="mb-6">
      <h2 className={sectionTitleClass + " pb-1"}>{t.aiTitle}</h2>
      <p className="mb-2 px-4 text-[15px] text-ink-2">
        {t.period(periodCaption(period, t))} {t.aiNote(data.total, data.photoCount)}
      </p>
      {data.rows.length === 0 ? (
        <p className="rounded-card bg-marble px-4 py-4 text-[15px] text-ink-2">{t.aiEmpty}</p>
      ) : (
        <>
        <PhoneCards moreLabel={t.expandAll}>
          {data.rows.map((r) => (
            <PhoneCard
              key={r.query}
              title={
                <Link
                  href={`/katalog?ai=${encodeURIComponent(r.query)}`}
                  className="relative after:absolute after:-inset-y-3 after:inset-x-0 after:content-[''] text-honey-ink"
                >
                  {r.query}
                </Link>
              }
              rows={[
                [t.colTimes, r.count],
                [
                  t.colInStock,
                  r.lastInStock > 0 ? r.lastInStock : <Badge variant="warning">{t.notInStock}</Badge>,
                ],
              ]}
            />
          ))}
        </PhoneCards>
        <div className="onyx-table-wrap hidden xl:block">
          <table className="onyx-table text-[17px] [&_th]:text-[15px] [&_td:last-child]:pe-4 [&_th:last-child]:pe-4">
            <thead>
              <tr>
                <th className="py-3 pl-4 font-medium">{t.colQuery}</th>
                <th className="py-3 pl-4 text-right font-medium">{t.colTimes}</th>
                <th className="py-3 px-4 text-right font-medium">{t.colInStock}</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.query} className="align-top">
                  <td className="py-3 pl-4">
                    <Link
                      href={`/katalog?ai=${encodeURIComponent(r.query)}`}
                      className="text-ink hover:underline"
                    >
                      {r.query}
                    </Link>
                  </td>
                  <td className="tnum py-3 pl-4 text-right">{r.count}</td>
                  <td className="py-3 px-4 text-right">
                    {r.lastInStock > 0 ? (
                      <span className="tnum">{r.lastInStock}</span>
                    ) : (
                      <Badge variant="warning">{t.notInStock}</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </section>
  );
}

/** ТЗ №20 L (§13.3) — «Партнёры»: заявки, интересы, продажи по заявкам. */
function PartnersSection({
  rows,
  period,
  locale,
}: {
  rows: PartnerSummaryRow[];
  period: RatingPeriod;
  locale: Locale;
}) {
  const t = svodka[locale];
  const meta = (r: PartnerSummaryRow) =>
    [
      r.type ? partnerTypeLabel(r.type, locale) : null,
      r.managerName ? t.managerOf(r.managerName) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <section className="mb-6">
      <h2 className={sectionTitleClass + " pb-1"}>{t.partnersTitle}</h2>
      <p className="mb-2 px-4 text-[15px] text-ink-2">
        {t.period(periodCaption(period, t))} {t.partnersNote}
      </p>
      {rows.length === 0 ? (
        <p className="rounded-card bg-marble px-4 py-4 text-[15px] text-ink-2">
          {t.partnersEmpty}{" "}
          <Link href="/partnery" className="relative after:absolute after:-inset-y-3 after:inset-x-0 after:content-[''] text-honey-ink">
            {t.partnersAdd}
          </Link>
          .
        </p>
      ) : (
        <>
        <PhoneCards moreLabel={t.expandAll}>
          {rows.map((r) => (
            <PhoneCard
              key={r.partnerId}
              title={
                <Link
                  href={`/zayavki?partner=${encodeURIComponent(r.partnerId)}`}
                  className="relative after:absolute after:-inset-y-3 after:inset-x-0 after:content-[''] text-honey-ink"
                >
                  {r.name}
                </Link>
              }
              meta={meta(r) || undefined}
              rows={[
                [t.colRequests, r.requests],
                [t.colInterests, r.interests],
                [t.colPartnerSales, r.sales],
                [t.colSumUzs, moneyText(r.amountUzs.toFixed(2), "UZS", locale)],
                [t.colSumUsd, moneyText(r.amountUsd.toFixed(2), "USD", locale)],
              ]}
            />
          ))}
        </PhoneCards>
        <div className="onyx-table-wrap hidden xl:block">
          <table className="onyx-table text-[17px] [&_th]:text-[15px] [&_td:last-child]:pe-4 [&_th:last-child]:pe-4">
            <thead>
              <tr>
                <th className="py-3 pl-4 font-medium">{t.colPartner}</th>
                <th className="py-3 pl-4 text-right font-medium">{t.colRequests}</th>
                <th className="py-3 pl-4 text-right font-medium">{t.colInterests}</th>
                <th className="py-3 pl-4 text-right font-medium">{t.colPartnerSales}</th>
                <th className="py-3 pl-4 text-right font-medium">{t.colSumUzs}</th>
                <th className="py-3 px-4 text-right font-medium">{t.colSumUsd}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.partnerId} className="align-top">
                  <td className="py-3 pl-4">
                    <Link
                      href={`/zayavki?partner=${encodeURIComponent(r.partnerId)}`}
                      className="font-semibold text-ink hover:underline"
                    >
                      {r.name}
                    </Link>
                    <span className="block text-[14px] text-ink-2">{meta(r)}</span>
                  </td>
                  <td className="tnum py-3 pl-4 text-right">{r.requests}</td>
                  <td className="tnum py-3 pl-4 text-right">{r.interests}</td>
                  <td className="tnum py-3 pl-4 text-right">{r.sales}</td>
                  <MoneyCell amount={r.amountUzs.toFixed(2)} currency="UZS" locale={locale} />
                  <td className="tnum whitespace-nowrap py-3 px-4 text-right">
                    {r.amountUsd === 0 ? (
                      <span className="text-ink-2">—</span>
                    ) : (
                      formatDebtMoney(r.amountUsd.toFixed(2), "USD", locale)
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </section>
  );
}

/** ТЗ №20 H (§9.3) — «Чаще всего сканируют»: топ-10 кодов за период. */
function TopScansSection({
  rows,
  period,
  locale,
}: {
  rows: TopScanRow[];
  period: RatingPeriod;
  locale: Locale;
}) {
  const t = svodka[locale];
  const c = common[locale];
  return (
    <section className="mb-6">
      <h2 className={sectionTitleClass + " pb-1"}>{t.scansTitle}</h2>
      <p className="mb-2 px-4 text-[15px] text-ink-2">
        {t.period(periodCaption(period, t))} {t.scansNote}
      </p>
      {rows.length === 0 ? (
        <p className="rounded-card bg-marble px-4 py-4 text-[15px] text-ink-2">{t.scansEmpty}</p>
      ) : (
        <>
        <PhoneCards moreLabel={t.expandAll}>
          {rows.map((r, i) => (
            <PhoneCard
              key={r.code}
              title={
                <>
                  <span className="tnum mr-1.5 text-ink-2">{i + 1}.</span>
                  <Link href={`/kamen/${r.stoneTypeId}`} className="relative after:absolute after:-inset-y-3 after:inset-x-0 after:content-[''] text-honey-ink">
                    {r.stoneName}
                  </Link>
                </>
              }
              meta={r.kind && r.kind !== "STONE_TYPE" ? t.codeKind[r.kind] : undefined}
              rows={[
                [
                  c.code,
                  <Link key="c" href={`/k/${r.code}`} className="relative after:absolute after:-inset-y-3 after:inset-x-0 after:content-[''] font-mono text-honey-ink">
                    {r.code}
                  </Link>,
                ],
                [t.colOpens, <span key="s" className="font-semibold">{r.scans}</span>],
              ]}
            />
          ))}
        </PhoneCards>
        <div className="onyx-table-wrap hidden xl:block">
          <table className="onyx-table text-[17px] [&_th]:text-[15px] [&_td:last-child]:pe-4 [&_th:last-child]:pe-4">
            <thead>
              <tr>
                <th className="py-3 pl-4 font-medium">#</th>
                <th className="py-3 pl-4 font-medium">{c.stone}</th>
                <th className="py-3 pl-4 font-medium">{c.code}</th>
                <th className="py-3 px-4 text-right font-medium">{t.colOpens}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.code}>
                  <td className="tnum py-3 pl-4 text-ink-2">{i + 1}</td>
                  <td className="py-3 pl-4">
                    <Link
                      href={`/kamen/${r.stoneTypeId}`}
                      className="font-semibold text-honey-ink underline"
                    >
                      {r.stoneName}
                    </Link>
                    {r.kind && r.kind !== "STONE_TYPE" && (
                      <span className="ml-2 text-ink-2">{t.codeKind[r.kind]}</span>
                    )}
                  </td>
                  <td className="tnum py-3 pl-4">
                    <Link href={`/k/${r.code}`} className="relative after:absolute after:-inset-y-3 after:inset-x-0 after:content-[''] text-honey-ink">
                      {r.code}
                    </Link>
                  </td>
                  <td className="tnum py-3 px-4 text-right font-semibold">{r.scans}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </section>
  );
}

export default async function SvodkaPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const caps = await getCapabilities();
  // ТЗ №20 §15: рейтинг клиентов — владелец (все) и менеджер (свои клиенты);
  // всё остальное в «Сводке» (выручка, B2B/B2C, объекты, продажи по
  // менеджерам) — только владелец (canSeeHistory).
  if (!caps.canSeeClients) {
    return (
      <main className={LIST_MAIN}>
        <NoAccess />
      </main>
    );
  }
  const isOwner = caps.canSeeHistory;

  const locale = await getLocale();
  const t = svodka[locale];
  const c = common[locale];
  const sp = await searchParams;
  const fromQ = first(sp.from);
  const toQ = first(sp.to);

  // ТЗ №20 E — общий переключатель периода для рейтинга и блока менеджеров.
  const ratingPeriod = resolveRatingPeriod(parseRatingPeriodKey(first(sp.p)));
  const sort = parseRatingSort(first(sp.sort));
  const currency = parseRatingCurrency(first(sp.cur));
  const showAll = first(sp.all) === "1";
  const actorId = await currentActorId();

  const [rating, managerRows, topScans, partnerRows, aiQueries] = await Promise.all([
    loadClientRating(db, {
      period: ratingPeriod,
      sort,
      currency,
      canSeeAllClients: caps.canSeeAllClients,
      actorId,
    }),
    isOwner
      ? loadManagerSales(db, { period: ratingPeriod })
      : Promise.resolve([] as ManagerSalesRow[]),
    // ТЗ №20 §15 — топ сканирований видит только владелец.
    isOwner ? loadTopScans(db, ratingPeriod) : Promise.resolve([] as TopScanRow[]),
    // ТЗ №20 L (§13.3) — «Партнёры» — только владелец.
    isOwner
      ? loadPartnerSummary(db, { from: ratingPeriod.from, to: ratingPeriod.toExclusive }, locale)
      : Promise.resolve([] as PartnerSummaryRow[]),
    // ТЗ №20 K (§12.4, §15) — топ ИИ-запросов — только владелец.
    isOwner
      ? loadTopAiQueries(db, { from: ratingPeriod.from, to: ratingPeriod.toExclusive })
      : Promise.resolve({ rows: [] as TopAiQueryRow[], photoCount: 0, total: 0 }),
  ]);

  // Ссылки переключателей сохраняют все прочие параметры страницы.
  const hrefWith = (over: Record<string, string | null>) => {
    const q = new URLSearchParams();
    const base: Record<string, string> = {
      from: fromQ,
      to: toQ,
      p: ratingPeriod.key === "month" ? "" : ratingPeriod.key,
      sort: sort === "amount" ? "" : sort,
      cur: currency === "UZS" ? "" : currency,
      all: showAll ? "1" : "",
    };
    for (const [k, v] of Object.entries({ ...base, ...over })) {
      if (v) q.set(k, v);
    }
    const s = q.toString();
    return `/svodka${s ? `?${s}` : ""}#reyting`;
  };

  const ratingProps = {
    rows: rating,
    period: ratingPeriod,
    sort,
    currency,
    showAll,
    scopeOwn: !caps.canSeeAllClients,
    hrefWith,
    locale,
  };

  if (!isOwner) {
    return (
      <main className={LIST_MAIN}>
        <PageHeader title={t.title} />
        <RatingSection {...ratingProps} />
      </main>
    );
  }

  const summary = await loadOwnerSummary(db, {
    fromISO: fromQ,
    toISO: toQ,
  });
  const { period, topSites, segments, grandTotals, saleCount } = summary;

  return (
    <main className={LIST_MAIN}>
      <PageHeader title={t.ownerTitle} />

      {/* Тендер T-10 §4.9 — «Требует внимания», склад сейчас, динамика 12 мес. */}
      <OwnerDashboard caps={caps} locale={locale} />

      <form className="mb-6 max-w-[760px]">
        <FormSection
          className="mb-3"
          footer={t.period(`${ruDate(period.fromISO)} — ${ruDate(period.toISO)}`)}
        >
          <FormRow label={t.dateFrom} htmlFor="from">
            <input type="date" id="from" name="from" defaultValue={period.fromISO} className={rowInputClass} />
          </FormRow>
          <FormRow label={t.dateTo} htmlFor="to">
            <input type="date" id="to" name="to" defaultValue={period.toISO} className={rowInputClass} />
          </FormRow>
        </FormSection>
        {/* Переключатели рейтинга не теряются при смене дат. */}
        {ratingPeriod.key !== "month" && <input type="hidden" name="p" value={ratingPeriod.key} />}
        {sort !== "amount" && <input type="hidden" name="sort" value={sort} />}
        {currency !== "UZS" && <input type="hidden" name="cur" value={currency} />}
        <Button type="submit" variant="secondary" className="w-full desk:w-auto">
          {c.show}
        </Button>
      </form>

      {/* ТЗ №20 §7.5 / §8: ряд итоговых карточек — подпись 12px сверху,
          цифра 28px, вторая валюта отдельной строкой 14px. Только то, что
          система уже считает. */}
      <section className="mb-6 grid gap-3 md:grid-cols-3">
        <Card>
          <h2 className="text-[15px] font-medium text-ink-2">{t.revenue}</h2>
          <KpiMoney rows={grandTotals} locale={locale} />
          <p className="mt-1 text-[15px] text-ink-2">{t.salesNoReturns(saleCount)}</p>
        </Card>
          <Card>
            <h3 className="text-[15px] font-medium text-ink-2">
              B2B{" "}
              <span className="font-normal">
                {t.b2bHint}
              </span>
            </h3>
            <KpiMoney rows={segments.b2b.totals} locale={locale} />
            <p className="mt-1 text-[15px] text-ink-2">
              {volumeLine(segments.b2b.volume, locale) ?? t.volumeNone} ·{" "}
              {t.salesCount(segments.b2b.volume.saleCount)}
            </p>
          </Card>
          <Card>
            <h3 className="text-[15px] font-medium text-ink-2">
              B2C{" "}
              <span className="font-normal">
                {t.b2cHint}
              </span>
            </h3>
            <KpiMoney rows={segments.b2c.totals} locale={locale} />
            <p className="mt-1 text-[15px] text-ink-2">
              {volumeLine(segments.b2c.volume, locale) ?? t.volumeNone} ·{" "}
              {t.salesCount(segments.b2c.volume.saleCount)}
            </p>
          </Card>
        {segments.unlinked.volume.saleCount > 0 && (
          <p className="px-4 text-[15px] text-ink-2 md:col-span-3">
            {t.unlinked}{" "}
            <MoneyLines rows={segments.unlinked.totals} locale={locale} /> ·{" "}
            {t.salesCount(segments.unlinked.volume.saleCount)} {t.notInSegments}
          </p>
        )}
      </section>

      <SegmentShareBar b2b={segments.b2b.totals} b2c={segments.b2c.totals} t={t} />

      <RatingSection {...ratingProps} />

      <ManagersSection rows={managerRows} period={ratingPeriod} locale={locale} />

      <TopScansSection rows={topScans} period={ratingPeriod} locale={locale} />

      <AiQueriesSection data={aiQueries} period={ratingPeriod} locale={locale} />

      <PartnersSection rows={partnerRows} period={ratingPeriod} locale={locale} />

      <section className="mb-6">
        <h2 className={sectionTitleClass}>
          {t.sitesTitle}{" "}
          <Link href="/obekty" className="relative after:absolute after:-inset-y-3 after:inset-x-0 after:content-[''] ml-2 text-[15px] font-normal text-honey-ink">
            {t.sitesAll}
          </Link>
        </h2>
        {topSites.length === 0 ? (
          <p className="rounded-card bg-marble px-4 py-4 text-[15px] text-ink-2">{t.sitesEmpty}</p>
        ) : (
          <>
          <PhoneCards moreLabel={t.expandAll}>
            {topSites.map((s, i) => (
              <PhoneCard
                key={s.siteId}
                title={
                  <>
                    <span className="tnum mr-1.5 text-ink-2">{i + 1}.</span>
                    <Link href={`/obekty/${s.siteId}`} className="relative after:absolute after:-inset-y-3 after:inset-x-0 after:content-[''] text-honey-ink">
                      {s.name}
                    </Link>
                  </>
                }
                meta={[s.clientName, volumeLine(s.volume, locale)].filter(Boolean).join(" · ") || undefined}
                rows={[
                  [t.colSum, <MoneyLines key="m" rows={s.totals} locale={locale} />],
                  [t.colSales, s.saleCount],
                ]}
              />
            ))}
          </PhoneCards>
          <div className="onyx-table-wrap hidden xl:block">
            <table className="onyx-table text-[17px] [&_th]:text-[15px] [&_td:last-child]:pe-4 [&_th:last-child]:pe-4">
              <thead>
                <tr>
                  <th className="py-3 pl-4 text-right">#</th>
                  <th className="py-3 pl-4">{t.colSite}</th>
                  <th className="hidden py-3 pl-4 sm:table-cell">{c.client}</th>
                  <th className="py-3 pl-4 text-right">{t.colSum}</th>
                  <th className="py-3 px-4 text-right">{t.colSales}</th>
                </tr>
              </thead>
              <tbody>
                {topSites.map((s, i) => (
                  <tr key={s.siteId} className="align-top">
                    <td className="tnum py-3 pl-4 text-right text-ink-2">{i + 1}</td>
                    <td className="py-3 pl-4">
                      <Link
                        href={`/obekty/${s.siteId}`}
                        className="font-semibold text-honey-ink underline"
                      >
                        {s.name}
                      </Link>
                      {volumeLine(s.volume, locale) && (
                        <span className="tnum block text-ink-2">{volumeLine(s.volume, locale)}</span>
                      )}
                    </td>
                    <td className="hidden py-3 pl-4 text-ink-2 sm:table-cell">
                      {s.clientName ?? "—"}
                    </td>
                    <td className="py-3 pl-4 text-right">
                      <MoneyLines rows={s.totals} locale={locale} />
                    </td>
                    <td className="tnum py-3 px-4 text-right">{s.saleCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>

      {!formatCurrencySummaryLine(grandTotals, locale) && (
        <p className="text-center text-[14px] text-ink-2">{t.noData}</p>
      )}
    </main>
  );
}
