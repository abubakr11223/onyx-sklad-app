// ТЗ №15 §8.3 — накладная отгрузки: простой документ к товару.
// «что, сколько, кому, дата» + кто выдал. Страница — только документ: меню и
// таб-бар выключены (waybill.css), сверху панель «Назад» / язык / «Печать»,
// которая на бумагу не попадает. Лист A4, шапка таблицы повторяется на
// каждом листе.
//
// Язык: документ — на языке клиента (Client.locale; ?lang=ru|uz — вручную),
// панель — на языке интерфейса сотрудника. Все тексты документа собирает
// buildWaybillView (waybill-view.ts).
//
// Область видимости — та же, что у списка отгрузок: менеджер видит только свои.
// Иначе ссылка стала бы обходом области, ведь id отгрузки виден в URL.
import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { loadShipmentDocument, shipmentDocNumber } from "@/lib/shipments";
import { getLocale } from "@/lib/i18n/server";
import { LOCALES, LOCALE_LABEL, LOCALE_SHORT } from "@/lib/i18n/locale";
import waybill from "@/i18n/waybill";
import NoAccess from "@/components/NoAccess";
import Badge from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import PrintButton from "./PrintButton";
import {
  buildWaybillView,
  loadWaybillClientLocale,
  resolveWaybillLocale,
} from "./waybill-view";
import "./waybill.css";

export const dynamic = "force-dynamic";

type SP = Record<string, string | string[] | undefined>;

/**
 * Язык клиента для заголовка вкладки и страницы — один запрос на рендер
 * (React cache общий у generateMetadata и страницы). Область видимости — как
 * у накладной; без права на отгрузки — null.
 */
const clientLocaleFor = cache(async (shipmentId: string) => {
  const caps = await getCapabilities();
  if (!caps.canSeeShipments) return null;
  return loadWaybillClientLocale(db, {
    shipmentId,
    canSeeAll: caps.canConfirmShipment || caps.canSeeAllClients,
    actorId: await currentActorId(),
  });
});

// Заголовок вкладки = имя файла при «Сохранить как PDF», поэтому он на языке
// документа. Номер считается из id (id и так в адресе — ничего не раскрывает).
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SP>;
}): Promise<Metadata> {
  const { id } = await params;
  const sp = await searchParams;
  const docLocale = resolveWaybillLocale(sp.lang, await clientLocaleFor(id));
  return { title: waybill[docLocale].doc.metaTitle(shipmentDocNumber(id)) };
}

const STATUS_BADGE = {
  OPEN: "warning",
  PARTIAL: "warning",
  DONE: "success",
  CANCELLED: "neutral",
} as const;

/** Колонка таблицы, которая на телефоне спрятана (её текст — под наименованием). */
const WIDE = "hidden sm:table-cell print:table-cell";
const NARROW = "sm:hidden print:hidden";

