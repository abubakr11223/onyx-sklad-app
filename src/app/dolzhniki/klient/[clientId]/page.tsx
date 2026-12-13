// ТЗ №20 A §2.4 — «Внести платёж клиента»: клиент приносит одну сумму, а
// долгов у него несколько. Система раскладывает её от самого старого долга к
// новому и показывает раскладку ДО сохранения; менеджер может её поправить.
// Только долги в одной валюте (сум и $ не смешиваются).
import { formatMoneyCents as formatMoneyCentsShared, moneyInputValue } from "@/lib/money";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { currentActorId, getCapabilities } from "@/lib/session";
import { formatTashkentDate, todayTashkentISO } from "@/lib/datetime";
import {
  loadClientOpenDebts,
  planClientPayment,
  toCents,
  PAY_METHODS,
  type PayCurrency,
} from "@/lib/payments";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import ActionForm, { ActionFormSubmit } from "@/components/ActionForm";
import PageHeader from "@/components/ui/PageHeader";
import Tabs from "@/components/ui/Tabs";
import BottomActionBar from "@/components/ui/BottomActionBar";
import { ListRow, ListSection } from "@/components/ui/List";
import { BlockRow, FormRow, RowSelect, rowInputClass, rowSelectClass } from "@/app/prodazha/_ui/rows";
import common from "@/i18n/common";
import salesUi from "@/i18n/sales-ui";
import { applyClientPaymentAction } from "../../actions";
import { getLocale } from "@/lib/i18n/server";
import dolzhniki from "@/i18n/dolzhniki";

export async function generateMetadata(): Promise<Metadata> {
  return { title: dolzhniki[await getLocale()].client.metaTitle };
}
export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

