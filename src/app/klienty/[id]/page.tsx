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
import Tabs from "@/components/ui/Tabs";
import PageHeader from "@/components/ui/PageHeader";
import { ListRow, ListSection, sectionTitleClass } from "@/components/ui/List";
import { FORM_MAIN, RichRow } from "@/app/_ui-office/ios";
import office from "@/i18n/office";
import EmptyState from "@/components/ui/EmptyState";
import { buttonClass } from "@/components/ui/Button";
import { setClientLocaleAction } from "../actions";
import PendingSubmit from "@/app/_components/PendingSubmit";
import { isLegalKind, REQUISITE_KEYS, MESSENGER_KEYS } from "@/lib/client-profile";
import { listClientOpenTasks } from "@/lib/manager-tasks";
import clientProfile from "@/i18n/client-profile";
import zadachi from "@/i18n/zadachi";
import { TaskRow } from "@/app/zadachi/TaskRows";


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
      <main className={FORM_MAIN}>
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
  const p = clientProfile[locale];
  const zt = zadachi[locale];
  const errText =
    errCode === "locale" || errCode === "denied" || errCode === "notfound"
      ? m.errors[errCode]
      : ((zt.errors as Record<string, string>)[errCode ?? ""] ?? null);
  // T-02 / T-11 — результат правки карточки и действий с задачами.
  const okText =
    okCode === "created"
      ? p.created
      : okCode === "saved"
        ? p.saved
        : ((zt.ok as Record<string, string>)[okCode ?? ""] ?? null);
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
      <main className={FORM_MAIN}>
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

  const now = new Date();
  const [samples, collections, openTasks] = await Promise.all([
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
    // T-11 — открытые задачи клиента (менеджер — свои, владелец — все).
    listClientOpenTasks(db, {
      actor: { canSeeAllClients: caps.canSeeAllClients, actorId },
      clientId: card.id,
      now,
    }).catch((e) => {
      console.warn("[klienty] listClientOpenTasks:", e);
      return [];
    }),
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

  const f = office[locale];
  const activeDebts = card.debts.filter((d) => d.status === "ACTIVE");

  return (
    <main className={FORM_MAIN}>
      {okCode === "locale" && (
        <Alert variant="success" className="mb-4">
          {m.langSaved}
        </Alert>
      )}
      {okText && (
        <Alert variant="success" className="mb-4">
          {okText}
        </Alert>
      )}
      {errText && (
        <Alert variant="danger" className="mb-4">
          {errText}
        </Alert>
      )}

      <PageHeader
        title={card.name}
        subtitle={`${p.kinds[card.kind]} · ${m.clientType[card.type]}`}
        actions={
          canEditLocale ? (
            <Link href={`/klienty/${card.id}/edit`} className={buttonClass("secondary", "md")}>
              {p.edit}
            </Link>
          ) : undefined
        }
      />

      <ListSection title={f.contacts}>
        <ListRow
          href={`tel:${card.phone.replace(/[^\d+]/g, "")}`}
          external
          chevron={false}
          kv
          title={c.phone}
          after={<span className="text-honey-ink">{card.phone}</span>}
        />
        {card.email && (
          <ListRow
            href={`mailto:${card.email}`}
            external
            chevron={false}
            kv
            title={p.email}
            after={<span className="break-all text-honey-ink">{card.email}</span>}
          />
        )}
        {MESSENGER_KEYS.filter((k) => card.messengers[k]).map((k) => (
          <ListRow key={k} kv title={p.messengers[k]} after={<span className="break-all">{card.messengers[k]}</span>} />
        ))}
        {card.extraContacts && <RichRow header={m.extraContacts} title={card.extraContacts} />}
        {card.comment && (
          <RichRow header={c.comment} title={<span className="whitespace-pre-line">{card.comment}</span>} />
        )}
        <ListRow kv title={p.responsible} after={card.managerName} />
        <ListRow
          kv
          title={p.source}
          after={card.source ? p.sources[card.source] : <span className="text-ink-3">{p.sourceNone}</span>}
        />
        {card.source && card.sourceNote && <RichRow header={p.sourceNote} title={card.sourceNote} />}
        {/* Язык документов: накладная клиенту печатается на нём. Правит тот,
            кто видит карточку (владелец — любую, менеджер — свою). */}
        {canEditLocale && (
          <li>
            <form
              action={setClientLocaleAction}
              className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2"
            >
              <input type="hidden" name="clientId" value={card.id} />
              {tab !== "prodazhi" && <input type="hidden" name="tab" value={tab} />}
              <span id="client-doc-lang" className="text-[17px] text-ink desk:text-[15px]">
                {m.docLanguage}
              </span>
              <div
                role="group"
                aria-labelledby="client-doc-lang"
                className="flex gap-0.5 rounded-[0.75rem] bg-ink/[0.06] p-0.5"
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
                        "min-h-11 rounded-[0.625rem] px-3 text-[15px] font-medium transition-[background-color,box-shadow] duration-200 desk:min-h-8 desk:text-sm",
                        "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40",
                        on
                          ? "bg-marble font-semibold text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12),0_1px_1px_rgba(0,0,0,0.04)]"
                          : "text-ink active:opacity-60",
                      ].join(" ")}
                    >
                      {LOCALE_LABEL[l]}
                    </PendingSubmit>
                  );
                })}
              </div>
            </form>
          </li>
        )}
      </ListSection>

      {isLegalKind(card.kind) && REQUISITE_KEYS.some((k) => card.requisites[k]) && (
        <ListSection title={p.groupRequisites} id="client-requisites">
          {REQUISITE_KEYS.filter((k) => card.requisites[k]).map((k) =>
            k === "legalAddress" || k === "bank" ? (
              <RichRow key={k} header={p.requisites[k]} title={card.requisites[k]} />
            ) : (
              <ListRow
                key={k}
                kv
                title={p.requisites[k]}
                after={<span className={k === "director" ? "" : "font-mono tnum"}>{card.requisites[k]}</span>}
              />
            ),
          )}
        </ListSection>
      )}

      {/* T-11 — задачи по клиенту и «+ задача». */}
      <ListSection
        title={zt.clientBlock}
        id="client-tasks"
        titleAfter={
          <Link
            href={`/zadachi/new?clientId=${encodeURIComponent(card.id)}`}
            className="inline-flex min-h-11 items-center text-honey-ink desk:min-h-8"
          >
            {zt.addTaskShort}
          </Link>
        }
      >
        {openTasks.length === 0 ? (
          <ListRow title={<span className="text-ink-2">{zt.clientNoTasks}</span>} />
        ) : (
          openTasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              now={now}
              locale={locale}
              back={`/klienty/${card.id}`}
              showAssignee={caps.canSeeAllClients}
              showClient={false}
            />
          ))
        )}
      </ListSection>

      <ListSection title={f.totals} id="client-totals">
        <ListRow title={m.kpiPurchased} after={<MoneyStack line={purchaseLine} />} />
        <ListRow title={m.kpiDebt} after={<MoneyStack line={debtLine} danger />} />
        <ListRow title={m.kpiVolume} after={volLine ?? "—"} />
        <ListRow title={m.kpiSales} after={card.volume.saleCount} />
      </ListSection>

      <Tabs
        className="mb-5"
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

      {tab === "obekty" &&
        (card.sites.length === 0 ? (
          <TabEmpty title={m.sitesHeading(card.sites.length)} text={m.noSites} />
        ) : (
          <ListSection title={m.sitesHeading(card.sites.length)}>
            {card.sites.map((s) => {
              const money = formatMoneyLineLoc(s.purchaseTotals, locale);
              const v = formatVolumeLine(s.volume, locale);
              return (
                <RichRow
                  key={s.id}
                  href={`/obekty/${s.id}`}
                  title={<span className="font-semibold">{s.name}</span>}
                  after={
                    <Badge variant={s.status === "ACTIVE" ? "success" : "neutral"}>
                      {o.siteStatus[s.status]}
                    </Badge>
                  }
                  subtitle={
                    <>
                      {o.siteType[s.type]} · {v ?? m.noVolume}
                      {money && (
                        <>
                          {" · "}
                          <span className="tnum text-ink">{money}</span>
                        </>
                      )}
                    </>
                  }
                />
              );
            })}
          </ListSection>
        ))}

      {tab === "prodazhi" &&
        (card.sales.length === 0 ? (
          <TabEmpty title={m.salesHeading(card.sales.length)} text={m.noSales} />
        ) : (
          <ListSection title={m.salesHeading(card.sales.length)}>
            {card.sales.map((s) => {
              const returned = s.returnedAt != null;
              return (
                <RichRow
                  key={s.id}
                  className={returned ? "opacity-60" : ""}
                  title={
                    <span className="tnum font-semibold">
                      {formatTashkentDate(s.soldAt)}
                      {returned && (
                        <Badge variant="warning" className="ml-2 align-[2px]">
                          {m.returned}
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
                      {m.targetType[s.targetType] ?? s.targetType}
                      {s.qtySlabs != null && s.qtySlabs > 0 && ` · ${m.slabsShort(s.qtySlabs)}`}
                      {s.qtyAreaM2 && s.qtyAreaM2 !== "0" && ` · ${m2Fmt.format(Number(s.qtyAreaM2))} ${c.m2}`}
                      {" · "}
                      {pay(s.paymentMethod)}
                      {s.siteName ? ` · ${m.siteOf(s.siteName)}` : ` · ${m.noSite}`}
                      <span className="block text-[13px]">
                        {c.manager}: {s.managerName}
                      </span>
                    </>
                  }
                />
              );
            })}
          </ListSection>
        ))}

      {tab === "dolgi" && (
        <>
          {/* ТЗ №20 A §2.4 — одна сумма клиента на несколько долгов. */}
          {(caps.canSeeDebts || caps.canSell) &&
            (["UZS", "USD"] as const).some((cur) => activeDebts.some((d) => d.currency === cur)) && (
              <ListSection>
                {(["UZS", "USD"] as const)
                  .filter((cur) => activeDebts.some((d) => d.currency === cur))
                  .map((cur) => (
                    <ListRow
                      key={cur}
                      href={`/dolzhniki/klient/${card.id}?currency=${cur}`}
                      tone="honey"
                      title={<span className="font-medium">{m.payDebt(cur === "UZS" ? m.sum : "$")}</span>}
                    />
                  ))}
              </ListSection>
            )}
          {activeDebts.length === 0 ? (
            <TabEmpty title={m.debtsHeading(activeDebtCount)} text={m.noDebts} />
          ) : (
            <ListSection title={m.debtsHeading(activeDebtCount)}>
              {activeDebts.map((d) => (
                <ListRow
                  key={d.id}
                  href={caps.canSeeDebts ? "/dolzhniki" : undefined}
                  title={
                    <span className="tnum font-semibold text-carnelian">
                      {formatMoneyLoc(d.amount, d.currency, locale)}
                    </span>
                  }
                  subtitle={d.dueDate ? m.dueDate(formatTashkentDate(d.dueDate)) : undefined}
                  after={caps.canSeeDebts ? <span className="text-[15px]">{m.toDebtors}</span> : undefined}
                />
              ))}
            </ListSection>
          )}
        </>
      )}

      {tab === "broni" &&
        (card.reservations.length === 0 ? (
          <TabEmpty title={m.reservationsHeading(card.reservations.length)} text={m.noReservations} />
        ) : (
          <ListSection title={m.reservationsHeading(card.reservations.length)}>
            {card.reservations.map((r) => (
              <ListRow
                key={r.id}
                title={m.targetType[r.targetType] ?? r.targetType}
                after={<span className="text-[15px] text-amber">{m.until(formatTashkentDate(r.expiresAt))}</span>}
              />
            ))}
          </ListSection>
        ))}

      {tab === "obraztsy" && (
        <>
          {samples.length === 0 ? (
            <TabEmpty title={m.samplesHeading(samples.length)} text={m.noSamples} />
          ) : (
            <ListSection title={m.samplesHeading(samples.length)}>
              {samples.map((s) => (
                <RichRow
                  key={s.id}
                  title={<span className="font-semibold">{s.stoneLabel}</span>}
                  after={s.overdue ? <Badge variant="danger">{m.overdue}</Badge> : undefined}
                  subtitle={
                    <span className={s.overdue ? "text-carnelian" : ""}>
                      {m.until(formatTashkentDate(s.returnDueDate))}
                    </span>
                  }
                />
              ))}
            </ListSection>
          )}
          <ListSection>
            <ListRow href="/obraztsy" tone="honey" title={m.allSamples} />
          </ListSection>
        </>
      )}

      {caps.canManageCollections &&
        tab === "podborki" &&
        (collections.length === 0 ? (
          <section className="mb-6">
            <h2 className={sectionTitleClass}>{m.collectionsHeading(collections.length)}</h2>
            <p className="rounded-card bg-marble px-4 py-4 text-[15px] text-ink-2">
              {m.noCollectionsBefore}
              <Link href="/podborki" className="font-medium text-honey-ink underline-offset-4 hover:underline">
                {m.noCollectionsLink}
              </Link>
              {m.noCollectionsAfter}
            </p>
          </section>
        ) : (
          <ListSection title={m.collectionsHeading(collections.length)}>
            {collections.map((col) => (
              <RichRow
                key={col.id}
                href={`/podborki/${col.id}`}
                title={
                  <span className="font-semibold">
                    {col.title}
                    {col.closedAt && <span className="ml-2 font-normal text-ink-2">{m.collectionClosed}</span>}
                  </span>
                }
                subtitle={
                  <>
                    {m.stonesCount} <span className="tnum">{col.items}</span> · {m.likesCount}{" "}
                    <span className="tnum">{col.likes}</span> · {formatTashkentDate(col.createdAt)}
                  </>
                }
              >
                <Link
                  href={collectionPath(col.code)}
                  className="mt-1 inline-flex min-h-11 items-center text-[15px] font-medium text-honey-ink desk:min-h-8"
                >
                  {m.clientLink}
                </Link>
              </RichRow>
            ))}
          </ListSection>
        ))}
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

/** Пустая вкладка: заголовок секции + белый блок с текстом. */
function TabEmpty({ title, text }: { title: string; text: string }) {
  return (
    <section className="mb-6">
      <h2 className={sectionTitleClass}>{title}</h2>
      <EmptyState title={text} />
    </section>
  );
}
