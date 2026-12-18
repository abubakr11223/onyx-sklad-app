// ТЗ №20 H (§9) — карточка камня по скану /k/ONX-XXXXX.
//
// Одна ссылка — три вида (таблица 9.1), решает сессия:
//   • без входа  — клиент: витрина + наличие словом + «Оставить заявку»;
//   • PARTNER    — + свободно плит и м² + «Заявка на объём»;
//   • сотрудник  — + узоры, брони, локации, ориентир цены и кнопки
//                  «Продать» / «Забронировать» / «В шоу-рум».
// Что можно показать — решает buildCardView (src/lib/public-card.ts); служебные
// данные для клиента даже не грузятся.
//
// Маршрут ВНЕ login-gate (gated-request.isProxyPublicPath: /k/*). Публичные
// виды — ru / uz (cookie → язык браузера); сотруднику — его язык (getLocale).
// noindex — metadata.robots + заголовок X-Robots-Tag (next.config.ts).
// Счётчик сканирований — только клиент и партнёр (stone-scans.ts).
//
// F2-A (iOS): галерея на всю ширину, крупное название и наличие словом,
// сведения строками, действия роли — в липкой панели внизу (клиенту и
// партнёру — «Оставить заявку» / «Заявка на объём» → форма #zayavka).
import type { Metadata } from "next";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { DENY_ALL, capabilitiesForUser } from "@/lib/permissions";
import { findByCode, stoneCodeKindLabel, type StoneCodeKind } from "@/lib/stone-code";
import {
  buildCardView,
  loadCardFacts,
  viewerForRole,
  type CardFacts,
  type CardView,
  type StaffCardView,
} from "@/lib/public-card";
import {
  PUBLIC_LOCALE_COOKIE,
  htmlLangOf,
  publicDict,
  resolvePublicLocale,
  type PublicDict,
  type PublicLocale,
} from "@/lib/public-i18n";
import { recordScan } from "@/lib/stone-scans";
import { recordPassiveView } from "@/lib/leads";
import { shipmentFocusHref } from "@/lib/shipments";
import { notifyPartnerLeadSafe, volumeRequestErrorText } from "@/lib/partners";
import { getLocale } from "@/lib/i18n/server";
import kamen from "@/i18n/kamen";
import common from "@/i18n/common";
import { sendMessage } from "@/lib/telegram";
import { formatTashkentDate } from "@/lib/datetime";
import { formatPriceHint } from "@/lib/price-hint";
import { loadTypeFormats, slabSizeSpan, type SlabSizeSpan } from "@/lib/catalog";
import LocaleSwitch from "@/components/public/LocaleSwitch";
import PublicShell from "@/components/public/PublicShell";
import CardLeadForm from "./CardLeadForm";
import PartnerReserveForm from "./PartnerReserveForm";
import AskLeadTimeButton from "./AskLeadTimeButton";
import partnerCard from "@/i18n/partner-card";
import { leadTimeLabel } from "@/lib/lead-time";
import { leadTimeDedupeKey, reserveDedupeKey } from "@/lib/partner-reserve";
import PartnerRequestForm, { type PartnerRequestTexts } from "./PartnerRequestForm";
import SimilarStones from "./SimilarStones";
import UnitPanel from "./UnitPanel";
import { qrPrintHref } from "@/lib/qr";
import { SLAB_ON_PLACE_STATUSES } from "@/lib/warehouse-map";
import slabsDict from "@/i18n/slabs";
import Badge from "@/components/ui/Badge";
import { STAFF_ROWS_VISIBLE, allRowsLabel, rowsSummary, unitNote } from "./staff-card-text";
import { buttonClass } from "@/components/ui/Button";
import { CameraIcon, DisclosureChevron, summaryClass } from "@/components/ui/Icons";
import { LIST_BLOCK } from "@/components/ui/ios";
import BottomActionBar from "@/components/ui/BottomActionBar";
import EmptyState from "@/components/ui/EmptyState";
import { shapeCardLinks } from "@/app/razbit/card-links";
import ShapeCard from "@/app/razbit/ShapeCard";
import { ListRow, ListSection, RowChevronIcon, sectionTitleClass } from "@/components/ui/List";
import { PhotoImg } from "@/components/ui/PhotoGrid";
import PhotoLightbox from "@/app/kamen/[id]/PhotoLightbox";
import { ROWS, Section } from "@/app/kamen/_ui/ios-blocks";
import StoneSpecsSection from "@/app/kamen/_ui/StoneSpecsSection";

export const dynamic = "force-dynamic";

type Params = { code: string };

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const [{ code }, cookieStore, h] = await Promise.all([params, cookies(), headers()]);
  const locale = resolvePublicLocale({
    cookie: cookieStore.get(PUBLIC_LOCALE_COOKIE)?.value,
    acceptLanguage: h.get("accept-language"),
  });
  const hit = await findByCode(db, code).catch(() => null);
  const st = hit
    ? await db.stoneType
        .findFirst({ where: { id: hit.stoneTypeId, isArchived: false }, select: { name: true } })
        .catch(() => null)
    : null;
  return {
    title: st ? `${st.name} — Onyx` : kamen[locale].byCode.metaTitle,
    // §9.3 — публичные страницы закрыты от поисковиков.
    robots: { index: false, follow: false },
  };
}

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

/**
 * Наличие словом. Вида / партии / узора нет в наличии — «Под заказ · около
 * N дней» (срок неизвестен — «Под заказ»); конкретной плиты / куска нет —
 * «Нет в наличии» (её саму не привезут).
 */
function availabilityLabel(
  view: Pick<CardView, "availability" | "kind" | "leadTimeDays">,
  t: PublicDict,
  locale: PublicLocale,
): string {
  if (view.availability === "IN_STOCK") return t.inStock;
  if (view.availability === "IN_SHOWROOM") return t.inShowroom;
  return view.kind === "SLAB" || view.kind === "PIECE"
    ? t.outOfStock
    : leadTimeLabel(view.leadTimeDays, locale);
}