export default async function ClientPaymentPage({
  params,
  searchParams,
}: {
  params: Promise<{ clientId: string }>;
  searchParams: Promise<SP>;
}) {
  const caps = await getCapabilities();
  const actorId = await currentActorId();
  if (!actorId || (!caps.canSeeDebts && !caps.canSell)) {
    return (
      <main className="mx-auto w-full max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }
  const locale = await getLocale();
  const td = dolzhniki[locale];
  const t = td.client;
  const ui = salesUi[locale];
  const { clientId } = await params;
  const sp = await searchParams;
  const currency: PayCurrency = first(sp.currency) === "USD" ? "USD" : "UZS";
  const formatMoneyCents = (cents: number, cur: PayCurrency) =>
    formatMoneyCentsShared(cents, cur, locale);
  const totalRaw = first(sp.total).replace(/\s/g, "").replace(",", ".");
  const total = totalRaw ? Number(totalRaw) : null;
  const err = first(sp.err);

  const client = await db.client.findUnique({
    where: { id: clientId },
    select: { id: true, name: true, phone: true },
  });
  // Владелец — все долги клиента; менеджер — только по своим продажам.
  const debts = client
    ? await loadClientOpenDebts(db, {
        clientId,
        currency,
        managerId: caps.canSeeDebts ? null : actorId,
      })
    : [];
  const totalDebt = debts.reduce((s, d) => s + d.remainingCents, 0);
  const plan =
    total !== null && Number.isFinite(total) ? planClientPayment(debts, toCents(total), locale) : null;
  const planned = new Map(
    plan && plan.ok ? plan.lines.map((l) => [l.debtId, l.amountCents]) : [],
  );

  // F2-B — iOS: большой заголовок (клиент — подписью), валюта — сегменты,
  // сумма и раскладка — строки-поля, «Внести платёж» — липкая панель.
  return (
    <main className="mx-auto w-full max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
      <PageHeader title={t.title} subtitle={client ? `${client.name} · ${client.phone}` : undefined} />
      {!client ? (
        <Alert variant="danger" title={t.notFound} />
      ) : (
        <>
          <Tabs
            label={ui.currencyTitle}
            className="mb-5"
            items={(["UZS", "USD"] as const).map((c) => ({
              href: `?currency=${c}`,
              label: c === "UZS" ? t.curSom : "$",
              active: c === currency,
            }))}
          />

          {err && (
            <Alert variant="danger" title={t.errTitle} className="mb-4">
              <p>{err}</p>
            </Alert>
          )}

          {debts.length === 0 ? (
            <ListSection as="div">
              <ListRow title={<span className="text-ink-2">{t.noDebts}</span>} />
            </ListSection>
          ) : (
            <>
              {/* Шаг 1 — сумма: раскладка считается от старого долга к новому. */}
              <form method="get">
                <input type="hidden" name="currency" value={currency} />
                <ListSection
                  as="div"
                  title={ui.clientPayTitle}
                  footer={
                    plan && !plan.ok ? (
                      <span className="font-medium text-carnelian">{plan.message}</span>
                    ) : (
                      <span className="tnum">{t.summary(debts.length, formatMoneyCents(totalDebt, currency))}</span>
                    )
                  }
                >
                  <FormRow label={t.brought} htmlFor="cp-total" required>
                    <input
                      id="cp-total"
                      name="total"
                      inputMode="decimal"
                      defaultValue={total !== null && Number.isFinite(total) ? moneyInputValue(total) : first(sp.total)}
                      aria-invalid={plan && !plan.ok ? true : undefined}
                      className={rowInputClass}
                      required
                    />
                  </FormRow>
                  <BlockRow>
                    <Button type="submit" variant="secondary" size="md" className="w-full">
                      {t.allocate}
                    </Button>
                  </BlockRow>
                </ListSection>
              </form>

              {/* Шаг 2 — раскладка (можно поправить) и сохранение. */}
              {plan && plan.ok && (
                <ActionForm action={applyClientPaymentAction} errorTitle={t.errTitle} offlineKind="clientPay">
                  <input type="hidden" name="clientId" value={clientId} />
                  <input type="hidden" name="currency" value={currency} />
                  <ListSection
                    as="div"
                    title={ui.allocateTitle}
                    footer={plan.lines
                      .map(
                        (l) =>
                          `${formatTashkentDate(debts.find((d) => d.debtId === l.debtId)!.soldAt)} — ${formatMoneyCents(l.amountCents, currency)} ${l.leftCents === 0 ? t.closed : t.left(formatMoneyCents(l.leftCents, currency))}`,
                      )
                      .join(" · ")}
                  >
                    {debts.map((d) => (
                      <FormRow
                        key={d.debtId}
                        label={t.debtRow(
                          formatTashkentDate(d.soldAt),
                          formatMoneyCents(d.remainingCents, currency),
                        )}
                        htmlFor={`alloc-${d.debtId}`}
                      >
                        <input
                          id={`alloc-${d.debtId}`}
                          name={`alloc_${d.debtId}`}
                          inputMode="decimal"
                          aria-label={t.amountAria(formatTashkentDate(d.soldAt))}
                          defaultValue={moneyInputValue((planned.get(d.debtId) ?? 0) / 100) || "0"}
                          className={rowInputClass}
                        />
                      </FormRow>
                    ))}
                  </ListSection>
                  <ListSection as="div">
                    <FormRow label={td.method} htmlFor="cp-method">
                      <RowSelect>
                        <select id="cp-method" name="method" className={rowSelectClass} defaultValue="CASH">
                          {PAY_METHODS.map((m) => (
                            <option key={m} value={m}>
                              {td.payMethod[m]}
                            </option>
                          ))}
                        </select>
                      </RowSelect>
                    </FormRow>
                    <FormRow label={common[locale].date} htmlFor="cp-date">
                      <input
                        id="cp-date"
                        type="date"
                        name="paidAt"
                        defaultValue={todayTashkentISO()}
                        max={todayTashkentISO()}
                        className={rowInputClass}
                      />
                    </FormRow>
                  </ListSection>
                  <BottomActionBar>
                    <ActionFormSubmit size="lg" className="flex-1">
                      {td.addPayment}
                    </ActionFormSubmit>
                  </BottomActionBar>
                </ActionForm>
              )}
            </>
          )}
        </>
      )}
    </main>
  );
}
