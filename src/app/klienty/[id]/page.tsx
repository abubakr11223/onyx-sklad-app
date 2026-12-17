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
import {
  CLIENT_HISTORY_FILTERS,
  clientHistoryFilterKind,
  countClientHistory,
  filterClientHistory,
  loadClientHistoryExtras,
  mergeClientHistory,
  parseClientHistoryFilter,
  type ClientHistoryEvent,
  type ClientHistoryFilter,
} from "@/lib/client-history";
import type { Locale } from "@/lib/i18n/locale";


export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: klienty[await getLocale()].cardMetaTitle };
}

// Правка №39 — лента истории: первые N строк, «Показать всё» — ?more=1.
const HISTORY_PAGE = 60;

export default async function ClientCardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{
    tab?: string | string[];
    more?: string | string[];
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

  const historyFilter = parseClientHistoryFilter(rawTab);
  const showAllHistory = (Array.isArray(sp.more) ? sp.more[0] : sp.more) === "1";
  const extras = await loadClientHistoryExtras(db, {
    client: {
      id: card.id,
      name: card.name,
      phone: card.phone,
      createdAt: card.createdAt,
      comment: card.comment,
      managerName: card.managerName,
    },
    canSeeLeads: caps.canSeeLeads,
  });
  const history = mergeClientHistory([
    ...card.sales.map(
      (s): ClientHistoryEvent => ({
        kind: "sale",
        id: s.id,
        at: s.soldAt,
        targetType: s.targetType,
        stoneName: s.stoneName,
        qtySlabs: s.qtySlabs,
        qtyAreaM2: s.qtyAreaM2,
        price: s.price,
        currency: s.currency,
        paymentMethod: s.paymentMethod,
        siteName: s.siteName,
        managerName: s.managerName,
        returned: s.returnedAt != null,
      }),
    ),
    ...extras,
  ]);
  const historyCounts = countClientHistory(history);
  const shownHistory = filterClientHistory(history, historyFilter);
  const visibleHistory = showAllHistory ? shownHistory : shownHistory.slice(0, HISTORY_PAGE);
  const historyHref = (f: ClientHistoryFilter, more = false) => {
    const q = new URLSearchParams();
    if (f !== "all") q.set("tab", f);
    if (more) q.set("more", "1");
    const qs = q.toString();
    return `/klienty/${card.id}${qs ? `?${qs}` : ""}#client-history`;
  };

  const purchaseLine = formatMoneyLineLoc(card.purchaseTotals, locale);
  const debtLine = formatMoneyLineLoc(card.debtTotals, locale);
  const volLine = formatVolumeLine(card.volume, locale);
  const pay = (method: string | null) =>
    method == null ? "—" : (m.paymentMethod[method] ?? method);

  const f = office[locale];
  const activeDebts = card.debts.filter((d) => d.status === "ACTIVE");
  const activeDebtCount = activeDebts.length;
  const tel = `tel:${card.phone.replace(/[^\d+]/g, "")}`;
  const cid = encodeURIComponent(card.id);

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

      {/* Правка №39 — сверху: телефон, долг и главные действия. */}
      <ListSection id="client-top" className="mb-3">
        <ListRow
          href={tel}
          external
          chevron={false}
          kv
          title={c.phone}
          after={<span className="tnum text-honey-ink">{card.phone}</span>}
        />
        <ListRow
          kv
          title={m.kpiDebt}
          after={debtLine ? <MoneyStack line={debtLine} danger /> : <span className="text-ink-2">{m.noDebt}</span>}
        />
      </ListSection>
      <div className="mb-6 grid grid-cols-2 gap-2 md:flex md:flex-wrap">
        <a href={tel} className={buttonClass("secondary", "md", "md:min-w-32")}>
          {m.call}
        </a>
        {caps.canSell && (
          <Link href={`/prodazha?clientId=${cid}`} className={buttonClass("primary", "md", "md:min-w-32")}>
            {m.sell}
          </Link>
        )}
        {caps.canManageCollections && (
          <Link href={`/podborki?clientId=${cid}`} className={buttonClass("secondary", "md", "md:min-w-32")}>
            {m.collection}
          </Link>
        )}
        {caps.canReserve && (
          <Link href={`/bron?clientId=${cid}`} className={buttonClass("secondary", "md", "md:min-w-32")}>
            {m.reserve}
          </Link>
        )}
      </div>

      {/* Долги: платёж клиента (ТЗ №20 A §2.4 — одна сумма на несколько долгов). */}
      {activeDebtCount > 0 && (
        <>
          {(caps.canSeeDebts || caps.canSell) && (
            <ListSection id="client-pay">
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
          <ListSection title={m.debtsHeading(activeDebtCount)} id="client-debts">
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
        </>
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
        <ListRow title={m.kpiVolume} after={volLine ?? "—"} />
        <ListRow title={m.kpiSales} after={card.volume.saleCount} />
      </ListSection>

      {/* Правка №39 — одна лента: продажи, оплаты, брони, отгрузки, заявки,
          задачи, заметки — новые сверху. Вкладки — только фильтр ленты. */}
      <section id="client-history" className="mb-6 scroll-mt-20">
        <h2 className={sectionTitleClass}>{m.historyTitle}</h2>
        <Tabs
          className="mb-3"
          label={m.historyFilterLabel}
          items={[
            { href: historyHref("all"), label: m.historyAll, active: historyFilter === "all" },
            // Пустые виды не показываем (кроме выбранного — по старой ссылке).
            ...CLIENT_HISTORY_FILTERS.filter(
              (k) =>
                (k !== "zayavki" || caps.canSeeLeads) &&
                (historyCounts[clientHistoryFilterKind(k)] > 0 || historyFilter === k),
            ).map((k) => ({
              href: historyHref(k),
              label: m.historyFilters[k],
              active: historyFilter === k,
              count: historyCounts[clientHistoryFilterKind(k)],
            })),
          ]}
        />
        {visibleHistory.length === 0 ? (
          <EmptyState title={m.historyEmpty} />
        ) : (
          <ListSection className="mb-0">
            {visibleHistory.map((e) => (
              <HistoryRow
                key={`${e.kind}-${e.id}`}
                e={e}
                locale={locale}
                canSeeShipments={caps.canSeeShipments}
                canSeeLeads={caps.canSeeLeads}
                m2Fmt={m2Fmt}
                pay={pay}
              />
            ))}
          </ListSection>
        )}
        {!showAllHistory && shownHistory.length > HISTORY_PAGE && (
          <div className="mt-3 flex justify-center">
            <Link href={historyHref(historyFilter, true)} className={buttonClass("secondary", "md")}>
              {m.historyMore} ({shownHistory.length})
            </Link>
          </div>
        )}
      </section>

      {card.sites.length > 0 && (
        <ListSection title={m.sitesHeading(card.sites.length)} id="client-sites">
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
      )}

      <ListSection title={m.samplesHeading(samples.length)} id="client-samples">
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
        <ListRow href="/obraztsy" tone="honey" title={m.allSamples} />
      </ListSection>

      {caps.canManageCollections && collections.length > 0 && (
        <ListSection title={m.collectionsHeading(collections.length)} id="client-collections">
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
      )}

      <ListSection title={f.contacts} id="client-contacts">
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
              data-keep-scroll=""
              className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2"
            >
              <input type="hidden" name="clientId" value={card.id} />
              {historyFilter !== "all" && <input type="hidden" name="tab" value={historyFilter} />}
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
    </main>
  );
}

/** Строка ленты истории: дата сверху, что произошло, детали, сумма/статус справа. */
function HistoryRow({
  e,
  locale,
  canSeeShipments,
  canSeeLeads,
  m2Fmt,
  pay,
}: {
  e: ClientHistoryEvent;
  locale: Locale;
  canSeeShipments: boolean;
  canSeeLeads: boolean;
  m2Fmt: Intl.NumberFormat;
  pay: (method: string | null) => string;
}) {
  const m = klienty[locale];
  const c = common[locale];
  const date = <span className="tnum">{formatTashkentDate(e.at)}</span>;
  const titleWith = (label: string, extra: string | null) => (
    <span className="font-semibold">
      {label}
      {extra && <span className="font-normal text-ink-2"> · {extra}</span>}
    </span>
  );
  const qty = (slabs: number | null, area: string | null) =>
    [
      slabs != null && slabs > 0 ? m.slabsShort(slabs) : null,
      area && Number(area) > 0 ? `${m2Fmt.format(Number(area))} ${c.m2}` : null,
    ].filter(Boolean);

  switch (e.kind) {
    case "sale":
      return (
        <RichRow
          header={date}
          className={e.returned ? "opacity-60" : ""}
          title={
            <>
              {titleWith(m.ev.sale, e.stoneName)}
              {e.returned && (
                <Badge variant="warning" className="ml-2 align-[2px]">
                  {m.returned}
                </Badge>
              )}
            </>
          }
          after={
            <span className="font-semibold text-ink">
              {e.price != null && e.currency ? formatMoneyLoc(e.price, e.currency, locale) : "—"}
            </span>
          }
          subtitle={
            <>
              {[
                m.targetType[e.targetType] ?? e.targetType,
                ...qty(e.qtySlabs, e.qtyAreaM2),
                pay(e.paymentMethod),
                e.siteName ? m.siteOf(e.siteName) : m.noSite,
              ].join(" · ")}
              <span className="block text-[13px]">
                {c.manager}: {e.managerName}
              </span>
            </>
          }
        />
      );
    case "payment":
      return (
        <RichRow
          header={date}
          title={titleWith(e.refund ? m.ev.refund : e.toDebt ? m.ev.paymentDebt : m.ev.payment, null)}
          after={
            <span className={`font-semibold ${e.refund ? "text-carnelian" : "text-malachite"}`}>
              {e.refund ? "− " : ""}
              {formatMoneyLoc(e.amount, e.currency, locale)}
            </span>
          }
          subtitle={`${pay(e.method)} · ${e.receivedByName}`}
        />
      );
    case "reservation":
      return (
        <RichRow
          header={date}
          title={titleWith(m.ev.reservation, e.stoneName)}
          after={
            <Badge variant={e.status === "ACTIVE" ? "warning" : e.status === "COMPLETED" ? "success" : "neutral"}>
              {m.resStatus[e.status]}
            </Badge>
          }
          subtitle={[
            m.targetType[e.targetType] ?? e.targetType,
            e.status === "ACTIVE" ? m.until(formatTashkentDate(e.expiresAt)) : null,
            e.managerName,
          ]
            .filter(Boolean)
            .join(" · ")}
        />
      );
    case "shipment":
      return (
        <RichRow
          header={date}
          href={canSeeShipments ? `/otgruzki/${e.id}` : undefined}
          title={titleWith(m.ev.shipment, null)}
          after={
            <Badge variant={e.state === "done" ? "success" : e.state === "open" ? "warning" : "neutral"}>
              {m.shipState[e.state]}
            </Badge>
          }
          subtitle={[
            m.positions(e.lineCount),
            e.state === "open" && e.plannedAt ? m.plannedFor(formatTashkentDate(e.plannedAt)) : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        />
      );
    case "lead":
      return (
        <RichRow
          header={date}
          href={canSeeLeads ? "/zayavki" : undefined}
          title={titleWith(m.ev.lead, e.stoneName)}
          after={
            <Badge variant={e.status === "NEW" ? "warning" : e.status === "CONTACTED" ? "neutral" : "success"}>
              {m.leadStatus[e.status]}
            </Badge>
          }
          subtitle={
            [e.fromName, ...qty(e.requestedSlabs, e.requestedAreaM2), e.note].filter(Boolean).join(" · ") ||
            undefined
          }
        />
      );
    case "task":
      return (
        <RichRow
          header={date}
          title={titleWith(m.ev.taskDone, null)}
          subtitle={`${e.title} · ${e.assigneeName}`}
        />
      );
    case "note":
      return (
        <RichRow
          header={date}
          title={titleWith(e.what === "created" ? m.ev.created : m.ev.edited, e.userName)}
          subtitle={e.text ? <span className="whitespace-pre-line">{e.text}</span> : undefined}
        />
      );
  }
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
