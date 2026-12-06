// TZ №10+11 §7 — карточка объекта + «отметить завершённым».

import type { Metadata } from "next";
import Link from "next/link";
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
import Kpi from "@/components/ui/Kpi";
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
      <main className="max-w-5xl p-4 pb-12 md:p-6 xl:p-8">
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

  return (
    <main className="max-w-5xl p-4 pb-12 md:p-6 xl:p-8">
      <p className="mb-3">
        <Link href="/obekty" className="text-sm font-medium text-honey-ink hover:underline">
          {o.back}
        </Link>
      </p>

      {ok && OK_MSG[ok] && (
        <Alert variant="success" title={o.done} className="mb-3">
          {OK_MSG[ok]}
        </Alert>
      )}
      {err && ERR_MSG[err] && (
        <Alert variant="danger" title={c.error} className="mb-3">
          {ERR_MSG[err]}
        </Alert>
      )}

      <header className="mb-4">
        <h1 className="text-display font-semibold text-ink">{card.name}</h1>
        <p className="mt-1 text-sm text-ink-2">
          <Badge variant="neutral">{o.siteType[card.type]}</Badge>
          <Badge
            variant={card.status === "ACTIVE" ? "success" : "neutral"}
            className="ml-1"
          >
            {o.siteStatus[card.status]}
          </Badge>
        </p>
        {card.address && (
          <p className="mt-1 text-sm text-ink-2">{o.address} {card.address}</p>
        )}
        <p className="mt-1 text-sm text-ink-2">
          {o.customer}:{" "}
          <Link
            href={`/klienty/${card.clientId}`}
            className="font-semibold text-gold-deep underline"
          >
            {card.clientName}
          </Link>{" "}
          · {card.clientPhone}
        </p>
        {card.contactPerson && (
          <p className="mt-1 text-sm text-ink-2">
            {o.contactOnSite} {card.contactPerson}
          </p>
        )}
        {card.comment && (
          <p className="mt-1 text-sm text-ink-2">{card.comment}</p>
        )}
        {caps.canSeeAllClients && (
          <p className="mt-1 text-xs text-ink-2">{c.manager}: {card.managerName}</p>
        )}
      </header>

      <section className="mb-6" aria-label={o.totalsAria}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label={o.kpiSum} line={purchaseLine} />
          <Kpi label={k.kpiVolume} line={volLine ?? null} />
          <Kpi label={o.kpiDebt} line={debtLine} danger />
          <Kpi label={k.kpiSales} line={card.volume.saleCount} />
        </div>
      </section>

      {card.status === "ACTIVE" && (
        <form action={completeSiteAction} className="mb-4">
          <input type="hidden" name="siteId" value={card.id} />
          <SubmitButton variant="secondary">
            {o.markCompleted}
          </SubmitButton>
        </form>
      )}

      <section>
        <h2 className="mb-2 text-base font-semibold text-ink">
          {o.salesHeading(card.sales.length)}
        </h2>
        {card.sales.length === 0 ? (
          <p className="text-sm text-ink-2">
            {o.noSales}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {card.sales.map((s) => {
              const returned = s.returnedAt != null;
              const pay =
                s.paymentMethod == null
                  ? "—"
                  : (k.paymentMethod[s.paymentMethod] ?? s.paymentMethod);
              return (
                <li
                  key={s.id}
                  className={
                    "rounded-card border border-line p-3 text-sm " +
                    (returned ? "bg-marble opacity-70" : "bg-paper")
                  }
                >
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-semibold">
                      {formatTashkentDate(s.soldAt)}
                      {returned && (
                        <Badge variant="warning" className="ml-2">
                          {k.returned}
                        </Badge>
                      )}
                    </span>
                    <span className="tnum font-semibold">
                      {s.price != null && s.currency
                        ? formatMoneyLoc(s.price, s.currency, locale)
                        : "—"}
                    </span>
                  </div>
                  <p className="mt-1 text-ink-2">
                    {k.targetType[s.targetType] ?? s.targetType}
                    {s.qtySlabs != null && s.qtySlabs > 0 && ` · ${k.slabsShort(s.qtySlabs)}`}
                    {s.qtyAreaM2 && s.qtyAreaM2 !== "0" && ` · ${m2Fmt.format(Number(s.qtyAreaM2))} ${c.m2}`}
                    {" · "}
                    {pay}
                  </p>
                  <p className="text-xs text-ink-2">{c.manager}: {s.managerName}</p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
