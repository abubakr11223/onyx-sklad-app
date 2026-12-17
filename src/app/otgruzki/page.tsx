// TZ №15 Slice 1 — warehouse «Отгрузки»: open queue + archive + confirm.
import type { Metadata } from "next";
import Link from "next/link";
import Tabs from "@/components/ui/Tabs";
import EmptyState from "@/components/ui/EmptyState";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import {
  formatTashkentDate,
  formatTashkentDateTime,
  tashkentDateTimeInputs,
} from "@/lib/datetime";
import {
  listShipmentsPage,
  shipmentsListWhere,
  SHIPMENTS_PAGE_SIZE,
  shipmentFiltersActive,
  shipmentFiltersFromSearchParams,
  formatShipmentPlan,
} from "@/lib/shipments";
import NoAccess from "@/components/NoAccess";
import Card from "@/components/ui/Card";
import PageHeader from "@/components/ui/PageHeader";
import { sectionTitleClass } from "@/components/ui/List";
import Badge from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import Alert from "@/components/ui/Alert";
import Field, { inputClass, labelClass } from "@/components/ui/Field";
import { ChevronDownIcon } from "@/components/ui/Icons";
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
import { formatLocation, isUnknownLocationSnapshot, localizeLocationSnapshot } from "@/lib/locations";
import CollapsibleList from "@/components/ui/CollapsibleList";
import type { ShipmentListLine } from "@/lib/shipments";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import common from "@/i18n/common";
import otgruzki, { otgruzkiMessage } from "@/i18n/otgruzki";
import PendingSubmit from "@/app/_components/PendingSubmit";
import ShipForm from "./ShipForm";
import ShipLineForm from "./ShipLineForm";
import { isPhoneRequest, pageSizeFor } from "@/lib/device";
import ScrollToHash from "./ScrollToHash";
import CollectSheet from "./CollectSheet";
import { collectProgress } from "@/lib/shipment-collect";
import otgruzkiCollect from "@/i18n/otgruzki-collect";

export const dynamic = "force-dynamic";

/** Снимок локации хранится по-русски («Блок A1 · ориентир 3») — на uz
 *  переводим только служебные слова; имя блока и ориентир — как есть. */
