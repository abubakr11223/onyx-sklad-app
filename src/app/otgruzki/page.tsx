// TZ №15 Slice 1 — warehouse «Отгрузки»: open queue + archive + confirm.
import type { Metadata } from "next";
import Link from "next/link";
import Tabs from "@/components/ui/Tabs";
import EmptyState from "@/components/ui/EmptyState";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { formatTashkentDate, formatTashkentDateTime } from "@/lib/datetime";
import {
  listShipmentsPage,
  SHIPMENTS_PAGE_SIZE,
  shipmentFiltersActive,
  shipmentFiltersFromSearchParams,
  formatShipmentPlan,
} from "@/lib/shipments";
import NoAccess from "@/components/NoAccess";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import Button, { buttonClass } from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import Alert from "@/components/ui/Alert";
import Field, { inputClass } from "@/components/ui/Field";
import {
  acceptSaleReturnAction,
  confirmShipmentAction,
  toggleShipmentUrgentAction,
  updateShipmentPlanAction,
} from "./actions";
import {
  listPendingSaleReturns,
  parseReturnParts,
} from "@/lib/sale-returns";
import { formatLocation } from "@/lib/locations";
import CollapsibleList from "@/components/ui/CollapsibleList";
import type { ShipmentListLine } from "@/lib/shipments";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import common from "@/i18n/common";
import otgruzki, { otgruzkiMessage } from "@/i18n/otgruzki";
import PendingSubmit from "@/app/_components/PendingSubmit";

export const dynamic = "force-dynamic";

/** Снимок локации хранится по-русски («Блок A1 · ориентир 3») — на uz
 *  переводим только служебные слова; имя блока и ориентир — как есть. */
function snapshotLoc(snapshot: string, locale: Locale): string {
  if (locale === "ru") return snapshot;
  const m = /^Блок (.+?)(?: · ориентир (.+))?$/.exec(snapshot);
  return m ? otgruzki[locale].location(m[1], m[2] ?? "") : snapshot;
}

/** Сводка строк задачи в архиве: «3 строки · 12 пл. · 40,5 м²». */
function shipmentLinesSummary(
  lines: ReadonlyArray<ShipmentListLine>,
  locale: Locale,
): string {
  const t = otgruzki[locale];
  const sum = (pick: (l: ShipmentListLine) => number | null): number | null =>
    lines.reduce<number | null>((acc, l) => {
      const v = pick(l);
      return v == null ? acc : (acc ?? 0) + v;
    }, null);
  const area = sum((l) => l.qtyOrderedAreaM2);
  return [
    t.lines(lines.length),
    t.qty(
      sum((l) => l.qtyOrderedSlabs),
      area === null ? null : Math.round(area * 1000) / 1000,
    ),
  ]
    .filter(Boolean)
    .join(" · ");
}

export async function generateMetadata(): Promise<Metadata> {
  return { title: otgruzki[await getLocale()].metaTitle };
}

type SP = Record<string, string | string[] | undefined>;
function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

