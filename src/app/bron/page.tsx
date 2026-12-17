// S2-A — «Брони» (TZ §4.4, §6.6): lazy-sweep просроченных при загрузке,
// список активных броней (камень, клиент, менеджер, срок), снятие брони
// в два шага (details/summary — без confirm()), история, форма новой брони.
// Server component; свободный остаток партий ВЫЧИСЛЯЕТСЯ (ADR-005, §3).
import { SLAB_NAME_SELECT, stoneSlabName } from "@/lib/slab-name";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import { redirect } from "next/navigation";
import {
  DEFAULT_RESERVATION_DAYS,
  RESERVATION_DAYS_KEY,
  expireOverdueReservations,
  extendDatePicker,
  parseReservationDaysConfig,
  reservationListScope,
} from "@/lib/reservations";
import { getCapabilities, getCurrentUser } from "@/lib/session";
import {
  endOfTashkentDay,
  formatTashkentDate,
  formatTashkentDateTime,
} from "@/lib/datetime";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import CancelReservationButton from "./CancelReservationButton";
import PageHeader from "@/components/ui/PageHeader";
import { ListRow, ListSection } from "@/components/ui/List";
import SheetRow from "@/app/prodazha/_ui/SheetRow";
import { BlockRow, FormRow, rowInputClass } from "@/app/prodazha/_ui/rows";
import salesUi from "@/i18n/sales-ui";
import SubmitButton from "@/components/ui/SubmitButton";
import { cancelReservationAction, extendReservationAction } from "./actions";
import ReserveForm from "./ReserveForm";
import { loadClientHitById } from "@/lib/client-search";
import {
  ACTIVE_RESERVATIONS_PAGE_SIZE,
  afterExpiresIdKeyset,
  encodeExpiresIdCursor,
  parseExpiresIdCursor,
  takeCapPlusOne,
  takeForCap,
  type ExpiresIdCursor,
} from "@/lib/catalog-bounds";
import Link from "next/link";
import Tabs from "@/components/ui/Tabs";
import { SearchBar } from "@/app/_ui-office/ios";
import { isPhoneRequest } from "@/lib/device";
import { buttonClass } from "@/components/ui/Button";
import { endOfTomorrowTashkent } from "@/lib/reservation-reminders";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import bronDict from "@/i18n/bron";
import obraztsyDict from "@/i18n/obraztsy";
import common from "@/i18n/common";
import salesLabels from "@/i18n/sales-labels";

export async function generateMetadata(): Promise<Metadata> {
  return { title: bronDict[await getLocale()].metaTitle };
}

// Har doim joriy DB holati (lazy sweep ham shu renderda ishlaydi).
export const dynamic = "force-dynamic";

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

type ParamValue = string | string[] | undefined;

