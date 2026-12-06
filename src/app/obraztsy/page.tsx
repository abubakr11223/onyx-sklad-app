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
import Badge, { chipClass } from "@/components/ui/Badge";
import PageHeader from "@/components/ui/PageHeader";
import Kpi from "@/components/ui/Kpi";
import { ListRow, ListSection } from "@/components/ui/List";
import SheetRow from "@/app/prodazha/_ui/SheetRow";
import { BlockRow, FormRow, rowInputClass } from "@/app/prodazha/_ui/rows";
import salesUi from "@/i18n/sales-ui";
import { buttonClass } from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import Alert from "@/components/ui/Alert";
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
      <main className="mx-auto w-full max-w-[760px] p-4 pb-12 md:p-6 xl:max-w-[1200px] xl:p-8">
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

  const ui = salesUi[locale];

  return (
    <main className="mx-auto w-full max-w-[760px] p-4 pb-12 md:p-6 xl:max-w-[1200px] xl:p-8">
      {/* U2-C — выдача образца живёт здесь (раньше — галочка в «Продаже»). */}
      <PageHeader
        title={t.title}
        actions={
          <Link href="/obraztsy/vydat" className={buttonClass("primary", "md")}>
            {t.issueCta}
          </Link>
        }
      />

      {ok && (
        <Alert variant="success" title={t.doneTitle} className="mb-4">
          {/* Unknown ok code — never empty green banner (silent success class). */}
          {t.ok[ok] ?? t.okUnknown}
        </Alert>
      )}
      {err && (
        <Alert variant="danger" title={c.error} className="mb-4">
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

      {/* F2-B — итоги ячейками iOS (kit Kpi). */}
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Kpi label={t.kpiActive} line={activeAll.length} />
        <Kpi label={t.kpiOverdue} line={overdueCount} danger={overdueCount > 0} />
        <Kpi label={t.kpiDeposits} line={depositLine} className="col-span-2 md:col-span-1" />
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-3">
        <Tabs
          underline={false}
          label={c.tabs}
          className="min-w-0 flex-1 md:max-w-[360px] md:flex-none"
          items={[
            { href: "/obraztsy", label: t.tabActive, active: tab === "active" },
            { href: "/obraztsy?tab=closed", label: t.tabClosed, active: tab === "closed" },
          ]}
        />
        {tab === "active" && (
          <Link
            href={overdueOnly ? "/obraztsy" : "/obraztsy?overdue=1"}
            aria-current={overdueOnly ? "page" : undefined}
            className={chipClass(overdueOnly, "min-h-11 desk:min-h-9")}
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
              <Link href="/obraztsy/vydat" className={buttonClass("secondary", "md")}>
                {t.issueCta}
              </Link>
            }
          >
            {t.emptyHint}
          </EmptyState>
        )
      ) : (
        <div className="xl:grid xl:grid-cols-2 xl:items-start xl:gap-x-8">
          {[...groups.entries()].map(([clientId, list]) => (
            <ListSection
              key={clientId}
              id={`client-${clientId}`}
              title={
                <Link
                  href={`/klienty/${clientId}`}
                  className="inline-flex min-h-11 items-center text-ink active:opacity-60 desk:min-h-0 desk:hover:text-honey-ink"
                >
                  {list[0].clientName}
                </Link>
              }
              titleAfter={<span className="tnum text-ink-2">{list[0].clientPhone}</span>}
            >
              {list.map((s) => {
                const dep =
                  s.depositAmount && s.depositCurrency
                    ? depositMoney(s.depositAmount, s.depositCurrency, locale)
                    : null;
                return (
                  <SheetRow
                    key={s.id}
                    anchorId={`sample-${s.id}`}
                    tone={s.overdue ? "danger" : "default"}
                    title={<span className="font-medium">{s.stoneLabel}</span>}
                    subtitle={
                      <>
                        {t.issuedLine(formatTashkentDate(s.issuedAt))}{" "}
                        <span className={s.overdue ? "font-medium text-carnelian" : "text-ink"}>
                          {formatTashkentDate(s.returnDueDate)}
                        </span>
                        {dep && (
                          <>
                            {t.deposit}
                            <span className="tnum font-medium text-ink">{dep}</span>
                          </>
                        )}
                      </>
                    }
                    after={
                      s.overdue ? (
                        <Badge variant="danger">{t.overdue}</Badge>
                      ) : s.status !== "ACTIVE" ? (
                        <Badge variant="neutral">{s.status === "SOLD" ? t.sold : t.returned}</Badge>
                      ) : s.awaitsWarehouse ? (
                        <Badge variant="warning">{t.awaitsWarehouse}</Badge>
                      ) : undefined
                    }
                    sheetTitle={s.stoneLabel}
                  >
                    <ListSection as="div">
                      <ListRow header={c.client} title={s.clientName} subtitle={s.clientPhone || undefined} />
                      <ListRow header={ui.issued} title={<span className="tnum">{formatTashkentDate(s.issuedAt)}</span>} />
                      <ListRow
                        header={ui.due}
                        title={
                          <span className={"tnum " + (s.overdue ? "text-carnelian" : "")}>
                            {formatTashkentDate(s.returnDueDate)}
                          </span>
                        }
                        after={s.overdue ? <Badge variant="danger">{t.overdue}</Badge> : undefined}
                      />
                      {dep && <ListRow header={ui.deposit} title={<span className="tnum">{dep}</span>} />}
                      {s.locationNote && <ListRow header={ui.where} title={s.locationNote} />}
                      {s.comment && <ListRow header={c.comment} title={s.comment} />}
                      {caps.canSeeAllClients && <ListRow header={ui.manager} title={s.managerName} />}
                      {(s.awaitsWarehouse && s.status === "ACTIVE") || s.status !== "ACTIVE" ? (
                        <ListRow
                          header={ui.status}
                          title={
                            s.status !== "ACTIVE"
                              ? s.status === "SOLD"
                                ? t.sold
                                : t.returned
                              : t.awaitsWarehouse
                          }
                        />
                      ) : null}
                    </ListSection>
                    {s.status === "ACTIVE" && (
                      <>
                        <form action={returnSampleAction} className="mb-6">
                          <input type="hidden" name="sampleId" value={s.id} />
                          <SubmitButton size="lg" variant="primary" className="w-full">
                            {t.returnedBtn}
                          </SubmitButton>
                        </form>
                        <form action={extendSampleAction}>
                          <input type="hidden" name="sampleId" value={s.id} />
                          <ListSection as="div" title={t.extendBtn}>
                            <FormRow label={t.extendTo} htmlFor={`ext-${s.id}`} required>
                              <input
                                id={`ext-${s.id}`}
                                type="date"
                                name="returnDueDate"
                                required
                                className={rowInputClass}
                              />
                            </FormRow>
                            <BlockRow>
                              <SubmitButton size="md" variant="secondary" className="w-full">
                                {t.extendSave}
                              </SubmitButton>
                            </BlockRow>
                          </ListSection>
                        </form>
                        {/* W1-T2: клиентская форма — useActionState, ввод не
                            теряется при ошибке, цена парсится как в SaleForm. */}
                        <SellSampleForm sampleId={s.id} />
                      </>
                    )}
                  </SheetRow>
                );
              })}
            </ListSection>
          ))}
        </div>
      )}
    </main>
  );
}
