// Страница «Продажа и списание» (S2-B; TZ §5.4, §6.1 шаг 8, §6.2, §7.6).
// Server component. U2-C: две вкладки — «Продажа» (флоу в клиентском
// SaleForm, каталог — sale-catalog.ts) и «История» (фильтр + keyset, W8-B).
// Выдача образца — отдельный экран /obraztsy/vydat (ссылка «Выдать образец»).

import { loadLeadSalePrefill } from "@/lib/partners";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { showroomSellHref } from "@/lib/showroom-sell-link";
import { db } from "@/lib/db";
import {
  SALE_HISTORY_PAGE_SIZE,
  fetchSaleHistoryPage,
  filtersFromSearchParams,
  saleHistoryAccess,
  saleHistoryTotals,
} from "@/lib/sale-history";
import { getCapabilities, currentActorId } from "@/lib/session";
import { formatTashkentDateTime } from "@/lib/datetime";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import Tabs from "@/components/ui/Tabs";
import Button, { buttonClass } from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import { inputClass } from "@/components/ui/Field";
import SaleForm, { type SaleFormInitialPick } from "./SaleForm";
import { confirmReturnAction, returnSaleAction } from "./actions";
import ReturnSaleForm from "./ReturnSaleForm";
import HistoryHashRedirect from "./HistoryHashRedirect";
import { formatReturnQty, partialReturnLabel } from "@/lib/sale-returns";
import {
  parseSalePreselectQuery,
  resolveSalePreselect,
  salePreselectAlert,
  type SalePreselectUnitRow,
} from "./sale-preselect";
import { formatSaleListPrice, formatSaleTotals } from "./format-sale-price";
import { loadSaleCatalog } from "./sale-catalog";
import { saleViewFromParams } from "./sale-view";
import {
  deriveShipmentStatus,
  shipmentStatusLabel,
  formatShipmentPlan,
} from "@/lib/shipments";
import { getLocale } from "@/lib/i18n/server";
import prodazhaDict from "@/i18n/prodazha";
import common from "@/i18n/common";
import salesLabels from "@/i18n/sales-labels";

// Чистые функции приписки про узоры — в patterns-note.ts (unit-тест берёт отсюда).
export { PATTERNS_VOLUME_NOTE, patternsVolumeNote } from "./patterns-note";

export async function generateMetadata(): Promise<Metadata> {
  return { title: prodazhaDict[await getLocale()].metaTitle };
}