function firstParam(v: ParamValue): string {
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

/** Prisma Decimal | null → number | null. */
function toNum(d: { toString(): string } | null): number | null {
  return d === null ? null : Number(d.toString());
}

type ReservationRow = {
  id: string;
  targetType: string;
  qtySlabs: number | null;
  qtyAreaM2: { toString(): string } | null;
  customerName: string;
  customerContact: string | null;
  expiresAt: Date;
  status: string;
  resolvedAt: Date | null;
  manager: { name: string };
  slab: { label: string; code?: string | null; lengthMm?: number | null; widthMm?: number | null; stoneType: { name: string } } | null;
  piece: { kind: string; stoneType: { name: string } } | null;
  batch: { arrivedAt: Date; stoneType: { name: string } } | null;
  batchPattern: { description: string } | null;
};

/** «Травертин Classic — Плита №2» / «… — бой» / «… — партия от 10.06, 10 плит». */
function stoneLabel(r: ReservationRow, locale: Locale): string {
  const sl = salesLabels[locale];
  const t = bronDict[locale];
  if (r.slab) return stoneSlabName(r.slab.stoneType.name, r.slab, locale);
  if (r.piece)
    return `${r.piece.stoneType.name} — ${sl.pieceKind[r.piece.kind] ?? r.piece.kind}`;
  if (r.batch) {
    const qty: string[] = [];
    if (r.qtySlabs !== null) qty.push(sl.slabsShort(r.qtySlabs));
    const area = toNum(r.qtyAreaM2);
    if (area !== null) qty.push(`${m2Fmt.format(area)} ${sl.m2}`);
    // ТЗ №19 B2 — бронь из узора: узор виден в списке.
    const pat = r.batchPattern ? t.patternSuffix(r.batchPattern.description) : "";
    return t.batchLabel(
      r.batch.stoneType.name,
      formatTashkentDate(r.batch.arrivedAt),
      pat,
      qty.join(" + "),
    );
  }
  return "—";
}

export default async function BronPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, ParamValue>>;
}) {
  const params = await searchParams;
  const locale = await getLocale();
  const t = bronDict[locale];
  const c = common[locale];
  const sl = salesLabels[locale];

  // R2 — rol gate: бронь доступна OWNER/MANAGER (canReserve). Складчик — <NoAccess/>.
  const [caps, actor] = await Promise.all([
    getCapabilities(),
    getCurrentUser(),
  ]);
  if (!caps.canReserve) {
    return (
      <main className="max-w-3xl p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  // TZ §4.4 + permissions.canSeeAllReservations: OWNER — barcha faol/tarix;
  // MANAGER — faqat o'z managerId (mijoz ismlari maxfiyligi). Home KPI
  // (page.tsx:59-63) bilan bir xil scope. «Снять» serverda ham egasi/OWNER
  // (cancelReservation + canManageReservation) — id taxminlab o'chirish yo'q.
  const listScope = reservationListScope({
    canSeeAllReservations: caps.canSeeAllReservations,
    actorId: actor?.id ?? null,
  });

  // Lazy sweep (ADR-003): muddati o'tganlar EXPIRED + birlik AVAILABLE.
  await expireOverdueReservations();

  const reservationInclude = {
    manager: { select: { name: true } },
    slab: { select: { ...SLAB_NAME_SELECT, stoneType: { select: { name: true } } } },
    piece: { select: { kind: true, stoneType: { select: { name: true } } } },
    batch: { select: { arrivedAt: true, stoneType: { select: { name: true } } } },
    batchPattern: { select: { description: true } },
  } as const;

  // Active list: compound keyset (expiresAt ASC, id ASC) — never unbounded.
  const afterRaw = firstParam(params.after);
  const parsedAfter = afterRaw ? parseExpiresIdCursor(afterRaw) : null;
  const afterCursor: ExpiresIdCursor | "malformed" | null = afterRaw
    ? parsedAfter ?? "malformed"
    : null;
  // U2-C — фильтр «Истекают» (?expiring=1): срок ещё не прошёл и наступит до
  // конца завтра по Ташкенту — ровно как плитка «Брони истекают» на главной
  // (home-tasks.expiringReservationsWhere).
  const expiring = firstParam(params.expiring) === "1";
  const nowForList = new Date();
  const expiringWindow = {
    expiresAt: { gt: nowForList, lte: endOfTomorrowTashkent(nowForList) },
  };
  // Поиск по активным: клиент, контакт или камень (вид плиты/куска/партии).
  const q = firstParam(params.q).trim().slice(0, 80);
  const ci = { contains: q, mode: "insensitive" as const };
  const stoneQ = { stoneType: { name: ci } };
  const searchWhere = q
    ? {
        OR: [
          { customerName: ci },
          { customerContact: ci },
          { slab: stoneQ },
          { piece: stoneQ },
          { batch: stoneQ },
        ],
      }
    : {};
  // Телефон: первая страница короче (строка брони — 3–4 строки текста),
  // дальше «Показать ещё»; история — последние 5 (полная — в /istoriya).
  const phone = await isPhoneRequest();
  const pageSize = phone ? 8 : ACTIVE_RESERVATIONS_PAGE_SIZE;
  // Malformed after → empty list (not silent page 1 restart).
  const activeWhere =
    afterCursor === "malformed"
      ? null
      : {
          status: "ACTIVE" as const,
          ...listScope,
          ...(expiring ? expiringWindow : {}),
          ...searchWhere,
          ...(afterCursor ? afterExpiresIdKeyset(afterCursor) : {}),
        };

  // Единый выбор камня: вид и единицу выбирают в StonePicker (сервер, по
  // страницам) — каталог в форму не грузится. ?catalogQ= с точным названием
  // вида (ссылка с карточки камня) заполняет поле этим видом, иначе
  // становится запросом в поиске выбора.
  const catalogQ = firstParam(params.catalogQ);
  // Правка №35 — бронь оформляется той же формой-чеком, что продажа
  // (/prodazha, кнопка «Забронировать»). Ссылки «Забронировать» с карточки
  // камня и из поиска (?catalogQ=) ведут туда. Роль без продажи (canSell=false,
  // своя настройка прав) — прежняя форма брони здесь.
  const reserveInCheck = caps.canSell;
  const preClientId = firstParam(params.clientId);
  if (reserveInCheck && (catalogQ || preClientId)) {
    const q = new URLSearchParams({ intent: "reserve" });
    if (catalogQ) q.set("catalogQ", catalogQ);
    if (preClientId) q.set("clientId", preClientId);
    redirect(`/prodazha?${q.toString()}`);
  }

  // BATCH-B (perf): данные брони и каталог для формы — одним параллельным
  // Promise.all (мигрируем разрозненный await в общую группу, как в /kamen).
  const [activeRaw, activeTotal, expiringTotal, history, cfg, namedType, preClient] =
    await Promise.all([
      activeWhere === null
        ? Promise.resolve([])
        : db.reservation.findMany({
            where: activeWhere,
            orderBy: [{ expiresAt: "asc" }, { id: "asc" }],
            take: takeForCap(pageSize),
            include: reservationInclude,
          }),
      db.reservation.count({
        where: { status: "ACTIVE", ...listScope, ...searchWhere },
      }),
      db.reservation.count({
        where: { status: "ACTIVE", ...listScope, ...expiringWindow, ...searchWhere },
      }),
      db.reservation.findMany({
        where: {
          status: { in: ["COMPLETED", "CANCELLED", "EXPIRED"] },
          ...listScope,
        },
        orderBy: { updatedAt: "desc" },
        take: phone ? 5 : 20,
        include: reservationInclude,
      }),
      db.appConfig.findUnique({
        where: { key: RESERVATION_DAYS_KEY },
        select: { value: true },
      }),
      catalogQ
        ? db.stoneType.findFirst({
            where: { isArchived: false, name: { equals: catalogQ, mode: "insensitive" } },
            select: { id: true, name: true, rockType: true },
          })
        : Promise.resolve(null),
      // Правка №39 — «Забронировать» с карточки клиента (?clientId=).
      loadClientHitById(db, {
        clientId: firstParam(params.clientId),
        canSeeAllClients: caps.canSeeAllClients,
        actorId: actor?.id ?? null,
      }),
    ]);

  const activeCap = takeCapPlusOne(activeRaw, pageSize);
  const active = activeCap.items;
  const activeHasMore = activeCap.truncated;
  const activeNextCursor =
    activeHasMore && active.length > 0
      ? encodeExpiresIdCursor({
          expiresAt: active[active.length - 1]!.expiresAt,
          id: active[active.length - 1]!.id,
        })
      : null;

  const defaultDays = cfg
    ? parseReservationDaysConfig(cfg.value)
    : DEFAULT_RESERVATION_DAYS;
  // W2-T7: единый «сейчас» для отсечения истёкших броней в подсказке.
  const now = new Date();
  // §3 formula: partiya qoldiqlari SQL agregatlaridan (butun ombor tortilmaydi).

  // «Сегодня истекает»: expiresAt до конца ТАШКЕНТСКОГО дня (UTC+5), а не
  // UTC-дня сервера — иначе около полуночи бронь помечается неверно (BUG-05).
  // «Истекает завтра»: в ближайшие 24 часа, но уже не сегодня.
  const endOfToday = endOfTashkentDay(now);
  const in24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const ok = firstParam(params.ok) === "1";
  const cancelled = firstParam(params.cancelled) === "1";
  const extended = firstParam(params.extended) === "1";
  const err = firstParam(params.err);

  const ui = salesUi[locale];
  const qs = (over: { expiring: boolean; after?: string }) => {
    const sp = new URLSearchParams();
    if (over.expiring) sp.set("expiring", "1");
    if (q) sp.set("q", q);
    if (over.after) sp.set("after", over.after);
    const str = sp.toString();
    return str ? `/bron?${str}` : "/bron";
  };
  const tabActive = { href: qs({ expiring: false }), label: t.activeTitle, active: !expiring, count: activeTotal };
  const tabExpiring = { href: qs({ expiring: true }), label: t.filterExpiring, active: expiring, count: expiringTotal };

  return (
    <main className="mx-auto w-full max-w-[760px] p-4 pb-12 md:p-6 xl:max-w-[1200px] xl:p-8">
      <PageHeader title={t.title} />

      {ok && (
        <Alert variant="success" className="mb-4">
          {t.okCreated}
        </Alert>
      )}
      {cancelled && (
        <Alert variant="success" className="mb-4">
          {t.okCancelled}
        </Alert>
      )}
      {extended && (
        <Alert variant="success" className="mb-4">
          {t.okExtended}
        </Alert>
      )}
      {err && (
        <Alert variant="danger" className="mb-4">
          {err}
        </Alert>
      )}

      {/* ТЗ №20 §8 — на широком экране (≥1280px) две колонки: слева форма
          «Новая бронь», справа «Активные брони» и «История». На телефоне и
          планшете порядок прежний: активные → новая → история. */}
      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(420px,1fr)] xl:grid-rows-[auto_1fr] xl:items-start xl:gap-x-8 xl:gap-y-2">
      {/* ── Faol bronlar (keyset page) ── */}
      <section aria-labelledby="bron-active-title" className="mb-2 xl:col-start-2 xl:row-start-1">
        <h2 id="bron-active-title" className="sr-only">{t.activeTitle}</h2>
        <Tabs
          label={t.activeTitle}
          className="mb-4"
          items={
            // «Истекают» — первой, когда там есть брони: это то, что горит.
            expiringTotal > 0 ? [tabExpiring, tabActive] : [tabActive, tabExpiring]
          }
        />
        <form role="search" className="mb-4">
          {expiring && <input type="hidden" name="expiring" value="1" />}
          <SearchBar
            id="bron-q"
            defaultValue={q}
            placeholder={t.searchPlaceholder}
            label={c.search}
            submitLabel={t.find}
          />
        </form>
        {afterCursor === "malformed" && (
          <Alert variant="warning" className="mb-4">
            {t.staleLink}<Link href="/bron" className="text-honey-ink underline">{t.staleLinkCta}</Link>.
          </Alert>
        )}
        {active.length === 0 ? (
          <ListSection as="div">
            <ListRow
              title={
                <span className="text-ink-2">
                  {afterCursor !== "malformed"
                    ? q
                      ? c.nothingFound
                      : expiring
                      ? t.noExpiring
                      : t.noActive
                    : t.noRowsOnPage}
                </span>
              }
            />
          </ListSection>
        ) : (
          <ListSection
            as="div"
            footer={
              activeHasMore && activeNextCursor
                ? sl.capNotice(active.length, activeTotal, t.capWhatActive)
                : !activeHasMore && activeTotal > active.length && afterCursor && afterCursor !== "malformed"
                  ? t.shownOnPage(active.length, activeTotal)
                  : undefined
            }
          >
            {active.map((r) => {
              const soonBadge =
                r.expiresAt <= endOfToday
                  ? t.expiresToday
                  : r.expiresAt <= in24h
                    ? t.expiresTomorrow
                    : null;
              const picker = extendDatePicker(r, defaultDays);
              const label = stoneLabel(r, locale);
              const saleTarget = r.slabId
                ? `slab=${r.slabId}`
                : r.pieceId
                  ? `piece=${r.pieceId}`
                  : r.batchPatternId
                    ? `pattern=${r.batchPatternId}`
                    : r.batchId
                      ? `batch=${r.batchId}`
                      : null;
              const saleHref =
                caps.canSell && saleTarget && (r.managerId === actor?.id || caps.canSeeAllReservations)
                  ? `/prodazha?${saleTarget}&fromRes=${encodeURIComponent(r.id)}`
                  : null;
              return (
                <SheetRow
                  key={r.id}
                  anchorId={`res-${r.id}`}
                  title={<span className="font-medium">{label}</span>}
                  subtitle={
                    <>
                      {r.customerName}
                      {r.customerContact && <> · {r.customerContact}</>}
                      <span className="block tnum text-[13px]">
                        {t.until(formatTashkentDateTime(r.expiresAt))}
                      </span>
                    </>
                  }
                  after={soonBadge ? <Badge variant="warning">{soonBadge}</Badge> : undefined}
                  sheetTitle={label}
                >
                  <ListSection as="div">
                    <ListRow header={c.client} title={r.customerName} subtitle={r.customerContact ?? undefined} />
                    <ListRow header={ui.manager} title={r.manager.name} />
                    <ListRow
                      header={ui.dueDate}
                      title={<span className="tnum">{t.until(formatTashkentDateTime(r.expiresAt))}</span>}
                      after={soonBadge ? <Badge variant="warning">{soonBadge}</Badge> : undefined}
                    />
                  </ListSection>
                  {/* Бронь → продажа: форма продажи с уже выбранным камнем
                      (своя бронь закрывается этой продажей). */}
                  {saleHref && (
                    <Link href={saleHref} className={buttonClass("primary", "lg", "mb-4 w-full")}>
                      {obraztsyDict[locale].sellTitle}
                    </Link>
                  )}
                  {/* Продление — как «Продлить срок» у образцов: день по
                      умолчанию = текущий срок + срок брони из настроек. */}
                  {picker && (
                    <form data-offline-kind="reserveExtend" data-offline-label={label} action={extendReservationAction}>
                      <input type="hidden" name="reservationId" value={r.id} />
                      <ListSection as="div" title={ui.extendTitle}>
                        <FormRow label={t.extendTo} htmlFor={`ext-${r.id}`}>
                          <input
                            id={`ext-${r.id}`}
                            type="date"
                            name="newDate"
                            required
                            min={picker.min}
                            max={picker.max}
                            defaultValue={picker.defaultValue}
                            className={rowInputClass}
                          />
                        </FormRow>
                        <BlockRow>
                          <SubmitButton size="md" variant="secondary" className="w-full">
                            {t.extendBtn}
                          </SubmitButton>
                        </BlockRow>
                      </ListSection>
                    </form>
                  )}
                  {/* Снятие брони — второй шаг подтверждения в листе. */}
                  <CancelReservationButton
                    reservationId={r.id}
                    label={label}
                    action={cancelReservationAction}
                  />
                </SheetRow>
              );
            })}
          </ListSection>
        )}
        {activeHasMore && activeNextCursor && (
          <div className="mb-6 flex justify-center">
            <Link
              href={qs({ expiring, after: activeNextCursor })}
              className={buttonClass("secondary", "md")}
            >
              {c.showMore}
            </Link>
          </div>
        )}
      </section>

      {/* ── Yangi bron ── */}
      <section aria-labelledby="bron-new-title" className="mb-2 xl:col-start-1 xl:row-span-2 xl:row-start-1">
        <h2 id="bron-new-title" className="sr-only">{t.newTitle}</h2>
        {reserveInCheck ? (
          <Link href="/prodazha?intent=reserve" className={buttonClass("primary", "lg", "w-full")}>
            {t.newTitle}
          </Link>
        ) : (
          <ReserveForm
            defaultDays={defaultDays}
            initialPick={namedType ? { type: { ...namedType, photoId: null }, unit: null } : null}
            initialQuery={namedType ? "" : catalogQ}
            initialClient={preClient}
          />
        )}
      </section>

      {/* ── Tarix ── */}
      <ListSection
        title={t.historyTitle}
        id="bron-history"
        className="mt-6 xl:col-start-2 xl:row-start-2 xl:mt-0"
      >
        {history.length === 0 ? (
          <ListRow title={<span className="text-ink-2">{t.noHistory}</span>} />
        ) : (
          history.map((r) => (
            <ListRow
              key={r.id}
              title={stoneLabel(r, locale)}
              subtitle={
                <>
                  {t.historyClient} {r.customerName} · {t.historyManager} {r.manager.name}
                  {r.resolvedAt && <> · <span className="tnum">{formatTashkentDate(r.resolvedAt)}</span></>}
                </>
              }
              after={
                <Badge
                  variant={
                    r.status === "COMPLETED"
                      ? "success"
                      : r.status === "EXPIRED"
                        ? "warning"
                        : "neutral"
                  }
                >
                  {t.historyStatus[r.status] ?? r.status}
                </Badge>
              }
            />
          ))
        )}
      </ListSection>
      </div>
    </main>
  );
}
