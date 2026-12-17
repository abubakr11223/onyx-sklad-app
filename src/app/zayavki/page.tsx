// «Заявки» (A1, TZ §6.8) — очередь лидов дизайнеров/партнёров. Партнёр смотрит
// камень и запрашивает объём → каждый запрос становится Lead(NEW) и попадает
// сюда («ни один интерес не теряется», §6.8.5). Менеджер связывается и ведёт
// заявку по статусу NEW → CONTACTED → CLOSED.
//
// Ролевой гейт (defense-in-depth, как /istoriya): canSeeLeads (OWNER/MANAGER).
// Складчик и партнёр → <NoAccess/>. Server component; force-dynamic.

import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { getCapabilities, getCurrentUser } from "@/lib/session";
import { loadStockLevels } from "@/lib/min-stock";
import { formatTashkentDate, formatTashkentDateTime } from "@/lib/datetime";
import { leadTimeAbout } from "@/lib/lead-time";
import { DECLINE_OCCUPIED } from "@/lib/partner-reserve";
import {
  LEAD_LIST_LIMIT,
  LEAD_STATUS_FLOW,
  LEADS_PAGE_SIZE,
  canAnswerLead,
  leadAnswerText,
  leadsPageWhere,
  isLeadStatus,
  leadKindLabel,
  leadSourceLabel,
  leadStatusLabel,
  type LeadKind,
  type LeadStatus,
  listLeadsPage,
} from "@/lib/leads";
import { advanceLead } from "./actions";
import LeadAnswer from "./LeadAnswer";
import { leadsDefaultMine } from "@/lib/home-tasks";
import {
  PARTNER_TYPES,
  formatDueDate,
  freeStockText,
  isPartnerType,
  volumeAvailability,
} from "@/lib/partners";
import { partnerTypeLabel } from "@/lib/partner-labels";
import { getLocale } from "@/lib/i18n/server";
import leadsDict from "@/i18n/leads";
import common from "@/i18n/common";
import NoAccess from "@/components/NoAccess";
import Badge, { chipClass } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import Alert from "@/components/ui/Alert";
import PageHeader from "@/components/ui/PageHeader";
import EmptyState from "@/components/ui/EmptyState";
import { LIST_BLOCK } from "@/components/ui/ios";
import { FORM_MAIN, MoreLink, RichRow } from "@/app/_ui-office/ios";
import FilterSelect from "@/app/_ui-office/FilterSelect";
import { isPhoneRequest } from "@/lib/device";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: leadsDict[await getLocale()].metaTitle };
}

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

// Статус → «настроение» badge: NEW требует внимания (warning), CONTACTED в
// работе (neutral), CLOSED завершена (success).
const STATUS_VARIANT: Record<LeadStatus, "warning" | "neutral" | "success"> = {
  NEW: "warning",
  CONTACTED: "neutral",
  CLOSED: "success",
};

// W8-A: VIEW (passive) must never look like REQUEST (explicit).
const KIND_VARIANT: Record<LeadKind, "neutral" | "warning"> = {
  REQUEST: "warning",
  VIEW: "neutral",
  TEXTURE_DOWNLOAD: "neutral",
  RESERVE: "warning",
  LEAD_TIME: "warning",
};

/** Телефон: заявка — высокая карточка, первые 15, дальше «Показать ещё». */
const PHONE_PAGE = 15;

/**
 * Ссылка внутри текста строки: сама ссылка остаётся строчной (вёрстка та же),
 * а зона нажатия — ≥44 px по высоте (правка 31 h: были 19–20 px).
 */
const TAP = "relative after:absolute after:-inset-x-1 after:-inset-y-3 after:content-['']";

/** Заявка с объёмом по виду: рядом показываем «Свободно сейчас». */
const hasVolumeCheck = (l: { kind: LeadKind; requestedSlabs: number | null; requestedAreaM2: unknown }) =>
  l.kind === "REQUEST" ||
  (l.kind === "RESERVE" && (l.requestedSlabs !== null || l.requestedAreaM2 !== null));