/**
 * Правка 6 — «от 210 × 125 до 290 × 170 см, толщина 2 см» (без слова-метки).
 * Только размеры: количество плит дизайнеру не показываем.
 */
function sizeSpanText(span: SlabSizeSpan, t: PublicDict): string {
  // Неразрывные пробелы: «290 × 170 см» и «1,8–3 см» не рвутся по строкам.
  const nb = (x: string) => x.replace(/ /g, "\u00a0");
  const cm = "\u00a0" + t.cm;
  const parts: string[] = [];
  if (span.from && span.to) {
    parts.push(
      span.from === span.to
        ? nb(span.from) + cm
        : t.sizeFromTo.replace("{min}", nb(span.from)).replace("{max}", nb(span.to)).replace(" {cm}", cm),
    );
  }
  if (span.thickness) {
    const label = parts.length ? t.thickness.toLocaleLowerCase() : t.thickness;
    parts.push(`${label} ${span.thickness}${cm}`);
  }
  return parts.join(", ");
}

function kindLabel(kind: StoneCodeKind, t: PublicDict): string | null {
  switch (kind) {
    case "PATTERN":
      return t.kindPattern;
    case "SLAB":
      return t.kindSlab;
    case "BATCH":
      return t.kindBatch;
    case "PIECE":
      return t.kindPiece;
    default:
      return null;
  }
}

/**
 * F2-A — галерея на всю ширину (точки + счётчик, тап — во весь экран). Нет
 * фото — нейтральная заглушка с кодом (U2-B: не буква-монограмма); сотруднику
 * с правом запроса — кнопка «Запросить фото» (§5.5).
 */
function Photos({
  ids,
  code,
  request,
}: {
  ids: string[];
  code: string;
  /** Сотруднику с правом запроса фото — ссылка на «Запросить фото» (§5.5). */
  request?: { href: string; label: string } | null;
}) {
  return (
    <div>
      <PhotoLightbox
        variant="hero"
        code={code}
        photos={ids.map((id) => ({ id, caption: "", stale: false }))}
      />
      {ids.length === 0 && request && (
        <Link href={request.href} className={buttonClass("secondary", "md", "mt-3 w-full md:w-auto")}>
          <CameraIcon width={18} height={18} />
          {request.label}
        </Link>
      )}
    </div>
  );
}

function Facts({ view, t }: { view: CardView; t: PublicDict }) {
  const rows: Array<[string, string]> = [[t.rockType, view.rockType]];
  if (view.color) rows.push([t.color, view.color]);
  if (view.size) rows.push([t.slabSize, view.size]);
  if (view.thickness) rows.push([t.thickness, view.thickness]);
  rows.push([t.code, view.code]);
  return (
    <Section flush>
      <dl className={ROWS}>
        {rows.map(([k, v]) => (
          <div key={k} className="flex min-h-11 items-start justify-between gap-3 px-4 py-3">
            <dt className="text-[17px] text-ink">{k}</dt>
            <dd
              className={
                "min-w-0 text-right text-[17px] text-ink-2 [overflow-wrap:anywhere] " +
                (k === t.code ? "font-mono text-[15px] tracking-wide" : "tnum")
              }
            >
              {v}
            </dd>
          </div>
        ))}
      </dl>
      {view.description && (
        <p className="border-t border-line px-4 py-3 text-[17px] leading-relaxed text-ink">{view.description}</p>
      )}
    </Section>
  );
}

/**
 * Правка 3/5 — от 1024px карточка в две колонки (фото слева, сведения и
 * кнопки справа): панель действий — обычный блок в правой колонке, не липкая
 * поверх фото и соседних блоков. Ниже 1024 — как была (липкая внизу).
 */
const DESKTOP_STATIC_BAR =
  "lg:static lg:mx-0 lg:bg-transparent lg:px-0 lg:backdrop-blur-none xl:mx-0 xl:px-0";

/** Кнопка роли (U2-B): href + подпись; первая — главная. */
type RoleAction = {
  href: string;
  label: string;
  /** Обычный переход (не клиентский): нужен, чтобы сработал якорь :target. */
  hard?: boolean;
};

function ActionLink({ a, cls }: { a: RoleAction; cls: string }) {
  return a.hard ? (
    <a href={a.href} className={cls}>
      {a.label}
    </a>
  ) : (
    <Link href={a.href} className={cls}>
      {a.label}
    </Link>
  );
}

/**
 * U2-B — действия роли: склад — «Отгрузить» (если есть задача на этот камень),
 * «Разбить», «Переместить»; менеджер — «Продать», «Забронировать». Первая —
 * главная. F2-A: две — в липкой панели внизу (главная справа, крупная);
 * если действий три — третья строкой над панелью.
 */
function RoleActions({ actions, extra = [] }: { actions: RoleAction[]; extra?: RoleAction[] }) {
  if (actions.length === 0 && extra.length === 0) return null;
  const [main, second, ...more] = actions;
  // extra — служебные ссылки («Печать QR»): всегда строкой, в панель не идут.
  const rest = [...more, ...extra];
  return (
    <>
      {rest.length > 0 && (
        <ListSection className="mb-2">
          {rest.map((a) => (
            <ListRow key={a.href + a.label} href={a.href} external={a.hard} title={a.label} tone="honey" />
          ))}
        </ListSection>
      )}
      {main && <BottomActionBar className={DESKTOP_STATIC_BAR}>
        {second && <ActionLink a={second} cls={buttonClass("secondary", "lg", "flex-1")} />}
        <ActionLink a={main} cls={buttonClass("primary", "lg", "flex-1")} />
      </BottomActionBar>}
    </>
  );
}

/**
 * Узоры / партии: строками до 1280, таблицей шире. G2 — длинный список не
 * стена: больше трёх строк → сводка одной строкой + первые 3, остальные под
 * «Все узоры (N)» (нативный <details>, как CollapsibleList).
 */