export default async function ShipmentDocPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SP>;
}) {
  const caps = await getCapabilities();
  if (!caps.canSeeShipments) {
    return (
      <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const { id } = await params;
  const sp = await searchParams;
  const actorId = await currentActorId();
  const canSeeAll = caps.canConfirmShipment || caps.canSeeAllClients;

  const doc = await loadShipmentDocument(db, {
    shipmentId: id,
    canSeeAll,
    actorId,
  });
  if (!doc) notFound();

  // Панель — язык интерфейса; документ — язык клиента или ?lang.
  const uiLocale = await getLocale();
  const t = waybill[uiLocale].toolbar;
  const docLocale = resolveWaybillLocale(sp.lang, await clientLocaleFor(id));
  const v = buildWaybillView(doc, docLocale);

  return (
    <div
      className="waybill-page min-h-screen bg-travertine px-4 py-4 md:px-8 md:py-6 print:min-h-0 print:bg-marble print:p-0"
      data-doc-lang={docLocale}
    >
      <div className="mx-auto max-w-[210mm]">
        {/* Панель — только на экране. */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <Link href="/otgruzki" className={buttonClass("secondary", "md")}>
            {t.back}
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant={STATUS_BADGE[doc.status]}>{t.status[doc.status]}</Badge>
            {/* Язык документа: ссылки, работают без JS. Выбранный — как
                сегмент SegmentedControl (marble на stone-100). */}
            <nav aria-label={t.language} className="flex gap-0.5 rounded-field bg-stone-100 p-0.5">
              {LOCALES.map((l) => {
                const on = l === docLocale;
                return (
                  <Link
                    key={l}
                    href={`/otgruzki/${encodeURIComponent(id)}?lang=${l}`}
                    lang={l}
                    title={LOCALE_LABEL[l]}
                    aria-current={on ? "true" : undefined}
                    replace
                    scroll={false}
                    className={[
                      "flex min-h-11 min-w-11 items-center justify-center rounded-badge px-3 text-sm font-medium desk:min-h-9 desk:text-xs",
                      "transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold",
                      on
                        ? "bg-marble text-ink shadow-[inset_0_0_0_1px_var(--color-line)]"
                        : "text-ink-2 hover:text-ink",
                    ].join(" ")}
                  >
                    {LOCALE_SHORT[l]}
                  </Link>
                );
              })}
            </nav>
            {/* С мышью «Печать» — в панели; на касании — большая кнопка внизу. */}
            <span className="hidden desk:inline-flex">
              <PrintButton />
            </span>
          </div>
        </div>

        <article
          lang={docLocale}
          className="rounded-card border border-line bg-marble p-4 text-ink sm:p-8 md:p-10 print:rounded-none print:border-0 print:p-0"
        >
          <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1 border-b-2 border-ink pb-3">
            <div>
              <p className="text-xs font-medium text-ink-2">{v.company}</p>
              <h1 className="text-display font-semibold">
                {v.titlePrefix} <span className="font-mono">{v.number}</span>
              </h1>
            </div>
            <div className="text-sm sm:text-right">
              <p className="tnum">{v.dated}</p>
              <p className="text-ink-2">{v.kindLabel}</p>
            </div>
          </header>

          {v.cancelled && (
            <p className="mt-4 rounded-field border-2 border-ink px-3 py-2 text-sm font-semibold">
              {v.cancelled}
            </p>
          )}

          <dl className="mt-4 grid grid-cols-1 gap-x-8 gap-y-2 text-sm sm:grid-cols-2 print:grid-cols-2">
            {v.meta.map((m) => (
              <div key={m.label} className="grid grid-cols-[8.5rem_1fr] gap-2">
                <dt className="text-ink-2">{m.label}</dt>
                <dd className="font-medium">
                  {m.value}
                  {m.note &&
                    (m.note.block ? (
                      <span className="block font-normal">{m.note.text}</span>
                    ) : (
                      <span className="font-normal"> · {m.note.text}</span>
                    ))}
                </dd>
              </div>
            ))}
          </dl>

          {/* Телефон: размер и примечание уходят под наименование, чтобы
              «Шт» и «м²» были видны без прокрутки. Бумага и ≥640px — все колонки. */}
          <div className="mt-6 overflow-x-auto print:overflow-visible">
            <table className="waybill-table w-full border-collapse text-[13px] leading-[18px]">
              <thead>
                <tr className="border-y border-ink text-left text-xs font-medium">
                  <th className="w-8 py-2 pr-2 text-right font-medium">{v.columns.no}</th>
                  <th className="py-2 pr-3 font-medium">{v.columns.name}</th>
                  <th className={`${WIDE} py-2 pr-3 font-medium`}>{v.columns.size}</th>
                  <th className="w-12 py-2 pr-3 text-right font-medium">{v.columns.qty}</th>
                  <th className="w-16 py-2 pr-3 text-right font-medium">{v.columns.area}</th>
                  <th className={`${WIDE} py-2 font-medium`}>{v.columns.note}</th>
                </tr>
              </thead>
              <tbody>
                {v.lines.map((l, i) => (
                  <tr key={i} className="border-b border-line align-top">
                    <td className="tnum py-2 pr-2 text-right">{i + 1}</td>
                    <td className="py-2 pr-3">
                      <span className="font-medium">{l.stoneName}</span>
                      {(l.what || l.code) && (
                        <span className="block">
                          {l.what}
                          {l.what && l.code && " · "}
                          {l.code && (
                            <span className="whitespace-nowrap font-mono text-xs text-ink-2">{l.code}</span>
                          )}
                        </span>
                      )}
                      <span className={NARROW}>
                        {l.gabarit && <span className="block font-mono">{l.gabarit}</span>}
                        {l.location && (
                          <span className="block font-mono text-xs">{l.location}</span>
                        )}
                        {l.partial && <span className="block text-xs">{l.partial}</span>}
                      </span>
                    </td>
                    <td className={`${WIDE} whitespace-nowrap py-2 pr-3 font-mono`}>
                      {l.gabarit ?? "—"}
                    </td>
                    <td className="tnum py-2 pr-3 text-right">{l.qty}</td>
                    <td className="tnum py-2 pr-3 text-right">{l.area}</td>
                    <td className={`${WIDE} py-2 text-xs`}>
                      {l.location && <span className="block font-mono">{l.location}</span>}
                      {l.partial && <span className="block">{l.partial}</span>}
                    </td>
                  </tr>
                ))}
                {/* Итог — обычной строкой, не <tfoot>: tfoot повторялся бы
                    на каждом листе. */}
                <tr className="border-b border-ink font-semibold">
                  <td />
                  <td className="py-2 pr-3">{v.total.label}</td>
                  <td className={WIDE} />
                  <td className="tnum py-2 pr-3 text-right">{v.total.qty}</td>
                  <td className="tnum py-2 pr-3 text-right">{v.total.area}</td>
                  <td className={WIDE} />
                </tr>
              </tbody>
            </table>
          </div>

          {v.comment && (
            <p className="mt-4 text-sm">
              <span className="text-ink-2">{v.comment.label}</span> {v.comment.text}
            </p>
          )}

          {/* Подписи — бумажная часть; ТЗ §8.4 (электронная подпись/QR) на будущее. */}
          <div className="waybill-keep mt-10 grid grid-cols-1 gap-8 text-sm sm:grid-cols-2 print:grid-cols-2">
            {v.signatures.map((s) => (
              <div key={s.who}>
                <p className="font-medium">{s.who}</p>
                <div className="mt-8 grid grid-cols-[2fr_3fr] gap-3 text-xs text-ink-2">
                  <span className="border-t border-ink pt-1">{s.signature}</span>
                  <span className="border-t border-ink pt-1">{s.fullName}</span>
                </div>
                <div className="mt-6 w-1/2 border-t border-ink pt-1 text-xs text-ink-2">
                  {s.date}
                </div>
              </div>
            ))}
          </div>
        </article>

        {/* U2-B — главное действие экрана на касании: «Печать» (lg) прилипает
            к низу (таб-бара на этой странице нет — bottom 0). С мышью скрыта:
            кнопка стоит в панели сверху. На бумагу не попадает. */}
        <div className="sticky bottom-0 -mx-4 mt-4 border-t border-line bg-travertine px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:-mx-8 md:px-8 desk:hidden print:hidden">
          <PrintButton size="lg" className="w-full" />
        </div>
      </div>
    </div>
  );
}
