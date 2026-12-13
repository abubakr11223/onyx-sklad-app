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
import Badge from "@/components/ui/Badge";
import Button, { buttonClass } from "@/components/ui/Button";
import ActionForm, { ActionFormSubmit } from "@/components/ActionForm";
import Alert from "@/components/ui/Alert";
import PageHeader from "@/components/ui/PageHeader";
import Kpi from "@/components/ui/Kpi";
import { ListRow, ListSection } from "@/components/ui/List";
import SheetRow from "@/app/prodazha/_ui/SheetRow";
import {
  BlockRow,
  FilterDisclosure,
  FormRow,
  RadioRow,
  RowSelect,
  SearchIconSlot,
  rowInputClass,
  rowSelectClass,
  searchInputClass,
} from "@/app/prodazha/_ui/rows";
import { moneyInputValue } from "@/lib/money";
import salesUi from "@/i18n/sales-ui";
import { addDebtPaymentAction } from "./actions";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import dolzhniki from "@/i18n/dolzhniki";
import common from "@/i18n/common";
import { pageSizeFor } from "@/lib/device";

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

/** Форма платежа по долгу (ТЗ №20 A §2.3). F2-B — строки-поля iOS в листе долга. */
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
  const ui = salesUi[locale];
  const idp = `pay-${d.id}`;
  return (
    <ActionForm action={addDebtPaymentAction} offlineKind="debtPay">
      <input type="hidden" name="debtId" value={d.id} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <ListSection as="div" title={ui.acceptPayment}>
        <FormRow label={t.sum} htmlFor={`${idp}-amount`} required>
          {/* по умолчанию весь остаток — полное погашение в один тап */}
          <input
            id={`${idp}-amount`}
            name="amount"
            inputMode="decimal"
            defaultValue={moneyInputValue(d.remaining)}
            className={rowInputClass}
            required
          />
        </FormRow>
        <FormRow label={t.method} htmlFor={`${idp}-method`}>
          <RowSelect>
            <select id={`${idp}-method`} name="method" className={rowSelectClass} defaultValue="CASH">
              {PAY_METHODS.map((m) => (
                <option key={m} value={m}>
                  {t.payMethod[m]}
                </option>
              ))}
            </select>
          </RowSelect>
        </FormRow>
        <FormRow label={common[locale].date} htmlFor={`${idp}-date`} required>
          <input
            id={`${idp}-date`}
            type="date"
            name="paidAt"
            defaultValue={todayTashkentISO()}
            // не раньше дня продажи и не позже сегодня (сервер проверяет то же)
            min={todayTashkentISO(d.sale.soldAt)}
            max={todayTashkentISO()}
            className={rowInputClass}
            required
          />
        </FormRow>
        <BlockRow>
          <ActionFormSubmit size="lg" variant="primary" className="w-full">
            {t.addPayment}
          </ActionFormSubmit>
        </BlockRow>
      </ListSection>
      {d.clientId && (
        <ListSection as="div">
          <ListRow
            href={`/dolzhniki/klient/${d.clientId}?currency=${d.currency}`}
            title={<span className="text-honey-ink">{t.payAllDebts}</span>}
            chevron
          />
        </ListSection>
      )}
    </ActionForm>
  );
}

/** История платежей по долгу (ТЗ №20 A §2.3). */
function DebtPayments({ d, locale }: { d: DebtListItem; locale: Locale }) {
  const t = dolzhniki[locale];
  if (d.payments.length === 0) return null;
  return (
    <ListSection as="div" title={t.payments}>
      {d.payments.map((p, i) => (
        <ListRow
          key={i}
          title={<span className="tnum">{formatDebtMoney(p.amount, d.currency, locale)}</span>}
          subtitle={`${t.payMethod[p.method as PayMethod] ?? p.method} · ${p.receivedByName}`}
          after={<span className="tnum text-[15px]">{formatTashkentDate(p.paidAt)}</span>}
        />
      ))}
    </ListSection>
  );
}

/**
 * Строка долга (F2-B): клиент/покупка, срок, сумма справа; тап — лист с
 * подробностями, платежами и формой «Принять оплату». id «debt-<id>» —
 * якорь ссылок из Telegram-напоминаний (ТЗ №20 D, lib/debt-reminders):
 * открывает лист сразу.
 */