function StaffRows({
  view,
  locale,
  held,
}: {
  view: StaffCardView;
  locale: PublicLocale;
  held: (r: StaffCardView["rows"][number]) => string;
}) {
  const km = kamen[locale];
  const m = km.byCode;
  const c = common[locale];
  const rows = view.rows;
  const collapse = rows.length > STAFF_ROWS_VISIBLE;
  const head = collapse ? rows.slice(0, STAFF_ROWS_VISIBLE) : rows;
  const rest = collapse ? rows.slice(STAFF_ROWS_VISIBLE) : [];
  const summary = collapse ? rowsSummary(rows, locale) : null;
  const allLabel = allRowsLabel(rows, locale);
  const disclosure = `${summaryClass} min-h-11 w-fit px-4 text-[17px] text-honey-ink active:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-honey desk:min-h-9 desk:text-[15px]`;

  const listRow = (r: StaffCardView["rows"][number]) => (
    <ListRow
      key={r.id}
      title={r.label}
      subtitle={
        <>
          {r.format && <span className="block">{r.format}</span>}
          {r.location && <span className="block">{r.location}</span>}
          {(r.heldSlabs > 0 || r.heldAreaM2 > 0) && (
            <span className="tnum block">
              {m.thHeld}: {held(r)}
            </span>
          )}
        </>
      }
      after={`${km.card.slabsAbbr(r.freeSlabs)} · ${m2Fmt.format(r.freeAreaM2)} ${c.m2}`}
    />
  );
  // Обе таблицы — одинаковые колонки (table-fixed + colgroup): раскрытая
  // часть встаёт ровно под первыми строками.
  const cols = (
    <colgroup>
      <col className="w-[38%]" />
      <col className="w-[10%]" />
      <col className="w-[12%]" />
      <col className="w-[16%]" />
      <col />
    </colgroup>
  );
  const tableRow = (r: StaffCardView["rows"][number]) => (
    <tr key={r.id} className="align-top">
      <td className="py-2 pl-3">
        <span className="font-medium text-ink">{r.label}</span>
        {r.format && <span className="block text-xs text-ink-2">{r.format}</span>}
      </td>
      <td className="tnum py-2 pl-3 text-right">{r.freeSlabs}</td>
      <td className="tnum py-2 pl-3 text-right">{m2Fmt.format(r.freeAreaM2)}</td>
      <td className="tnum py-2 pl-3 text-right text-ink-2">{held(r)}</td>
      <td className="py-2 px-3 text-ink-2">{r.location}</td>
    </tr>
  );

  return (
    <>
      <section className="mb-6 xl:hidden" aria-labelledby="k-rows-title">
        <div className={sectionTitleClass}>
          <h2 id="k-rows-title" className="min-w-0">
            {m.thPattern}
          </h2>
        </div>
        {summary && <p className="tnum px-4 pb-2 text-[15px] text-ink-2">{summary}</p>}
        <ul className={LIST_BLOCK}>{head.map(listRow)}</ul>
        {rest.length > 0 && (
          <details className="mt-1" data-collapsible-list="">
            <summary className={disclosure}>
              <span>{allLabel}</span>
              <DisclosureChevron />
            </summary>
            <ul className={LIST_BLOCK}>{rest.map(listRow)}</ul>
          </details>
        )}
      </section>
      <div className="mb-6 hidden xl:block">
        {summary && <p className="tnum px-1 pb-2 text-[15px] text-ink-2">{summary}</p>}
        <div className="onyx-table-wrap">
          <table className="onyx-table table-fixed">
            {cols}
            <thead>
              <tr>
                <th className="py-2 pl-3 font-medium">{m.thPattern}</th>
                <th className="py-2 pl-3 text-right font-medium">{m.thSlabs}</th>
                <th className="py-2 pl-3 text-right font-medium">{c.m2}</th>
                <th className="py-2 pl-3 text-right font-medium">{m.thHeld}</th>
                <th className="py-2 px-3 font-medium">{m.thWhere}</th>
              </tr>
            </thead>
            <tbody>{head.map(tableRow)}</tbody>
          </table>
        </div>
        {rest.length > 0 && (
          <details className="mt-1" data-collapsible-list="">
            <summary className={disclosure}>
              <span>{allLabel}</span>
              <DisclosureChevron />
            </summary>
            <div className="onyx-table-wrap">
              <table className="onyx-table table-fixed">
                {cols}
                <tbody>{rest.map(tableRow)}</tbody>
              </table>
            </div>
          </details>
        )}
      </div>
    </>
  );
}

