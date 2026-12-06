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
import { formatTashkentDateTime } from "@/lib/datetime";
import {
  LEAD_STATUS_FLOW,
  LEADS_PAGE_SIZE,
  isLeadStatus,
  leadKindLabel,
  leadSourceLabel,
  leadStatusLabel,
  type LeadKind,
  type LeadStatus,
  listLeadsPage,
} from "@/lib/leads";
import { advanceLead } from "./actions";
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
};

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
  // W3-T5 — keyset-курсор (status+createdAt+id). Раньше очередь обрывалась на
  // 200-й заявке молча: следующей ссылки не было вовсе.
  const after = (sp.after ?? "").trim() || null;
  // ТЗ №20 L — фильтр по типу партнёра и по конкретному партнёру.
  const partnerType = isPartnerType(sp.type) ? sp.type : undefined;
  const partnerId = /^[a-z0-9]{10,40}$/i.test(sp.partner ?? "") ? sp.partner : undefined;
  // «Мои партнёры» — заявки партнёров, закреплённых за мной (partnerManagerId):
  // те же, что приходят мне в Telegram.
  const mine = sp.mine === "1" && !!me;

  const page = await listLeadsPage(db, {
    status,
    cursor: after,
    pageSize: LEADS_PAGE_SIZE,
    partnerType,
    partnerId,
    partnerManagerId: mine ? me!.id : undefined,
  });
  const leads = page.items;

  // §6.8 шаг 3 — свободно сейчас по виду у открытых заявок на объём (общий
  // расчёт остатка min-stock.ts; один запрос на страницу).
  const stockTypeIds = leads
    .filter((l) => l.kind === "REQUEST" && l.status !== "CLOSED" && l.stoneType)
    .map((l) => l.stoneType!.id);
  const free = await loadStockLevels(db, stockTypeIds).catch((e) => {
    console.warn("[zayavki] loadStockLevels:", e);
    return new Map<string, { slabs: number; areaM2: number }>();
  });

  // Ссылка «Показать ещё» несёт фильтр, но НЕ несёт ok/error: флеш-сообщение
  // о прошлом действии не должно всплывать заново на второй странице.
  const buildHref = (over: { after?: string }) => {
    const p = new URLSearchParams();
    if (status) p.set("status", status);
    if (partnerType) p.set("type", partnerType);
    if (partnerId) p.set("partner", partnerId);
    if (mine) p.set("mine", "1");
    if (over.after) p.set("after", over.after);
    const s = p.toString();
    return "/zayavki" + (s ? `?${s}` : "");
  };

  return (
    <main className={FORM_MAIN}>
      <PageHeader title={m.title} subtitle={m.subtitle} />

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
        <FilterSelect name="status" label={m.fStatus} defaultValue={status ?? ""} active={Boolean(status)}>
          <option value="">{c.all}</option>
          <option value="NEW">{leadStatusLabel("NEW", locale)}</option>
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
        <FilterSelect name="mine" label={m.fPartners} defaultValue={mine ? "1" : ""} active={mine}>
          <option value="">{c.all}</option>
          <option value="1">{m.fMine}</option>
        </FilterSelect>
        {partnerId && <input type="hidden" name="partner" value={partnerId} />}
        <noscript>
          <button type="submit" className={chipClass(false, "min-h-11")}>
            {c.show}
          </button>
        </noscript>
      </form>

      {leads.length === 0 ? (
        <EmptyState title={status ? m.emptyWithStatus(leadStatusLabel(status, locale)) : m.empty} />
      ) : (
        <ul className={`${LIST_BLOCK} mb-6`}>
          {leads.map((l) => {
            const nextStatuses = LEAD_STATUS_FLOW[l.status];
            const freeHere =
              l.kind === "REQUEST" && l.stoneType ? free.get(l.stoneType.id) : undefined;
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
                            <Link href={"/klienty/" + l.client.id} className="text-honey-ink hover:underline">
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
                  ) : l.source === "QR_CATALOG" &&
                    l.requestedSlabs === null &&
                    l.requestedAreaM2 === null ? null : (
                    <p>
                      <span className="text-ink-2">{m.request}</span>{" "}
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
                      <span className="text-ink-2">{l.source === "QR_CATALOG" ? m.phone : m.contact}</span>{" "}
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
                        className="underline"
                      >
                        {m.inSalesHistory}
                      </Link>
                    </p>
                  )}
                  {l.stoneCode && (
                    <p>
                      <span className="text-ink-2">{m.codeFromCard}</span>{" "}
                      <Link href={"/k/" + l.stoneCode} className="font-mono text-honey-ink hover:underline">
                        {l.stoneCode}
                      </Link>
                    </p>
                  )}
                  {l.note && (
                    <p className="whitespace-pre-line">
                      <span className="text-ink-2">{m.comment}</span> {l.note}
                    </p>
                  )}
                </div>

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
                    {nextStatuses.map((to) => (
                      <form key={to} action={advanceLead}>
                        <input type="hidden" name="id" value={l.id} />
                        <input type="hidden" name="status" value={to} />
                        <SubmitButton variant="secondary" size="md">
                          {m.transition[to]}
                        </SubmitButton>
                      </form>
                    ))}
                  </div>
                )}
              </RichRow>
            );
          })}
        </ul>
      )}

      {/* Инвариант /poisk: ссылка есть ровно тогда, когда есть следующая строка. */}
      {page.nextCursor && <MoreLink href={buildHref({ after: page.nextCursor })}>{m.showMore}</MoreLink>}
    </main>
  );
}