function DebtRow({
  d,
  tab,
  returnTo,
  locale,
  inGroup,
}: {
  d: DebtListItem;
  tab: string;
  returnTo: string;
  locale: Locale;
  /** Клиент уже в заголовке группы — строка начинается с покупки. */
  inGroup: boolean;
}) {
  const t = dolzhniki[locale];
  const c = common[locale];
  const ui = salesUi[locale];
  const money = (amount: string) => formatDebtMoney(amount, d.currency, locale);
  const purchase = formatDebtPurchase(d.sale, locale);
  const partlyPaid = d.status === "ACTIVE" && d.payments.length > 0;
  return (
    <SheetRow
      anchorId={`debt-${d.id}`}
      title={<span className="font-medium">{inGroup ? purchase : d.sale.customerName}</span>}
      subtitle={
        <>
          {!inGroup && <span className="block">{purchase}</span>}
          <span className="tnum">
            {t.soldOn(formatTashkentDate(d.sale.soldAt))}
            {d.dueDate && <> · {t.dueOn(formatTashkentDate(d.dueDate))}</>}
          </span>
          {d.overdue && (
            <Badge variant="danger" className="ms-1.5 align-middle">
              {t.overdue}
            </Badge>
          )}
          {tab === "repaid" && d.repaidAt && (
            <span className="block text-malachite">
              {t.repaidOn(formatTashkentDate(d.repaidAt))}
              {d.repaidAmount && <> · {money(d.repaidAmount)}</>}
            </span>
          )}
        </>
      }
      after={
        <span className="flex flex-col items-end leading-tight">
          <span className={"tnum font-semibold " + (tab === "repaid" ? "text-ink" : "text-carnelian")}>
            {money(partlyPaid ? d.remaining : d.amount)}
          </span>
          {partlyPaid && (
            <span className="tnum text-[13px] text-ink-3 line-through">{money(d.amount)}</span>
          )}
        </span>
      }
      sheetTitle={d.sale.customerName}
    >
      <ListSection as="div">
        <ListRow header={c.client} title={d.sale.customerName} subtitle={d.sale.customerContact ?? undefined} />
        <ListRow header={ui.purchase} title={purchase} />
        <ListRow header={ui.sold} title={<span className="tnum">{formatTashkentDate(d.sale.soldAt)}</span>} />
        {d.dueDate && (
          <ListRow
            header={ui.dueDate}
            title={
              <span className={"tnum " + (d.overdue ? "text-carnelian" : "")}>
                {formatTashkentDate(d.dueDate)}
              </span>
            }
            after={d.overdue ? <Badge variant="danger">{t.overdue}</Badge> : undefined}
          />
        )}
        <ListRow
          header={t.colAmount}
          title={<span className="tnum font-semibold text-carnelian">{money(d.amount)}</span>}
        />
        {partlyPaid && (
          <ListRow
            header={ui.remainingTitle}
            title={<span className="tnum font-semibold">{money(d.remaining)}</span>}
          />
        )}
        {tab === "repaid" && d.repaidAt && (
          <ListRow
            header={ui.status}
            title={
              <span className="text-malachite">
                {t.repaidOn(formatTashkentDate(d.repaidAt))}
                {d.repaidAmount && <> · {money(d.repaidAmount)}</>}
              </span>
            }
          />
        )}
        {d.comment && <ListRow header={c.comment} title={d.comment} />}
        <ListRow header={c.manager} title={d.sale.managerName} />
      </ListSection>
      <DebtPayments d={d} locale={locale} />
      {tab === "active" && d.status === "ACTIVE" && (
        <DebtPaymentForm d={d} returnTo={returnTo} locale={locale} />
      )}
    </SheetRow>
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
      <main className="mx-auto w-full max-w-[760px] p-4 pb-12 md:p-6 xl:max-w-[1200px] xl:p-8">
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
      pageSize: await pageSizeFor(DEBT_PAGE_SIZE, 12),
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

  const ui = salesUi[locale];
  const overdueLine = formatCurrencySummaryLine(summary.overdueByCurrency, locale);
  const overdueCount = summary.overdueByCurrency.reduce((n, r) => n + r.count, 0);
  const revenueLines = formatRevenueByMethod(revenue, locale);
  // Крупная цифра KPI (28px) в половине ширины вмещает ~10 знаков: длинные
  // суммы («143 380 000 сум») ставим карточками во всю ширину, а не режем.
  const kpiWide = [
    ...summary.activeByCurrency.filter((r) => r.count > 0).map((r) => formatDebtMoney(r.amount, r.currency, locale)),
    ...(overdueLine ?? "").split("  ·  "),
  ].some((x) => x.length > 10);

  const filterCount = [managerId, currency, tab === "active" && overdueOnly ? "1" : ""].filter(Boolean).length;
  const anyFilter = filterCount > 0 || q !== "";

  return (
    <main className="mx-auto w-full max-w-[760px] p-4 pb-12 md:p-6 xl:max-w-[1200px] xl:p-8">
      <PageHeader title={t.title} />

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

      {/* F2-B — ≥1280: справа колонка итогов, слева список. Телефон/планшет:
          итоги → выручка → вкладки → фильтр → список (как было). */}
      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start xl:gap-x-8">
        <div className="xl:sticky xl:top-6 xl:col-start-2 xl:row-start-1">
          {/* Итоги (ТЗ №20 §8 «Должники»): долг по валютам ОТДЕЛЬНО — сум и $
              не складываются. Цифры — уже посчитанные debtSummary. */}
          <div
            className={
              "mb-6 grid gap-3 " +
              (kpiWide ? "grid-cols-1 md:grid-cols-2 xl:grid-cols-1" : "grid-cols-2 md:grid-cols-4 xl:grid-cols-2")
            }
          >
            {(["UZS", "USD"] as const).map((cur) => {
              const row = summary.activeByCurrency.find((r) => r.currency === cur && r.count > 0);
              return (
                <Kpi
                  key={cur}
                  label={cur === "UZS" ? t.kpiDebtUzs : t.kpiDebtUsd}
                  line={row ? formatDebtMoney(row.amount, cur, locale) : null}
                  danger={Boolean(row)}
                />
              );
            })}
            <Kpi label={t.kpiDebtors} line={summary.activeDebtorCount} />
            <Kpi
              label={t.kpiOverdue}
              line={overdueLine}
              danger={overdueCount > 0}
              hint={overdueCount > 0 ? t.debtsCount(overdueCount) : undefined}
            />
          </div>

          {/* §9.2 revenue by payment method */}
          {revenueLines.length > 0 && (
            <ListSection title={t.revenueTitle} footer={t.revenueHint}>
              {revenueLines.map((r) => (
                <ListRow
                  key={r.methodRu}
                  title={r.label}
                  after={
                    <span className="tnum flex flex-col items-end whitespace-nowrap text-[15px] font-medium text-ink">
                      {r.line.split("  ·  ").map((part) => (
                        <span key={part}>{part}</span>
                      ))}
                    </span>
                  }
                />
              ))}
            </ListSection>
          )}
        </div>

        <div className="min-w-0 xl:col-start-1 xl:row-start-1">
          <Tabs
            className="mb-4"
            label={c.tabs}
            items={[
              { href: buildHref({ tab: "active", after: undefined }), label: t.tabActive, active: tab === "active" },
              { href: buildHref({ tab: "repaid", after: undefined, overdue: "" }), label: t.tabRepaid, active: tab === "repaid" },
            ]}
          />

          {/* Filters §9.1 — поиск iOS + свёрнутые «Фильтры». */}
          <form method="get" role="search">
            {tab === "repaid" && <input type="hidden" name="tab" value="repaid" />}
            <div className="relative mb-2">
              <SearchIconSlot />
              <input
                id="q"
                name="q"
                type="search"
                defaultValue={q}
                aria-label={c.client}
                placeholder={t.clientPh}
                className={searchInputClass}
              />
            </div>
            <FilterDisclosure title={ui.filters} open={filterCount > 0} count={filterCount}>
              <FormRow label={c.manager} htmlFor="managerId">
                <RowSelect>
                  <select id="managerId" name="managerId" defaultValue={managerId ?? ""} className={rowSelectClass}>
                    <option value="">{c.all}</option>
                    {managers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </RowSelect>
              </FormRow>
              <FormRow label={t.currency} htmlFor="currency">
                <RowSelect>
                  <select id="currency" name="currency" defaultValue={currency ?? ""} className={rowSelectClass}>
                    <option value="">{c.all}</option>
                    <option value="UZS">{t.som}</option>
                    <option value="USD">USD</option>
                  </select>
                </RowSelect>
              </FormRow>
              {tab === "active" && (
                <RadioRow type="checkbox" name="overdue" value="1" defaultChecked={overdueOnly} label={t.overdueOnly} />
              )}
              <BlockRow className="flex gap-2">
                <Button type="submit" size="md" variant="primary" className="flex-1">
                  {t.apply}
                </Button>
                {anyFilter && (
                  <Link
                    href={buildHref({ q: "", managerId: "", currency: "", overdue: "", after: undefined })}
                    className={buttonClass("ghost", "md")}
                  >
                    {c.reset}
                  </Link>
                )}
              </BlockRow>
            </FilterDisclosure>
          </form>

          {list.items.length === 0 ? (
            <EmptyState title={tab === "active" ? t.emptyActive : t.emptyRepaid} />
          ) : (
            groups.map((g) => (
              <ListSection
                key={g.key}
                className={g.debts.length > 1 ? "" : "mb-3"}
                title={
                  g.debts.length > 1 ? (
                    <>
                      {g.customerName}
                      {g.customerContact && (
                        <span className="block whitespace-nowrap text-[15px] font-normal text-ink-2">
                          {g.customerContact}
                        </span>
                      )}
                    </>
                  ) : undefined
                }
                titleAfter={
                  g.debts.length > 1 ? (
                    <span className="tnum flex flex-col items-end whitespace-nowrap font-semibold text-ink">
                      {(formatCurrencySummaryLine(g.totalsByCurrency, locale) ?? "—")
                        .split("  ·  ")
                        .map((part, i) => (
                          <span key={part}>{i === 0 ? `${t.totalLine} ${part}` : part}</span>
                        ))}
                    </span>
                  ) : undefined
                }
              >
                {g.debts.map((d) => (
                  <DebtRow
                    key={d.id}
                    d={d}
                    tab={tab}
                    returnTo={returnTo}
                    locale={locale}
                    inGroup={g.debts.length > 1}
                  />
                ))}
              </ListSection>
            ))
          )}

          {hasMore && list.nextCursor && (
            <div className="mt-6 flex justify-center">
              <Link href={buildHref({ after: list.nextCursor })} className={buttonClass("secondary", "md")}>
                {c.showMore}
              </Link>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
