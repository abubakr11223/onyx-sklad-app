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
import type { Metadata } from "next";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { DENY_ALL, capabilitiesFor } from "@/lib/permissions";
import { findByCode, stoneCodeKindLabel, type StoneCodeKind } from "@/lib/stone-code";
import {
  buildCardView,
  loadCardFacts,
  viewerForRole,
  type CardAvailability,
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
import { notifyPartnerLeadSafe, volumeRequestErrorText } from "@/lib/partners";
import { getLocale } from "@/lib/i18n/server";
import kamen from "@/i18n/kamen";
import common from "@/i18n/common";
import { sendMessage } from "@/lib/telegram";
import { formatTashkentDate } from "@/lib/datetime";
import { formatPriceHint } from "@/lib/price-hint";
import LocaleSwitch from "@/components/public/LocaleSwitch";
import CardLeadForm from "./CardLeadForm";
import PartnerRequestForm, { type PartnerRequestTexts } from "./PartnerRequestForm";
import SimilarStones from "./SimilarStones";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { CameraIcon } from "@/components/ui/Icons";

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
        .findUnique({ where: { id: hit.stoneTypeId }, select: { name: true } })
        .catch(() => null)
    : null;
  return {
    title: st ? `${st.name} — Onyx` : kamen[locale].byCode.metaTitle,
    // §9.3 — публичные страницы закрыты от поисковиков.
    robots: { index: false, follow: false },
  };
}

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