function StaffBlock({ view, locale }: { view: StaffCardView; locale: PublicLocale }) {
  const a = view.actions;
  const km = kamen[locale];
  const m = km.byCode;
  const c = common[locale];
  const held = (r: StaffCardView["rows"][number]) =>
    r.heldSlabs > 0 || r.heldAreaM2 > 0
      ? `${km.card.slabsAbbr(r.heldSlabs)} / ${m2Fmt.format(r.heldAreaM2)} ${c.m2}`
      : "—";
  return (
    <>
      <ListSection
        title={m.warehouse}
        footer={
          view.reservations.length === 0 && view.activeReservations > 0 ? m.othersReservations : undefined
        }
      >
        <ListRow
          title={m.free.replace(/:\s*$/, "")}
          after={
            <span className="font-semibold text-ink">
              {km.card.slabsAbbr(view.freeSlabs)} · {m2Fmt.format(view.freeAreaM2)} {c.m2}
            </span>
          }
        />
        {view.freePieces > 0 && (
          <ListRow
            title={<span className="inline-block first-letter:uppercase">{m.pieces.replace(/:\s*$/, "")}</span>}
            after={view.freePieces}
          />
        )}
        {view.location && <ListRow title={m.location.replace(/:\s*$/, "")} subtitle={view.location} />}
        <ListRow title={m.reservations.replace(/:\s*$/, "")} after={view.activeReservations} />
        {view.priceHint && (
          <ListRow
            title={m.priceHint.replace(/:\s*$/, "")}
            after={formatPriceHint(view.priceHint.uzsM2, view.priceHint.usdM2, locale)}
          />
        )}
      </ListSection>

      {view.rows.length > 0 && <StaffRows view={view} locale={locale} held={held} />}

      {(view.reservations.length > 0 || a.reservationsHref) && (
        <ListSection title={m.reservations.replace(/:\s*$/, "")}>
          {view.reservations.map((r) => (
            <ListRow
              key={r.id}
              title={r.customerName}
              subtitle={`${r.what} · ${r.managerName}`}
              after={<span className="text-[15px] text-amber">{m.until(formatTashkentDate(r.expiresAt))}</span>}
            />
          ))}
          {a.reservationsHref && <ListRow href={a.reservationsHref} title={m.allReservations} tone="honey" />}
        </ListSection>
      )}

      <ListSection>
        <ListRow href={a.fullCardHref} title={m.fullCard} tone="honey" />
        {a.historyHref && <ListRow href={a.historyHref} title={m.history} tone="honey" />}
        {/* «Продать» / «Забронировать» — в панели внизу (RoleActions); здесь
            «В шоу-рум» и (ТЗ №20 I §10.3) «В подборку». */}
        {a.showroomHref && <ListRow href={a.showroomHref} title={m.toShowroom} tone="honey" />}
        {a.collectionHref && <ListRow href={a.collectionHref} title={m.toCollection} tone="honey" />}
      </ListSection>
    </>
  );
}

// Тексты партнёрской заявки, которых нет в public-i18n (ответ о наличии
// по §6.8 шаг 4, «текстуры нет»). Ошибки полей — volumeRequestErrorText.
const NO_TEXTURE: Record<PublicLocale, string> = {
  ru: "Файлов пока нет — попросите в заявке.",
  uz: "Fayllar hozircha yo‘q — arizada so‘rang.",
};
const TEXTURE_FILE_MISSING: Record<PublicLocale, string> = {
  ru: "Файл сейчас недоступен — попросите текстуру в заявке, менеджер пришлёт.",
  uz: "Fayl hozir mavjud emas — arizada so‘rang, menejer yuboradi.",
};
function partnerRequestTexts(t: PublicDict, locale: PublicLocale): PartnerRequestTexts {
  const fieldErrors = Object.fromEntries(
    (["volume", "slabs", "area", "due", "site", "note"] as const).map((k) => [
      k,
      volumeRequestErrorText(k, locale)!,
    ]),
  );
  return {
    slabs: t.slabsShort,
    m2: t.m2,
    site: t.siteLabel,
    sitePlaceholder: t.sitePlaceholder,
    due: t.dueLabel,
    comment: t.comment,
    commentPlaceholder: t.commentPlaceholder,
    submit: t.submit,
    sending: t.sending,
    myLeads: t.myLeads,
    // Правка 48: без слов о наличии — всегда «заявка принята».
    okEnough: t.leadOk,
    okShort: t.leadOk,
    okPlain: t.leadOk,
    errors: {
      ...fieldErrors,
      volume: t.volumeRequired,
      failed: t.errFailed,
    },
    errFallback: t.partnerLeadErr,
  };
}

/**
 * U2-B — открытая отгрузка, в которой есть этот камень (код плиты, куска,
 * узора, партии или вида). Ссылка ведёт к её карточке в «Отгрузках»: список
 * сужен по клиенту (у шоу-рума — по типу); L1 — focus=<id> держит её первой
 * строкой и подсвечивает, якорь #s-<id> прокручивает к ней.
 */
