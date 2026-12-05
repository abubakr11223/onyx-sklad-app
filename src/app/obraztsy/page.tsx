// TZ №10 — раздел «Образцы»: группировка по клиенту, просрочка, действия.
import type { Metadata } from "next";
import Link from "next/link";
import Tabs from "@/components/ui/Tabs";
import EmptyState from "@/components/ui/EmptyState";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { formatTashkentDate } from "@/lib/datetime";
import { listSamples, sumDepositsByCurrency } from "@/lib/samples";
import { formatDebtMoney, formatCurrencySummaryLine } from "@/lib/debts-ui";
import NoAccess from "@/components/NoAccess";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import Alert from "@/components/ui/Alert";
import { inputClass } from "@/components/ui/Field";
import { DisclosureChevron, summaryClass } from "@/components/ui/Icons";
import { returnSampleAction, extendSampleAction } from "./actions";
import SellSampleForm from "./SellSampleForm";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import obraztsyDict from "@/i18n/obraztsy";
import common from "@/i18n/common";
import salesLabels from "@/i18n/sales-labels";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: obraztsyDict[await getLocale()].metaTitle };
}

const UZS_FMT = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const USD_FMT = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

/** formatDebtMoney (debts-ui, русская «сум») с языком: ru — ровно прежний вывод. */
function depositMoney(amount: string, currency: "UZS" | "USD", locale: Locale): string {
  if (locale === "ru") return formatDebtMoney(amount, currency);
  const n = Number(amount);
  if (!Number.isFinite(n)) return amount;
  return currency === "USD"
    ? `$${USD_FMT.format(n)}`
    : salesLabels[locale].moneyUzs(UZS_FMT.format(n));
}

type SP = Record<string, string | string[] | undefined>;
function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