function availabilityLabel(a: CardAvailability, t: PublicDict): string {
  return a === "IN_STOCK" ? t.inStock : a === "IN_SHOWROOM" ? t.inShowroom : t.outOfStock;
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

function Photos({
  ids,
  name,
  t,
  request,
}: {
  ids: string[];
  name: string;
  t: PublicDict;
  /** Сотруднику с правом запроса фото — ссылка на «Запросить фото» (§5.5). */
  request?: { href: string; label: string } | null;
}) {
  if (ids.length === 0) {
    // U2-B (skill §5.5) — нейтральная заглушка «нет фото», не буква-монограмма.
    return (
      <div className="flex min-h-40 w-full flex-col items-center justify-center gap-2 rounded-card border border-dashed border-line-strong bg-stone-100 px-4 py-6">
        <CameraIcon className="h-8 w-8 text-ink-3" />
        <p className="text-center text-sm font-medium text-ink-2">{t.noPhotos}</p>
        {request && (
          <Link href={request.href} className={buttonClass("secondary", "md", "mt-1")}>
            {request.label}
          </Link>
        )}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-3 gap-2">
      {ids.map((id, i) => (
        <a
          key={id}
          href={`/api/photo/${id}`}
          target="_blank"
          rel="noreferrer"
          className={
            (i === 0 ? "col-span-3 " : "") +
            "block rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
          }
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/api/photo/${id}`}
            alt={`${name} — ${t.photoAlt} ${i + 1}`}
            loading={i === 0 ? "eager" : "lazy"}
            className={
              (i === 0 ? "aspect-[4/3]" : "aspect-square") +
              " w-full rounded-card bg-stone-100 object-cover"
            }
          />
        </a>
      ))}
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
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-2">{k}</dt>
          <dd className={"font-medium text-ink " + (k === t.code ? "tnum tracking-wide" : "")}>
            {v}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Текстовая ссылка блока «Склад»: зона касания 44px, с мышью — по тексту. */
const staffLink =
  "inline-flex min-h-11 items-center font-semibold text-gold-deep underline desk:min-h-0 " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold";

/** Кнопка роли наверху карточки (U2-B): href + подпись; первая — главная. */
type RoleAction = {
  href: string;
  label: string;
  /** Обычный переход (не клиентский): нужен, чтобы сработал якорь :target. */
  hard?: boolean;
};

/**
 * U2-B — действия роли сразу под названием, большими кнопками:
 * склад — «Отгрузить» (если есть задача на этот камень), «Разбить»,
 * «Переместить»; менеджер — «Продать», «Забронировать». Первая — главная.
 */
function RoleActions({ actions }: { actions: RoleAction[] }) {
  if (actions.length === 0) return null;
  return (
    <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
      {actions.map((a, i) => {
        const cls = buttonClass(i === 0 ? "primary" : "secondary", "lg", "w-full sm:w-auto");
        return a.hard ? (
          <a key={a.href + a.label} href={a.href} className={cls}>
            {a.label}
          </a>
        ) : (
          <Link key={a.href + a.label} href={a.href} className={cls}>
            {a.label}
          </Link>
        );
      })}
    </div>
  );
}

function StaffBlock({ view, locale }: { view: StaffCardView; locale: PublicLocale }) {
  const a = view.actions;
  const km = kamen[locale];
  const m = km.byCode;
  const c = common[locale];
  return (
    <>
      <Card className="mt-4">
        <h2 className="text-xl font-semibold text-ink">{m.warehouse}</h2>
        <p className="mt-2 text-sm text-ink-2">
          {m.free}{" "}
          <span className="tnum font-semibold text-ink">
            {km.card.slabsAbbr(view.freeSlabs)} · {m2Fmt.format(view.freeAreaM2)} {c.m2}
          </span>
          {view.freePieces > 0 && (
            <>
              {" "}
              · {m.pieces} <span className="tnum font-semibold text-ink">{view.freePieces}</span>
            </>
          )}
        </p>
        {view.location && (
          <p className="mt-1 text-sm text-ink-2">
            <span className="text-ink-2">{m.location}</span> {view.location}
          </p>
        )}

        {view.rows.length > 0 && (
          <div className="mt-3 onyx-table-wrap">
            <table className="onyx-table">
              <thead>
                <tr>
                  <th className="py-2 pl-3 font-medium">{m.thPattern}</th>
                  <th className="py-2 pl-3 text-right font-medium">{m.thSlabs}</th>
                  <th className="py-2 pl-3 text-right font-medium">{c.m2}</th>
                  <th className="py-2 pl-3 text-right font-medium">{m.thHeld}</th>
                  <th className="py-2 px-3 font-medium">{m.thWhere}</th>
                </tr>
              </thead>
              <tbody>
                {view.rows.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="py-2 pl-3">
                      <span className="font-medium text-ink">{r.label}</span>
                      {r.format && <span className="block text-xs text-ink-2">{r.format}</span>}
                    </td>
                    <td className="tnum py-2 pl-3 text-right">{r.freeSlabs}</td>
                    <td className="tnum py-2 pl-3 text-right">{m2Fmt.format(r.freeAreaM2)}</td>
                    <td className="tnum py-2 pl-3 text-right text-ink-2">
                      {r.heldSlabs > 0 || r.heldAreaM2 > 0
                        ? `${km.card.slabsAbbr(r.heldSlabs)} / ${m2Fmt.format(r.heldAreaM2)} ${c.m2}`
                        : "—"}
                    </td>
                    <td className="py-2 px-3 text-ink-2">{r.location}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <h3 className="mt-4 text-sm font-semibold text-ink">
          {m.reservations} <span className="tnum">{view.activeReservations}</span>
        </h3>
        {view.reservations.length > 0 ? (
          <ul className="mt-1 space-y-1 text-sm text-ink-2">
            {view.reservations.map((r) => (
              <li key={r.id}>
                <span className="font-medium text-ink">{r.customerName}</span> · {r.what} ·{" "}
                {m.until(formatTashkentDate(r.expiresAt))} · {r.managerName}
              </li>
            ))}
          </ul>
        ) : view.activeReservations > 0 ? (
          <p className="mt-1 text-sm text-ink-2">{m.othersReservations}</p>
        ) : null}

        {view.priceHint && (
          <p className="mt-4 text-sm text-ink-2">
            <span className="text-ink-2">{m.priceHint}</span>{" "}
            <span className="tnum font-semibold text-ink">
              {formatPriceHint(view.priceHint.uzsM2, view.priceHint.usdM2, locale)}
            </span>
          </p>
        )}

        <div className="mt-2 flex flex-wrap gap-x-4 text-sm">
          <Link href={a.fullCardHref} className={staffLink}>
            {m.fullCard}
          </Link>
          {a.reservationsHref && (
            <Link href={a.reservationsHref} className={staffLink}>
              {m.allReservations}
            </Link>
          )}
          {a.historyHref && (
            <Link href={a.historyHref} className={staffLink}>
              {m.history}
            </Link>
          )}
        </div>
      </Card>

      {/* U2-B — «Продать» / «Забронировать» стоят наверху карточки (RoleActions);
          здесь остаются «В шоу-рум» и «В подборку». */}
      {(a.showroomHref || a.collectionHref) && (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          {a.showroomHref && (
            <Link href={a.showroomHref} className={buttonClass("secondary", "md", "w-full sm:w-auto")}>
              {m.toShowroom}
            </Link>
          )}
          {/* ТЗ №20 I (§10.3) — «В подборку»: выбрать свою подборку или создать. */}
          {a.collectionHref && (
            <Link href={a.collectionHref} className={buttonClass("secondary", "md", "w-full sm:w-auto")}>
              {m.toCollection}
            </Link>
          )}
        </div>
      )}
    </>
  );
}

// Тексты партнёрской заявки, которых нет в public-i18n (ответ о наличии
// по §6.8 шаг 4, «текстуры нет»). Ошибки полей — volumeRequestErrorText.
const NO_TEXTURE: Record<PublicLocale, string> = {
  ru: "Текстуры для 3D у этого камня пока нет — попросите в заявке.",
  uz: "Bu tosh uchun 3D tekstura hozircha yo‘q — arizada so‘rang.",
};
const TEXTURE_FILE_MISSING: Record<PublicLocale, string> = {
  ru: "Файл сейчас недоступен — попросите текстуру в заявке, менеджер пришлёт.",
  uz: "Fayl hozir mavjud emas — arizada so‘rang, menejer yuboradi.",
};
const REQUEST_OK: Record<PublicLocale, { enough: string; short: string }> = {
  ru: {
    enough: "Есть в наличии. Заявка у менеджера — он свяжется с вами.",
    short: "Столько сейчас нет. Заявка принята — менеджер свяжется и предложит варианты.",
  },
  uz: {
    enough: "Omborda bor. Ariza menejerda — u siz bilan bog‘lanadi.",
    short: "Hozir buncha yo‘q. Ariza qabul qilindi — menejer bog‘lanib, variant taklif qiladi.",
  },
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
    okEnough: REQUEST_OK[locale].enough,
    okShort: REQUEST_OK[locale].short,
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
 * сужен по клиенту (у шоу-рума — по типу), якорь #s-<id> подсвечивает её.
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
  const p = new URLSearchParams({ today: "0" });
  const client =
    ship.client?.name ?? ship.sample?.client?.name ?? ship.saleRecord?.customerName ?? "";
  if (ship.kind === "SHOWROOM") p.set("kind", "SHOWROOM");
  else if (client.trim()) p.set("client", client.trim());
  return `/otgruzki?${p.toString()}#s-${ship.id}`;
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
    ? capabilitiesFor(user.role, { canSeePurchasePrice: user.canSeePurchasePrice })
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
    return (
      <main lang={htmlLangOf(locale)} className="mx-auto max-w-2xl px-4 pb-12 pt-4 sm:p-8">
        {viewer !== "staff" && (
          <div className="mb-4 flex justify-end">
            <LocaleSwitch locale={locale} back={`/k/${encodeURIComponent(code)}`} t={t} />
          </div>
        )}
        <div className="rounded-card border border-line bg-paper-2 p-6 text-center">
          <h1 className="text-xl font-semibold text-ink">{t.notFoundTitle}</h1>
          <p className="mt-2 text-sm text-ink-2">{t.notFoundBody}</p>
          {viewer === "staff" && (
            <Link href="/poisk" className={buttonClass("secondary", "md", "mt-4")}>
              {kamen[locale].byCode.openSearch}
            </Link>
          )}
        </div>
      </main>
    );
  }

  const view = buildCardView(facts, viewer, caps, locale);
  const back = `/k/${facts.code}`;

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
          roleActions.push({ href: `/razbit?q=${byName}`, label: bc.split });
        }
        // Перенос между местами — существующие формы склада в карточке вида:
        // «Локации» партии (перенос A→B) и локация плиты. У куска такой
        // формы нет — кнопки тоже нет.
        if (facts.kind !== "PIECE") {
          roleActions.push({
            href: `/kamen/${facts.stoneTypeId}#${facts.kind === "SLAB" ? "slabs" : "locations"}`,
            label: bc.move,
          });
        }
      }
    }
  }
  const photoRequest =
    view.viewer === "staff" && caps.canRequestPhoto
      ? {
          href: `/kamen/${facts.stoneTypeId}#photo-request`,
          label: kamen[locale].byCode.requestPhoto,
        }
      : null;

  // /api/texture вернул сюда: файла текстуры нет в хранилище.
  const textureMissing = sp.tex === "missing";
  const kLabel = kindLabel(view.kind, t);
  const staffKind =
    viewer === "staff" && view.kind !== "STONE_TYPE" ? stoneCodeKindLabel(view.kind, locale) : null;

  return (
    <main lang={htmlLangOf(locale)} className="mx-auto max-w-2xl px-4 pb-12 pt-4 sm:p-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-ink-2">
          {viewer === "staff" ? kamen[locale].byCode.eyebrow : t.brand}
        </p>
        {viewer !== "staff" && <LocaleSwitch locale={locale} back={back} t={t} />}
      </div>

      <Photos ids={view.photoIds} name={view.name} t={t} request={photoRequest} />

      <header className="mt-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-display font-semibold text-ink">{view.name}</h1>
          <Badge variant={view.availability === "IN_STOCK" ? "success" : "neutral"}>
            {availabilityLabel(view.availability, t)}
          </Badge>
        </div>
        {(staffKind || kLabel || view.detail) && (
          <p className="mt-1 text-sm text-ink-2">
            {[staffKind ?? kLabel, view.detail].filter(Boolean).join(" · ")}
          </p>
        )}
      </header>

      {/* W1-C — продажа по QR в шоу-руме: «Продать» ведёт в существующий
          диалог «Продать из шоу-рума» (/shourum?sell=…). U2-B — все действия
          роли (склад / менеджер) — большими кнопками сразу под названием.
          Клиент и партнёр их не видят. */}
      <RoleActions actions={roleActions} />

      {/* ТЗ №20 J (§11.3) — «Показать в интерьере» (есть текстура для 3D). */}
      {view.has3d && (
        <Link
          href={`/k/${view.code}/3d`}
          className={buttonClass(
            // Одна главная кнопка на экран: при кнопках роли 3D — вторичная.
            roleActions.length > 0 ? "secondary" : "primary",
            "md",
            "mt-4 w-full sm:w-auto",
          )}
        >
          {t.show3d}
        </Link>
      )}

      <Card className="mt-4">
        <Facts view={view} t={t} />
        {view.description && (
          <p className="mt-4 border-t border-line pt-3 text-base leading-relaxed text-ink">
            {view.description}
          </p>
        )}
      </Card>

      {/* Наличие: клиенту — словом, партнёру — плиты и м², сотруднику — блок «Склад». */}
      {view.viewer !== "staff" && (
        <Card className="mt-4">
          <h2 className="text-sm font-semibold text-ink">{t.availability}</h2>
          <p className="mt-1 text-lg font-semibold text-ink">
            {availabilityLabel(view.availability, t)}
          </p>
          {view.viewer === "partner" && view.availability === "IN_STOCK" && (
            <p className="mt-1 text-sm text-ink-2">
              {t.freeNow}:{" "}
              <span className="tnum font-semibold text-ink">
                {view.freeSlabs} {t.slabsShort} · {m2Fmt.format(view.freeAreaM2)} {t.m2}
              </span>
            </p>
          )}
          {view.availability === "OUT_OF_STOCK" && (
            <p className="mt-1 text-sm text-ink-2">{t.outOfStockHint}</p>
          )}
          {view.availability === "IN_SHOWROOM" && (
            <p className="mt-1 text-sm text-ink-2">{t.showroomHint}</p>
          )}
        </Card>
      )}

      {/* ТЗ №20 J (§11.1) — «В интерьере» (когда основные фото — фото узора). */}
      {view.interiorPhotoIds.length > 0 && (
        <Card className="mt-4">
          <h2 className="text-xl font-semibold text-ink">{t.interiorTitle}</h2>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {view.interiorPhotoIds.map((id, i) => (
              <a key={id} href={`/api/photo/${id}`} target="_blank" rel="noreferrer" className="block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/photo/${id}`}
                  alt={`${view.name} — ${t.interiorTitle} ${i + 1}`}
                  loading="lazy"
                  className="aspect-square w-full rounded-card bg-stone-100 object-cover"
                />
              </a>
            ))}
          </div>
        </Card>
      )}

      {/* ТЗ №20 J (§11.2) — «Скачать текстуру для 3D»: партнёр и сотрудник.
          Партнёру и при отсутствии текстуры — прямо: файла пока нет. */}
      {view.viewer !== "client" && view.textureDownloads.length > 0 && (
        <Card className="mt-4" id="texture">
          <h2 className="text-xl font-semibold text-ink">{t.downloadTexture}</h2>
          <p className="mt-1 text-sm text-ink-2">{t.downloadTextureHint}</p>
          {textureMissing && (
            <p role="alert" className="mt-2 text-sm font-medium text-danger">
              {TEXTURE_FILE_MISSING[locale]}
            </p>
          )}
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {view.textureDownloads.map((d) => (
              <a key={d.code} href={d.href} className={buttonClass("secondary", "md", "w-full sm:w-auto")}>
                {view.textureDownloads.length > 1 ? `ZIP · ${d.label}` : "ZIP"}
              </a>
            ))}
          </div>
        </Card>
      )}
      {view.viewer === "partner" && view.textureDownloads.length === 0 && (
        <Card className="mt-4" id="texture">
          <h2 className="text-xl font-semibold text-ink">{t.downloadTexture}</h2>
          <p className="mt-1 text-sm text-ink-2">{NO_TEXTURE[locale]}</p>
        </Card>
      )}

      {view.viewer === "staff" && <StaffBlock view={view} locale={locale} />}

      {/* ТЗ №20 I (§10.2) — до 6 похожих в наличии (во всех трёх видах). */}
      <SimilarStones stoneTypeId={facts.stoneTypeId} viewer={viewer} locale={locale} />
      <p className="mt-3">
        <Link href="/katalog" className={`text-sm ${staffLink}`}>
          {t.catalogLink}
        </Link>
      </p>

      {view.viewer === "client" && (
        <Card className="mt-4" id="zayavka">
          <h2 className="text-xl font-semibold text-ink">{t.leaveRequest}</h2>
          <p className="mt-1 text-sm text-ink-2">{t.leaveRequestHint}</p>
          <CardLeadForm
            code={view.code}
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
        </Card>
      )}

      {/* ТЗ §6.8 / ТЗ №20 L (§13.2) — «Заявка на объём»: ответ о наличии,
          ошибки без потери введённого (PartnerRequestForm). */}
      {view.viewer === "partner" && (
        <Card className="mt-4" id="zayavka">
          <h2 className="text-xl font-semibold text-ink">{t.volumeRequest}</h2>
          <p className="mt-1 text-sm text-ink-2">{t.volumeRequestHint}</p>
          <PartnerRequestForm
            stoneTypeId={view.stoneTypeId}
            stoneCode={view.code}
            t={partnerRequestTexts(t, locale)}
          />
        </Card>
      )}
    </main>
  );
}
