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
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import Button, { buttonClass } from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import Alert from "@/components/ui/Alert";
import { inputClass } from "@/components/ui/Field";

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
      <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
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
    <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-6">
        <h1 className="text-display font-semibold text-ink">
          {m.title}
        </h1>
        <p className="mt-1 text-sm text-ink-2">
          {m.subtitle}
        </p>
      </header>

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

      {/* GET-форма: фильтр остаётся в ссылке. Отправка формы сбрасывает
          курсор — новый фильтр всегда начинается с первой страницы. */}
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm text-ink-2">
          {m.fStatus}
          <select
            name="status"
            defaultValue={status ?? ""}
            className={inputClass}
          >
            <option value="">{c.all}</option>
            <option value="NEW">{leadStatusLabel("NEW", locale)}</option>
            <option value="CONTACTED">{leadStatusLabel("CONTACTED", locale)}</option>
            <option value="CLOSED">{leadStatusLabel("CLOSED", locale)}</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm text-ink-2">
          {m.fPartnerType}
          <select name="type" defaultValue={partnerType ?? ""} className={inputClass}>
            <option value="">{c.all}</option>
            {PARTNER_TYPES.map((t) => (
              <option key={t} value={t}>
                {partnerTypeLabel(t, locale)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm text-ink-2">
          {m.fPartners}
          <select name="mine" defaultValue={mine ? "1" : ""} className={inputClass}>
            <option value="">{c.all}</option>
            <option value="1">{m.fMine}</option>
          </select>
        </label>
        {partnerId && <input type="hidden" name="partner" value={partnerId} />}
        <Button type="submit" variant="secondary" size="sm">
          {c.show}
        </Button>
      </form>

      {leads.length === 0 ? (
        <Card>
          <p className="text-sm text-ink-2">
            {status ? m.emptyWithStatus(leadStatusLabel(status, locale)) : m.empty}
          </p>
        </Card>
      ) : (
        <ul className="space-y-3">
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
              <li key={l.id}>
                <Card>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink">
                        {l.stoneType ? (
                          <Link
                            href={"/kamen/" + l.stoneType.id}
                            className="text-gold-deep hover:underline"
                          >
                            {l.stoneType.name}
                          </Link>
                        ) : (
                          <span className="text-ink-2">{m.noStoneType}</span>
                        )}
                      </p>
                      <p className="text-sm text-ink-2">
                        {m.from}{" "}
                        {l.source === "QR_CATALOG" ? (
                          <>
                            {l.clientName ?? m.clientFallback}
                            {l.client && (
                              <>
                                {" "}
                                (
                                <Link
                                  href={"/klienty/" + l.client.id}
                                  className="text-gold-deep hover:underline"
                                >
                                  {m.inClients} {l.client.name}
                                </Link>
                                )
                              </>
                            )}
                          </>
                        ) : (
                          <>
                            {l.createdBy?.name ?? "—"}
                            {l.createdBy?.phone && (
                              <>
                                {" · "}
                                <a
                                  href={`tel:${l.createdBy.phone.replace(/[^\d+]/g, "")}`}
                                  className="tnum text-gold-deep hover:underline"
                                >
                                  {l.createdBy.phone}
                                </a>
                              </>
                            )}
                          </>
                        )}
                        {l.assignedManager && (
                          <> · {m.leads} {l.assignedManager.name}</>
                        )}
                      </p>
                      {l.createdBy?.role === "PARTNER" && (
                        <p className="text-xs text-ink-2">
                          {m.partnerManager} {l.createdBy.partnerManager?.name ?? m.notAssigned}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {l.source === "QR_CATALOG" && (
                        <Badge variant="neutral">{leadSourceLabel("QR_CATALOG", locale)}</Badge>
                      )}
                      {l.createdBy?.partnerType && (
                        <Badge variant="info">{partnerTypeLabel(l.createdBy.partnerType, locale)}</Badge>
                      )}
                      <Badge variant={KIND_VARIANT[l.kind]}>
                        {leadKindLabel(l.kind, locale)}
                      </Badge>
                      <Badge variant={STATUS_VARIANT[l.status]}>
                        {leadStatusLabel(l.status, locale)}
                      </Badge>
                    </div>
                  </div>

                  <div className="mt-3 space-y-1 text-sm text-ink-2">
                    {l.kind === "VIEW" ? (
                      <p className="text-ink-2">
                        {m.viewBody}
                      </p>
                    ) : l.kind === "TEXTURE_DOWNLOAD" ? (
                      <p className="text-ink-2">
                        {m.textureBody(l.stoneCode ?? "")}
                      </p>
                    ) : l.source === "QR_CATALOG" &&
                      l.requestedSlabs === null &&
                      l.requestedAreaM2 === null ? null : (
                      <p>
                        <span className="text-ink-2">{m.request}</span>{" "}
                        {l.requestedSlabs === null &&
                        l.requestedAreaM2 === null ? (
                          <span className="text-ink-2">{m.volUnknown}</span>
                        ) : (
                          [
                            l.requestedSlabs !== null
                              ? m.slabsAbbr(l.requestedSlabs)
                              : null,
                            l.requestedAreaM2 !== null
                              ? `≈${m2Fmt.format(Number(l.requestedAreaM2))} ${c.m2}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        )}
                      </p>
                    )}
                    {freeHere && (
                      <p>
                        <span className="text-ink-2">{m.freeNow}</span>{" "}
                        <span className="tnum text-ink">{freeStockText(freeHere, locale)}</span>
                        {freeShort && <span className="font-medium text-danger">{m.lessThanRequest}</span>}
                      </p>
                    )}
                    {l.contact && (
                      <p>
                        <span className="text-ink-2">
                          {l.source === "QR_CATALOG" ? m.phone : m.contact}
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
                      <p className="font-medium text-success">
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
                        <Link href={"/k/" + l.stoneCode} className="tnum text-gold-deep hover:underline">
                          {l.stoneCode}
                        </Link>
                      </p>
                    )}
                    {l.note && (
                      <p className="whitespace-pre-line">
                        <span className="text-ink-2">{m.comment}</span> {l.note}
                      </p>
                    )}
                    <p className="text-xs text-ink-2">
                      {formatTashkentDateTime(l.createdAt)}
                    </p>
                  </div>

                  {nextStatuses.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
                      {/* ТЗ №20 L (§13.3) — заявка партнёра → форма продажи с камнем и объёмом. */}
                      {canSell &&
                        l.kind === "REQUEST" &&
                        l.createdBy?.role === "PARTNER" &&
                        l.stoneType &&
                        !l.saleRecordId && (
                          <Link
                            href={`/prodazha?fromLead=${encodeURIComponent(l.id)}&catalogQ=${encodeURIComponent(l.stoneType.name)}`}
                            className={buttonClass("primary", "sm")}
                          >
                            {m.makeSale}
                          </Link>
                        )}
                      {nextStatuses.map((to) => (
                        <form key={to} action={advanceLead}>
                          <input type="hidden" name="id" value={l.id} />
                          <input type="hidden" name="status" value={to} />
                          <SubmitButton variant="secondary" size="sm">
                            {m.transition[to]}
                          </SubmitButton>
                        </form>
                      ))}
                    </div>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {/* Инвариант /poisk: ссылка есть ровно тогда, когда есть следующая строка. */}
      {page.nextCursor && (
        <div className="mt-4">
          <Link
            href={buildHref({ after: page.nextCursor })}
            className={buttonClass("secondary", "sm")}
          >
            {m.showMore}
          </Link>
        </div>
      )}
    </main>
  );
}
