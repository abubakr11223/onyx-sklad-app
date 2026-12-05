// ТЗ №15 §8.3 — накладная отгрузки: простой документ к товару.
// «что, сколько, кому, дата» + кто выдал. Страница — только документ: меню и
// таб-бар выключены (waybill.css), сверху панель «Назад» / «Печать», которая
// на бумагу не попадает. Лист A4, шапка таблицы повторяется на каждом листе.
//
// Область видимости — та же, что у списка отгрузок: менеджер видит только свои.
// Иначе ссылка стала бы обходом области, ведь id отгрузки виден в URL.
import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { formatTashkentDate, formatTashkentDateTime } from "@/lib/datetime";
import { formatArea2 } from "@/lib/dimensions";
import {
  loadShipmentDocument,
  shipmentDocNumber,
  shipmentDocTotals,
  type ShipmentDocLine,
} from "@/lib/shipments";
import NoAccess from "@/components/NoAccess";
import Badge from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import PrintButton from "./PrintButton";
import "./waybill.css";

export const dynamic = "force-dynamic";

// Заголовок вкладки = имя файла при «Сохранить как PDF». Номер считается из id
// без запроса к БД (id и так в адресе — ничего не раскрывает).
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  return { title: `Накладная № ${shipmentDocNumber(id)} — Onyx` };
}

function qtyText(n: number | null): string {
  return n != null && n > 0 ? String(n) : "—";
}
function areaText(n: number | null): string {
  return n != null && n > 0 ? formatArea2(n) : "—";
}

/** «отгружено 2 шт, 3,50 м²» — только у частично выданной строки. */
function partialNote(l: ShipmentDocLine): string | null {
  if (l.fullyShipped) return null;
  const parts: string[] = [];
  if (l.shippedSlabs > 0) parts.push(`${l.shippedSlabs} шт`);
  if (l.shippedAreaM2 > 0) parts.push(`${formatArea2(l.shippedAreaM2)} м²`);
  return parts.length > 0 ? `отгружено ${parts.join(", ")}` : null;
}

/** Колонка таблицы, которая на телефоне спрятана (её текст — под наименованием). */
const WIDE = "hidden sm:table-cell print:table-cell";
const NARROW = "sm:hidden print:hidden";

const STATUS_BADGE = {
  OPEN: "warning",
  PARTIAL: "warning",
  DONE: "success",
  CANCELLED: "neutral",
} as const;