export default async function OtgruzkiPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const caps = await getCapabilities();
  // Server-side gate (nav is cosmetic only).
  if (!caps.canSeeShipments) {
    return (
      <main className="max-w-3xl p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const locale = await getLocale();
  const t = otgruzki[locale];
  const c = common[locale];
  const sp = await searchParams;
  const tab = first(sp.tab) === "archive" ? "archive" : "open";
  const ok = first(sp.ok);
  const err = first(sp.err);
  const actorId = await currentActorId();
  // OWNER + WAREHOUSE see all (canConfirmShipment); MANAGER own managerId only.
  // Do not use canSeeHistory alone — managers lack it, warehouse has confirm.
  const canSeeAll = caps.canConfirmShipment || caps.canSeeAllClients;

  // ТЗ №15 §3.2/§7.7 — поиск/фильтр по клиенту, типу, дате, менеджеру.
  const filters = shipmentFiltersFromSearchParams({
    client: first(sp.client),
    kind: first(sp.kind),
    from: first(sp.from),
    to: first(sp.to),
    manager: first(sp.manager),
    today: first(sp.today),
  });
  const filtersOn = shipmentFiltersActive(filters);
  // W3-T5 — keyset-курсор (isUrgent+createdAt+id). Раньше архив обрывался на
  // «последних 100» без всякой ссылки дальше.
  const after = first(sp.after) || null;

  const page = await listShipmentsPage(db, {
    canSeeAll,
    actorId,
    tab,
    filters,
    cursor: after,
    pageSize: SHIPMENTS_PAGE_SIZE,
    locale,
  });
  const items = page.items;

  // Ссылка «Показать ещё» несёт вкладку и все фильтры: следующая страница —
  // продолжение ТОГО ЖЕ отфильтрованного списка.
  const buildHref = (over: { after?: string }) => {
    const p = new URLSearchParams();
    if (tab === "archive") p.set("tab", "archive");
    if (filters.client?.trim()) p.set("client", filters.client.trim());
    if (filters.kind) p.set("kind", filters.kind);
    if (first(sp.from)) p.set("from", first(sp.from));
    if (first(sp.to)) p.set("to", first(sp.to));
    if (canSeeAll && filters.managerId?.trim()) {
      p.set("manager", filters.managerId.trim());
    }
    if (over.after) p.set("after", over.after);
    const s = p.toString();
    return "/otgruzki" + (s ? `?${s}` : "");
  };

  // ТЗ №20 F — возвраты, ждущие приёма складом (отгруженный камень едет назад).
  const pendingReturns =
    tab === "open"
      ? await listPendingSaleReturns(db, { managerId: canSeeAll ? null : actorId })
      : { rows: [], locationIds: [] };
  const returnLocs = new Map(
    (pendingReturns.locationIds.length
      ? await db.batchLocation.findMany({
          where: { id: { in: pendingReturns.locationIds } },
          select: { id: true, block: true, landmark: true },
        })
      : []
    ).map((l) => [
      l.id,
      formatLocation(l.block, l.landmark, locale),
    ]),
  );

  // Список менеджеров для фильтра — только тем, кто видит все отгрузки.
  // Ограничен: сотрудников десятки, не тысячи.
  const managers = canSeeAll
    ? await db.user.findMany({
        where: { isActive: true, role: { in: ["MANAGER", "OWNER"] } },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
        take: 100,
      })
    : [];

  return (
    <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-6">
        <h1 className="text-display font-semibold text-ink">{t.title}</h1>
      </header>

      {ok === "shipped" && (
        <Alert variant="success" title={t.done} className="mb-3">
          {t.okShipped}
        </Alert>
      )}
      {ok === "return" && (
        <Alert variant="success" title={t.done} className="mb-3">
          {t.okReturn}
        </Alert>
      )}
      {ok === "plan" && (
        <Alert variant="success" title={t.done} className="mb-3">
          {t.okPlan}
        </Alert>
      )}
      {/* Фото не обязано ронять отгрузку: камень уже выдан физически. Неудача
          с картинкой — предупреждение, а не ошибка (ТЗ №15 §3.3). */}
      {first(sp.warn) && (
        <Alert variant="warning" title={t.warnPhotoTitle} className="mb-3">
          {first(sp.warn)}
        </Alert>
      )}
      {err && (
        <Alert variant="danger" title={t.failed} className="mb-3">
          {otgruzkiMessage(err, locale)}
        </Alert>
      )}

      <Tabs
        className="mb-4"
        label={c.tabs}
        items={[
          { href: "/otgruzki", label: t.tabOpen, active: tab === "open" && !filters.today },
          // ТЗ №20 B — задачи с плановой датой сегодня.
          { href: "/otgruzki?today=1", label: t.tabToday, active: tab === "open" && !!filters.today },
          { href: "/otgruzki?tab=archive", label: t.tabArchive, active: tab === "archive" },
        ]}
      />

      {/* ТЗ №15 §3.2/§7.7 — поиск/фильтр: клиент, тип, дата, менеджер.
          GET-форма: фильтр остаётся в ссылке — её можно сохранить и переслать. */}
      <form method="get" className="mb-4">
        <input type="hidden" name="tab" value={tab} />
        {/* Телефон: две колонки, клиент — на всю ширину (фильтры не
            занимают весь экран над списком задач). */}
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <div className="col-span-2 lg:col-span-1">
            <Field
              id="f-client"
              name="client"
              label={t.fClient}
              defaultValue={filters.client ?? ""}
            />
          </div>
          <div>
            <label htmlFor="f-kind" className="mb-1 block text-xs font-medium text-ink-2">
              {t.fKind}
            </label>
            <select
              id="f-kind"
              name="kind"
              defaultValue={filters.kind ?? ""}
              className={inputClass}
            >
              <option value="">{c.all}</option>
              <option value="SALE">{t.kindSale}</option>
              <option value="SAMPLE">{t.kindSample}</option>
              <option value="SHOWROOM">{t.kindShowroom}</option>
            </select>
          </div>
          <Field
            id="f-from"
            name="from"
            type="date"
            label={t.fFrom}
            defaultValue={first(sp.from)}
          />
          <Field
            id="f-to"
            name="to"
            type="date"
            label={t.fTo}
            defaultValue={first(sp.to)}
          />
          {managers.length > 0 && (
            <div>
              <label
                htmlFor="f-manager"
                className="mb-1 block text-xs font-medium text-ink-2"
              >
                {t.fManager}
              </label>
              <select
                id="f-manager"
                name="manager"
                defaultValue={filters.managerId ?? ""}
                className={inputClass}
              >
                <option value="">{c.all}</option>
                {managers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <Button type="submit" variant="secondary" size="sm">
            {c.show}
          </Button>
          {filtersOn && (
            <Link
              href={tab === "archive" ? "/otgruzki?tab=archive" : "/otgruzki"}
              className="inline-flex min-h-11 items-center text-sm text-ink-2 underline md:min-h-0"
            >
              {t.resetFilter}
            </Link>
          )}
        </div>
      </form>

      {pendingReturns.rows.length > 0 && (
        <section className="mb-4">
          <h2 className="mb-2 text-base font-semibold text-ink">{t.returnsTitle}</h2>
          <ul className="flex flex-col gap-3">
            {pendingReturns.rows.map((r) => {
              const sale = r.saleRecord;
              const where = [
                ...new Set(
                  parseReturnParts(r.parts)
                    .filter((p) => p.shipped && p.batchLocationId)
                    .map((p) => returnLocs.get(p.batchLocationId!) ?? ""),
                ),
              ]
                .filter(Boolean)
                .join(", ");
              return (
                <li key={r.id}>
                  <Card className="border-honey">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-ink">
                          {sale.batch?.stoneType.name ?? t.stoneFallback}
                          {sale.batchPattern ? ` · ${t.patternQuoted(sale.batchPattern.description)}` : ""}
                        </p>
                        <p className="text-sm text-ink-2">
                          {sale.customerName}
                          {sale.site ? ` · ${sale.site.name}` : ""}
                        </p>
                        <p className="tnum text-sm text-ink">
                          {t.takeBack}{" "}
                          {t.qty(
                            r.pendingSlabs !== null && r.pendingSlabs > 0 ? r.pendingSlabs : null,
                            Number(r.pendingAreaM2) > 1e-9 ? Number(r.pendingAreaM2) : null,
                          )}
                          {where ? ` · ${t.returnTo(where)}` : ""}
                        </p>
                        <p className="text-sm text-ink-2">
                          {r.destination === "REMAINDER" ? t.destRemainder : t.destSame}
                        </p>
                        {r.reason && (
                          <p className="text-sm text-ink-2">
                            <span className="text-ink-2">{t.reason}</span> {r.reason}
                          </p>
                        )}
                        <p className="mt-1 text-xs text-ink-2">
                          {t.returnBy(r.createdBy.name)} ·{" "}
                          {formatTashkentDateTime(r.createdAt)}
                          {` · ${r.isFull ? t.fullReturn : t.partialReturn}`}
                        </p>
                      </div>
                      <Badge variant="warning">{t.awaitsAccept}</Badge>
                    </div>
                    {caps.canConfirmShipment && (
                      <form action={acceptSaleReturnAction} className="mt-3 border-t border-line pt-3">
                        <input type="hidden" name="saleReturnId" value={r.id} />
                        <SubmitButton className="w-full sm:w-auto">
                          {t.acceptReturn}
                        </SubmitButton>
                      </form>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {items.length === 0 ? (
        <EmptyState title={tab === "open" ? t.emptyOpen : t.emptyArchive} />
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((s) => (
            <li key={s.id}>
              <Card className={s.planOverdue ? "border-carnelian-line" : undefined}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    {/* ТЗ №20 §7.4 — тип задачи: бейдж с рамкой (не путать со статусом). */}
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      {s.isSample ? (
                        <Badge variant="type-sample">{t.kindSample}</Badge>
                      ) : s.isShowroom ? (
                        <Badge variant="type-showroom">{t.kindShowroom}</Badge>
                      ) : (
                        <Badge variant="type-sale">{t.kindSale}</Badge>
                      )}
                      {/* ТЗ №15 §8.5 — клиент ждёт: задача идёт первой в очереди. */}
                      {s.isUrgent && <Badge variant="danger">{t.urgent}</Badge>}
                    </div>
                    <p className="text-base font-semibold text-ink">{s.stoneLabel}</p>
                    <p className="text-sm text-ink-2">
                      {s.clientName ?? "—"}
                      {s.siteName ? ` · ${s.siteName}` : ""}
                    </p>
                    {/* ТЗ №20 B — «Заберут: 05.11, 10:00 · самовывоз»; в архиве
                        — план рядом с фактом выдачи (видно опоздания). */}
                    {formatShipmentPlan(s, locale) && (
                      <p className={`text-sm ${s.planOverdue ? "font-medium text-carnelian" : "text-ink"}`}>
                        {tab === "archive" ? t.plan : t.pickup}: {formatShipmentPlan(s, locale)}
                        {s.planOverdue && ` · ${t.overdue}`}
                        {tab === "archive" && s.completedAt && (
                          <> · {t.issued} {formatTashkentDateTime(s.completedAt)}</>
                        )}
                      </p>
                    )}
                    {s.isSample && s.returnDueDate && (
                      <p className="text-sm text-ink">
                        {t.returnDue(formatTashkentDate(s.returnDueDate))}
                      </p>
                    )}
                    {/* ТЗ №15 §3.1 — что выдать: габарит в см. */}
                    {s.gabarit && (
                      <p className="font-mono text-sm text-ink">{s.gabarit}</p>
                    )}
                    {/* Локация — крупно, моно (ТЗ №20 §8). */}
                    {s.lines.length <= 1 && s.locationSnapshot && (
                      <p className="mt-1 font-mono text-lg font-medium text-ink">{snapshotLoc(s.locationSnapshot, locale)}</p>
                    )}
                    {/* ТЗ №15 §3.1 — комментарий менеджера к задаче. */}
                    {s.note && (
                      <p className="mt-1 text-sm text-ink-2">
                        <span className="text-ink-2">{t.comment}</span>{" "}
                        {s.note}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-ink-2">
                      {t.managerLine(s.managerName)}
                      {s.soldAt
                        ? ` · ${t.soldOn(formatTashkentDate(s.soldAt))}`
                        : s.isSample
                          ? ` · ${t.sampleWord}`
                          : ""}
                      {" · "}
                      {formatTashkentDateTime(s.createdAt)}
                    </p>
                    {s.lines.length <= 1 &&
                      (s.qtyOrderedSlabs != null ||
                      s.qtyOrderedAreaM2 != null) && (
                      <p className="tnum text-sm text-ink">
                        {t.ordered}{" "}
                        {t.qty(s.qtyOrderedSlabs, s.qtyOrderedAreaM2)}
                        {(s.qtyShippedSlabs > 0 ||
                          s.qtyShippedAreaM2 > 0) && (
                          <>
                            {" "}
                            · {t.shipped}{" "}
                            {t.qty(
                              s.qtyShippedSlabs > 0 ? s.qtyShippedSlabs : null,
                              s.qtyShippedAreaM2 > 0 ? s.qtyShippedAreaM2 : null,
                            )}
                          </>
                        )}
                      </p>
                    )}
                  </div>
                  <Badge
                    variant={
                      s.status === "DONE"
                        ? "success"
                        : s.status === "PARTIAL"
                          ? "warning"
                          : s.status === "CANCELLED"
                            ? "neutral"
                            : "warning"
                    }
                  >
                    {s.statusLabel}
                  </Badge>
                </div>

                {/* ТЗ №15 §8.3 — накладная к товару: печатается со страницы. */}
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <Link
                    href={`/otgruzki/${s.id}`}
                    className={buttonClass("secondary", "sm")}
                  >
                    {t.waybill}
                  </Link>
                  {/* ТЗ №20 B — менеджер может перенести дату отгрузки. */}
                  {caps.canSell && tab === "open" && s.kind === "SALE" && s.status !== "CANCELLED" && (
                    <details className="text-sm">
                      <summary className="flex min-h-11 cursor-pointer items-center text-ink-2 underline md:min-h-0">
                        {s.plannedAt ? t.changeDate : t.setDate}
                      </summary>
                      <form action={updateShipmentPlanAction} className="mt-2 flex flex-wrap items-end gap-2">
                        <input type="hidden" name="shipmentId" value={s.id} />
                        <input type="date" name="plannedDate" className={inputClass + " w-40"} />
                        <input type="time" name="plannedTime" className={inputClass + " w-28"} />
                        <select name="deliveryMode" className={inputClass + " w-44"} defaultValue={s.deliveryMode ?? ""}>
                          <option value="">{t.modeNone}</option>
                          <option value="PICKUP">{t.modePickup}</option>
                          <option value="DELIVERY">{t.modeDelivery}</option>
                        </select>
                        <SubmitButton size="sm" variant="secondary">
                          {c.save}
                        </SubmitButton>
                      </form>
                    </details>
                  )}
                  {/* ТЗ №15 §8.5 — срочность ставит тот, кто говорит с клиентом. */}
                  {caps.canSell && tab === "open" && s.status !== "CANCELLED" && (
                    <form action={toggleShipmentUrgentAction}>
                      <input type="hidden" name="shipmentId" value={s.id} />
                      <input
                        type="hidden"
                        name="urgent"
                        value={s.isUrgent ? "0" : "1"}
                      />
                      <PendingSubmit className="inline-flex min-h-11 items-center text-sm text-ink-2 underline md:min-h-0 disabled:opacity-40">
                        {s.isUrgent ? t.unmarkUrgent : t.markUrgent}
                      </PendingSubmit>
                    </form>
                  )}
                </div>

                {/* ТЗ №19 C1 — продажа затронула два узора/места: строка на
                    каждое, складчик отмечает каждую отдельно. */}
                {s.lines.length > 1 && (() => {
                  const linesList = (
                  <ul
                    className={
                      tab === "archive"
                        ? "flex flex-col gap-2"
                        : "mt-3 flex flex-col gap-2 border-t border-line pt-3"
                    }
                  >
                    {s.lines.map((l) => (
                      <li
                        key={l.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-field border border-line p-2"
                      >
                        <div className="min-w-0 text-sm">
                          {l.patternLabel && (
                            <p className="font-medium text-ink">{l.patternLabel}</p>
                          )}
                          <p className="tnum text-ink">
                            {t.qty(l.qtyOrderedSlabs, l.qtyOrderedAreaM2)}
                          </p>
                          {l.locationSnapshot && (
                            <p className="font-mono text-base font-medium text-ink">{snapshotLoc(l.locationSnapshot, locale)}</p>
                          )}
                        </div>
                        {l.fullyShipped ? (
                          <Badge variant="success">{t.lineShipped}</Badge>
                        ) : (
                          tab === "open" &&
                          caps.canConfirmShipment &&
                          s.status !== "CANCELLED" && (
                            <form action={confirmShipmentAction}>
                              <input type="hidden" name="shipmentId" value={s.id} />
                              <input type="hidden" name="lineId" value={l.id} />
                              <SubmitButton size="sm">
                                {t.shipLine}
                              </SubmitButton>
                            </form>
                          )
                        )}
                      </li>
                    ))}
                  </ul>
                  );
                  // В архиве строки только для справки — свёрнуты в сводку.
                  return tab === "archive" ? (
                    <CollapsibleList
                      className="mt-3 border-t border-line pt-3 text-sm"
                      count={s.lines.length}
                      summary={shipmentLinesSummary(s.lines, locale)}
                    >
                      {linesList}
                    </CollapsibleList>
                  ) : (
                    linesList
                  );
                })()}

                {tab === "open" &&
                  caps.canConfirmShipment &&
                  s.lines.length <= 1 &&
                  s.status !== "CANCELLED" && (
                    <form
                      action={confirmShipmentAction}
                      className="mt-3 border-t border-line pt-3"
                    >
                      <input type="hidden" name="shipmentId" value={s.id} />
                      {s.targetType === "BATCH_VOLUME" ? (
                        <div className="mb-2 grid grid-cols-2 gap-2">
                          <Field
                            id={`qs-${s.id}`}
                            name="qtySlabs"
                            inputMode="numeric"
                            label={t.qtySlabsLabel}
                            placeholder={
                              s.qtyOrderedSlabs != null
                                ? String(
                                    Math.max(
                                      0,
                                      (s.qtyOrderedSlabs ?? 0) -
                                        s.qtyShippedSlabs,
                                    ),
                                  )
                                : ""
                            }
                            className={inputClass}
                          />
                          <Field
                            id={`qa-${s.id}`}
                            name="qtyAreaM2"
                            inputMode="decimal"
                            label={t.qtyAreaLabel}
                            className={inputClass}
                          />
                        </div>
                      ) : null}
                      {/* ТЗ №15 §3.3/§8.1 — фото факта отгрузки: «что именно
                          выдали» (сверка при спорах). Необязательное: без него
                          отгрузка записывается как обычно. */}
                      <label
                        htmlFor={`ph-${s.id}`}
                        className="mb-2 block text-sm text-ink-2"
                      >
                        {t.factPhoto}
                      </label>
                      <input
                        id={`ph-${s.id}`}
                        name="factPhoto"
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="mb-3 block w-full rounded-card border border-dashed border-line-strong p-3 text-sm text-ink-2 file:mr-3 file:rounded-field file:border file:border-line-strong file:bg-marble file:px-3 file:py-2 file:text-sm file:font-medium file:text-ink hover:file:bg-stone-100"
                      />
                      <SubmitButton className="w-full sm:w-auto">
                        {t.ship}
                      </SubmitButton>
                    </form>
                  )}
              </Card>
            </li>
          ))}
        </ul>
      )}

      {/* Инвариант /poisk: ссылка есть ровно тогда, когда есть следующая строка. */}
      {page.nextCursor && (
        <div className="mt-4">
          <Link
            href={buildHref({ after: page.nextCursor })}
            className={buttonClass("secondary", "sm")}
          >
            {c.showMore} →
          </Link>
        </div>
      )}
    </main>
  );
}