export default async function ObraztsyPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const caps = await getCapabilities();
  if (!caps.canSell) {
    return (
      <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }
  const sp = await searchParams;
  const locale = await getLocale();
  const t = obraztsyDict[locale];
  const c = common[locale];
  const tab = first(sp.tab) === "closed" ? "closed" : "active";
  const overdueOnly = first(sp.overdue) === "1";
  const ok = first(sp.ok);
  const err = first(sp.err);
  const actorId = await currentActorId();
  const now = new Date();

  const items = await listSamples(db, {
    canSeeAll: caps.canSeeAllClients || caps.canSeeHistory,
    actorId,
    status: tab === "closed" ? "ALL" : "ACTIVE",
    overdueOnly: tab === "active" && overdueOnly,
    now,
    locale,
  });

  const visible =
    tab === "closed"
      ? items.filter((i) => i.status === "RETURNED" || i.status === "SOLD")
      : items.filter((i) => i.status === "ACTIVE");

  const activeAll = await listSamples(db, {
    canSeeAll: caps.canSeeAllClients || caps.canSeeHistory,
    actorId,
    status: "ACTIVE",
    now,
    locale,
  });
  const overdueCount = activeAll.filter((i) => i.overdue).length;
  const depositSum = sumDepositsByCurrency(activeAll);
  const depositLine =
    locale === "ru"
      ? formatCurrencySummaryLine(
          depositSum.map((d) => ({
            currency: d.currency,
            amount: d.amount,
            count: d.count,
          })),
        )
      : depositSum
          .filter((d) => d.count > 0)
          .map((d) => depositMoney(d.amount, d.currency, locale))
          .join("  ·  ") || null;

  // Group by client
  const groups = new Map<string, typeof visible>();
  for (const it of visible) {
    const arr = groups.get(it.clientId) ?? [];
    arr.push(it);
    groups.set(it.clientId, arr);
  }

  return (
    <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-display font-semibold text-ink">{t.title}</h1>
        {/* U2-C — выдача образца живёт здесь (раньше — галочка в «Продаже»). */}
        <Link href="/obraztsy/vydat" className={buttonClass("primary", "md")}>
          {t.issueCta}
        </Link>
      </header>

      {ok && (
        <Alert variant="success" title={t.doneTitle} className="mb-3">
          {/* Unknown ok code — never empty green banner (silent success class). */}
          {t.ok[ok] ?? t.okUnknown}
        </Alert>
      )}
      {err && (
        <Alert variant="danger" title={c.error} className="mb-3">
          {/* Actions send full RU message (encodeURIComponent); never a bare code. */}
          {(() => {
            try {
              return decodeURIComponent(err);
            } catch {
              return err || t.errFallback;
            }
          })()}
        </Alert>
      )}

      <Card className="mb-4">
        <dl className="grid grid-cols-3 gap-3">
          <div>
            <dt className="text-xs font-medium text-ink-2">{t.kpiActive}</dt>
            <dd className="tnum mt-1 text-[28px] font-medium leading-9 text-ink">{activeAll.length}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-ink-2">{t.kpiOverdue}</dt>
            <dd
              className={
                "tnum mt-1 text-[28px] font-medium leading-9 " +
                (overdueCount > 0 ? "text-carnelian" : "text-ink")
              }
            >
              {overdueCount}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-ink-2">{t.kpiDeposits}</dt>
            <dd className="tnum mt-1 text-sm font-medium text-ink">{depositLine ?? "—"}</dd>
          </div>
        </dl>
      </Card>

      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b border-line">
        <Tabs
          underline={false}
          label={c.tabs}
          items={[
            { href: "/obraztsy", label: t.tabActive, active: tab === "active" },
            { href: "/obraztsy?tab=closed", label: t.tabClosed, active: tab === "closed" },
          ]}
        />
        {tab === "active" && (
          <Link
            href={overdueOnly ? "/obraztsy" : "/obraztsy?overdue=1"}
            aria-current={overdueOnly ? "page" : undefined}
            className={
              "flex min-h-11 items-center text-sm hover:underline desk:min-h-10 " +
              (overdueOnly ? "font-semibold text-ink" : "text-honey-ink")
            }
          >
            {t.onlyOverdue}
          </Link>
        )}
      </div>

      {groups.size === 0 ? (
        tab === "closed" ? (
          <EmptyState title={t.emptyClosed} />
        ) : (
          <EmptyState
            title={t.emptyActive}
            action={
              <Link href="/obraztsy/vydat" className={buttonClass("secondary", "sm")}>
                {t.issueCta}
              </Link>
            }
          >
            {t.emptyHint}
          </EmptyState>
        )
      ) : (
        <div className="flex flex-col gap-4">
          {[...groups.entries()].map(([clientId, list]) => (
            <section key={clientId}>
              <h2 className="mb-2 text-base font-semibold text-ink">
                <Link
                  href={`/klienty/${clientId}`}
                  className="text-ink hover:text-honey-ink hover:underline"
                >
                  {list[0].clientName}
                </Link>{" "}
                <span className="text-sm font-normal text-ink-2">
                  {list[0].clientPhone}
                </span>
              </h2>
              <ul className="flex flex-col gap-2">
                {list.map((s) => (
                  <li
                    key={s.id}
                    className={
                      "rounded-card border bg-marble p-4 text-sm " +
                      (s.overdue ? "border-carnelian-line" : "border-line")
                    }
                  >
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-semibold text-ink">{s.stoneLabel}</span>
                      <span className="flex flex-wrap gap-1">
                        {s.awaitsWarehouse && s.status === "ACTIVE" && (
                          <Badge variant="warning">
                            {t.awaitsWarehouse}
                          </Badge>
                        )}
                        {s.overdue && (
                          <Badge variant="danger">{t.overdue}</Badge>
                        )}
                        {s.status !== "ACTIVE" && (
                          <Badge variant="neutral">
                            {s.status === "SOLD" ? t.sold : t.returned}
                          </Badge>
                        )}
                      </span>
                    </div>
                    <p className="mt-1 text-ink-2">
                      {t.issuedLine(formatTashkentDate(s.issuedAt))}{" "}
                      <span className={s.overdue ? "font-medium text-carnelian" : "text-ink"}>
                        {formatTashkentDate(s.returnDueDate)}
                      </span>
                      {s.depositAmount && s.depositCurrency && (
                        <>
                          {t.deposit}
                          <span className="tnum font-medium text-ink">
                            {depositMoney(s.depositAmount, s.depositCurrency, locale)}
                          </span>
                        </>
                      )}
                    </p>
                    {s.locationNote && (
                      <p className="text-xs text-ink-2">{t.where(s.locationNote)}</p>
                    )}
                    {s.comment && (
                      <p className="text-xs text-ink-2">{s.comment}</p>
                    )}
                    {caps.canSeeAllClients && (
                      <p className="text-xs text-ink-2">
                        {t.manager(s.managerName)}
                      </p>
                    )}
                    {s.status === "ACTIVE" && (
                      <div className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
                        <form action={returnSampleAction}>
                          <input type="hidden" name="sampleId" value={s.id} />
                          <SubmitButton size="md" variant="secondary">
                            {t.returnedBtn}
                          </SubmitButton>
                        </form>
                        {/* U2-C — продление и продажа свёрнуты: на телефоне
                            карточка не тянется на экран, нужное — в один тап. */}
                        <details className="group">
                          <summary
                            className={`${summaryClass} min-h-11 w-fit text-sm font-medium text-honey-ink desk:min-h-9`}
                          >
                            {t.extendBtn}
                            <DisclosureChevron />
                          </summary>
                          <form
                            action={extendSampleAction}
                            className="mt-2 flex flex-wrap items-end gap-2"
                          >
                            <input type="hidden" name="sampleId" value={s.id} />
                            <label className="min-w-0 flex-1 text-xs font-medium text-ink-2 sm:flex-none">
                              {t.extendTo}
                              <input
                                type="date"
                                name="returnDueDate"
                                required
                                className={inputClass + " mt-1"}
                              />
                            </label>
                            <SubmitButton size="md" variant="secondary">
                              {t.extendSave}
                            </SubmitButton>
                          </form>
                        </details>
                        <details className="group">
                          <summary
                            className={`${summaryClass} min-h-11 w-fit text-sm font-medium text-honey-ink desk:min-h-9`}
                          >
                            {t.sellTitle}
                            <DisclosureChevron />
                          </summary>
                          <div className="mt-2">
                            {/* W1-T2: клиентская форма — useActionState, ввод не
                                теряется при ошибке, цена парсится как в SaleForm. */}
                            <SellSampleForm sampleId={s.id} />
                          </div>
                        </details>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

    </main>
  );
}