export default async function ShipmentDocPage({
  params,
}: {
  params: Promise<{ id: string }>;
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
  const actorId = await currentActorId();
  const canSeeAll = caps.canConfirmShipment || caps.canSeeAllClients;

  const doc = await loadShipmentDocument(db, {
    shipmentId: id,
    canSeeAll,
    actorId,
  });
  if (!doc) notFound();

  const totals = shipmentDocTotals(doc.lines);

  // Реквизиты — только то, что есть в отгрузке; пустые строки не печатаем.
  const meta: Array<{ label: string; value: ReactNode }> = [
    { label: "Получатель", value: doc.clientName ?? "—" },
  ];
  if (doc.siteName || doc.siteAddress) {
    meta.push({
      label: "Объект",
      value: (
        <>
          {doc.siteName}
          {doc.siteAddress && (
            <span className="block font-normal">{doc.siteAddress}</span>
          )}
        </>
      ),
    });
  }
  if (doc.deliveryMode) {
    meta.push({
      label: "Получение",
      value: doc.deliveryMode === "PICKUP" ? "Самовывоз" : "Доставка на объект",
    });
  }
  if (doc.plannedAt) {
    meta.push({
      label: "Дата отгрузки",
      value: doc.plannedHasTime
        ? formatTashkentDateTime(doc.plannedAt)
        : formatTashkentDate(doc.plannedAt),
    });
  }
  if (doc.kind === "SAMPLE" && doc.returnDueDate) {
    meta.push({ label: "Вернуть до", value: formatTashkentDate(doc.returnDueDate) });
  }
  meta.push({ label: "Менеджер", value: doc.managerName });
  if (doc.issuedByName) {
    meta.push({
      label: "Выдано со склада",
      value: (
        <>
          {doc.issuedByName}
          {doc.issuedAt && (
            <span className="font-normal"> · {formatTashkentDateTime(doc.issuedAt)}</span>
          )}
        </>
      ),
    });
  }

  return (
    <div className="waybill-page min-h-screen bg-travertine px-4 py-4 md:px-8 md:py-6 print:min-h-0 print:bg-marble print:p-0">
      <div className="mx-auto max-w-[210mm]">
        {/* Панель — только на экране. */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <Link href="/otgruzki" className={buttonClass("secondary", "md")}>
            ← Назад
          </Link>
          <div className="flex items-center gap-3">
            <Badge variant={STATUS_BADGE[doc.status]}>{doc.statusLabel}</Badge>
            <PrintButton />
          </div>
        </div>

        <article className="rounded-card border border-line bg-marble p-4 text-ink sm:p-8 md:p-10 print:rounded-none print:border-0 print:p-0">
          <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1 border-b-2 border-ink pb-3">
            <div>
              <p className="text-xs font-medium text-ink-2">Onyx · склад</p>
              <h1 className="text-display font-semibold">
                Накладная № <span className="font-mono">{doc.number}</span>
              </h1>
            </div>
            <div className="text-sm sm:text-right">
              <p className="tnum">от {formatTashkentDate(doc.createdAt)}</p>
              <p className="text-ink-2">{doc.kindLabel}</p>
            </div>
          </header>

          {doc.status === "CANCELLED" && (
            <p className="mt-4 rounded-field border-2 border-ink px-3 py-2 text-sm font-semibold">
              Отгрузка отменена
            </p>
          )}

          <dl className="mt-4 grid grid-cols-1 gap-x-8 gap-y-2 text-sm sm:grid-cols-2 print:grid-cols-2">
            {meta.map((m) => (
              <div key={m.label} className="grid grid-cols-[8.5rem_1fr] gap-2">
                <dt className="text-ink-2">{m.label}</dt>
                <dd className="font-medium">{m.value}</dd>
              </div>
            ))}
          </dl>

          {/* Телефон: размер и примечание уходят под наименование, чтобы
              «Шт» и «м²» были видны без прокрутки. Бумага и ≥640px — все колонки. */}
          <div className="mt-6 overflow-x-auto print:overflow-visible">
            <table className="waybill-table w-full border-collapse text-[13px] leading-[18px]">
              <thead>
                <tr className="border-y border-ink text-left text-xs font-medium">
                  <th className="w-8 py-2 pr-2 text-right font-medium">№</th>
                  <th className="py-2 pr-3 font-medium">Наименование</th>
                  <th className={`${WIDE} py-2 pr-3 font-medium`}>Размер</th>
                  <th className="w-12 py-2 pr-3 text-right font-medium">Шт</th>
                  <th className="w-16 py-2 pr-3 text-right font-medium">м²</th>
                  <th className={`${WIDE} py-2 font-medium`}>Примечание</th>
                </tr>
              </thead>
              <tbody>
                {doc.lines.map((l, i) => {
                  const partial = partialNote(l);
                  return (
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
                          {l.locationSnapshot && (
                            <span className="block font-mono text-xs">{l.locationSnapshot}</span>
                          )}
                          {partial && <span className="block text-xs">{partial}</span>}
                        </span>
                      </td>
                      <td className={`${WIDE} whitespace-nowrap py-2 pr-3 font-mono`}>
                        {l.gabarit ?? "—"}
                      </td>
                      <td className="tnum py-2 pr-3 text-right">{qtyText(l.orderedSlabs)}</td>
                      <td className="tnum py-2 pr-3 text-right">{areaText(l.orderedAreaM2)}</td>
                      <td className={`${WIDE} py-2 text-xs`}>
                        {l.locationSnapshot && (
                          <span className="block font-mono">{l.locationSnapshot}</span>
                        )}
                        {partial && <span className="block">{partial}</span>}
                      </td>
                    </tr>
                  );
                })}
                {/* Итог — обычной строкой, не <tfoot>: tfoot повторялся бы
                    на каждом листе. */}
                <tr className="border-b border-ink font-semibold">
                  <td />
                  <td className="py-2 pr-3">Итого</td>
                  <td className={WIDE} />
                  <td className="tnum py-2 pr-3 text-right">{qtyText(totals.slabs)}</td>
                  <td className="tnum py-2 pr-3 text-right">{areaText(totals.areaM2)}</td>
                  <td className={WIDE} />
                </tr>
              </tbody>
            </table>
          </div>

          {doc.note && (
            <p className="mt-4 text-sm">
              <span className="text-ink-2">Комментарий:</span> {doc.note}
            </p>
          )}

          {/* Подписи — бумажная часть; ТЗ §8.4 (электронная подпись/QR) на будущее. */}
          <div className="waybill-keep mt-10 grid grid-cols-1 gap-8 text-sm sm:grid-cols-2 print:grid-cols-2">
            {["Отпустил", "Получил"].map((who) => (
              <div key={who}>
                <p className="font-medium">{who}</p>
                <div className="mt-8 grid grid-cols-[2fr_3fr] gap-3 text-xs text-ink-2">
                  <span className="border-t border-ink pt-1">подпись</span>
                  <span className="border-t border-ink pt-1">ФИО</span>
                </div>
                <div className="mt-6 w-1/2 border-t border-ink pt-1 text-xs text-ink-2">
                  дата
                </div>
              </div>
            ))}
          </div>
        </article>
      </div>
    </div>
  );
}
