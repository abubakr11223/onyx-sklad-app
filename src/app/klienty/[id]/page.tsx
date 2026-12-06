// TZ №10+11 §7 — карточка клиента.
// Образцы (этап 4) не показываем — в разметке только место-комментарий.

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
  getClientDirectoryCard,
} from "@/lib/clients-directory";
import { listSamples } from "@/lib/samples";
import { collectionPath, listCollections } from "@/lib/collections";
import { getLocale } from "@/lib/i18n/server";
import { LOCALES, LOCALE_LABEL, numberLocale } from "@/lib/i18n/locale";
import common from "@/i18n/common";
import klienty from "@/i18n/klienty";
import obekty from "@/i18n/obekty";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import Kpi from "@/components/ui/Kpi";
import Tabs from "@/components/ui/Tabs";
import EmptyState from "@/components/ui/EmptyState";
import { buttonClass } from "@/components/ui/Button";
import { setClientLocaleAction } from "../actions";
import PendingSubmit from "@/app/_components/PendingSubmit";


export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: klienty[await getLocale()].cardMetaTitle };
}

// ТЗ №20 §8 — разделы карточки по вкладкам (?tab=), по умолчанию «Продажи».
const CLIENT_TABS = ["prodazhi", "obekty", "dolgi", "broni", "obraztsy", "podborki"] as const;
type ClientTab = (typeof CLIENT_TABS)[number];