function snapshotLoc(snapshot: string, locale: Locale): string {
  // Снимок «Блок ?…» (место плиты не было указано) — словами, без «?».
  if (isUnknownLocationSnapshot(snapshot)) return localizeLocationSnapshot(snapshot, locale);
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

/** «2026-12-01» → «01.12» для сводки фильтра; мусор — как есть. */
function shortDate(iso: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[2]}.${m[1]}` : iso;
}

/** Строка «Подробнее»: подпись + значение (ничего не рисуем без значения). */
const detailRow = "text-sm text-ink";
function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

/** Карточек отгрузки на страницу на телефоне (карточка ≈ 330px). */
const PHONE_PAGE = 8;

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
  const tc = otgruzkiCollect[locale];
  const sp = await searchParams;
  const tab = first(sp.tab) === "archive" ? "archive" : "open";
  const ok = first(sp.ok);
  const err = first(sp.err);
  const actorId = await currentActorId();
  // OWNER + WAREHOUSE see all (canConfirmShipment); MANAGER own managerId only.
  // Do not use canSeeHistory alone — managers lack it, warehouse has confirm.
  const canSeeAll = caps.canConfirmShipment || caps.canSeeAllClients;

  // U2-B — складу (подтверждает, но не продаёт) по умолчанию «На сегодня».
  // Явный ?today=0 — «все к отгрузке»; задачи на другие дни не теряются:
  // над списком стоит строка «Ещё N … — Показать все».
  const isWarehouse = caps.canConfirmShipment && !caps.canSell;
  const todayRaw = first(sp.today);
  const todayDefault = tab === "open" && isWarehouse && todayRaw === "";

  // ТЗ №15 §3.2/§7.7 — поиск/фильтр по клиенту, типу, дате, менеджеру.
  const filters = shipmentFiltersFromSearchParams({
    client: first(sp.client),
    kind: first(sp.kind),
    from: first(sp.from),
    to: first(sp.to),
    manager: first(sp.manager),
    today: todayDefault ? "1" : todayRaw,
  });
  const todayOn = tab === "open" && !!filters.today;
  // «На сегодня» — вкладка, не фильтр: в сводке фильтра её нет.
  const fieldFiltersOn = shipmentFiltersActive({ ...filters, today: false });
  // W3-T5 — keyset-курсор (isUrgent+createdAt+id). Раньше архив обрывался на
  // «последних 100» без всякой ссылки дальше.
  const after = first(sp.after) || null;
  // L1 — «Отгрузить» с карточки камня: эта отгрузка первой и подсвечена.
  const focusId = first(sp.focus).trim() || null;

  const page = await listShipmentsPage(db, {
    canSeeAll,
    actorId,
    tab,
    filters,
    cursor: after,
    // Телефон: карточка отгрузки высокая — «К отгрузке» и «Архив» по 8 на
    // страницу (дальше «Показать ещё» и поиск). «На сегодня» — целиком.
    pageSize: todayOn ? SHIPMENTS_PAGE_SIZE : await pageSizeFor(SHIPMENTS_PAGE_SIZE, PHONE_PAGE),
    locale,
    focusId,
  });
  // «К отгрузке» — очередь целиком, без курсора: на телефоне показываем первые
  // ?n= карточек (по 8), «Показать ещё» дорисовывает следующие на месте.
  const phone = await isPhoneRequest();
  const shownRaw = Number.parseInt(first(sp.n), 10);
  const openLimit =
    phone && tab === "open" && !todayOn
      ? Math.max(PHONE_PAGE, Number.isFinite(shownRaw) ? shownRaw : PHONE_PAGE)
      : Infinity;
  const items = page.items.slice(0, openLimit);
  const openRest = page.items.length - items.length;

  // «На сегодня» (сегодня, просрочено и без даты): сколько ещё задач на
  // будущие дни (те же фильтры, без «сегодня»). Тем же where-хелпером.
  const otherDays = todayOn
    ? (await db.shipment.count({
        where: shipmentsListWhere({
          canSeeAll,
          actorId,
          tab: "open",
          filters: { ...filters, today: false },
        }),
      })) -
      (await db.shipment.count({
        where: shipmentsListWhere({ canSeeAll, actorId, tab: "open", filters }),
      }))
    : 0;

  // Ссылка «Показать ещё» несёт вкладку и все фильтры: следующая страница —
  // продолжение ТОГО ЖЕ отфильтрованного списка.
  const buildHref = (over: { after?: string; today?: boolean; n?: number }) => {
    const p = new URLSearchParams();
    if (tab === "archive") p.set("tab", "archive");
    else p.set("today", (over.today ?? todayOn) ? "1" : "0");
    if (filters.client?.trim()) p.set("client", filters.client.trim());
    if (filters.kind) p.set("kind", filters.kind);
    if (first(sp.from)) p.set("from", first(sp.from));
    if (first(sp.to)) p.set("to", first(sp.to));
    if (canSeeAll && filters.managerId?.trim()) {
      p.set("manager", filters.managerId.trim());
    }
    if (over.after) p.set("after", over.after);
    if (over.n) p.set("n", String(over.n));
    const s = p.toString();
    return "/otgruzki" + (s ? `?${s}` : "");
  };
  const resetHref =
    tab === "archive" ? "/otgruzki?tab=archive" : `/otgruzki?today=${todayOn ? "1" : "0"}`;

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

  // Сводка активных фильтров — видна и при свёрнутой панели.
  const kindLabel = { SALE: t.kindSale, SAMPLE: t.kindSample, SHOWROOM: t.kindShowroom } as const;
  const managerName =
    canSeeAll && filters.managerId?.trim()
      ? (managers.find((m) => m.id === filters.managerId?.trim())?.name ?? null)
      : null;
  const filterSummary = [
    filters.client?.trim() ? `${t.fClient}: ${filters.client.trim()}` : null,
    filters.kind ? kindLabel[filters.kind] : null,
    filters.from && first(sp.from) ? t.filterFrom(shortDate(first(sp.from))) : null,
    filters.to && first(sp.to) ? t.filterTo(shortDate(first(sp.to))) : null,
    managerName ? `${t.fManager}: ${managerName}` : null,
  ].filter((x): x is string => Boolean(x));

  return (
    <main className="max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
      <ScrollToHash />
      <PageHeader title={t.title} />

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
        className="mb-3"
        label={c.tabs}
        items={[
          // ТЗ №20 B — «На сегодня»: задачи с плановой датой сегодня.
          { href: "/otgruzki?today=1", label: t.tabToday, active: todayOn },
          { href: "/otgruzki?today=0", label: t.tabOpen, active: tab === "open" && !todayOn },
          { href: "/otgruzki?tab=archive", label: t.tabArchive, active: tab === "archive" },
        ]}
      />

      {/* ТЗ №15 §3.2/§7.7 — поиск/фильтр: клиент, тип, дата, менеджер.
          U2-B — за одной кнопкой «Фильтр»; что выбрано — видно рядом и при
          свёрнутой панели. GET-форма: фильтр остаётся в ссылке. */}
      <details className="group mb-4">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 desk:min-h-9 [&::-webkit-details-marker]:hidden">
          <span className={buttonClass("secondary", "md", "pointer-events-none shrink-0")}>
            {t.filter}
            {filterSummary.length > 0 && (
              <span className="tnum rounded-badge bg-honey-soft px-1.5 text-xs font-semibold text-ink">
                {filterSummary.length}
              </span>
            )}
            <ChevronDownIcon className="h-4 w-4 group-open:rotate-180" />
          </span>
          {filterSummary.length > 0 && (
            <span className="min-w-0 text-sm text-ink-2">{filterSummary.join(" · ")}</span>
          )}
        </summary>
        <form method="get" className="mt-3 max-w-[760px] rounded-card bg-marble p-4">
          {tab === "archive" ? (
            <input type="hidden" name="tab" value="archive" />
          ) : (
            <input type="hidden" name="today" value={todayOn ? "1" : "0"} />
          )}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="col-span-2 lg:col-span-1">
              <Field
                id="f-client"
                name="client"
                label={t.fClient}
                defaultValue={filters.client ?? ""}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="f-kind" className={labelClass}>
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
            {managers.length > 0 && (
              <div className="flex flex-col gap-1">
                <label htmlFor="f-manager" className={labelClass}>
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
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="submit" className={buttonClass("primary", "md")}>
              {c.show}
            </button>
            {fieldFiltersOn && (
              <Link href={resetHref} className={buttonClass("ghost", "md")}>
                {t.resetFilter}
              </Link>
            )}
          </div>
        </form>
      </details>

      {otherDays > 0 && (
        <p className="mb-3 flex flex-wrap items-center gap-x-2 text-sm text-ink-2">
          {t.otherDays(otherDays)}
          <Link
            href={buildHref({ today: false })}
            className="inline-flex min-h-11 items-center font-medium text-honey-ink underline underline-offset-4 desk:min-h-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
          >
            {t.showAll}
          </Link>
        </p>
      )}

      {/* Правка №40 — «Собрать сегодня»: один лист сканирования на все
          задачи дня; плита из чужой отгрузки — ошибка, не отметка. */}
      {todayOn && caps.canConfirmShipment && (() => {
        const ids = items
          .filter((s) => s.status !== "CANCELLED" && collectProgress(s.lines).target > 0)
          .map((s) => s.id);
        return ids.length > 0 ? (
          <CollectSheet
            shipmentIds={ids}
            label={tc.collectToday}
            variant="primary"
            size="lg"
            className="mb-4 w-full desk:w-auto"
            shipAction={confirmShipmentAction}
          />
        ) : null;
      })()}

      {pendingReturns.rows.length > 0 && (
        <section className="mb-4">
          <h2 className={sectionTitleClass}>{t.returnsTitle}</h2>
          <ul className="grid gap-4 xl:grid-cols-2 xl:items-start">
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
                  <Card>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-[17px] font-semibold text-ink">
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
                      <form data-offline-kind="shipReturn" action={acceptSaleReturnAction} className="mt-3 border-t border-line pt-3">
                        <input type="hidden" name="saleReturnId" value={r.id} />
                        <SubmitButton size="lg" className="w-full desk:w-auto">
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
        <ul className="grid gap-4 xl:grid-cols-2 xl:items-start">
          {items.map((s) => {
            const plan = formatShipmentPlan(s, locale);
            const single = s.lines.length <= 1;
            const canShip =
              tab === "open" && caps.canConfirmShipment && s.status !== "CANCELLED";
            const loc = single && s.locationSnapshot ? snapshotLoc(s.locationSnapshot, locale) : null;
            const qty = single ? t.qtyFull(s.qtyOrderedSlabs, s.qtyOrderedAreaM2) : "";
            const shipped =
              single && (s.qtyShippedSlabs > 0 || s.qtyShippedAreaM2 > 0)
                ? t.qty(
                    s.qtyShippedSlabs > 0 ? s.qtyShippedSlabs : null,
                    s.qtyShippedAreaM2 > 0 ? s.qtyShippedAreaM2 : null,
                  )
                : "";
            const formId = `ship-${s.id}`;
            const showPart = canShip && single && s.targetType === "BATCH_VOLUME";
            const canPlan =
              caps.canSell && tab === "open" && s.kind === "SALE" && s.status !== "CANCELLED";
            const canUrgent = caps.canSell && tab === "open" && s.status !== "CANCELLED";
            const badges =
              s.isSample || s.isShowroom || s.isUrgent || s.planOverdue || s.status !== "OPEN";
            return (
              // id — якорь для «Отгрузить» с карточки камня (/k/…).
              <li
                key={s.id}
                id={`s-${s.id}`}
                className="scroll-mt-4"
                data-focus={s.id === focusId ? "" : undefined}
              >
                <Card
                  className={[
                    // F2-C — без рамок: подсветка — кольцо мёда, просрочка —
                    // тонкое кольцо сердолика.
                    s.id === focusId
                      ? "ring-2 ring-honey"
                      : s.planOverdue
                        ? "ring-1 ring-carnelian/40"
                        : "",
                    "[li:target_&]:ring-2 [li:target_&]:ring-honey",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  {/* ТЗ №20 §7.4 — тип задачи (продажа — без бейджа), срочность,
                      просрочка и статус, если он не «к отгрузке». */}
                  {badges && (
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      {s.isSample && <Badge variant="type-sample">{t.kindSample}</Badge>}
                      {s.isShowroom && <Badge variant="type-showroom">{t.kindShowroom}</Badge>}
                      {/* ТЗ №15 §8.5 — клиент ждёт: задача идёт первой в очереди. */}
                      {s.isUrgent && <Badge variant="danger">{t.urgent}</Badge>}
                      {s.planOverdue && <Badge variant="danger">{t.overdue}</Badge>}
                      {s.status !== "OPEN" && (
                        <Badge
                          variant={
                            s.status === "DONE"
                              ? "success"
                              : s.status === "CANCELLED"
                                ? "neutral"
                                : "warning"
                          }
                        >
                          {s.statusLabel}
                        </Badge>
                      )}
                    </div>
                  )}

                  {/* U2-B — кому, что, где взять. Остальное — в «Подробнее». */}
                  <p className="text-[17px] font-semibold text-ink">
                    {s.clientName ?? (s.isShowroom ? t.kindShowroom : "—")}
                    {s.siteName && (
                      <span className="font-normal text-ink-2"> · {s.siteName}</span>
                    )}
                  </p>
                  <p className="text-base text-ink">{s.stoneLabel}</p>
                  {(s.gabarit || qty) && (
                    <p className="tnum text-sm text-ink">
                      {/* ТЗ №15 §3.1 — что выдать: габарит в см. */}
                      {s.gabarit && <span className="font-mono">{s.gabarit}</span>}
                      {s.gabarit && qty && " · "}
                      {qty}
                      {shipped && ` · ${t.shipped} ${shipped}`}
                    </p>
                  )}
                  {loc && (
                    <p className="mt-1 text-base text-ink">
                      <span className="text-ink-2">{t.takeFrom}</span>{" "}
                      <span className="font-medium">{loc}</span>
                    </p>
                  )}

                  {/* ТЗ №19 C1 — продажа затронула два узора/места: строка на
                      каждое, складчик отмечает каждую отдельно. */}
                  {!single && (() => {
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
                          className="flex flex-col gap-2 border-t border-line pt-3 first:border-t-0 first:pt-0 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            {l.patternLabel && (
                              <p className="text-base font-medium text-ink">{l.patternLabel}</p>
                            )}
                            <p className="tnum text-sm text-ink">
                              {t.qtyFull(l.qtyOrderedSlabs, l.qtyOrderedAreaM2)}
                            </p>
                            {l.locationSnapshot && (
                              <p className="text-base text-ink">
                                <span className="text-ink-2">{t.takeFrom}</span>{" "}
                                <span className="font-medium">{snapshotLoc(l.locationSnapshot, locale)}</span>
                              </p>
                            )}
                          </div>
                          {l.fullyShipped ? (
                            <Badge variant="success">{t.lineShipped}</Badge>
                          ) : (
                            canShip && (
                              <ShipLineForm
                                shipmentId={s.id}
                                lineId={l.id}
                                action={confirmShipmentAction}
                                buttonLabel={t.shipLine}
                                label={s.clientName ?? undefined}
                              />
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

                  {/* Правка №40 — собрать сканом QR / галочкой, затем «Отгрузить». */}
                  {canShip && (() => {
                    const p = collectProgress(s.lines);
                    if (p.target === 0) return null;
                    const all = p.collected >= p.target;
                    return (
                      <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3">
                        <CollectSheet
                          shipmentIds={[s.id]}
                          label={tc.collect}
                          shipAction={confirmShipmentAction}
                        />
                        {p.collected > 0 && (
                          <Badge variant={all ? "success" : "warning"}>
                            <span className="tnum">
                              {all ? tc.allCollected : tc.progress(p.collected, p.target)}
                            </span>
                          </Badge>
                        )}
                      </div>
                    );
                  })()}

                  {canShip && single && (
                    <ShipForm
                      id={formId}
                      shipmentId={s.id}
                      action={confirmShipmentAction}
                      label={s.clientName ?? undefined}
                    />
                  )}

                  <details className="group mt-3 border-t border-line">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-medium text-ink-2 desk:min-h-9 [&::-webkit-details-marker]:hidden">
                      {t.more}
                      <ChevronDownIcon className="h-4 w-4 group-open:rotate-180" />
                    </summary>
                    <div className="flex flex-col gap-2 pb-1 pt-1">
                      {/* ТЗ №20 B — «Заберут: 05.11, 10:00 · самовывоз»; в архиве
                          — план рядом с фактом выдачи (видно опоздания). */}
                      {(plan || (tab === "archive" && s.completedAt)) && (
                        <p className={`${detailRow} ${s.planOverdue ? "font-medium text-carnelian" : ""}`}>
                          {plan && (
                            <>
                              {tab === "archive" ? t.plan : t.pickup}: {plan}
                              {s.planOverdue && ` · ${t.overdue}`}
                            </>
                          )}
                          {tab === "archive" && s.completedAt && (
                            <>
                              {plan ? " · " : ""}
                              {t.issued} {formatTashkentDateTime(s.completedAt)}
                            </>
                          )}
                        </p>
                      )}
                      {s.isSample && s.returnDueDate && (
                        <p className={detailRow}>
                          {t.returnDue(formatTashkentDate(s.returnDueDate))}
                        </p>
                      )}
                      {/* ТЗ №15 §3.1 — комментарий менеджера к задаче. */}
                      {s.note && (
                        <p className={detailRow}>
                          <span className="text-ink-2">{t.comment}</span> {s.note}
                        </p>
                      )}
                      <p className="text-xs text-ink-2">
                        {t.managerLine(s.managerName)}
                        {s.soldAt
                          ? ` · ${t.soldOn(formatTashkentDate(s.soldAt))}`
                          : s.isSample
                            ? ` · ${t.sampleWord}`
                            : ""}
                        {" · "}
                        {formatTashkentDateTime(s.createdAt)}
                      </p>

                      {/* Отгрузить не всё: поля принадлежат форме «Отгрузить»
                          (атрибут form), пусто — весь остаток, как раньше. */}
                      {showPart && (
                        <fieldset className="mt-1 flex flex-col gap-2">
                          <legend className="mb-1 text-sm font-medium text-ink">{t.partTitle}</legend>
                          <div className="grid grid-cols-2 gap-3">
                            <Field
                              id={`qs-${s.id}`}
                              form={formId}
                              name="qtySlabs"
                              inputMode="numeric"
                              label={t.qtySlabsLabel}
                            />
                            <Field
                              id={`qa-${s.id}`}
                              form={formId}
                              name="qtyAreaM2"
                              inputMode="decimal"
                              label={t.qtyAreaLabel}
                            />
                          </div>
                        </fieldset>
                      )}

                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        {/* ТЗ №15 §8.3 — накладная к товару: печатается со страницы. */}
                        <Link href={`/otgruzki/${s.id}`} className={buttonClass("secondary", "md")}>
                          {t.waybill}
                        </Link>
                        {/* ТЗ №15 §8.5 — срочность ставит тот, кто говорит с клиентом. */}
                        {canUrgent && (
                          <form data-offline-kind="shipUrgent" data-keep-scroll="" action={toggleShipmentUrgentAction}>
                            <input type="hidden" name="shipmentId" value={s.id} />
                            <input type="hidden" name="urgent" value={s.isUrgent ? "0" : "1"} />
                            <PendingSubmit className={buttonClass("secondary", "md")}>
                              {s.isUrgent ? t.unmarkUrgent : t.markUrgent}
                            </PendingSubmit>
                          </form>
                        )}
                      </div>

                      {/* ТЗ №20 B — менеджер может перенести дату отгрузки. */}
                      {canPlan && (
                        <form data-offline-kind="shipPlan" data-keep-scroll="" action={updateShipmentPlanAction} className="mt-1 flex flex-col gap-2">
                          <p className="text-sm font-medium text-ink">
                            {s.plannedAt ? t.changeDate : t.setDate}
                          </p>
                          <input type="hidden" name="shipmentId" value={s.id} />
                          <div className="flex flex-wrap items-end gap-2">
                            <input
                              type="date"
                              name="plannedDate"
                              aria-label={s.plannedAt ? t.changeDate : t.setDate}
                              className={inputClass + " w-40"}
                              // Текущая дата в поле: смена только способа не стирает её;
                              // очистить поле — значит снять дату.
                              defaultValue={tashkentDateTimeInputs(s.plannedAt, s.plannedHasTime).date}
                            />
                            <input
                              type="time"
                              name="plannedTime"
                              aria-label={t.pickup}
                              className={inputClass + " w-28"}
                              defaultValue={tashkentDateTimeInputs(s.plannedAt, s.plannedHasTime).time}
                            />
                            <select
                              name="deliveryMode"
                              aria-label={t.modePickup}
                              className={inputClass + " w-44"}
                              defaultValue={s.deliveryMode ?? ""}
                            >
                              <option value="">{t.modeNone}</option>
                              <option value="PICKUP">{t.modePickup}</option>
                              <option value="DELIVERY">{t.modeDelivery}</option>
                            </select>
                            <SubmitButton variant="secondary">{c.save}</SubmitButton>
                          </div>
                        </form>
                      )}
                    </div>
                  </details>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {/* Инвариант /poisk: ссылка есть ровно тогда, когда есть следующая строка. */}
      {openRest > 0 && (
        <div className="mt-4">
          <Link
            href={buildHref({ n: items.length + PHONE_PAGE })}
            scroll={false}
            className={buttonClass("secondary", "md", "w-full")}
          >
            {c.showMore} · {openRest}
          </Link>
        </div>
      )}
      {page.nextCursor && (
        <div className="mt-4">
          <Link
            href={buildHref({ after: page.nextCursor })}
            className={buttonClass("secondary", "md", "w-full sm:w-auto")}
          >
            {c.showMore}
          </Link>
        </div>
      )}
    </main>
  );
}