// Наличие должно быть актуальным на каждый запрос.
export const dynamic = "force-dynamic";

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function ProdazhaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // R2 — rol gate: продажа доступна OWNER/MANAGER (canSell). Складчик — <NoAccess/>.
  // Nav layout'da qoladi; sahifa mazmuni bloklanadi (kosmetik emas — server-side).
  const caps = await getCapabilities();
  if (!caps.canSell) {
    return (
      <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const sp = await searchParams;
  const locale = await getLocale();
  const t = prodazhaDict[locale];
  const c = common[locale];
  const sl = salesLabels[locale];
  const view = saleViewFromParams(sp);
  const ok = first(sp.ok) === "1";
  const what = first(sp.what);
  const customer = first(sp.customer);
  const retOk = first(sp.retOk);
  const retErr = first(sp.retErr);
  const actorId = await currentActorId();

  const top = (
    <>
      <header className="mb-3">
        <h1 className="text-display font-semibold text-ink">{t.title}</h1>
      </header>
      {/* U2-C — «Продажа» | «История»; образец выдаётся в «Образцах». */}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 border-b border-line">
        <Tabs
          underline={false}
          label={c.tabs}
          items={[
            { href: "/prodazha", label: t.tabSell, active: view === "sell" },
            { href: "/prodazha?view=history", label: t.tabHistory, active: view === "history" },
          ]}
        />
        {view === "sell" && (
          <Link
            href="/obraztsy/vydat"
            className="flex min-h-11 items-center text-sm font-medium text-honey-ink hover:underline desk:min-h-10"
          >
            {t.issueSampleLink}
          </Link>
        )}
      </div>
    </>
  );

  if (view === "history") {
    // W8-B — sotuv tarixi: keyset + filtr (SQL where). Rol: OWNER hammasi,
    // MANAGER faqat o'ziniki (saleHistoryAccess).
    const histAccess = saleHistoryAccess({
      canSell: caps.canSell,
      canSeeHistory: caps.canSeeHistory,
      actorId,
    });
    const histFilters = histAccess.allowed
      ? filtersFromSearchParams(sp, histAccess.managerId)
      : null;
    const histAfter = first(sp.after) ?? null;
    const salesPage =
      histFilters !== null
        ? await fetchSaleHistoryPage(db, {
            filters: histFilters,
            after: histAfter,
            pageSize: SALE_HISTORY_PAGE_SIZE,
          })
        : { rows: [], hasMore: false, nextCursor: null as string | null };
    const recentSales = salesPage.rows;
    const canSeeSalePrice = caps.canSeePrices;
    // Q1 — сумма ВСЕГО отфильтрованного списка (не страницы), валюты раздельно.
    const totalLine =
      canSeeSalePrice && histFilters !== null && recentSales.length > 0
        ? formatSaleTotals(await saleHistoryTotals(db, histFilters), locale)
        : null;

    return (
      <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        {top}
        {retOk && (
          <Alert variant="success" title={t.retTitle} className="mb-4">
            {retOk}
          </Alert>
        )}
        {retErr && (
          <Alert variant="danger" title={t.retErrTitle} className="mb-4">
            {retErr}
          </Alert>
        )}

        {/* W8-B — архив продаж: фильтр + keyset (TZ §5.4 «история: что, когда, кому»). */}
        <section id="sales" className="scroll-mt-4">
          <h2 className="sr-only">{t.historyTitle}</h2>
          {!caps.canSeeHistory && (
            <p className="mb-2 text-sm text-ink-2">{t.onlyYours}</p>
          )}

          <form
            method="get"
            action="/prodazha"
            className="space-y-3 rounded-card border border-line bg-marble p-3"
          >
            <input type="hidden" name="view" value="history" />
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-sm text-ink-2">
                {t.fromDate}
                <input
                  type="date"
                  name="from"
                  defaultValue={first(sp.from) ?? ""}
                  className={inputClass + " mt-1"}
                />
              </label>
              <label className="block text-sm text-ink-2">
                {t.toDate}
                <input
                  type="date"
                  name="to"
                  defaultValue={first(sp.to) ?? ""}
                  className={inputClass + " mt-1"}
                />
              </label>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block text-sm text-ink-2">
                {c.client}
                <input
                  type="search"
                  name="q"
                  defaultValue={first(sp.q) ?? ""}
                  autoComplete="off"
                  className={inputClass + " mt-1"}
                />
              </label>
              <label className="block text-sm text-ink-2">
                {t.returnFilter}
                <select
                  name="returned"
                  defaultValue={first(sp.returned) ?? ""}
                  className={inputClass + " mt-1"}
                >
                  <option value="">{c.all}</option>
                  <option value="no">{t.noReturn}</option>
                  <option value="yes">{t.onlyReturns}</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="secondary" size="md">
                {c.show}
              </Button>
              <Link href="/prodazha?view=history" className={buttonClass("ghost", "sm")}>
                {c.reset}
              </Link>
            </div>
          </form>

          {totalLine && (
            <p className="mt-3 text-sm text-ink-2">
              {t.historyTotal}{" "}
              <span className="tnum font-semibold text-ink">{totalLine}</span>
            </p>
          )}

          {recentSales.length === 0 ? (
            <p className="mt-3 text-ink-2">
              {t.noSales}
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {recentSales.map((s) => {
                let title = t.saleFallback;
                let qty: string | null = null;
                if (s.slab) title = `${s.slab.stoneType.name} — ${s.slab.label}`;
                else if (s.piece)
                  title = `${s.piece.stoneType.name} — ${sl.pieceKind[s.piece.kind] ?? s.piece.kind}`;
                else if (s.batch) {
                  title = `${s.batch.stoneType.name} — ${t.volumeFromBatch}`;
                  qty =
                    [
                      s.qtySlabs !== null && sl.slabsShort(s.qtySlabs),
                      s.qtyAreaM2 !== null &&
                        `${m2Fmt.format(Number(s.qtyAreaM2))} ${sl.m2}`,
                    ]
                      .filter(Boolean)
                      .join(" · ") || null;
                }
                const returned = s.returnedAt !== null;
                const unitStatus = s.slab?.status ?? s.piece?.status ?? null;
                const awaitingCheck = returned && unitStatus === "RETURNED";
                const confirmTarget = s.slab
                  ? { type: "SLAB" as const, id: s.slab.id }
                  : s.piece
                    ? { type: "PIECE" as const, id: s.piece.id }
                    : null;
                const returnable =
                  !returned &&
                  ((!s.slab && !s.piece) || unitStatus === "SOLD");
                // ТЗ №20 F — объёмная продажа: частичный возврат через форму.
                const isVolume = !s.slab && !s.piece && s.batch !== null;
                const partialLabel = returned ? null : partialReturnLabel(s, locale);
                const pendingQty = (s.returns ?? []).reduce(
                  (a, r) => ({
                    slabs: a.slabs + r.pendingSlabs,
                    area: a.area + Number(r.pendingAreaM2.toString()),
                  }),
                  { slabs: 0, area: 0 },
                );
                const pendingText = formatReturnQty(pendingQty.slabs, pendingQty.area, locale);
                // TZ9: amount + sale's own currency. Prisma returns SaleRecord
                // scalars (incl. currency) even when SaleHistoryRow type omits it.
                const saleCurrency = (s as { currency?: string | null }).currency;
                const priceStr = canSeeSalePrice
                  ? formatSaleListPrice(s.price, saleCurrency, m2Fmt, locale)
                  : null;
                // TZ №15 — derived shipment status (legacy null → DONE).
                // Returned supersedes ship badge in UI.
                const shipStatus = returned
                  ? null
                  : deriveShipmentStatus(
                      s.shipment
                        ? {
                            cancelledAt: s.shipment.cancelledAt,
                            completedAt: s.shipment.completedAt,
                            lines: s.shipment.lines.map((l) => ({
                              targetType: l.targetType,
                              qtyOrderedSlabs: l.qtyOrderedSlabs,
                              qtyOrderedAreaM2:
                                l.qtyOrderedAreaM2 == null
                                  ? null
                                  : Number(l.qtyOrderedAreaM2.toString()),
                              qtyShippedSlabs: l.qtyShippedSlabs,
                              qtyShippedAreaM2: Number(
                                l.qtyShippedAreaM2.toString(),
                              ),
                            })),
                          }
                        : null,
                    );
                return (
                  <li
                    key={s.id}
                    className={`rounded-card border p-3 text-sm ${
                      returned
                        ? "border-carnelian-line bg-carnelian-bg"
                        : "border-line bg-marble"
                    }`}
                  >
                    <div className="font-semibold text-ink">
                      {title}
                      {qty && (
                        <span className="font-normal text-ink-2"> · {qty}</span>
                      )}
                      {returned && (
                        <Badge variant="danger" className="ml-2 align-middle">
                          {t.returnedBadge}
                        </Badge>
                      )}
                      {shipStatus && (
                        <Badge
                          variant={
                            shipStatus === "DONE"
                              ? "success"
                              : shipStatus === "PARTIAL"
                                ? "warning"
                                : shipStatus === "CANCELLED"
                                  ? "neutral"
                                  : "warning"
                          }
                          className="ml-2 align-middle"
                        >
                          {shipmentStatusLabel(shipStatus, locale)}
                        </Badge>
                      )}
                    </div>
                    <div className="text-ink-2">
                      {t.clientLine} {s.customerName}
                      {s.customerContact && <> ({s.customerContact})</>}
                    </div>
                    <div className="text-ink-2">
                      {s.manager.name} · {formatTashkentDateTime(s.soldAt)}
                      {priceStr !== null && <> · {priceStr}</>}
                    </div>
                    {/* ТЗ №20 B — «план 05.11, 10:00 · выдано 05.11, 10:40». */}
                    {s.shipment && (s.shipment.plannedAt || s.shipment.deliveryMode) && (
                      <div className="text-ink-2">
                        {t.plan}{" "}
                        {formatShipmentPlan({
                          plannedAt: s.shipment.plannedAt ?? null,
                          plannedHasTime: s.shipment.plannedHasTime === true,
                          deliveryMode: s.shipment.deliveryMode ?? null,
                        }, locale)}
                        {s.shipment.completedAt && (
                          <> · {t.issued} {formatTashkentDateTime(s.shipment.completedAt)}</>
                        )}
                      </div>
                    )}
                    {returned && s.returnedAt && (
                      <div className="mt-1 text-carnelian/80">
                        {t.returnDone}{" "}
                        {formatTashkentDateTime(s.returnedAt)}
                      </div>
                    )}

                    {partialLabel && (
                      <div className="mt-1 font-medium text-amber">{partialLabel}</div>
                    )}
                    {pendingText && (
                      <div className="text-ink-2">
                        {t.pendingAccept} {pendingText}
                      </div>
                    )}

                    {returnable && isVolume && (
                      <ReturnSaleForm
                        saleId={s.id}
                        title={s.batch?.stoneType.name ?? t.saleFallback}
                        soldSlabs={s.qtySlabs}
                        soldAreaM2={s.qtyAreaM2 === null ? null : Number(s.qtyAreaM2.toString())}
                        remSlabs={s.qtySlabs === null ? null : s.qtySlabs - (s.returnedSlabs ?? 0)}
                        remAreaM2={
                          s.qtyAreaM2 === null
                            ? null
                            : Math.round(
                                (Number(s.qtyAreaM2.toString()) -
                                  Number(s.returnedAreaM2?.toString() ?? 0)) *
                                  1000,
                              ) / 1000
                        }
                        priceCents={
                          canSeeSalePrice && s.price !== null
                            ? Math.round(Number(s.price.toString()) * 100)
                            : null
                        }
                        returnedCents={Math.round(Number(s.returnedAmount?.toString() ?? 0) * 100)}
                        currency={
                          saleCurrency === "USD" || saleCurrency === "UZS" ? saleCurrency : null
                        }
                      />
                    )}

                    {returnable && !isVolume && (
                      <form action={returnSaleAction} className="mt-2">
                        <input type="hidden" name="saleRecordId" value={s.id} />
                        <SubmitButton variant="ghost" size="md">
                          {t.returnBtn}
                        </SubmitButton>
                      </form>
                    )}

                    {awaitingCheck && confirmTarget && (
                      <form action={confirmReturnAction} className="mt-2">
                        <input
                          type="hidden"
                          name="targetType"
                          value={confirmTarget.type}
                        />
                        <input
                          type="hidden"
                          name="unitId"
                          value={confirmTarget.id}
                        />
                        <SubmitButton variant="secondary" size="md">
                          {t.confirmChecked}
                        </SubmitButton>
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {salesPage.nextCursor && (
            <div className="mt-4">
              <Link
                href={(() => {
                  const p = new URLSearchParams();
                  const from = first(sp.from);
                  const to = first(sp.to);
                  const q = first(sp.q);
                  const returned = first(sp.returned);
                  if (from) p.set("from", from);
                  if (to) p.set("to", to);
                  if (q) p.set("q", q);
                  if (returned) p.set("returned", returned);
                  p.set("after", salesPage.nextCursor!);
                  p.set("view", "history");
                  return `/prodazha?${p.toString()}`;
                })()}
                className={buttonClass("secondary", "sm")}
              >
                {c.showMore}
              </Link>
            </div>
          )}
        </section>
      </main>
    );
  }

  // ── Вкладка «Продажа» ──
  // Catalog bound: optional name filter (?catalogQ= — глубокие ссылки из
  // заявок и карточки; Enter в фильтре шага 1, когда список обрезан).
  const catalogQ = (first(sp.catalogQ) ?? "").trim();
  // ТЗ №20 L (§13.3) — «Оформить продажу» из заявки партнёра.
  const leadClosed = first(sp.leadClosed) === "1";
  // W7-B / §6.1 шаг 8: ?slab= | ?piece= deep-link. Query ishonchsiz — DB + canSell.
  const preQ = parseSalePreselectQuery({
    slab: sp.slab,
    piece: sp.piece,
  });
  // Ikkala berilsa slab ustun (kamen «Купить» faqat slab yuboradi).
  const preKind = preQ.slabId ? ("SLAB" as const) : preQ.pieceId ? ("PIECE" as const) : null;
  const preId = preQ.slabId ?? preQ.pieceId;
  const now = new Date();

  const [catalog, leadPrefill, preUnit] = await Promise.all([
    loadSaleCatalog({ caps, actorId, locale, catalogQ, now }),
    loadLeadSalePrefill(db, first(sp.fromLead)),
    preKind === "SLAB" && preId
      ? db.slab.findUnique({
          where: { id: preId },
          select: {
            id: true,
            status: true,
            needsCheck: true,
            label: true,
            stoneTypeId: true,
            stoneType: { select: { name: true } },
            reservations: {
              where: { status: "ACTIVE" },
              select: { managerId: true },
              take: 1,
            },
          },
        })
      : preKind === "PIECE" && preId
        ? db.piece.findUnique({
            where: { id: preId },
            select: {
              id: true,
              status: true,
              needsCheck: true,
              kind: true,
              stoneTypeId: true,
              stoneType: { select: { name: true } },
              reservations: {
                where: { status: "ACTIVE" },
                select: { managerId: true },
                take: 1,
              },
            },
          })
        : Promise.resolve(null),
  ]);

  // Deep-link preselect (sof resolve). Parametr yo'q → form oddiy ochiladi.
  let initialPick: SaleFormInitialPick | null = null;
  let preselectBanner: {
    variant: "danger" | "info";
    title: string;
    body: string;
  } | null = null;

  if (preKind && preId) {
    const row: SalePreselectUnitRow | null = preUnit
      ? {
          id: preUnit.id,
          status: preUnit.status,
          needsCheck: preUnit.needsCheck,
          stoneTypeId: preUnit.stoneTypeId,
          stoneName: preUnit.stoneType.name,
          unitLabel:
            "label" in preUnit
              ? preUnit.label
              : sl.pieceKind[(preUnit as { kind: string }).kind] ??
                (preUnit as { kind: string }).kind,
          activeReservationManagerId:
            preUnit.reservations[0]?.managerId ?? null,
        }
      : null;
    const resolved = resolveSalePreselect({
      canSell: caps.canSell,
      actorId,
      kind: preKind,
      requestedId: preId,
      unit: row,
      locale,
    });
    // W1-C — камень на витрине продаётся из шоу-рума (тот же диалог, что по
    // QR): старые ссылки ?slab=/?piece= на него ведут прямо в этот диалог.
    if (!resolved.ok && resolved.reason === "showroom") {
      redirect(showroomSellHref(preKind, preId));
    }
    preselectBanner = salePreselectAlert(resolved, locale);
    if (resolved.ok) {
      initialPick = {
        stoneTypeId: resolved.stoneTypeId,
        mode: resolved.kind,
        unitId: resolved.unitId,
        title: resolved.title,
        subtitle: resolved.subtitle,
      };
    }
  }

  return (
    <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:max-w-[1168px] xl:p-8 xl:[&>*]:max-w-[760px]">
      {top}
      <HistoryHashRedirect />

      {ok && what && (
        <Alert variant="success" title={t.okTitle} className="mb-4">
          {what}
          {customer && <> · {customer}</>}
        </Alert>
      )}

      {preselectBanner && (
        <Alert
          variant={preselectBanner.variant}
          title={preselectBanner.title}
          className="mb-4"
        >
          {preselectBanner.body}
        </Alert>
      )}

      {catalog.catalogTruncated && (
        <Alert variant="warning" title={t.catalogLimited} className="mb-4">
          <p>
            {sl.capNotice(catalog.typesShown, catalog.stoneTypesTotal, t.capWhatTypes)}
          </p>
          {catalog.nestedTruncated && (
            <p className="mt-1 text-sm">
              {t.nestedTruncated}
            </p>
          )}
        </Alert>
      )}

      {leadClosed && (
        <Alert variant="success" className="mb-3">
          {t.leadClosed}
        </Alert>
      )}
      <SaleForm
        stoneTypes={catalog.stoneTypes}
        initialPick={initialPick}
        leadPrefill={leadPrefill}
        catalogTruncated={catalog.catalogTruncated}
      />
    </main>
  );
}
