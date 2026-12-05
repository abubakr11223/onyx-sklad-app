// §6.7 — QR шоу-рум. ПУБЛИЧНАЯ карточка вида камня по qrSlug: клиент сканирует
// QR на образце и видит вид, фото и интерьеры — БЕЗ складских остатков, локаций
// и цен. Тот же URL: сотрудник (canSeeExactRemainder) получает ссылку на
// полную складскую карточку /kamen/[id].
//
// W7-D: пустой «фото готовится» — худший first impression. Если AI-интерьеров
// нет, показываем реальные SAMPLE/SLAB (уже в allowlist /api/photo); identity
// (порода/цвет/описание) всегда на виду; честный CTA «спросите менеджера».
//
// ⚠️ Маршрут ВНЕ login-gate (middleware matcher исключает /q).
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { getBatchRemainders } from "@/lib/batch-remainders";
import { computeQrHasStock } from "../stock";
import {
  QR_PUBLIC_PHOTO_KINDS,
  buildQrPublicView,
  buildQrStaffExtras,
  orderShowroomPhotos,
} from "@/lib/qr-showroom";
import {
  PUBLIC_LOCALE_COOKIE,
  htmlLangOf,
  resolvePublicLocale,
  type PublicLocale,
} from "@/lib/public-i18n";
import qPage from "@/i18n/q-page";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";

export const dynamic = "force-dynamic";

type Params = { slug: string };

/** Публичный язык: cookie onyx_lang → Accept-Language → ru (как /k, /katalog). */
async function pageLocale(): Promise<PublicLocale> {
  const [cookieStore, h] = await Promise.all([cookies(), headers()]);
  return resolvePublicLocale({
    cookie: cookieStore.get(PUBLIC_LOCALE_COOKIE)?.value,
    acceptLanguage: h.get("accept-language"),
  });
}

/** properties (Json) → пары ключ/значение (клиент-безопасно). */
function propertyRows(properties: unknown): Array<[string, string]> {
  if (!properties || typeof properties !== "object" || Array.isArray(properties)) {
    return [];
  }
  return Object.entries(properties as Record<string, unknown>).map(([k, v]) => [
    k,
    v === null || v === undefined ? "—" : String(v),
  ]);
}

async function loadStone(slug: string) {
  const st = await db.stoneType.findFirst({
    where: { qrSlug: slug, isArchived: false },
    select: {
      id: true,
      name: true,
      rockType: true,
      color: true,
      description: true,
      textureFileUrl: true,
      properties: true,
      photos: {
        // Только product imagery: INTERIOR_AI + SAMPLE + SLAB (не DRAWING/PIECE).
        where: { kind: { in: [...QR_PUBLIC_PHOTO_KINDS] } },
        orderBy: { createdAt: "desc" },
        take: 12,
        select: { id: true, kind: true, createdAt: true },
      },
      // Нейтральный признак наличия (без чисел): есть ли что-то доступное.
      // needsCheck=false — как countedSlabs/countedPieces в /poisk (ТЗ §7.4).
      slabs: {
        where: { status: "AVAILABLE", needsCheck: false },
        select: { id: true },
        take: 1,
      },
      pieces: {
        where: { status: "AVAILABLE", needsCheck: false },
        select: { id: true },
        take: 1,
      },
      // Поля для формулы §3 (computeQrHasStock → freeRemainderFromAggregate).
      batches: {
        select: {
          id: true,
          slabsTotal: true,
          areaTotalM2: true,
          slabsAdjusted: true,
          areaAdjustedM2: true,
          slabsSoldDirect: true,
          areaSoldDirectM2: true,
        },
      },
    },
  });
  return st;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { slug } = await params;
  const [st, locale] = await Promise.all([loadStone(slug), pageLocale()]);
  const t = qPage[locale];
  return { title: st ? t.metaTitle(st.name) : t.metaNotFound };
}

