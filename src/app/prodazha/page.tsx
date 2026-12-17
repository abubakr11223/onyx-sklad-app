// Страница «Продажа и списание» (S2-B; TZ §5.4, §6.1 шаг 8, §6.2, §7.6).
// Server component. U2-C: две вкладки — «Продажа» (флоу в клиентском
// SaleForm, каталог — sale-catalog.ts) и «История» (фильтр + keyset, W8-B).
// Выдача образца — отдельный экран /obraztsy/vydat (ссылка «Выдать образец»).

import { stoneSlabName } from "@/lib/slab-name";
import { loadLeadSalePrefill } from "@/lib/partners";
import { loadClientHitById } from "@/lib/client-search";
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
  parseTashkentDayStart,
} from "@/lib/sale-history";
import { getCapabilities, getCurrentUser } from "@/lib/session";
import { formatTashkentDate, formatTashkentDateTime } from "@/lib/datetime";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import Tabs from "@/components/ui/Tabs";
import Button, { buttonClass } from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import PageHeader from "@/components/ui/PageHeader";
import BottomActionBar from "@/components/ui/BottomActionBar";
import { ListRow, ListSection, RowIcon } from "@/components/ui/List";
import {
  BigAmount,
  BlockRow,
  Cell,
  FilterDisclosure,
  FormRow,
  RowSelect,
  SearchIconSlot,
  rowInputClass,
  rowSelectClass,
  searchInputClass,
} from "./_ui/rows";
import { CheckIcon, ClockIcon, TruckIcon } from "./_ui/icons";
import salesUi from "@/i18n/sales-ui";
import { type SaleFormInitialPick } from "./SaleForm";
import SaleCheckForm, { type SaleFromReservation } from "./SaleCheckForm";
import type { ClientHit } from "./client-actions";
import {
  DEFAULT_RESERVATION_DAYS,
  RESERVATION_DAYS_KEY,
  parseReservationDaysConfig,
} from "@/lib/reservations";
import { confirmReturnAction, returnSaleAction } from "./actions";
import ReturnSaleForm from "./ReturnSaleForm";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import HistoryHashRedirect from "./HistoryHashRedirect";
import { formatReturnQty, partialReturnLabel } from "@/lib/sale-returns";
import {
  parseSalePreselectQuery,
  parseSaleVolumePreselectQuery,
  resolveSalePreselect,
  resolveSaleVolumePreselect,
  salePreselectAlert,
  type SalePreselectUnitRow,
  type SaleVolumePreselectRow,
} from "./sale-preselect";
import { formatSaleListPrice, formatSaleTotals } from "./format-sale-price";
import { formatMoney, formatMoneyNumber } from "@/lib/money";
import { parseSalePaidSplit } from "./sale-paid-split";
import { payMethodLabel } from "@/lib/payment-rows";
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
  const actor = await getCurrentUser();
  const actorId = actor?.id ?? null;
  const actorRole = actor?.role ?? null;

  const ui = salesUi[locale];

  // F2-B — iOS: большой заголовок (PageHeader) + сегменты «Продажа | История».
  const top = (
    <>
      <PageHeader
        title={t.title}
        actions={
          view === "sell" ? (
            <Link href="/obraztsy/vydat" className={buttonClass("secondary", "md")}>
              {t.issueSampleLink}
            </Link>
          ) : undefined
        }
      />
      <Tabs
        underline={false}
        label={c.tabs}
        className="mb-5"
        items={[
          { href: "/prodazha", label: t.tabSell, active: view === "sell" },
          { href: "/prodazha?view=history", label: t.tabHistory, active: view === "history" },
        ]}
      />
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
    const fFrom = first(sp.from) ?? "";
    const fTo = first(sp.to) ?? "";
    const fQ = first(sp.q) ?? "";
    const fRet = first(sp.returned) ?? "";
    const filterCount = [fFrom, fTo, fRet].filter(Boolean).length;
    const anyFilter = filterCount > 0 || fQ !== "";

    const canSeeSalePrice = caps.canSeePrices;
    // Q1 — сумма ВСЕГО отфильтрованного списка (не страницы), валюты раздельно.
    const totalLine =
      canSeeSalePrice && histFilters !== null && recentSales.length > 0
        ? formatSaleTotals(await saleHistoryTotals(db, histFilters), locale)
        : null;

    return (
      <main className="mx-auto w-full max-w-[760px] p-4 pb-12 md:p-6 xl:max-w-[1200px] xl:p-8">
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

          {/* F2-B — поиск iOS сверху, даты и возвраты — в свёрнутых «Фильтрах». */}
          <form method="get" action="/prodazha" role="search">
            <input type="hidden" name="view" value="history" />
            <div className="relative mb-2">
              <SearchIconSlot />
              <input
                type="search"
                name="q"
                defaultValue={fQ}
                autoComplete="off"
                aria-label={c.client}
                placeholder={ui.searchClientPh}
                className={searchInputClass}
              />
            </div>
            <FilterDisclosure title={ui.filters} open={filterCount > 0} count={filterCount}>
              <FormRow label={t.fromDate} htmlFor="h-from">
                <input id="h-from" type="date" name="from" defaultValue={fFrom} className={rowInputClass} />
              </FormRow>
              <FormRow label={t.toDate} htmlFor="h-to">
                <input id="h-to" type="date" name="to" defaultValue={fTo} className={rowInputClass} />
              </FormRow>
              <FormRow label={t.returnFilter} htmlFor="h-returned">
                <RowSelect>
                  <select id="h-returned" name="returned" defaultValue={fRet} className={rowSelectClass}>
                    <option value="">{c.all}</option>
                    <option value="no">{t.noReturn}</option>
                    <option value="yes">{t.onlyReturns}</option>
                  </select>
                </RowSelect>
              </FormRow>
              <BlockRow className="flex gap-2">
                <Button type="submit" variant="primary" size="md" className="flex-1">
                  {c.show}
                </Button>
                <Link href="/prodazha?view=history" className={buttonClass("ghost", "md")}>
                  {c.reset}
                </Link>
              </BlockRow>
            </FilterDisclosure>
          </form>

          {(totalLine || anyFilter || !caps.canSeeHistory) && (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 px-4 text-[15px] text-ink-2">
              <span>
                {!caps.canSeeHistory && <>{t.onlyYours} </>}
                {totalLine && (
                  <>
                    {t.historyTotal} <span className="tnum font-semibold text-ink">{totalLine}</span>
                  </>
                )}
              </span>
              {anyFilter && (
                <Link href="/prodazha?view=history" className="flex min-h-11 items-center font-medium text-honey-ink desk:min-h-9">
                  {c.reset}
                </Link>
              )}
            </div>
          )}

          {recentSales.length === 0 ? (
            <ListSection as="div">
              <ListRow title={<span className="text-ink-2">{t.noSales}</span>} />
            </ListSection>
          ) : (
            <ListSection as="div" className="mb-4">
              {recentSales.map((s) => {
                let title = t.saleFallback;
                let qty: string | null = null;
                if (s.slab) title = stoneSlabName(s.slab.stoneType.name, s.slab, locale);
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
                const shipVariant =
                  shipStatus === "DONE"
                    ? ("success" as const)
                    : shipStatus === "CANCELLED"
                      ? ("neutral" as const)
                      : ("warning" as const);
                return (
                  <Cell key={s.id} className={returned ? "bg-carnelian-bg/60" : ""}>
                    {/* F2-B — строка истории iOS: что · сумма справа, ниже клиент и мета. */}
                    <div className="flex items-start justify-between gap-3">
                      <p className="min-w-0 text-[17px] font-semibold leading-snug text-ink desk:text-[15px]">
                        {title}
                        {qty && <span className="font-normal text-ink-2"> · {qty}</span>}
                      </p>
                      {priceStr !== null && (
                        <p className={"tnum shrink-0 text-[17px] font-semibold desk:text-[15px] " + (returned ? "text-ink-3 line-through" : "text-ink")}>
                          {priceStr}
                        </p>
                      )}
                    </div>
                    <p className="text-[15px] leading-snug text-ink">
                      {s.customerName}
                      {s.customerContact && <span className="text-ink-2"> · {s.customerContact}</span>}
                    </p>
                    <p className="text-[13px] text-ink-2">
                      {s.manager.name} · {formatTashkentDateTime(s.soldAt)}
                    </p>
                    {(returned || shipStatus) && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {returned && <Badge variant="danger">{t.returnedBadge}</Badge>}
                        {shipStatus && (
                          <Badge variant={shipVariant}>{shipmentStatusLabel(shipStatus, locale)}</Badge>
                        )}
                      </div>
                    )}
                    {/* ТЗ №20 B — «план 05.11, 10:00 · выдано 05.11, 10:40». */}
                    {s.shipment && (s.shipment.plannedAt || s.shipment.deliveryMode) && (
                      <p className="mt-1 text-[13px] text-ink-2">
                        {t.plan}{" "}
                        {formatShipmentPlan({
                          plannedAt: s.shipment.plannedAt ?? null,
                          plannedHasTime: s.shipment.plannedHasTime === true,
                          deliveryMode: s.shipment.deliveryMode ?? null,
                        }, locale)}
                        {s.shipment.completedAt && (
                          <> · {t.issued} {formatTashkentDateTime(s.shipment.completedAt)}</>
                        )}
                      </p>
                    )}
                    {returned && s.returnedAt && (
                      <p className="mt-1 text-[13px] text-carnelian">
                        {t.returnDone} {formatTashkentDateTime(s.returnedAt)}
                      </p>
                    )}
                    {partialLabel && (
                      <p className="mt-1 text-[13px] font-medium text-amber">{partialLabel}</p>
                    )}
                    {pendingText && (
                      <p className="text-[13px] text-ink-2">
                        {t.pendingAccept} {pendingText}
                      </p>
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
                      <form data-offline-kind="saleReturn" action={returnSaleAction} className="mt-1">
                        <input type="hidden" name="saleRecordId" value={s.id} />
                        <ConfirmSubmitButton
                          variant="ghost"
                          size="md"
                          className="-ms-3"
                          message={t.returnConfirm(title, s.customerName)}
                        >
                          {t.returnBtn}
                        </ConfirmSubmitButton>
                      </form>
                    )}

                    {awaitingCheck && confirmTarget && (
                      <form data-offline-kind="saleReturnConfirm" action={confirmReturnAction} className="mt-2">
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
                  </Cell>
                );
              })}
            </ListSection>
          )}

          {salesPage.nextCursor && (
            <div className="flex justify-center">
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
                className={buttonClass("secondary", "md")}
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
  // Правка №35 — «Продать» из брони: ?fromRes=<id> (+ ?slab= / ?batch= …).
  // Своя активная бронь (или любая — у кого видны все): клиент, количество и
  // «закрыть бронь этой продажей» подставляются сами.
  const fromResId = (first(sp.fromRes) ?? "").slice(0, 64);
  const resRow = fromResId
    ? await db.reservation.findFirst({
        where: {
          id: fromResId,
          status: "ACTIVE",
          ...(caps.canSeeAllReservations ? {} : { managerId: actorId ?? "—" }),
        },
        select: {
          id: true,
          slabId: true,
          pieceId: true,
          batchId: true,
          batchPatternId: true,
          qtySlabs: true,
          qtyAreaM2: true,
          customerName: true,
          client: { select: { id: true, name: true, phone: true, type: true } },
        },
      })
    : null;
  const fromReservation: SaleFromReservation | null = resRow
    ? {
        id: resRow.id,
        who: resRow.customerName,
        qtySlabs: resRow.qtySlabs !== null ? String(resRow.qtySlabs) : "",
        qtyAreaM2:
          resRow.qtyAreaM2 !== null && resRow.qtySlabs === null
            ? String(Number(resRow.qtyAreaM2)).replace(".", ",")
            : "",
      }
    : null;
  const resQuery = resRow
    ? resRow.slabId
      ? { slab: resRow.slabId }
      : resRow.pieceId
        ? { piece: resRow.pieceId }
        : resRow.batchPatternId
          ? { pattern: resRow.batchPatternId }
          : resRow.batchId
            ? { batch: resRow.batchId }
            : {}
    : {};
  const spEff: Record<string, string | string[] | undefined> = resRow
    ? { ...sp, slab: undefined, piece: undefined, pattern: undefined, batch: undefined, ...resQuery }
    : sp;
  const resClient: ClientHit | null = resRow?.client
    ? { id: resRow.client.id, name: resRow.client.name, phone: resRow.client.phone, type: resRow.client.type }
    : null;

  // W7-B / §6.1 шаг 8: ?slab= | ?piece= deep-link. Query ishonchsiz — DB + canSell.
  const preQ = parseSalePreselectQuery({
    slab: spEff.slab,
    piece: spEff.piece,
  });
  // Ikkala berilsa slab ustun (kamen «Купить» faqat slab yuboradi).
  const preKind = preQ.slabId ? ("SLAB" as const) : preQ.pieceId ? ("PIECE" as const) : null;
  const preId = preQ.slabId ?? preQ.pieceId;
  const now = new Date();

  // G2 — QR партии / узора: ?batch= | ?pattern= (если нет ?slab=/?piece=).
  // Вид камня — фильтр каталога, чтобы он точно попал в список формы.
  const volQ = preKind ? { batchId: null, patternId: null } : parseSaleVolumePreselectQuery(spEff);
  let volRow: SaleVolumePreselectRow | null = null;
  if (volQ.patternId) {
    const p = await db.batchPattern.findUnique({
      where: { id: volQ.patternId },
      select: { id: true, batchId: true, batch: { select: { stoneTypeId: true, stoneType: { select: { name: true } } } } },
    });
    if (p) {
      volRow = {
        kind: "PATTERN",
        id: p.id,
        batchId: p.batchId,
        stoneTypeId: p.batch.stoneTypeId,
        stoneName: p.batch.stoneType.name,
      };
    }
  } else if (volQ.batchId) {
    const b = await db.batch.findUnique({
      where: { id: volQ.batchId },
      select: { id: true, stoneTypeId: true, stoneType: { select: { name: true } } },
    });
    if (b) {
      volRow = { kind: "BATCH", id: b.id, batchId: b.id, stoneTypeId: b.stoneTypeId, stoneName: b.stoneType.name };
    }
  }
  const volResolved = resolveSaleVolumePreselect({ canSell: caps.canSell, query: volQ, row: volRow, locale });

  // Единый выбор камня: вид выбирают в StonePicker (поиск на сервере, по
  // страницам), весь каталог в форму больше не грузится. ?catalogQ= — точное
  // название вида (ссылки с карточки камня и из заявок) открывает сразу его,
  // иначе становится запросом в поиске выбора.
  const [leadPrefill, namedType, resCfg, preClient] = await Promise.all([
    loadLeadSalePrefill(db, first(sp.fromLead)),
    catalogQ !== ""
      ? db.stoneType.findFirst({
          where: { isArchived: false, name: { equals: catalogQ, mode: "insensitive" } },
          select: { id: true },
        })
      : Promise.resolve(null),
    db.appConfig.findUnique({ where: { key: RESERVATION_DAYS_KEY }, select: { value: true } }),
    // Правка №39 — «Продать»/«Забронировать» с карточки клиента (?clientId=):
    // клиент уже выбран (его объекты форма подгрузит сама).
    loadClientHitById(db, {
      clientId: first(sp.clientId),
      canSeeAllClients: caps.canSeeAllClients,
      actorId,
    }),
  ]);
  const defaultDays = resCfg ? parseReservationDaysConfig(resCfg.value) : DEFAULT_RESERVATION_DAYS;
  const initialClient: ClientHit | null = resClient ?? preClient;

  const preUnit = await (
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
        : Promise.resolve(null)
  );

  // Цели продажи грузим только для вида, который уже известен из ссылки.
  const preloadIds = [
    ...new Set(
      [
        preUnit?.stoneTypeId,
        volResolved.ok ? volResolved.stoneTypeId : null,
        leadPrefill?.stoneTypeId,
        namedType?.id,
      ].filter((x): x is string => Boolean(x)),
    ),
  ];
  const catalog = await loadSaleCatalog({
    caps,
    actorId,
    locale,
    catalogQ: "",
    now,
    stoneTypeIds: preloadIds,
  });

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
      isOwner: actorRole === "OWNER",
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
  } else if (volResolved.ok) {
    // Узор — сразу цель «узор»; партия — объём (без узоров) или шаг 2 по ней.
    initialPick = {
      stoneTypeId: volResolved.stoneTypeId,
      mode: volResolved.kind === "PATTERN" ? "PATTERN_VOLUME" : "BATCH_VOLUME",
      unitId: volResolved.id,
      title: "",
      subtitle: "",
    };
  } else if (volResolved.reason === "not_found") {
    preselectBanner = {
      variant: "danger",
      title: t.pre.alertTitle,
      body: volResolved.message ?? t.pre.alertBody,
    };
  }

  // F2-B — экран «Продажа оформлена» (p3 success): галочка, крупная сумма,
  // способ оплаты и клиент, куда дальше. Параметры sum/cur/pay/debt — только
  // показ (их ставит submitSale вместе с what/customer).
  // Правка №34 — продажа-чек: несколько строк «что» (по одной на запись).
  const whats = Array.isArray(sp.what) ? sp.what.filter(Boolean) : what ? [what] : [];
  if (ok && what) {
    const sumNum = Number(first(sp.sum) ?? "");
    const cur = first(sp.cur);
    const curOk = cur === "UZS" || cur === "USD";
    const payRaw = first(sp.pay) ?? "";
    const debtNum = Number(first(sp.debt) ?? "");
    // Единый вид денег: «$150,50» / «1 500 000 сум» (src/lib/money.ts).
    const money = (n: number) =>
      curOk ? formatMoney(n, cur, locale) : formatMoneyNumber(n, "USD");
    const showMoney = caps.canSeePrices && Number.isFinite(sumNum) && sumNum > 0;
    const payLabel =
      payRaw in sl.payMethod ? sl.payMethod[payRaw as keyof typeof sl.payMethod] : null;
    const hasDebt = showMoney && Number.isFinite(debtNum) && debtNum > 0;
    // Реальная раскладка: сколько каким способом + долг со сроком. Старые
    // ссылки без ?paid= показывают прежний единственный способ.
    const paidSplit = showMoney ? parseSalePaidSplit(first(sp.paid)) : [];
    const dueDay = hasDebt ? parseTashkentDayStart(first(sp.due) ?? "") : null;
    const paidLine = paidSplit
      .map((r) => `${payMethodLabel(r.method, locale).toLowerCase()} ${money(r.amount)}`)
      .join(" + ");
    const debtLine = hasDebt
      ? `${ui.debtLower} ${money(debtNum)}${dueDay ? ` ${ui.debtUntil(formatTashkentDate(dueDay))}` : ""}`
      : "";
    const mixed = paidSplit.length > 1 || (hasDebt && paidSplit.length > 0);
    const paySummary = mixed
      ? [paidLine, debtLine].filter(Boolean).join(" · ")
      : hasDebt
        ? debtLine
        : payLabel;
    return (
      <main className="mx-auto w-full max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <HistoryHashRedirect />
        <section aria-labelledby="sale-ok-title" className="pt-6 text-center">
          <span
            aria-hidden="true"
            className="mx-auto mb-4 grid size-16 place-items-center rounded-full bg-malachite text-marble"
          >
            <CheckIcon width={34} height={34} strokeWidth={2.5} />
          </span>
          <h1 id="sale-ok-title" className="mb-2 text-[22px] font-bold text-ink">
            {t.okTitle}
          </h1>
          {showMoney ? (
            <BigAmount
              amount={money(sumNum)}
              sub={[paySummary, customer].filter(Boolean).join(" · ") || undefined}
            />
          ) : (
            customer && <p className="mb-6 text-[17px] text-ink-2">{customer}</p>
          )}
        </section>

        {leadClosed && (
          <Alert variant="success" className="mb-4">
            {t.leadClosed}
          </Alert>
        )}

        <ListSection title={ui.receipt}>
          {whats.map((w, i) => (
            <ListRow key={`${i}-${w}`} title={w} />
          ))}
          {customer && <ListRow header={c.client} title={customer} />}
          {paidSplit.length > 0
            ? paidSplit.map((r) => (
                <ListRow
                  key={r.method}
                  header={payMethodLabel(r.method, locale)}
                  title={<span className="tnum">{money(r.amount)}</span>}
                />
              ))
            : payLabel && !hasDebt && <ListRow header={ui.successPayment} title={payLabel} />}
          {hasDebt && (
            <ListRow
              header={ui.debtTitle}
              title={<span className="tnum text-carnelian">{money(debtNum)}</span>}
              subtitle={dueDay ? ui.debtUntil(formatTashkentDate(dueDay)) : undefined}
            />
          )}
        </ListSection>

        <ListSection>
          {caps.canSeeShipments && (
            <ListRow
              href="/otgruzki"
              media={
                <RowIcon tone="ink">
                  <TruckIcon />
                </RowIcon>
              }
              title={ui.toShipments}
              chevron
            />
          )}
          <ListRow
            href="/prodazha?view=history"
            media={
              <RowIcon tone="ink">
                <ClockIcon />
              </RowIcon>
            }
            title={ui.toHistory}
            chevron
          />
        </ListSection>

        <BottomActionBar>
          <Link href="/prodazha" className={buttonClass("primary", "lg", "flex-1")}>
            {ui.newSale}
          </Link>
        </BottomActionBar>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-[760px] p-4 pb-12 md:p-6 xl:max-w-[1200px] xl:p-8 xl:[&>*]:max-w-[760px]">
      {top}
      <HistoryHashRedirect />

      {preselectBanner && (
        <Alert
          variant={preselectBanner.variant}
          title={preselectBanner.title}
          className="mb-4"
        >
          {preselectBanner.body}
        </Alert>
      )}

      {leadClosed && (
        <Alert variant="success" className="mb-3">
          {t.leadClosed}
        </Alert>
      )}
      <SaleCheckForm
        stoneTypes={catalog.stoneTypes}
        initialPick={initialPick}
        leadPrefill={leadPrefill}
        initialStoneId={namedType?.id ?? null}
        initialQuery={namedType ? "" : catalogQ}
        initialClient={initialClient}
        fromReservation={fromReservation}
        intent={first(sp.intent) === "reserve" ? "reserve" : "sale"}
        canSell={caps.canSell}
        canReserve={caps.canReserve}
        defaultDays={defaultDays}
      />
    </main>
  );
}
