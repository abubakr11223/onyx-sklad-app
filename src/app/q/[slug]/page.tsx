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
import { redirect } from "next/navigation";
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
import partnerCard from "@/i18n/partner-card";
import { knownLeadTimeDays, leadTimeLabel } from "@/lib/lead-time";
import { buttonClass } from "@/components/ui/Button";
import { ListRow, ListSection, RowChevronIcon } from "@/components/ui/List";
import { PhotoImg, PhotoPlaceholder } from "@/components/ui/PhotoGrid";
import { KeyRow, ROWS, Section } from "@/app/kamen/_ui/ios-blocks";
import StoneSpecsSection from "@/app/kamen/_ui/StoneSpecsSection";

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

/** Slug из адреса может прийти в %-кодировке (кириллица) — сравниваем с базой раскодированным. */
function decodeSlug(slug: string): string {
  try {
    return decodeURIComponent(slug);
  } catch {
    return slug;
  }
}

async function loadStone(slug: string) {
  const st = await db.stoneType.findFirst({
    where: { qrSlug: decodeSlug(slug), isArchived: false },
    select: {
      id: true,
      // F2-A — код вида для нейтральной плашки без фото.
      code: true,
      name: true,
      rockType: true,
      color: true,
      description: true,
      textureFileUrl: true,
      properties: true,
      leadTimeDays: true,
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
      <main lang={lang} className="mx-auto w-full max-w-[760px] p-4 md:p-6 xl:p-8">
        <p className="text-[15px] font-medium text-ink-2">
          Onyx
        </p>
        <h1 className="mt-1 text-display font-bold text-ink">
          {t.notFoundTitle}
        </h1>
        <p className="mt-2 text-[17px] text-ink-2">
          {t.notFoundBody}
        </p>
      </main>
    );
  }

  // Клиенту по QR — та же витрина, что /k/<код> (фото, интерьеры, букматч,
  // заявка) и без слова о складе: камень можно взять и у партнёров.
  if (!caps.canSeeExactRemainder && st.code) redirect(`/k/${st.code}`);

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
  // Нет в наличии — «под заказ · около N дней»; срок не указан — «под заказ»
  // и «Узнать срок» (заявка менеджеру с карточки /k).
  const orderLabel = leadTimeLabel(st.leadTimeDays, locale);
  const stockLabel = hasStock ? t.inStock : orderLabel.charAt(0).toLowerCase() + orderLabel.slice(1);
  const askTime = !hasStock && knownLeadTimeDays(st.leadTimeDays) === null && Boolean(st.code);

  // Public contact: optional Telegram bot (same env as login CTA). No secrets.
  const botUser =
    process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME?.replace(/^@/, "").trim() ||
    process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, "").trim() ||
    "";

  const monogram = (st.rockType || st.name).trim().charAt(0).toUpperCase() || "·";

  return (
    <main lang={lang} className="mx-auto w-full max-w-[760px] px-4 pb-12 pt-4 md:p-6 xl:max-w-[1200px] xl:p-8">
      <p className="mb-3 text-[15px] font-medium text-ink-2">{t.brand}</p>

      <div className="xl:grid xl:grid-cols-2 xl:items-start xl:gap-8">
        {/* Media: ordered INTERIOR_AI → SAMPLE → SLAB (warehouse fallback).
            F2-A: первое фото — на всю ширину экрана; нет фото / не
            загрузилось — нейтральная плашка с кодом, не «битая картинка». */}
        <div className="xl:sticky xl:top-6">
          {orderedPhotos.length > 0 ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {orderedPhotos.map((p, i) => (
                <a
                  key={p.id}
                  href={`/api/photo/${p.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className={
                    i === 0
                      ? "relative col-span-2 -mx-4 block overflow-hidden bg-stone-100 sm:col-span-3 md:mx-0 md:rounded-card"
                      : "relative block overflow-hidden rounded-card bg-stone-100"
                  }
                >
                  <PhotoImg
                    src={`/api/photo/${p.id}`}
                    alt={`${st.name} — ${photoKindLabel(p.kind)}`}
                    code={st.code ?? monogram}
                    loading={i === 0 ? "eager" : "lazy"}
                    className={i === 0 ? "aspect-[4/3] w-full" : "aspect-square w-full"}
                  />
                  <span className="absolute bottom-2 left-2 rounded-full bg-marble/85 px-2.5 py-0.5 text-[13px] font-medium text-ink backdrop-blur">
                    {photoKindLabel(p.kind)}
                  </span>
                </a>
              ))}
            </div>
          ) : (
            <div className="-mx-4 md:mx-0">
              <PhotoPlaceholder
                code={st.code ?? monogram}
                label={t.photosSoon}
                className="aspect-[4/3] w-full md:rounded-card"
              />
              <p className="mt-2 px-4 text-[13px] text-ink-2 md:px-0">{t.photosSoon}</p>
            </div>
          )}

        </div>

        <div className="min-w-0">
          <header className="mb-5 mt-4 xl:mt-0">
            <h1 className="text-display font-bold text-ink [overflow-wrap:anywhere]">{view.name}</h1>
            {/* Identity always prominent — even when photos/description are thin. */}
            <p className="mt-1 text-[17px] text-ink-2">
              {view.rockType}
              {view.color && <> · {view.color}</>}
            </p>
            {isStaff && (
            <p className={"mt-1 text-[17px] font-semibold " + (hasStock ? "text-malachite" : "text-ink-2")}>
              {stockLabel}
            </p>
            )}
            {isStaff && askTime && (
              <a href={`/k/${st.code}#zayavka`} className={buttonClass("secondary", "md", "mt-2")}>
                {partnerCard[locale].askLeadTime}
              </a>
            )}
          </header>

          {/* Always show identity card — not only when description/properties exist. */}
          <Section title={t.aboutStone} flush>
            <div className={ROWS}>
              <KeyRow label={t.rockType} value={view.rockType} />
              {view.color && <KeyRow label={t.color} value={view.color} />}
              {isStaff && <KeyRow label={t.availability} value={stockLabel} />}
              {view.properties.map(([k, v]) => (
                <KeyRow key={k} label={k} value={v} />
              ))}
            </div>
            {view.description && (
              <p className="border-t border-line px-4 py-3 text-[17px] leading-relaxed text-ink">
                {view.description}
              </p>
            )}
          </Section>

          {/* Тендер ТЗ T-03 — характеристики и применение (не секрет; цен нет). */}
          <StoneSpecsSection stoneTypeId={st.id} locale={locale} />

          {(view.textureFileUrl || staff) && (
            <ListSection>
              {view.textureFileUrl && (
                <li>
                  <a
                    href={view.textureFileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex min-h-11 items-center justify-between gap-3 px-4 py-3 text-[17px] text-honey-ink active:bg-ink/[0.06]"
                  >
                    {t.downloadTexture}
                    <RowChevronIcon className="text-ink-3" />
                  </a>
                </li>
              )}
              {/* Сотрудник по тому же QR — полная складская карточка (остатки/цены). */}
              {staff && <ListRow href={staff.fullCardHref} title={t.openStaffCard} tone="honey" />
}
            </ListSection>
          )}

          {/* Honest next step when visuals are thin — not a dead end. */}
          {(view.mediaMode === "no_photos" || !view.description) && (
            <Section title={t.seeLiveTitle}>
              <p className="text-[17px] text-ink">
                {t.seeLivePre} <span className="font-semibold">«{view.name}»</span> {t.seeLivePost}
              </p>
              {botUser && (
                <a
                  href={`https://t.me/${botUser}`}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonClass("primary", "lg", "mt-4 w-full md:w-auto")}
                >
                  {t.writeTelegram}
                </a>
              )}
            </Section>
          )}
        </div>
      </div>
    </main>
  );
}