async function pendingShipmentFor(facts: CardFacts): Promise<string | null> {
  const ids = facts.ids;
  const line: Prisma.ShipmentLineWhereInput =
    facts.kind === "SLAB" && ids.slabId
      ? { slabId: ids.slabId }
      : facts.kind === "PIECE" && ids.pieceId
        ? { pieceId: ids.pieceId }
        : facts.kind === "PATTERN" && ids.batchPatternId
          ? {
              OR: [
                { batchPatternId: ids.batchPatternId },
                { slab: { batchPatternId: ids.batchPatternId } },
                { piece: { batchPatternId: ids.batchPatternId } },
              ],
            }
          : facts.kind === "BATCH" && ids.batchId
            ? {
                OR: [
                  { batchId: ids.batchId },
                  { slab: { batchId: ids.batchId } },
                  { piece: { batchId: ids.batchId } },
                ],
              }
            : {
                OR: [
                  { batch: { stoneTypeId: facts.stoneTypeId } },
                  { slab: { stoneTypeId: facts.stoneTypeId } },
                  { piece: { stoneTypeId: facts.stoneTypeId } },
                ],
              };
  const ship = await db.shipment.findFirst({
    where: {
      kind: { in: ["SALE", "SAMPLE", "SHOWROOM"] },
      cancelledAt: null,
      completedAt: null,
      lines: { some: line },
    },
    orderBy: [{ isUrgent: "desc" }, { createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      kind: true,
      client: { select: { name: true } },
      saleRecord: { select: { customerName: true } },
      sample: { select: { client: { select: { name: true } } } },
    },
  });
  if (!ship) return null;
  return shipmentFocusHref({
    id: ship.id,
    kind: ship.kind,
    clientName:
      ship.client?.name ?? ship.sample?.client?.name ?? ship.saleRecord?.customerName ?? null,
  });
}

export default async function StoneByCodePage({
  params,
  searchParams,
}: {
  params: Promise<Params>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ code }, sp, user, cookieStore, h] = await Promise.all([
    params,
    searchParams,
    getCurrentUser().catch(() => null),
    cookies(),
    headers(),
  ]);
  const viewer = viewerForRole(user?.role);
  const caps = user
    ? capabilitiesForUser(user)
    : DENY_ALL;
  // Сотруднику — язык интерфейса сотрудника (cookie → User.locale), публичным
  // видам — cookie → язык браузера.
  const locale: PublicLocale =
    viewer === "staff"
      ? await getLocale()
      : resolvePublicLocale({
          cookie: cookieStore.get(PUBLIC_LOCALE_COOKIE)?.value,
          acceptLanguage: h.get("accept-language"),
        });
  const t = publicDict(locale);

  const hit = await findByCode(db, code);
  const facts = hit
    ? await loadCardFacts(db, hit, { viewer, caps, actorId: user?.id ?? null, locale })
    : null;

  if (!hit || !facts) {
    const missing = (
      <main lang={htmlLangOf(locale)} className="mx-auto w-full max-w-[760px] px-4 pb-12 pt-4 md:p-6 xl:p-8">
        {viewer !== "staff" && user && (
          <div className="mb-4 flex justify-end">
            <LocaleSwitch locale={locale} back={`/k/${encodeURIComponent(code)}`} t={t} />
          </div>
        )}
        <EmptyState
          title={t.notFoundTitle}
          action={
            viewer === "staff" ? (
              <Link href="/poisk" className={buttonClass("secondary", "md")}>
                {kamen[locale].byCode.openSearch}
              </Link>
            ) : undefined
          }
        >
          {t.notFoundBody}
        </EmptyState>
      </main>
    );
    return user ? (
      missing
    ) : (
      <PublicShell locale={locale} back={`/k/${encodeURIComponent(code)}`} t={t}>
        {missing}
      </PublicShell>
    );
  }

  const view = buildCardView(facts, viewer, caps, locale);
  const back = `/k/${facts.code}`;
  const pc = partnerCard[locale];
  const isUnitCode = facts.kind === "SLAB" || facts.kind === "PIECE";
  // «Под заказ», срок не указан → «Узнать срок» (клиенту — форма заявки с этим
  // вопросом, партнёру — один тап).
  // Правка 48: партнёру наличие и сроки не показываем — только заявка.
  // Клиенту «Узнать срок» вместо «Оставить заявку» выдало бы, что камня нет, —
  // ему всегда обычная заявка.
  const askTime =
    viewer === "staff" && view.availability === "OUT_OF_STOCK" && !isUnitCode && view.leadTimeDays === null;
  // Партнёр: открытые запрос брони на этот код и вопрос о сроке по виду.
  const [openReserve, openAsk] =
    viewer === "partner" && user
      ? await Promise.all([
          db.lead.findUnique({
            where: { dedupeKey: reserveDedupeKey(user.id, facts.code) },
            select: { id: true },
          }),
          askTime
            ? db.lead.findUnique({
                where: { dedupeKey: leadTimeDedupeKey(user.id, facts.stoneTypeId) },
                select: { id: true },
              })
            : null,
        ])
      : [null, null];
  // Правка 48: дизайнер/партнёр может только отправить заявку (бронь — через менеджера).
  const canAskReserve = false;
  // Плита занята бронью по запросу ЭТОГО партнёра — так и сказать, а не «нет в наличии».
  const myReserve =
    viewer === "partner" && user && isUnitCode && view.availability === "OUT_OF_STOCK"
      ? await db.lead.findFirst({
          where: {
            createdById: user.id,
            kind: "RESERVE",
            stoneCode: facts.code,
            reservation: { status: "ACTIVE" },
          },
          select: { reservation: { select: { expiresAt: true } } },
        })
      : null;

  // §9.3 — счётчик (клиент и партнёр; сотрудник не считается). Не роняет.
  await recordScan(db, { code: facts.code, stoneTypeId: facts.stoneTypeId, viewer });
  // §6.8.5 — партнёр открыл карточку: «интерес» в «Заявках», как в /kamen.
  if (viewer === "partner" && user) {
    try {
      const v = await recordPassiveView(db, { createdById: user.id, stoneTypeId: facts.stoneTypeId });
      // ТЗ №20 L (§13.1) — новый интерес уведомляет закреплённого менеджера.
      if (v.created && v.id) await notifyPartnerLeadSafe(db, sendMessage, v.id);
    } catch (err) {
      console.error("[k] recordPassiveView:", err);
    }
  }

  // U2-B — кнопки роли наверху карточки.
  const roleActions: RoleAction[] = [];
  // Списанной / разделённой / проданной плиты на складе нет — её не переносят,
  // не режут и форму не правят (сервер эти действия тоже отклоняет).
  const unitGone =
    facts.unitStatus === "WRITTEN_OFF" || facts.unitStatus === "SPLIT" || facts.unitStatus === "SOLD";
  if (view.viewer === "staff") {
    const bc = kamen[locale].byCode;
    const a = view.actions;
    const byName = encodeURIComponent(view.name);
    if (caps.canSell || caps.canReserve) {
      // Менеджер (и владелец): «Продать» (на витрине — продажа из шоу-рума,
      // W1-C) и «Забронировать» — те же ссылки, что и раньше.
      if (a.sellHref) roleActions.push({ href: a.sellHref, label: bc.sell });
      if (a.reserveHref) roleActions.push({ href: a.reserveHref, label: bc.reserve });
    } else if (caps.canManageWarehouse || caps.canConfirmShipment) {
      // Склад. «Отгрузить» — только если по этому камню ждёт отгрузка:
      // открывает её карточку в «Отгрузках» (там фото и подтверждение).
      if (caps.canConfirmShipment) {
        const ship = await pendingShipmentFor(facts);
        // Обычный переход: карточка задачи подсвечивается якорем (:target).
        if (ship) roleActions.push({ href: ship, label: bc.ship, hard: true });
      }
      if (caps.canManageWarehouse) {
        if (view.availability === "IN_STOCK") {
          // «Разбить» открывает форму с ЭТИМ камнем: плита — она сама; партия,
          // узор и кусок — партия-источник (сервер /razbit проверяет id).
          const { slabId, batchId, batchPatternId } = facts.ids;
          const splitHref =
            facts.kind === "SLAB" && slabId
              ? `/razbit?slab=${encodeURIComponent(slabId)}`
              : facts.kind !== "STONE_TYPE" && batchId
                ? `/razbit?batch=${encodeURIComponent(batchId)}` +
                  (batchPatternId ? `&pattern=${encodeURIComponent(batchPatternId)}` : "")
                : `/razbit?q=${byName}`;
          roleActions.push({ href: splitHref, label: bc.split });
        }
        // Перенос между местами — существующие формы склада в карточке вида:
        // «Локации» партии (перенос A→B) и локация плиты. У куска такой
        // формы нет — кнопки тоже нет.
        if (
          facts.kind !== "PIECE" &&
          !unitGone &&
          (facts.kind !== "SLAB" ||
            (SLAB_ON_PLACE_STATUSES as readonly string[]).includes(facts.unitStatus ?? ""))
        ) {
          roleActions.push({
            // Плита переносится здесь же (#move): в карточке вида её пришлось
            // бы искать среди сотен плит. Партия — «Локации» в карточке вида.
            href: facts.kind === "SLAB" ? "#move" : `/kamen/${facts.stoneTypeId}#locations`,
            hard: facts.kind === "SLAB",
            label: bc.move,
          });
        }
      }
    }
    // Тендер T-18/T-19 — форма и разрез по чертежу (склад).
    if (caps.canManageWarehouse && !unitGone) {
      roleActions.push(...shapeCardLinks(facts.kind, facts.ids, locale, facts.unitStatus));
    }
  }
  // «Печать QR» этикетки этой плиты / куска — как на других экранах (/qr/print).
  const extraActions: RoleAction[] =
    view.viewer === "staff" && caps.canPrintQr && (facts.kind === "SLAB" || facts.kind === "PIECE")
      ? [{ href: qrPrintHref([facts.code], "label"), label: kamen[locale].byCode.printQr }]
      : [];
  const photoRequest =
    view.viewer === "staff" && caps.canRequestPhoto
      ? {
          href: `/kamen/${facts.stoneTypeId}#photo-request`,
          label: kamen[locale].byCode.requestPhoto,
        }
      : null;

  // T-17 — плита / кусок (дефекты, списание) и партия (список её плит).
  const unitId =
    facts.kind === "SLAB" ? facts.ids.slabId : facts.kind === "PIECE" ? facts.ids.pieceId : null;
  const batchSlabs =
    view.viewer === "staff" &&
    facts.kind === "BATCH" &&
    facts.ids.batchId &&
    (caps.canManageWarehouse || caps.canEditBatchQuantity)
      ? await db.batch
          .findUnique({
            where: { id: facts.ids.batchId },
            select: { id: true, trackSlabs: true, _count: { select: { slabs: true } } },
          })
          .then((b) => (b ? { id: b.id, trackSlabs: b.trackSlabs, count: b._count.slabs } : null))
      : null;

  // /api/texture вернул сюда: файла текстуры нет в хранилище.
  const textureMissing = sp.tex === "missing";
  const kLabel = kindLabel(view.kind, t);
  const staffKind =
    viewer === "staff" && view.kind !== "STONE_TYPE" ? stoneCodeKindLabel(view.kind, locale) : null;
  // Правка 6 — диапазон размеров плит вида: только дизайнеру/партнёру, те же
  // форматы, что плитка каталога. Сбой загрузки — строки просто нет.
  const sizeSpan =
    view.viewer === "partner"
      ? slabSizeSpan(
          await loadTypeFormats(db, facts.stoneTypeId, "partner").catch((err) => {
            console.error("[k] loadTypeFormats:", err);
            return [];
          }),
        )
      : null;
  // G2 — почему продать нельзя (продано, чужая бронь…) — одной строкой.
  const note = view.viewer === "staff" ? unitNote(view, locale) : null;

  // Гость (QR в шоу-руме, ссылка) — премиальная витрина PublicShell.
  const guest = !user;
  const page = (
    <main
      lang={htmlLangOf(locale)}
      className={
        guest
          ? "mx-auto w-full max-w-[1360px] px-0 pb-8 md:px-10 md:pt-10"
          : "mx-auto w-full max-w-[1200px] px-4 pb-12 md:p-6 xl:p-8 " + (viewer === "staff" ? "pt-0" : "pt-4")
      }
    >
      {viewer !== "staff" && !guest && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[15px] font-medium text-ink-2">{t.brand}</p>
          <LocaleSwitch locale={locale} back={back} t={t} />
        </div>
      )}

      {/* Правка 3/5 — от 1024px: фото слева (держится при прокрутке), справа
          название, кнопки и все сведения; ничего не накладывается. */}
      <div
        className={
          guest
            ? "lg:grid lg:grid-cols-[1.25fr_1fr] lg:items-start lg:gap-14 xl:gap-20"
            : "lg:grid lg:grid-cols-2 lg:items-start lg:gap-8"
        }
      >
        <div className={"lg:sticky " + (user ? "lg:top-24" : "lg:top-28")}>
          <Photos ids={view.photoIds} code={view.code} request={photoRequest} />
        </div>

        <div className={"min-w-0" + (guest ? " px-5 md:px-0" : "")}>
        <div>
          <header className={guest ? "mb-8 mt-8 lg:mt-2" : "mb-5 mt-3 lg:mt-0"}>
            {guest && <p className="pub-eyebrow mb-4">{view.rockType || t.cardEyebrowStone}</p>}
            {viewer === "staff" && (
              <p className="text-[13px] font-medium text-ink-2">{kamen[locale].byCode.eyebrow}</p>
            )}
            <h1
              className={
                guest
                  ? "font-display text-[44px] font-medium leading-[1.02] tracking-[-0.005em] text-ink [overflow-wrap:anywhere] md:text-[64px]"
                  : "text-display font-bold text-ink [overflow-wrap:anywhere]"
              }
            >
              {view.name}
            </h1>
            {guest && <span aria-hidden className="mt-6 block h-px w-16 bg-honey/60" />}
            {(staffKind || kLabel || view.detail) && (
              <p className={guest ? "mt-4 text-[15px] text-ink-2" : "mt-1 text-[15px] text-ink-2"}>
                {[staffKind ?? kLabel, view.detail].filter(Boolean).join(" · ")}
              </p>
            )}
            {/* Клиенту (QR в шоу-руме) — чистая витрина: о складе ни слова. */}
            {(viewer === "staff" || myReserve?.reservation) && (
            <p
              className={
                "mt-1 text-[17px] font-semibold " +
                (myReserve?.reservation
                  ? "text-amber"
                  : view.availability === "OUT_OF_STOCK"
                    ? "text-ink-2"
                    : "text-malachite")
              }
            >
              {myReserve?.reservation
                ? pc.myReserveUntil.replace("{date}", formatTashkentDate(myReserve.reservation.expiresAt))
                : availabilityLabel(view, t, locale)}
            </p>
            )}
            {note && (
              <p
                role={note.tone === "danger" ? "status" : undefined}
                className={
                  "mt-1 text-[15px] font-medium " + (note.tone === "danger" ? "text-carnelian" : "text-ink-2")
                }
              >
                {note.text}
              </p>
            )}
            {view.viewer === "partner" && askTime && (
              <div className="mt-2">
                <AskLeadTimeButton
                  stoneCode={view.code}
                  asked={openAsk !== null}
                  t={{
                    askLeadTime: pc.askLeadTime,
                    askLeadTimeOk: pc.askLeadTimeOk,
                    askLeadTimeErr: pc.askLeadTimeErr,
                  }}
                />
              </div>
            )}
            {/* Правка 6 — дизайнеру размер плит «от–до» (без количества). */}
            {sizeSpan && (
              <p className="tnum mt-2 text-[15px] text-ink-2">
                <span className="font-medium text-ink">{t.slabSizeRange}:</span> {sizeSpanText(sizeSpan, t)}
              </p>
            )}
          </header>

          {/* Наличие: клиенту — словом (в шапке), партнёру — ещё плиты и м²,
              сотруднику — блок «Склад» ниже. */}
          {/* Партнёру количество на складе не показываем (конкуренты): только «в наличии» в шапке и заявка. */}

          {/* ТЗ №20 J (§11.3) — «Показать в интерьере» (есть текстура для 3D). */}
          {(view.has3d || view.photoIds.length > 0) && (
            <ListSection>
              {view.has3d && <ListRow href={`/k/${view.code}/3d`} title={t.show3d} tone="honey" />}
              {/* Правка 47 — раскладки букматча из фото камня. */}
              {view.photoIds.length > 0 && (
                <ListRow href={`/k/${view.code}/bookmatch`} title={locale === "uz" ? "Bukmatch" : "Букматч"} tone="honey" />
              )}
            </ListSection>
          )}

          {/* W1-C — продажа по QR в шоу-руме: «Продать» ведёт в диалог «Продать
              из шоу-рума». U2-B — действия роли (склад / менеджер); клиент и
              партнёр их не видят. Клиенту и партнёру главное действие —
              заявка (ниже, #zayavka). */}
          <RoleActions actions={roleActions} extra={extraActions} />
          {view.viewer !== "staff" && (
            // Без входа нижней панели вкладок нет — панель у самого края.
            <BottomActionBar
              className={
                (viewer === "partner" ? "" : "bottom-[env(safe-area-inset-bottom)] ") + DESKTOP_STATIC_BAR
              }
            >
              {canAskReserve ? (
                <>
                  <a href="#zayavka" className={buttonClass("secondary", "lg", "flex-1 whitespace-nowrap px-2 text-[15px]")}>
                    {t.volumeRequest}
                  </a>
                  <a href="#bron" className={buttonClass("primary", "lg", "flex-1")}>
                    {pc.reserve}
                  </a>
                </>
              ) : (
                <a href="#zayavka" className={buttonClass("primary", "lg", "flex-1")}>
                  {view.viewer === "partner"
                    ? t.volumeRequest
                    : askTime
                      ? pc.askLeadTime
                      : t.leaveRequest}
                </a>
              )}
            </BottomActionBar>
          )}
        </div>

        {/* Сведения — в правой колонке под кнопками (раньше CSS-колонки
            раскладывали их вперемешку и «Весь каталог» налезал на форму). */}
        <div className="mt-6">
        <Facts view={view} t={t} />
        {/* Тендер T-18 — чертёж своей формы плиты / куска (сотруднику). */}
        {view.viewer === "staff" && unitId && (facts.kind === "SLAB" || facts.kind === "PIECE") && (
          <ShapeCard unitKind={facts.kind} unitId={unitId} locale={locale} />
        )}
        {/* Тендер ТЗ T-03 — характеристики и применение (не секрет; цен нет). */}
        <StoneSpecsSection stoneTypeId={facts.stoneTypeId} locale={locale} />

        {view.viewer === "staff" && <StaffBlock view={view} locale={locale} />}

        {/* T-17 — дефекты и списание плиты / куска; у партии — её плиты. */}
        {view.viewer === "staff" && unitId && (facts.kind === "SLAB" || facts.kind === "PIECE") && (
          <UnitPanel
            unitKind={facts.kind}
            unitId={unitId}
            code={facts.code}
            status={facts.unitStatus}
            caps={caps}
            locale={locale}
            notice={
              sp.def === "removed"
                ? { ok: true, text: slabsDict[locale].defectRemoved }
                : typeof sp.defErr === "string"
                  ? { ok: false, text: sp.defErr }
                  : null
            }
            moveNotice={
              sp.locOk === "1"
                ? { ok: true, text: slabsDict[locale].moveDone }
                : typeof sp.locErr === "string"
                  ? { ok: false, text: sp.locErr }
                  : null
            }
          />
        )}
        {batchSlabs && (
          <ListSection>
            <ListRow
              href={`/priemka/plity/${batchSlabs.id}`}
              title={batchSlabs.count > 0 ? slabsDict[locale].openListN(batchSlabs.count) : slabsDict[locale].openList}
              after={
                batchSlabs.trackSlabs ? <Badge variant="info">{slabsDict[locale].trackedBadge}</Badge> : undefined
              }
            />
          </ListSection>
        )}

        {/* ТЗ №20 J (§11.1) — «В интерьере» (когда основные фото — фото узора). */}
        {view.interiorPhotoIds.length > 0 && (
          <Section title={t.interiorTitle}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {view.interiorPhotoIds.map((id, i) => (
                <a
                  key={id}
                  href={`/api/photo/${id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="block aspect-square overflow-hidden rounded-2xl bg-stone-100"
                >
                  <PhotoImg
                    src={`/api/photo/${id}`}
                    alt={`${view.name} — ${t.interiorTitle} ${i + 1}`}
                    code={view.code}
                  />
                </a>
              ))}
            </div>
          </Section>
        )}

        {/* ТЗ №20 J (§11.2) — «Скачать текстуру для 3D»: партнёр и сотрудник.
            Партнёру и при отсутствии текстуры — прямо: файла пока нет. */}
        {view.viewer !== "client" &&
          (view.textureDownloads.length === 1 ||
            (view.textureDownloads.length === 0 && view.photoIds.length > 0)) && (
          // Одна кнопка «Скачать для 3D». Текстуры нет — правка 8: ZIP из фото
          // камня (D + глянец G + размеры), /api/3d.
          <section id="texture" className="mb-6 min-w-0 scroll-mt-20">
            {textureMissing && (
              <p role="alert" className="mb-2 px-4 text-[15px] font-medium text-carnelian">
                {TEXTURE_FILE_MISSING[locale]}
              </p>
            )}
            <div className="flex min-h-11 items-center gap-1 rounded-card bg-marble pe-1">
              <a
                href={view.textureDownloads[0]?.href ?? `/api/3d/${encodeURIComponent(view.code)}`}
                className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-card px-4 py-3 text-[17px] text-honey-ink active:bg-ink/[0.06]"
              >
                {pc.download3d}
              </a>
            </div>
          </section>
        )}
        {view.viewer !== "client" && view.textureDownloads.length > 1 && (
          <Section title={pc.download3d} id="texture" flush>
            {textureMissing && (
              <p role="alert" className="px-4 pt-3 text-[15px] font-medium text-carnelian">
                {TEXTURE_FILE_MISSING[locale]}
              </p>
            )}
            <ul className={ROWS}>
              {view.textureDownloads.map((d) => (
                <li key={d.code}>
                  <a
                    href={d.href}
                    className="flex min-h-11 items-center justify-between gap-3 px-4 py-3 text-[17px] text-honey-ink active:bg-ink/[0.06]"
                  >
                    {d.label}
                    <RowChevronIcon className="text-ink-3" />
                  </a>
                </li>
              ))}
            </ul>
          </Section>
        )}
        {view.viewer === "partner" && view.textureDownloads.length === 0 && view.photoIds.length === 0 && (
          <Section title={pc.download3d} id="texture">
            <p className="text-[15px] text-ink-2">{NO_TEXTURE[locale]}</p>
          </Section>
        )}

        {view.viewer === "client" && (
          <Section title={askTime ? pc.askLeadTime : t.leaveRequest} id="zayavka">
            <CardLeadForm
              code={view.code}
              intent={askTime ? "leadtime" : undefined}
              t={{
                name: t.name,
                phone: t.phone,
                comment: t.comment,
                commentPlaceholder: t.commentPlaceholder,
                submit: t.submit,
                sending: t.sending,
                leadOk: t.leadOk,
                errName: t.errName,
                errPhone: t.errPhone,
                errPhoneInvalid: t.errPhoneInvalid,
                errDuplicate: t.errDuplicate,
                errRate: t.errRate,
                errFailed: t.errFailed,
              }}
            />
          </Section>
        )}

        {/* ТЗ §6.8 / ТЗ №20 L (§13.2) — «Заявка на объём»: ответ о наличии,
            ошибки без потери введённого (PartnerRequestForm). */}
        {/* «Забронировать» — запрос менеджеру (склад партнёр не блокирует):
            только пока камень в наличии; открытый запрос — вместо формы. */}
        {view.viewer === "partner" && (canAskReserve || openReserve) && (
          <Section title={pc.reserve} id="bron">
            <PartnerReserveForm stoneCode={view.code} unit={isUnitCode} open={openReserve !== null} t={pc} />
          </Section>
        )}

        {view.viewer === "partner" && (
          <Section title={t.volumeRequest} id="zayavka">
            <PartnerRequestForm
              stoneTypeId={view.stoneTypeId}
              stoneCode={view.code}
              t={partnerRequestTexts(t, locale)}
            />
          </Section>
        )}
        </div>
        </div>
      </div>

      {/* ТЗ №20 I (§10.2) — до 6 похожих в наличии (во всех трёх видах). */}
      <div className={guest ? "px-5 md:px-0" : ""}>
        <SimilarStones stoneTypeId={facts.stoneTypeId} viewer={viewer} locale={locale} />
        {guest ? (
          <Link
            href="/katalog"
            className="group/all mt-4 inline-flex min-h-11 items-center gap-3 text-[12px] font-medium uppercase tracking-[0.22em] text-honey-ink transition-colors hover:text-ink"
          >
            {t.catalogLink}
            <span aria-hidden className="transition-transform duration-300 group-hover/all:translate-x-1">
              →
            </span>
          </Link>
        ) : (
          <ListSection>
            <ListRow href="/katalog" title={t.catalogLink} tone="honey" />
          </ListSection>
        )}
      </div>
    </main>
  );

  if (!guest) return page;
  return (
    <PublicShell locale={locale} back={back} t={t}>
      {page}
    </PublicShell>
  );
}