export default async function ClientCardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{
    tab?: string | string[];
    ok?: string | string[];
    err?: string | string[];
  }>;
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
  const sp = (await searchParams) ?? {};
  const rawTab = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab;
  const okCode = Array.isArray(sp.ok) ? sp.ok[0] : sp.ok;
  const errCode = Array.isArray(sp.err) ? sp.err[0] : sp.err;
  const locale = await getLocale();
  const m = klienty[locale];
  const o = obekty[locale];
  const c = common[locale];
  const m2Fmt = new Intl.NumberFormat(numberLocale(locale), { maximumFractionDigits: 2 });
  const errText =
    errCode === "locale" || errCode === "denied" || errCode === "notfound"
      ? m.errors[errCode]
      : null;
  const actorId = await currentActorId();
  const card = await getClientDirectoryCard(db, {
    clientId: id,
    canSeeAllClients: caps.canSeeAllClients,
    actorId,
  });
  if (!card) {
    // Q1 — клиент есть, но менеджеру не виден (clientVisibleWhere): понятная
    // страница с выходом назад, а не английская 404.
    const exists = await db.client.findUnique({ where: { id }, select: { id: true } });
    if (!exists) notFound();
    return (
      <main className="max-w-5xl p-4 pb-12 md:p-6 xl:p-8">
        <EmptyState
          title={m.otherManagerTitle}
          action={
            <Link href="/klienty" className={buttonClass("secondary", "md")}>
              {m.back}
            </Link>
          }
        >
          {m.otherManagerBody}
        </EmptyState>
      </main>
    );
  }
  // Язык документов правит автор карточки или владелец (updateClientLocale).
  const canEditLocale = caps.canSeeAllClients || card.managerId === actorId;

  const [samples, collections] = await Promise.all([
    listSamples(db, {
      canSeeAll: true,
      actorId,
      clientId: card.id,
      status: "ACTIVE",
      locale,
    }),
    // ТЗ №20 I (§10.3) — подборки этого клиента (менеджер — свои, владелец — все).
    caps.canManageCollections
      ? listCollections(db, { caps, actorId, clientId: card.id, take: 50 })
      : Promise.resolve([]),
  ]);

  const tab: ClientTab =
    rawTab && (CLIENT_TABS as readonly string[]).includes(rawTab) &&
    (rawTab !== "podborki" || caps.canManageCollections)
      ? (rawTab as ClientTab)
      : "prodazhi";
  const tabHref = (t: ClientTab) =>
    t === "prodazhi" ? `/klienty/${card.id}` : `/klienty/${card.id}?tab=${t}`;
  const activeDebtCount = card.debts.filter((d) => d.status === "ACTIVE").length;

  const purchaseLine = formatMoneyLineLoc(card.purchaseTotals, locale);
  const debtLine = formatMoneyLineLoc(card.debtTotals, locale);
  const volLine = formatVolumeLine(card.volume, locale);
  const pay = (method: string | null) =>
    method == null ? "—" : (m.paymentMethod[method] ?? method);

  return (
    <main className="max-w-5xl p-4 pb-12 md:p-6 xl:p-8">
      <p className="mb-3">
        <Link href="/klienty" className="text-sm font-medium text-honey-ink hover:underline">
          {m.back}
        </Link>
      </p>

      {okCode === "locale" && (
        <Alert variant="success" className="mb-3">
          {m.langSaved}
        </Alert>
      )}
      {errText && (
        <Alert variant="danger" className="mb-3">
          {errText}
        </Alert>
      )}

      <header className="mb-4">
        <h1 className="text-display font-semibold text-ink">{card.name}</h1>
        <p className="mt-1 text-sm text-ink-2">
          <Badge variant="neutral">{m.clientType[card.type]}</Badge>
          <span className="ml-2">{card.phone}</span>
        </p>
        {card.extraContacts && (
          <p className="mt-1 text-sm text-ink-2">{m.extraContacts} {card.extraContacts}</p>
        )}
        {card.comment && (
          <p className="mt-1 text-sm text-ink-2">{card.comment}</p>
        )}
        {caps.canSeeAllClients && (
          <p className="mt-1 text-xs text-ink-2">{c.manager}: {card.managerName}</p>
        )}
        {/* Язык документов: накладная клиенту печатается на нём. Правит тот,
            кто видит карточку (владелец — любую, менеджер — свою). */}
        {canEditLocale && (
        <form
          action={setClientLocaleAction}
          className="mt-2 flex flex-wrap items-center gap-2 text-sm"
        >
          <input type="hidden" name="clientId" value={card.id} />
          {tab !== "prodazhi" && <input type="hidden" name="tab" value={tab} />}
          <span id="client-doc-lang" className="text-ink-2">
            {m.docLanguage}:
          </span>
          <div
            role="group"
            aria-labelledby="client-doc-lang"
            className="flex gap-0.5 rounded-field bg-stone-100 p-0.5"
          >
            {LOCALES.map((l) => {
              const on = l === card.locale;
              return (
                <PendingSubmit
                  key={l}
                  name="locale"
                  value={l}
                  lang={l}
                  aria-pressed={on}
                  className={[
                    "min-h-11 rounded-badge px-3 text-sm font-medium transition-colors duration-150 desk:min-h-8",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold",
                    on
                      ? "bg-marble text-ink shadow-[inset_0_0_0_1px_var(--color-line)]"
                      : "text-ink-2 hover:text-ink",
                  ].join(" ")}
                >
                  {LOCALE_LABEL[l]}
                </PendingSubmit>
              );
            })}
          </div>
        </form>
        )}
      </header>

      <section className="mb-6" aria-label={m.totalsAria}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label={m.kpiPurchased} line={purchaseLine} />
          <Kpi label={m.kpiDebt} line={debtLine} danger />
          <Kpi label={m.kpiVolume} line={volLine ?? null} />
          <Kpi label={m.kpiSales} line={card.volume.saleCount} />
        </div>
      </section>

      <Tabs
        className="mb-4"
        label={m.tabsLabel}
        items={[
          { href: tabHref("prodazhi"), label: m.tabs.prodazhi, active: tab === "prodazhi", count: card.sales.length },
          { href: tabHref("obekty"), label: m.tabs.obekty, active: tab === "obekty", count: card.sites.length },
          { href: tabHref("dolgi"), label: m.tabs.dolgi, active: tab === "dolgi", count: activeDebtCount },
          { href: tabHref("broni"), label: m.tabs.broni, active: tab === "broni", count: card.reservations.length },
          { href: tabHref("obraztsy"), label: m.tabs.obraztsy, active: tab === "obraztsy", count: samples.length },
          ...(caps.canManageCollections
            ? [{ href: tabHref("podborki"), label: m.tabs.podborki, active: tab === "podborki", count: collections.length }]
            : []),
        ]}
      />

      {tab === "obekty" && (
      <section className="mb-4">
        <h2 className="mb-2 text-base font-semibold text-ink">
          {m.sitesHeading(card.sites.length)}
        </h2>
        {card.sites.length === 0 ? (
          <p className="text-sm text-ink-2">{m.noSites}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {card.sites.map((s) => {
              const money = formatMoneyLineLoc(s.purchaseTotals, locale);
              const v = formatVolumeLine(s.volume, locale);
              return (
                <li key={s.id}>
                  <Link
                    href={`/obekty/${s.id}`}
                    className="block rounded-card border border-line bg-marble p-3 hover:border-line-strong"
                  >
                    <span className="font-semibold text-ink">{s.name}</span>
                    <Badge variant="neutral" className="ml-2">
                      {o.siteType[s.type]}
                    </Badge>
                    <Badge
                      variant={s.status === "ACTIVE" ? "success" : "neutral"}
                      className="ml-1"
                    >
                      {o.siteStatus[s.status]}
                    </Badge>
                    <p className="mt-1 text-sm text-ink-2">
                      {v ?? m.noVolume}
                      {money && (
                        <>
                          {" · "}
                          <span className="tnum font-semibold">{money}</span>
                        </>
                      )}
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      )}

      {tab === "prodazhi" && (
      <section className="mb-4">
        <h2 className="mb-2 text-base font-semibold text-ink">
          {m.salesHeading(card.sales.length)}
        </h2>
        {card.sales.length === 0 ? (
          <p className="text-sm text-ink-2">{m.noSales}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {card.sales.map((s) => {
              const returned = s.returnedAt != null;
              return (
                <li
                  key={s.id}
                  className={
                    "rounded-card border border-line p-3 text-sm " +
                    (returned ? "bg-marble opacity-70" : "bg-paper")
                  }
                >
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-semibold text-ink">
                      {formatTashkentDate(s.soldAt)}
                      {returned && (
                        <Badge variant="warning" className="ml-2">
                          {m.returned}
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
                    {m.targetType[s.targetType] ?? s.targetType}
                    {s.qtySlabs != null && s.qtySlabs > 0 && ` · ${m.slabsShort(s.qtySlabs)}`}
                    {s.qtyAreaM2 && s.qtyAreaM2 !== "0" && ` · ${m2Fmt.format(Number(s.qtyAreaM2))} ${c.m2}`}
                    {" · "}
                    {pay(s.paymentMethod)}
                    {s.siteName ? ` · ${m.siteOf(s.siteName)}` : ` · ${m.noSite}`}
                  </p>
                  <p className="text-xs text-ink-2">{c.manager}: {s.managerName}</p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      )}

      {tab === "dolgi" && (
      <section className="mb-4">
        <h2 className="mb-2 text-base font-semibold text-ink">
          {m.debtsHeading(activeDebtCount)}
        </h2>
        {/* ТЗ №20 A §2.4 — одна сумма клиента на несколько долгов. */}
        {(caps.canSeeDebts || caps.canSell) &&
          (["UZS", "USD"] as const)
            .filter((cur) => card.debts.some((d) => d.status === "ACTIVE" && d.currency === cur))
            .map((cur) => (
              <Link
                key={cur}
                href={`/dolzhniki/klient/${card.id}?currency=${cur}`}
                className="mb-2 mr-3 inline-block text-sm font-semibold text-honey-ink hover:underline"
              >
                {m.payDebt(cur === "UZS" ? m.sum : "$")}
              </Link>
            ))}
        {card.debts.filter((d) => d.status === "ACTIVE").length === 0 ? (
          <p className="text-sm text-ink-2">{m.noDebts}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {card.debts
              .filter((d) => d.status === "ACTIVE")
              .map((d) => (
                <li
                  key={d.id}
                  className="rounded-card border border-line bg-marble p-3 text-sm"
                >
                  <span className="tnum font-semibold">
                    {formatMoneyLoc(d.amount, d.currency, locale)}
                  </span>
                  {d.dueDate && (
                    <span className="ml-2 text-ink-2">
                      {m.dueDate(formatTashkentDate(d.dueDate))}
                    </span>
                  )}
                  {caps.canSeeDebts && (
                    <Link
                      href="/dolzhniki"
                      className="ml-2 text-honey-ink hover:underline"
                    >
                      {m.toDebtors}
                    </Link>
                  )}
                </li>
              ))}
          </ul>
        )}
      </section>
      )}

      {tab === "broni" && (
      <section className="mb-4">
        <h2 className="mb-2 text-base font-semibold text-ink">
          {m.reservationsHeading(card.reservations.length)}
        </h2>
        {card.reservations.length === 0 ? (
          <p className="text-sm text-ink-2">{m.noReservations}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {card.reservations.map((r) => (
              <li
                key={r.id}
                className="rounded-card border border-line bg-marble p-3 text-sm"
              >
                {m.targetType[r.targetType] ?? r.targetType} · {m.until(formatTashkentDate(r.expiresAt))}
              </li>
            ))}
          </ul>
        )}
      </section>
      )}

      {tab === "obraztsy" && (
      <section className="mb-4">
        <h2 className="mb-2 text-base font-semibold text-ink">
          {m.samplesHeading(samples.length)}
        </h2>
        {samples.length === 0 ? (
          <p className="text-sm text-ink-2">{m.noSamples}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {samples.map((s) => (
              <li
                key={s.id}
                className={
                  "rounded-card border p-3 text-sm " +
                  (s.overdue ? "border-carnelian-line bg-carnelian-bg" : "border-line bg-marble")
                }
              >
                <span className="font-semibold">{s.stoneLabel}</span>
                {s.overdue && (
                  <Badge variant="danger" className="ml-2">{m.overdue}</Badge>
                )}
                <p className="text-ink-2">
                  {m.until(formatTashkentDate(s.returnDueDate))}
                </p>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-sm">
          <a href="/obraztsy" className="text-honey-ink hover:underline">
            {m.allSamples}
          </a>
        </p>
      </section>
      )}

      {caps.canManageCollections && tab === "podborki" && (
        <section className="mb-4">
          <h2 className="mb-2 text-base font-semibold text-ink">
            {m.collectionsHeading(collections.length)}
          </h2>
          {collections.length === 0 ? (
            <p className="text-sm text-ink-2">
              {m.noCollectionsBefore}
              <Link href="/podborki" className="text-honey-ink hover:underline">
                {m.noCollectionsLink}
              </Link>
              {m.noCollectionsAfter}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {collections.map((col) => (
                <li
                  key={col.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-line bg-marble p-3 text-sm"
                >
                  <span>
                    <Link href={`/podborki/${col.id}`} className="font-semibold text-ink underline">
                      {col.title}
                    </Link>
                    {col.closedAt && <span className="ml-2 text-ink-2">{m.collectionClosed}</span>}
                    <span className="block text-ink-2">
                      {m.stonesCount} <span className="tnum">{col.items}</span> · {m.likesCount}{" "}
                      <span className="tnum">{col.likes}</span> · {formatTashkentDate(col.createdAt)}
                    </span>
                  </span>
                  <Link href={collectionPath(col.code)} className="text-honey-ink hover:underline">
                    {m.clientLink}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