export default async function QrStonePage({
  params,
}: {
  params: Promise<Params>;
}) {
  const { slug } = await params;
  const [st, caps, locale] = await Promise.all([loadStone(slug), getCapabilities(), pageLocale()]);
  const t = qPage[locale];
  const lang = htmlLangOf(locale);
  const photoKindLabel = (kind: string) => t.photoKind[kind] ?? t.photoFallback;

  if (!st) {
    return (
      <main lang={lang} className="mx-auto max-w-2xl p-4 sm:p-8">
        <p className="text-xs font-medium text-ink-2">
          Onyx
        </p>
        <h1 className="mt-1 text-display font-semibold text-ink">
          {t.notFoundTitle}
        </h1>
        <p className="mt-2 text-base text-ink-2">
          {t.notFoundBody}
        </p>
      </main>
    );
  }

  // Нейтральное «в наличии» — по ОФИЦИАЛЬНОЙ формуле §3 (те же helpers, что
  // /poisk и /kamen): свободный остаток учитывает отделённые плиты, прямые бои
  // и корректировки. Клиенту уходит только boolean — без чисел.
  const remainders = await getBatchRemainders(
    db,
    st.batches.map((b) => b.id),
  );
  const hasStock = computeQrHasStock(
    st.batches,
    remainders,
    st.slabs.length,
    st.pieces.length,
  );

  const propRows = propertyRows(st.properties);
  const isStaff = caps.canSeeExactRemainder;
  const orderedPhotos = orderShowroomPhotos(st.photos);
  const view = buildQrPublicView({
    name: st.name,
    rockType: st.rockType,
    color: st.color,
    description: st.description,
    properties: propRows,
    hasStock,
    textureFileUrl: st.textureFileUrl,
    photos: orderedPhotos,
  });
  const staff = buildQrStaffExtras(isStaff, st.id);
  // view.stockLabel — русская подпись из qr-showroom.ts; здесь — по языку.
  const stockLabel = hasStock ? t.inStock : t.toOrder;

  // Public contact: optional Telegram bot (same env as login CTA). No secrets.
  const botUser =
    process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME?.replace(/^@/, "").trim() ||
    process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, "").trim() ||
    "";

  const monogram = (st.rockType || st.name).trim().charAt(0).toUpperCase() || "·";

  return (
    <main lang={lang} className="mx-auto max-w-2xl p-4 pb-12 sm:p-8">
      <header>
        <p className="text-xs font-medium text-ink-2">
          {t.brand}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-display font-semibold text-ink">
            {view.name}
          </h1>
          <Badge variant={hasStock ? "success" : "neutral"}>
            {stockLabel}
          </Badge>
        </div>
        {/* Identity always prominent — even when photos/description are thin. */}
        <p className="mt-2 text-lg font-medium text-ink">
          {view.rockType}
          {view.color && (
            <>
              {" "}
              <span className="text-ink-2">·</span> {view.color}
            </>
          )}
        </p>
      </header>

      {/* Media: ordered INTERIOR_AI → SAMPLE → SLAB (warehouse fallback). */}
      {orderedPhotos.length > 0 ? (
        <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {orderedPhotos.map((p, i) => (
            <a
              key={p.id}
              href={`/api/photo/${p.id}`}
              target="_blank"
              rel="noreferrer"
              className={
                i === 0
                  ? "relative col-span-2 block sm:col-span-3"
                  : "relative block"
              }
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/photo/${p.id}`}
                alt={`${st.name} — ${photoKindLabel(p.kind)}`}
                loading={i === 0 ? "eager" : "lazy"}
                className={
                  i === 0
                    ? "aspect-[16/10] w-full rounded-card object-cover"
                    : "aspect-square w-full rounded-card object-cover"
                }
              />
              <span className="absolute bottom-2 left-2 rounded-badge bg-marble/85 px-2 py-0.5 text-xs font-medium text-ink">
                {photoKindLabel(p.kind)}
              </span>
            </a>
          ))}
        </div>
      ) : (
        <div className="mt-6 overflow-hidden rounded-card border border-line bg-paper-2">
          <div className="flex aspect-[16/10] w-full flex-col items-center justify-center gap-3 bg-honey-soft px-4">
            <span
              aria-hidden
              className="flex h-16 w-16 items-center justify-center rounded-field bg-stone-100 font-mono text-xl font-medium text-gold-deep"
            >
              {monogram}
            </span>
            <p className="text-center text-sm font-medium text-ink-2">
              {t.photosSoon}
            </p>
          </div>
        </div>
      )}

      {view.mediaMode === "warehouse_photos_only" && (
        <p className="mt-2 text-xs text-ink-2">
          {t.warehousePhotosOnly}
        </p>
      )}

      {/* Always show identity card — not only when description/properties exist. */}
      <Card className="mt-6">
        <h2 className="text-sm font-semibold text-ink-2">
          {t.aboutStone}
        </h2>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-ink-2">{t.rockType}</dt>
          <dd className="font-medium text-ink">{view.rockType}</dd>
          {view.color && (
            <>
              <dt className="text-ink-2">{t.color}</dt>
              <dd className="font-medium text-ink">{view.color}</dd>
            </>
          )}
          <dt className="text-ink-2">{t.availability}</dt>
          <dd className="font-medium text-ink">{stockLabel}</dd>
        </dl>
        {view.description && (
          <p className="mt-4 text-base leading-relaxed text-ink">
            {view.description}
          </p>
        )}
        {view.properties.length > 0 && (
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-line pt-3 text-sm">
            {view.properties.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-ink-2">{k}</dt>
                <dd className="text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </Card>

      {view.textureFileUrl && (
        <a
          href={view.textureFileUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-4 inline-block text-sm font-medium text-gold-deep underline"
        >
          {t.downloadTexture}
        </a>
      )}

      {/* Honest next step when visuals are thin — not a dead end. */}
      {(view.mediaMode === "no_photos" || !view.description) && (
        <Card className="mt-6 border-honey bg-honey-soft">
          <h2 className="text-base font-semibold text-ink">
            {t.seeLiveTitle}
          </h2>
          <p className="mt-1 text-sm text-ink-2">
            {t.seeLivePre}{" "}
            <span className="font-medium text-ink">«{view.name}»</span> {t.seeLivePost}
          </p>
          {botUser && (
            <a
              href={`https://t.me/${botUser}`}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-block text-sm font-semibold text-gold-deep underline"
            >
              {t.writeTelegram}
            </a>
          )}
        </Card>
      )}

      {/* Сотрудник по тому же QR — полная складская карточка (остатки/цены). */}
      {staff && (
        <Card className="mt-6 border-honey">
          <p className="text-sm text-ink-2">
            {t.staffNote}
          </p>
          <Link
            href={staff.fullCardHref}
            className="mt-2 inline-block font-semibold text-gold-deep underline"
          >
            {t.openStaffCard}
          </Link>
        </Card>
      )}
    </main>
  );
}
