// TZ №9 Part B — «Должники» (owner-only). Domain: listDebts / debtSummary / repayDebt.
// Currency rule: never combine UZS + USD (CONTRACT.md).

import type { Metadata } from "next";
import Link from "next/link";
import Tabs from "@/components/ui/Tabs";
import EmptyState from "@/components/ui/EmptyState";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { formatTashkentDate, todayTashkentISO } from "@/lib/datetime";
import { PAY_METHODS, type PayMethod } from "@/lib/payment-rows";
import {
  debtSummary,
  listDebts,
  type DebtListItem,
} from "@/lib/debts";
import {
  DEBT_PAGE_SIZE,
  formatCurrencySummaryLine,
  formatDebtMoney,
  formatDebtPurchase,
  formatRevenueByMethod,
  groupDebtsByClient,
  type PaymentMethodKey,
  type RevenueByMethodRow,
} from "@/lib/debts-ui";
import NoAccess from "@/components/NoAccess";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import Button, { buttonClass } from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import Alert from "@/components/ui/Alert";
import Field, { inputClass } from "@/components/ui/Field";
import { addDebtPaymentAction } from "./actions";
import { DisclosureChevron, summaryClass } from "@/components/ui/Icons";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import dolzhniki from "@/i18n/dolzhniki";
import common from "@/i18n/common";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: dolzhniki[await getLocale()].metaTitle };
}

type SP = Record<string, string | string[] | undefined>;

function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

/** Текст по коду ?err= / ?ok= — из словаря; незнакомый код → общий текст. */
function codeText(map: Record<string, string>, code: string, fallback: string): string {
  return Object.prototype.hasOwnProperty.call(map, code) ? map[code] : fallback;
}

async function loadRevenueByMethod(): Promise<RevenueByMethodRow[]> {
  // ТЗ №20 A §2.5 — выручка по способам считается по ПЛАТЕЖАМ (50/50 — две
  // строки по 5 млн), возвраты денег клиенту вычитаются. Bounded groupBy.
  const groups = await db.payment.groupBy({
    by: ["method", "currency", "kind"],
    _sum: { amount: true },
    _count: { _all: true },
  });

  const acc = new Map<string, { method: PaymentMethodKey; currency: "UZS" | "USD"; cents: number; count: number }>();
  for (const g of groups) {
    const method = g.method as PaymentMethodKey;
    if (method !== "CASH" && method !== "CARD" && method !== "TRANSFER") continue;
    const cur = g.currency as "UZS" | "USD";
    const key = `${method}:${cur}`;
    const row = acc.get(key) ?? { method, currency: cur, cents: 0, count: 0 };
    const cents = Math.round(Number(g._sum.amount ?? 0) * 100);
    if (g.kind === "REFUND") row.cents -= cents;
    else {
      row.cents += cents;
      row.count += g._count._all;
    }
    acc.set(key, row);
  }
  return [...acc.values()]
    .filter((r) => r.count > 0 && r.cents > 0)
    .map((r) => ({
      method: r.method,
      currency: r.currency,
      amount: (r.cents / 100).toFixed(2),
      count: r.count,
    }));
}