// Подписи кнопок перехода (m.transition), ошибки и ок — src/i18n/leads.ts.

export default async function ZayavkiPage({
  searchParams,
}: {
  searchParams: Promise<{
    ok?: string;
    error?: string;
    status?: string;
    after?: string;
    type?: string;
    partner?: string;
    mine?: string;
    n?: string;
  }>;
}) {
  const [caps, me, locale] = await Promise.all([getCapabilities(), getCurrentUser(), getLocale()]);
  const m = leadsDict[locale];
  const c = common[locale];
  const canSell = caps.canSell;
  if (!caps.canSeeLeads) {
    return (
      <main className={FORM_MAIN}>
        <NoAccess />
      </main>
    );
  }

  const sp = await searchParams;
  const okMsg = sp.ok ? m.ok[sp.ok] : undefined;
  const errMsg = sp.error ? (m.err[sp.error] ?? m.errFailed) : undefined;

  const statusRaw = (sp.status ?? "").trim();
  const status = isLeadStatus(statusRaw) ? statusRaw : undefined;
  // Правка 29 — «Ждут ответа»: менеджер связался, дизайнеру ещё не ответили.
  const awaiting = statusRaw === "WAIT";
  // W3-T5 — keyset-курсор (status+createdAt+id). Раньше очередь обрывалась на
  // 200-й заявке молча: следующей ссылки не было вовсе.
  const after = (sp.after ?? "").trim() || null;
  // ТЗ №20 L — фильтр по типу партнёра и по конкретному партнёру.
  const partnerType = isPartnerType(sp.type) ? sp.type : undefined;
  const partnerId = /^[a-z0-9]{10,40}$/i.test(sp.partner ?? "") ? sp.partner : undefined;
  // Правка 29 — «Мои партнёры» (по умолчанию у менеджера): заявки моих
  // партнёров + не закреплённые ни за кем (партнёр без менеджера, QR) —
  // ничего не теряется. «Все» — mine=0; владельцу по умолчанию «Все».
  const defaultMine = leadsDefaultMine(caps);
  const mine = !!me && (sp.mine === "1" ? true : sp.mine === "0" ? false : defaultMine);

  // Правка 31 h — «Показать ещё» дорисовывает следующие заявки НА МЕСТЕ
  // (?n= — сколько показано; прокрутка не сбрасывается). Ссылки со старым
  // курсором ?after= работают как раньше (страница после курсора).
  const step = (await isPhoneRequest()) ? PHONE_PAGE : LEADS_PAGE_SIZE;
  const shownRaw = Number.parseInt(sp.n ?? "", 10);
  const shown = after
    ? step
    : Math.min(LEAD_LIST_LIMIT, Math.max(step, Number.isFinite(shownRaw) ? shownRaw : step));
  const filter = {
    status,
    partnerType,
    partnerId,
    mineScopeManagerId: mine ? me!.id : undefined,
    awaiting,
  };
  const [page, total] = await Promise.all([
    listLeadsPage(db, { ...filter, cursor: after, pageSize: shown }),
    // Сколько всего по фильтру — «Показать ещё · N» считает весь список.
    after ? Promise.resolve(null) : db.lead.count({ where: leadsPageWhere({ ...filter, cursor: null }) }),
  ]);
  const leads = page.items;
  const rest = total === null ? 0 : Math.max(0, total - leads.length);
  // До LEAD_LIST_LIMIT — дорисовка на месте, дальше — курсор (следующая страница).
  const moreInPlace = !after && page.nextCursor !== null && shown < LEAD_LIST_LIMIT;

  // §6.8 шаг 3 — свободно сейчас по виду у открытых заявок на объём (общий
  // расчёт остатка min-stock.ts; один запрос на страницу).
  const stockTypeIds = leads
    .filter((l) => hasVolumeCheck(l) && l.status !== "CLOSED" && l.stoneType)
    .map((l) => l.stoneType!.id);
  const free = await loadStockLevels(db, stockTypeIds).catch((e) => {
    console.warn("[zayavki] loadStockLevels:", e);
    return new Map<string, { slabs: number; areaM2: number }>();
  });

  // Ссылка «Показать ещё» несёт фильтр, но НЕ несёт ok/error: флеш-сообщение
  // о прошлом действии не должно всплывать заново на второй странице.
  const buildHref = (over: { after?: string; n?: number }) => {
    const p = new URLSearchParams();
    if (status) p.set("status", status);
    else if (awaiting) p.set("status", "WAIT");
    if (partnerType) p.set("type", partnerType);
    if (partnerId) p.set("partner", partnerId);
    if (mine !== defaultMine) p.set("mine", mine ? "1" : "0");
    if (over.after) p.set("after", over.after);
    if (over.n) p.set("n", String(over.n));
    const s = p.toString();
    return "/zayavki" + (s ? `?${s}` : "");
  };

  return (
    <main className={FORM_MAIN}>
      <PageHeader title={m.title} />

      {okMsg && (
        <Alert variant="success" className="mb-4">
          {okMsg}
        </Alert>
      )}
      {errMsg && (
        <Alert variant="danger" className="mb-4">
          {errMsg}
        </Alert>
      )}

      {/* GET-форма: фильтр остаётся в ссылке. Выбор в чипе-меню сразу
          отправляет форму и сбрасывает курсор — новый фильтр всегда с
          первой страницы. */}
      <form method="get" className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
        <FilterSelect
          name="status"
          label={m.fStatus}
          defaultValue={awaiting ? "WAIT" : (status ?? "")}
          active={Boolean(status) || awaiting}
        >
          <option value="">{c.all}</option>
          <option value="NEW">{leadStatusLabel("NEW", locale)}</option>
          <option value="WAIT">{m.fWait}</option>
          <option value="CONTACTED">{leadStatusLabel("CONTACTED", locale)}</option>
          <option value="CLOSED">{leadStatusLabel("CLOSED", locale)}</option>
        </FilterSelect>
        <FilterSelect name="type" label={m.fPartnerType} defaultValue={partnerType ?? ""} active={Boolean(partnerType)}>
          <option value="">{c.all}</option>
          {PARTNER_TYPES.map((t) => (
            <option key={t} value={t}>
              {partnerTypeLabel(t, locale)}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect name="mine" label={m.fPartners} defaultValue={mine ? "1" : "0"} active={mine}>
          <option value="1">{m.fMine}</option>
          <option value="0">{m.fAll}</option>
        </FilterSelect>
        {partnerId && <input type="hidden" name="partner" value={partnerId} />}
        <noscript>
          <button type="submit" className={chipClass(false, "min-h-11")}>
            {c.show}
          </button>
        </noscript>
      </form>

      {leads.length === 0 ? (
        <EmptyState
          title={
            status
              ? m.emptyWithStatus(leadStatusLabel(status, locale))
              : awaiting
                ? m.emptyWithStatus(m.fWait)
                : m.empty
          }
        />
      ) : (
        <ul className={`${LIST_BLOCK} mb-6 [&>li]:scroll-mt-28 [&>li:target]:bg-honey/10`}>
          {leads.map((l) => {
            const nextStatuses = LEAD_STATUS_FLOW[l.status];
            const freeHere = hasVolumeCheck(l) && l.stoneType ? free.get(l.stoneType.id) : undefined;
            const openReserve = l.kind === "RESERVE" && l.status !== "CLOSED" && !l.reservation;
            // Правка 36 — ответ дизайнеру одним нажатием (только заявки партнёров).
            const answerable = canAnswerLead(l);
            // «Есть» на заявку объёма, бронь ещё не поставлена — ссылка на форму брони.
            const reserveAfterYes =
              l.kind === "REQUEST" &&
              l.answer === "AVAILABLE" &&
              l.status !== "CLOSED" &&
              !l.reservation &&
              !!l.stoneType &&
              l.createdBy?.role === "PARTNER";
            const answerNow = l.answer
              ? leadAnswerText(
                  {
                    answer: l.answer,
                    days: l.answer === "LEAD_TIME" ? l.answerDays : null,
                    altName: l.answer === "ALTERNATIVE" ? (l.answerStoneType?.name ?? null) : null,
                  },
                  locale,
                )
              : null;
            const leadTimeAboutText =
              l.kind === "LEAD_TIME" ? leadTimeAbout(l.stoneType?.leadTimeDays, locale) : null;
            const freeShort =
              !!freeHere &&
              volumeAvailability(
                {
                  requestedSlabs: l.requestedSlabs,
                  requestedAreaM2: l.requestedAreaM2 == null ? null : Number(l.requestedAreaM2),
                },
                freeHere,
              ) === "short";
            return (
              <RichRow
                key={l.id}
                id={`lead-${l.id}`}
                header={
                  <span className="flex flex-wrap items-center gap-1.5 text-[13px]">
                    <span className="tnum">{formatTashkentDateTime(l.createdAt)}</span>
                    {l.source === "QR_CATALOG" && (
                      <Badge variant="neutral">{leadSourceLabel("QR_CATALOG", locale)}</Badge>
                    )}
                    {l.createdBy?.partnerType && (
                      <Badge variant="info">{partnerTypeLabel(l.createdBy.partnerType, locale)}</Badge>
                    )}
                    <Badge variant={KIND_VARIANT[l.kind]}>{leadKindLabel(l.kind, locale)}</Badge>
                  </span>
                }
                title={
                  l.stoneType ? (
                    <Link
                      href={"/kamen/" + l.stoneType.id}
                      className="relative font-semibold text-honey-ink underline-offset-4 after:absolute after:-inset-y-3 after:inset-x-0 after:content-[''] hover:underline"
                    >
                      {l.stoneType.name}
                    </Link>
                  ) : (
                    <span className="text-ink-2">{m.noStoneType}</span>
                  )
                }
                after={<Badge variant={STATUS_VARIANT[l.status]}>{leadStatusLabel(l.status, locale)}</Badge>}
                subtitle={
                  <>
                    {m.from}{" "}
                    {l.source === "QR_CATALOG" ? (
                      <>
                        {l.clientName ?? m.clientFallback}
                        {l.client && (
                          <>
                            {" "}
                            (
                            <Link href={"/klienty/" + l.client.id} className={`${TAP} text-honey-ink hover:underline`}>
                              {m.inClients} {l.client.name}
                            </Link>
                            )
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="text-ink">{l.createdBy?.name ?? "—"}</span>
                        {l.createdBy?.phone && (
                          <>
                            {" · "}
                            <a
                              href={`tel:${l.createdBy.phone.replace(/[^\d+]/g, "")}`}
                              className="relative tnum text-honey-ink after:absolute after:-inset-y-3 after:inset-x-0 after:content-[''] hover:underline"
                            >
                              {l.createdBy.phone}
                            </a>
                          </>
                        )}
                      </>
                    )}
                    {l.assignedManager && (
                      <>
                        {" "}
                        · {m.leads} {l.assignedManager.name}
                      </>
                    )}
                    {l.createdBy?.role === "PARTNER" && (
                      <span className="block text-[13px]">
                        {m.partnerManager} {l.createdBy.partnerManager?.name ?? m.notAssigned}
                      </span>
                    )}
                  </>
                }
              >
                <div className="mt-2 space-y-1 text-[15px] text-ink">
                  {l.kind === "VIEW" ? (
                    <p className="text-ink-2">{m.viewBody}</p>
                  ) : l.kind === "TEXTURE_DOWNLOAD" ? (
                    <p className="text-ink-2">{m.textureBody(l.stoneCode ?? "")}</p>
                  ) : l.kind === "LEAD_TIME" ? (
                    <p className="text-ink-2">
                      {m.leadTimeBody}
                      {leadTimeAboutText && <> {m.leadTimeKnown(leadTimeAboutText)}</>}
                    </p>
                  ) : l.kind === "RESERVE" && l.requestedSlabs === null && l.requestedAreaM2 === null ? null : l.source === "QR_CATALOG" &&
                    l.requestedSlabs === null &&
                    l.requestedAreaM2 === null ? null : (
                    <p>
                      <span className="text-ink-2">{l.kind === "RESERVE" ? m.reserveWhat : m.request}</span>{" "}
                      {l.requestedSlabs === null && l.requestedAreaM2 === null ? (
                        <span className="text-ink-2">{m.volUnknown}</span>
                      ) : (
                        <span className="tnum font-semibold">
                          {[
                            l.requestedSlabs !== null ? m.slabsAbbr(l.requestedSlabs) : null,
                            l.requestedAreaM2 !== null
                              ? `≈${m2Fmt.format(Number(l.requestedAreaM2))} ${c.m2}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      )}
                    </p>
                  )}
                  {freeHere && (
                    <p>
                      <span className="text-ink-2">{m.freeNow}</span>{" "}
                      <span className="tnum">{freeStockText(freeHere, locale)}</span>
                      {freeShort && <span className="font-medium text-carnelian">{m.lessThanRequest}</span>}
                    </p>
                  )}
                  {l.contact && (
                    <p>
                      <span className="text-ink-2">
                        {l.source === "QR_CATALOG" ? m.phone : l.kind === "RESERVE" ? m.reserveFor : m.contact}
                      </span>{" "}
                      {l.contact}
                    </p>
                  )}
                  {l.siteText && (
                    <p>
                      <span className="text-ink-2">{m.site}</span> {l.siteText}
                    </p>
                  )}
                  {l.dueDate && (
                    <p>
                      <span className="text-ink-2">{m.due}</span>{" "}
                      <span className="tnum">{formatDueDate(l.dueDate)}</span>
                    </p>
                  )}
                  {l.saleRecord && (
                    <p className="font-medium text-malachite">
                      {m.saleByLead} {l.saleRecord.customerName ?? m.clientFallback},{" "}
                      {formatTashkentDateTime(l.saleRecord.soldAt)} ·{" "}
                      <Link
                        href={`/prodazha?view=history&q=${encodeURIComponent(l.saleRecord.customerName ?? "")}`}
                        className={`${TAP} underline`}
                      >
                        {m.inSalesHistory}
                      </Link>
                    </p>
                  )}
                  {l.reservation && (
                    <p className={"font-medium " + (l.reservation.status === "ACTIVE" ? "text-malachite" : "text-ink-2")}>
                      {l.reservation.status === "ACTIVE"
                        ? m.reservedUntil(formatTashkentDate(l.reservation.expiresAt))
                        : m.reserveEnded[
                            l.reservation.status === "COMPLETED"
                              ? "sold"
                              : l.reservation.status === "CANCELLED"
                                ? "cancelled"
                                : "expired"
                          ]}
                      {l.reservation.status === "ACTIVE" && caps.canReserve && (
                        <>
                          {" · "}
                          <Link href="/bron" className={`${TAP} underline`}>
                            {m.inReservations}
                          </Link>
                        </>
                      )}
                    </p>
                  )}
                  {l.kind === "RESERVE" && l.closeReason && (
                    <p>
                      <span className="text-ink-2">{m.declined}</span>{" "}
                      {l.closeReason === DECLINE_OCCUPIED ? m.occupied : l.closeReason}
                    </p>
                  )}
                  {l.stoneCode && (
                    <p>
                      <span className="text-ink-2">{m.codeFromCard}</span>{" "}
                      <Link href={"/k/" + l.stoneCode} className={`${TAP} font-mono text-honey-ink hover:underline`}>
                        {l.stoneCode}
                      </Link>
                    </p>
                  )}
                  {l.note && (
                    <p className="whitespace-pre-line">
                      <span className="text-ink-2">{m.comment}</span> {l.note}
                    </p>
                  )}
                  {answerNow && (
                    <p>
                      <span className="text-ink-2">{m.ans.answered}</span>{" "}
                      <span className="font-semibold">{answerNow}</span>
                      {l.answer === "ALTERNATIVE" && l.answerStoneType && (
                        <>
                          {" "}
                          <Link
                            href={"/k/" + l.answerStoneType.code}
                            className="font-mono text-[13px] text-honey-ink hover:underline"
                          >
                            {l.answerStoneType.code}
                          </Link>
                        </>
                      )}
                    </p>
                  )}
                </div>

                {answerable && (
                  <LeadAnswer
                    leadId={l.id}
                    reservable={
                      caps.canReserve &&
                      (l.kind === "REQUEST" || l.kind === "RESERVE") &&
                      !!l.stoneType &&
                      !l.reservation
                    }
                    canSuggest={!!l.stoneType}
                    answered={answerNow}
                    defaultDays={l.stoneType?.leadTimeDays ?? null}
                    t={m.ans}
                  />
                )}

                {nextStatuses.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {/* ТЗ №20 L (§13.3) — заявка партнёра → форма продажи с камнем и объёмом. */}
                    {canSell &&
                      l.kind === "REQUEST" &&
                      l.createdBy?.role === "PARTNER" &&
                      l.stoneType &&
                      !l.saleRecordId && (
                        <Link
                          href={`/prodazha?fromLead=${encodeURIComponent(l.id)}&catalogQ=${encodeURIComponent(l.stoneType.name)}`}
                          className={buttonClass("primary", "md")}
                        >
                          {m.makeSale}
                        </Link>
                      )}
                    {(openReserve || reserveAfterYes) && caps.canReserve && (!answerable || l.answer !== null) && (
                      <Link href={`/zayavki/bron/${l.id}`} className={buttonClass("primary", "md")}>
                        {m.putReserve}
                      </Link>
                    )}
                    {l.kind === "LEAD_TIME" && me?.role === "OWNER" && l.stoneType && !leadTimeAboutText && (
                      <Link href={`/kamen/${l.stoneType.id}#specs`} className={buttonClass("primary", "md")}>
                        {m.setLeadTime}
                      </Link>
                    )}
                    {/* Запрос брони закрывают отказом с причиной — партнёр её увидит. */}
                    {(openReserve ? nextStatuses.filter((to) => to !== "CLOSED") : nextStatuses).map((to) => (
                      <form data-offline-kind="leadAdvance" data-keep-scroll="" key={to} action={advanceLead}>
                        <input type="hidden" name="id" value={l.id} />
                        <input type="hidden" name="status" value={to} />
                        <SubmitButton variant="secondary" size="md">
                          {m.transition[to]}
                        </SubmitButton>
                      </form>
                    ))}
                    {openReserve && (
                      <Link href={`/zayavki/bron/${l.id}#otkaz`} className={buttonClass("secondary", "md")}>
                        {m.decline}
                      </Link>
                    )}
                  </div>
                )}
              </RichRow>
            );
          })}
        </ul>
      )}

      {/* Инвариант /poisk: ссылка есть ровно тогда, когда есть следующая строка. */}
      {moreInPlace ? (
        <MoreLink href={buildHref({ n: Math.min(LEAD_LIST_LIMIT, shown + step) })} scroll={false}>
          {c.showMore}
          {rest > 0 && <span className="tnum text-ink-2">&nbsp;· {rest}</span>}
        </MoreLink>
      ) : (
        page.nextCursor && <MoreLink href={buildHref({ after: page.nextCursor })}>{m.showMore}</MoreLink>
      )}
    </main>
  );
}
