// TZ №10+11 §7 — карточка объекта + «отметить завершённым».

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { formatTashkentDate } from "@/lib/datetime";
import {
  formatMoneyLineLoc,
  formatMoneyLoc,
  formatVolumeLine,
  getSiteDirectoryCard,
} from "@/lib/clients-directory";
import { getLocale } from "@/lib/i18n/server";
import { numberLocale } from "@/lib/i18n/locale";
import common from "@/i18n/common";
import klienty from "@/i18n/klienty";
import obekty from "@/i18n/obekty";
import NoAccess from "@/components/NoAccess";
import Badge from "@/components/ui/Badge";
import PageHeader from "@/components/ui/PageHeader";
import EmptyState from "@/components/ui/EmptyState";
import BottomActionBar from "@/components/ui/BottomActionBar";
import { ListRow, ListSection, sectionTitleClass } from "@/components/ui/List";
import { FORM_MAIN, RichRow } from "@/app/_ui-office/ios";
import office from "@/i18n/office";
import SubmitButton from "@/components/ui/SubmitButton";
import Alert from "@/components/ui/Alert";
import { completeSiteAction } from "../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: obekty[await getLocale()].cardMetaTitle };
}

type SP = Record<string, string | string[] | undefined>;
function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}


export default async function SiteCardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SP>;
}) {
  const caps = await getCapabilities();
  if (!caps.canSeeClients) {
    return (
      <main className={FORM_MAIN}>
        <NoAccess />
      </main>
    );
  }

  const { id } = await params;
  const sp = await searchParams;
  const locale = await getLocale();
  const o = obekty[locale];
  const k = klienty[locale];
  const c = common[locale];
  const OK_MSG: Record<string, string> = o.ok;
  const ERR_MSG: Record<string, string> = o.errors;
  const m2Fmt = new Intl.NumberFormat(numberLocale(locale), { maximumFractionDigits: 2 });
  const actorId = await currentActorId();
  const card = await getSiteDirectoryCard(db, {
    siteId: id,
    canSeeAllClients: caps.canSeeAllClients,
    actorId,
  });
  if (!card) notFound();

  const purchaseLine = formatMoneyLineLoc(card.purchaseTotals, locale);
  const debtLine = formatMoneyLineLoc(card.debtTotals, locale);
  const volLine = formatVolumeLine(card.volume, locale);
  const ok = first(sp.ok);
  const err = first(sp.err);

  const f = office[locale];
  const label = (t: string) => t.replace(/:\s*$/, "");

  return (
    <main className={FORM_MAIN}>
      {ok && OK_MSG[ok] && (
        <Alert variant="success" title={o.done} className="mb-4">
          {OK_MSG[ok]}
        </Alert>
      )}
      {err && ERR_MSG[err] && (
        <Alert variant="danger" title={c.error} className="mb-4">
          {ERR_MSG[err]}
        </Alert>
      )}

      <PageHeader
        title={card.name}
        subtitle={
          <span className="inline-flex flex-wrap gap-1.5">
            <Badge variant="neutral">{o.siteType[card.type]}</Badge>
            <Badge variant={card.status === "ACTIVE" ? "success" : "neutral"}>{o.siteStatus[card.status]}</Badge>
          </span>
        }
      />

      <ListSection title={f.details}>
        <ListRow
          href={`/klienty/${card.clientId}`}
          title={o.customer}
          after={<span className="text-honey-ink">{card.clientName}</span>}
        />
        <ListRow
          href={`tel:${card.clientPhone.replace(/[^\d+]/g, "")}`}
          external
          chevron={false}
          title={c.phone}
          after={<span className="text-honey-ink">{card.clientPhone}</span>}
        />
        {card.address && <RichRow header={label(o.address)} title={card.address} />}
        {card.contactPerson && <RichRow header={label(o.contactOnSite)} title={card.contactPerson} />}
        {card.comment && (
          <RichRow header={c.comment} title={<span className="whitespace-pre-line">{card.comment}</span>} />
        )}
        {caps.canSeeAllClients && <ListRow title={c.manager} after={card.managerName} />}
      </ListSection>

      <ListSection title={f.totals} id="site-totals">
        <ListRow title={o.kpiSum} after={<MoneyStack line={purchaseLine} />} />
        <ListRow title={k.kpiVolume} after={volLine ?? "—"} />
        <ListRow title={o.kpiDebt} after={<MoneyStack line={debtLine} danger />} />
        <ListRow title={k.kpiSales} after={card.volume.saleCount} />
      </ListSection>

      {card.sales.length === 0 ? (
        <section className="mb-6">
          <h2 className={sectionTitleClass}>{o.salesHeading(card.sales.length)}</h2>
          <EmptyState title={o.noSales} />
        </section>
      ) : (
        <ListSection title={o.salesHeading(card.sales.length)}>
          {card.sales.map((s) => {
            const returned = s.returnedAt != null;
            const pay =
              s.paymentMethod == null ? "—" : (k.paymentMethod[s.paymentMethod] ?? s.paymentMethod);
            return (
              <RichRow
                key={s.id}
                className={returned ? "opacity-60" : ""}
                title={
                  <span className="tnum font-semibold">
                    {formatTashkentDate(s.soldAt)}
                    {returned && (
                      <Badge variant="warning" className="ml-2 align-[2px]">
                        {k.returned}
                      </Badge>
                    )}
                  </span>
                }
                after={
                  <span className="font-semibold text-ink">
                    {s.price != null && s.currency ? formatMoneyLoc(s.price, s.currency, locale) : "—"}
                  </span>
                }
                subtitle={
                  <>
                    {k.targetType[s.targetType] ?? s.targetType}
                    {s.qtySlabs != null && s.qtySlabs > 0 && ` · ${k.slabsShort(s.qtySlabs)}`}
                    {s.qtyAreaM2 && s.qtyAreaM2 !== "0" && ` · ${m2Fmt.format(Number(s.qtyAreaM2))} ${c.m2}`}
                    {" · "}
                    {pay}
                    <span className="block text-[13px]">
                      {c.manager}: {s.managerName}
                    </span>
                  </>
                }
              />
            );
          })}
        </ListSection>
      )}

      {/* Главное действие карточки — липкая кнопка внизу. */}
      {card.status === "ACTIVE" && (
        <BottomActionBar>
          <form data-offline-kind="siteDone" action={completeSiteAction} className="flex flex-1">
            <input type="hidden" name="siteId" value={card.id} />
            <SubmitButton size="lg" className="flex-1">
              {o.markCompleted}
            </SubmitButton>
          </form>
        </BottomActionBar>
      )}
    </main>
  );
}

/** Деньги по валютам столбиком справа строки (сумы и доллары не складываются). */
function MoneyStack({ line, danger = false }: { line: string | null; danger?: boolean }) {
  const parts = line ? line.split("  ·  ") : [];
  if (parts.length === 0) return <span>—</span>;
  return (
    <span className={`flex flex-col items-end font-semibold ${danger ? "text-carnelian" : "text-ink"}`}>
      {parts.map((p) => (
        <span key={p}>{p}</span>
      ))}
    </span>
  );
}