/** Форма платежа по долгу (ТЗ №20 A §2.3) — одна и та же для карточки и строки. */
function DebtPaymentForm({
  d,
  returnTo,
  locale,
}: {
  d: DebtListItem;
  returnTo: string;
  locale: Locale;
}) {
  const t = dolzhniki[locale];
  return (
    <form action={addDebtPaymentAction} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="debtId" value={d.id} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <label className="flex flex-col gap-0.5 text-xs text-ink-2">
        {t.sum}
        {/* по умолчанию весь остаток — полное погашение в один клик */}
        <input
          name="amount"
          inputMode="decimal"
          defaultValue={Number(d.remaining).toString()}
          className={inputClass + " tnum w-36"}
          required
        />
      </label>
      <label className="flex flex-col gap-0.5 text-xs text-ink-2">
        {t.method}
        <select name="method" className={inputClass} defaultValue="CASH">
          {PAY_METHODS.map((m) => (
            <option key={m} value={m}>
              {t.payMethod[m]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-0.5 text-xs text-ink-2">
        {common[locale].date}
        <input
          type="date"
          name="paidAt"
          defaultValue={todayTashkentISO()}
          className={inputClass + " w-40"}
          required
        />
      </label>
      <SubmitButton size="sm" variant="primary">
        {t.addPayment}
      </SubmitButton>
      {d.clientId && (
        <Link
          href={`/dolzhniki/klient/${d.clientId}?currency=${d.currency}`}
          className="inline-flex min-h-11 items-center text-sm text-honey-ink hover:underline"
        >
          {t.payAllDebts}
        </Link>
      )}
    </form>
  );
}

/** История платежей по долгу и остаток. */
function DebtPayments({ d, locale }: { d: DebtListItem; locale: Locale }) {
  const t = dolzhniki[locale];
  return (
    <>
      {/* ТЗ №20 A §2.3 — история платежей по долгу и остаток. */}
      {d.payments.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-ink-2">
          {d.payments.map((p, i) => (
            <li key={i} className="tnum">
              {formatTashkentDate(p.paidAt)} — {formatDebtMoney(p.amount, d.currency, locale)}{" "}
              {t.payMethod[p.method as PayMethod]?.toLowerCase() ?? p.method} ({p.receivedByName})
            </li>
          ))}
        </ul>
      )}
      {d.status === "ACTIVE" && d.payments.length > 0 && (
        <p className="tnum mt-1 font-semibold text-ink">
          {t.remaining} {formatDebtMoney(d.remaining, d.currency, locale)}
        </p>
      )}
    </>
  );
}

/** Сетка колонок строки-таблицы (md+): клиент, покупка, сумма, срок, менеджер. */
const DEBT_GRID =
  "md:grid md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.9fr)] md:gap-x-4";

function DebtTableHead({ locale }: { locale: Locale }) {
  const t = dolzhniki[locale];
  const c = common[locale];
  return (
    <div
      aria-hidden="true"
      className={"hidden bg-stone-100 px-3 py-2 text-xs font-medium text-ink-2 " + DEBT_GRID}
    >
      <span>{c.client}</span>
      <span>{t.colPurchase}</span>
      <span className="text-right">{t.colAmount}</span>
      <span>{t.colDue}</span>
      <span>{c.manager}</span>
    </div>
  );
}

function DebtCard({
  d,
  tab,
  returnTo,
  locale,
}: {
  d: DebtListItem;
  tab: string;
  returnTo: string;
  locale: Locale;
}) {
  const t = dolzhniki[locale];
  const money = (amount: string) => formatDebtMoney(amount, d.currency, locale);
  return (
    // id — якорь для ссылок из Telegram-напоминаний (ТЗ №20 D, lib/debt-reminders).
    <li
      id={`debt-${d.id}`}
      className="scroll-mt-4 rounded-card border border-line bg-marble p-4 text-sm text-ink target:border-honey md:rounded-none md:border-0 md:border-t md:border-line md:p-0 md:hover:bg-row-hover md:target:bg-honey-soft"
    >
      <div className="md:hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <span className="font-semibold text-ink">{d.sale.customerName}</span>
            {d.sale.customerContact && (
              <span className="ml-2 text-ink-2">{d.sale.customerContact}</span>
            )}
          </div>
          <span className="tnum font-semibold text-carnelian">
            {money(d.amount)}
          </span>
        </div>
        <p className="mt-1 text-ink-2">{formatDebtPurchase(d.sale, locale)}</p>
        <p className="mt-1 text-ink-2">
          {t.soldOn(formatTashkentDate(d.sale.soldAt))}
          {d.dueDate && (
            <>
              {" "}
              · {t.dueOn(formatTashkentDate(d.dueDate))}
              {d.overdue && (
                <Badge variant="danger" className="ml-1.5 align-middle">
                  {t.overdue}
                </Badge>
              )}
            </>
          )}
          {" · "}
          {d.sale.managerName}
        </p>
        {d.comment && (
          <p className="mt-1 text-xs text-ink-2">{t.comment(d.comment)}</p>
        )}
        <DebtPayments d={d} locale={locale} />
        {tab === "active" && d.status === "ACTIVE" && (
          <div className="mt-3">
            <DebtPaymentForm d={d} returnTo={returnTo} locale={locale} />
          </div>
        )}
        {tab === "repaid" && d.repaidAt && (
          <p className="mt-1 text-malachite">
            {t.repaidOn(formatTashkentDate(d.repaidAt))}
            {d.repaidAmount && (
              <> · {money(d.repaidAmount)}</>
            )}
          </p>
        )}
      </div>
      {/* md+: строка таблицы (ТЗ №20 §8 «Должники»). Форма платежа — по
          «Принять оплату» (раскрывается под строкой), та же форма, что выше. */}
      <div className={"hidden items-baseline px-3 py-2.5 " + DEBT_GRID}>
        <div className="min-w-0">
          <span className="font-medium text-ink">{d.sale.customerName}</span>
          {d.sale.customerContact && (
            <span className="block truncate text-xs text-ink-2">{d.sale.customerContact}</span>
          )}
        </div>
        <div className="min-w-0 text-ink-2">
          {formatDebtPurchase(d.sale, locale)}
          <span className="block text-xs">{t.soldOn(formatTashkentDate(d.sale.soldAt))}</span>
          {d.comment && (
            <span className="block text-xs text-ink-2">{t.comment(d.comment)}</span>
          )}
        </div>
        <div className="text-right">
          <span className="tnum font-medium text-carnelian">
            {money(d.amount)}
          </span>
          {d.status === "ACTIVE" && d.payments.length > 0 && (
            <span className="tnum block text-xs text-ink">
              {t.remaining} {money(d.remaining)}
            </span>
          )}
          {tab === "repaid" && d.repaidAt && (
            <span className="block text-xs text-malachite">
              {t.repaidOn(formatTashkentDate(d.repaidAt))}
              {d.repaidAmount && <> · {money(d.repaidAmount)}</>}
            </span>
          )}
        </div>
        <div className="tnum text-ink-2">
          {d.dueDate ? formatTashkentDate(d.dueDate) : "—"}
          {d.overdue && (
            <Badge variant="danger" className="ml-1.5 align-middle">
              {t.overdue}
            </Badge>
          )}
        </div>
        <div className="min-w-0 truncate text-ink-2">{d.sale.managerName}</div>
        {(d.payments.length > 0 || (tab === "active" && d.status === "ACTIVE")) && (
          <details className="col-span-full mt-1">
            <summary className={`${summaryClass} w-fit text-sm text-honey-ink hover:underline`}>
              {tab === "active" && d.status === "ACTIVE" ? t.acceptPayment : t.payments}
              <DisclosureChevron />
            </summary>
            <DebtPayments d={d} locale={locale} />
            {tab === "active" && d.status === "ACTIVE" && (
              <div className="mt-3">
                <DebtPaymentForm d={d} returnTo={returnTo} locale={locale} />
              </div>
            )}
          </details>
        )}
      </div>
    </li>
  );
}

export default async function DolzhnikiPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  // Defense-in-depth: capability gate (same idea as /accounts OWNER-only).
  const caps = await getCapabilities();
  if (!caps.canSeeDebts) {
    return (
      <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const locale = await getLocale();
  const t = dolzhniki[locale];
  const c = common[locale];
  const sp = await searchParams;
  const tab = first(sp.tab) === "repaid" ? "repaid" : "active";
  const q = first(sp.q);
  const managerId = first(sp.managerId) || undefined;
  const overdueOnly = first(sp.overdue) === "1";
  const currencyRaw = first(sp.currency);
  const currency =
    currencyRaw === "UZS" || currencyRaw === "USD" ? currencyRaw : undefined;
  const after = first(sp.after) || null;
  const ok = first(sp.ok);
  const err = first(sp.err);

  const now = new Date();

  const [summary, list, managers, revenue] = await Promise.all([
    debtSummary(db, { now }),
    listDebts(db, {
      status: tab === "repaid" ? "REPAID" : "ACTIVE",
      q: q || undefined,
      managerId,
      overdueOnly: tab === "active" ? overdueOnly : false,
      currency,
      cursor: after,
      pageSize: DEBT_PAGE_SIZE,
      now,
    }),
    db.user.findMany({
      where: { role: { in: ["OWNER", "MANAGER"] }, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
      take: 200,
    }),
    loadRevenueByMethod(),
  ]);

  const groups = groupDebtsByClient(list.items);
  const hasMore = list.nextCursor != null;

  const buildHref = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const tabV = over.tab ?? tab;
    if (tabV !== "active") p.set("tab", tabV);
    const qV = over.q !== undefined ? over.q : q;
    if (qV) p.set("q", qV);
    const mV = over.managerId !== undefined ? over.managerId : managerId;
    if (mV) p.set("managerId", mV);
    const oV = over.overdue !== undefined ? over.overdue : overdueOnly ? "1" : "";
    if (oV === "1") p.set("overdue", "1");
    const cV = over.currency !== undefined ? over.currency : currency;
    if (cV) p.set("currency", cV);
    if (over.after) p.set("after", over.after);
    const s = p.toString();
    return "/dolzhniki" + (s ? `?${s}` : "");
  };

  const returnTo = buildHref({});

  const overdueLine = formatCurrencySummaryLine(summary.overdueByCurrency, locale);
  const overdueCount = summary.overdueByCurrency.reduce((n, r) => n + r.count, 0);
  const revenueLines = formatRevenueByMethod(revenue, locale);

  return (
    <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-6">
        <h1 className="text-display font-semibold text-ink">
          {t.title}
        </h1>
      </header>

      {ok && (
        <Alert variant="success" className="mb-4">
          {codeText(t.ok, ok, t.okFallback)}
        </Alert>
      )}
      {err && (
        <Alert variant="danger" className="mb-4">
          {codeText(t.errors, err, t.errFallback)}
        </Alert>
      )}

      {/* Итоги (ТЗ №20 §8 «Должники»): долг по валютам ОТДЕЛЬНО — сум и $
          не складываются. Цифры — уже посчитанные debtSummary. */}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(["UZS", "USD"] as const).map((cur) => {
          const row = summary.activeByCurrency.find((r) => r.currency === cur && r.count > 0);
          return (
            <Card key={cur}>
              <p className="text-xs font-medium text-ink-2">
                {cur === "UZS" ? t.kpiDebtUzs : t.kpiDebtUsd}
              </p>
              <p
                className={
                  "tnum mt-1 text-[28px] font-medium leading-9 " +
                  (row ? "text-carnelian" : "text-ink")
                }
              >
                {row ? formatDebtMoney(row.amount, cur, locale) : "—"}
              </p>
            </Card>
          );
        })}
        <Card>
          <p className="text-xs font-medium text-ink-2">{t.kpiDebtors}</p>
          <p className="tnum mt-1 text-[28px] font-medium leading-9 text-ink">
            {summary.activeDebtorCount}
          </p>
        </Card>
        <Card>
          <p className="text-xs font-medium text-ink-2">{t.kpiOverdue}</p>
          <p className="tnum mt-1 text-sm font-medium text-ink">
            {overdueLine ?? "—"}
          </p>
          {overdueCount > 0 && (
            <p className="mt-0.5 text-xs text-carnelian">
              {t.debtsCount(overdueCount)}
            </p>
          )}
        </Card>
      </div>

      {/* §9.2 revenue by payment method */}
      {revenueLines.length > 0 && (
        <Card className="mb-6">
          <h2 className="text-sm font-semibold text-ink">
            {t.revenueTitle}
          </h2>
          <p className="mt-0.5 text-xs text-ink-2">{t.revenueHint}</p>
          <ul className="mt-2 space-y-1 text-sm text-ink">
            {revenueLines.map((r) => (
              <li key={r.methodRu} className="flex flex-wrap justify-between gap-2">
                <span>{r.label}</span>
                <span className="tnum font-medium text-ink">{r.line}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Tabs
        className="mb-4"
        label={c.tabs}
        items={[
          { href: buildHref({ tab: "active", after: undefined }), label: t.tabActive, active: tab === "active" },
          { href: buildHref({ tab: "repaid", after: undefined, overdue: "" }), label: t.tabRepaid, active: tab === "repaid" },
        ]}
      />

      {/* Filters §9.1 */}
      <Card className="mb-6">
        <form method="get" className="grid grid-cols-2 gap-3 sm:flex sm:flex-row sm:flex-wrap sm:items-end">
          {tab === "repaid" && <input type="hidden" name="tab" value="repaid" />}
          <div className="col-span-2 sm:contents">
          <Field id="q" label={c.client}>
            <input
              id="q"
              name="q"
              type="search"
              defaultValue={q}
              placeholder={t.clientPh}
              className={inputClass}
            />
          </Field>
          </div>
          <Field id="managerId" label={c.manager}>
            <select
              id="managerId"
              name="managerId"
              defaultValue={managerId ?? ""}
              className={inputClass}
            >
              <option value="">{c.all}</option>
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
          <Field id="currency" label={t.currency}>
            <select
              id="currency"
              name="currency"
              defaultValue={currency ?? ""}
              className={inputClass}
            >
              <option value="">{c.all}</option>
              <option value="UZS">{t.som}</option>
              <option value="USD">USD</option>
            </select>
          </Field>
          {tab === "active" && (
            <label className="col-span-2 flex min-h-11 items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                name="overdue"
                value="1"
                defaultChecked={overdueOnly}
                className="h-4 w-4"
              />
              {t.overdueOnly}
            </label>
          )}
          <Button type="submit" size="sm" variant="secondary" className="col-span-2">
            {t.apply}
          </Button>
        </form>
      </Card>

      {list.items.length === 0 ? (
        <EmptyState
          title={tab === "active" ? t.emptyActive : t.emptyRepaid}
        />
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <section key={g.key}>
              {g.debts.length > 1 && (
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-base font-semibold text-ink">
                    {g.customerName}
                    {g.customerContact && (
                      <span className="ml-2 text-sm font-normal text-ink-2">
                        {g.customerContact}
                      </span>
                    )}
                  </h2>
                  <p className="tnum text-sm font-semibold text-ink">
                    {t.totalLine}{" "}
                    {formatCurrencySummaryLine(g.totalsByCurrency, locale) ?? "—"}
                  </p>
                </div>
              )}
              <div className="md:overflow-hidden md:rounded-card md:border md:border-line md:bg-marble">
                <DebtTableHead locale={locale} />
                <ul className="space-y-2 md:space-y-0">
                {g.debts.map((d) => (
                  <DebtCard
                    key={d.id}
                    d={d}
                    tab={tab}
                    returnTo={returnTo}
                    locale={locale}
                  />
                ))}
                </ul>
              </div>
            </section>
          ))}
        </div>
      )}

      {hasMore && list.nextCursor && (
        <div className="mt-6">
          <Link
            href={buildHref({ after: list.nextCursor })}
            className={buttonClass("secondary", "sm")}
          >
            {c.showMore} →
          </Link>
        </div>
      )}
    </main>
  );
}
