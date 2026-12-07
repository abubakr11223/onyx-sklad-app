// Накладная на языке КЛИЕНТА (решение владельца): документ печатается на
// Client.locale, а не на языке интерфейса сотрудника. ?lang=ru|uz — ручной
// выбор в панели; мусор в ?lang — как без него.
//
// Чистый модуль (кроме loadWaybillClientLocale): из ShipmentDocument
// (src/lib/shipments.ts, тексты там русские) собирает все строки документа
// на выбранном языке — страница только раскладывает их по разметке. Так весь
// документ проверяется тестом без React и БД.

import type { Prisma, PrismaClient } from "@prisma/client";
import { formatTashkentDate, formatTashkentDateTime } from "@/lib/datetime";
import { formatArea2 } from "@/lib/dimensions";
import { isLocale, type Locale } from "@/lib/i18n/locale";
import {
  shipmentDocTotals,
  type ShipmentDocLine,
  type ShipmentDocument,
} from "@/lib/shipments";
import waybill from "@/i18n/waybill";
import { localizeLocationSnapshot } from "@/lib/locations";

type Db = PrismaClient | Prisma.TransactionClient;

/** ?lang (если это ru/uz) → иначе язык клиента → иначе русский. */
export function resolveWaybillLocale(
  rawLang: string | string[] | null | undefined,
  clientLocale: string | null | undefined,
): Locale {
  const lang = Array.isArray(rawLang) ? rawLang[0] : rawLang;
  if (isLocale(lang)) return lang;
  if (isLocale(clientLocale)) return clientLocale;
  return "ru";
}

/**
 * Язык документов клиента этой отгрузки: клиент отгрузки, иначе клиент
 * образца. Нет клиента (шоу-рум, продажа без карточки) → null (= русский).
 * Та же область видимости, что у loadShipmentDocument: чужая отгрузка
 * менеджера — null, ничего не раскрываем.
 */
export async function loadWaybillClientLocale(
  database: Db,
  args: { shipmentId: string; canSeeAll: boolean; actorId: string | null },
): Promise<Locale | null> {
  const id = args.shipmentId?.trim();
  if (!id) return null;
  const ship = await database.shipment.findFirst({
    where: {
      id,
      ...(args.canSeeAll
        ? {}
        : args.actorId
          ? { managerId: args.actorId }
          : { managerId: "__none__" }),
    },
    select: {
      client: { select: { locale: true } },
      sample: { select: { client: { select: { locale: true } } } },
    },
  });
  const raw = ship?.client?.locale ?? ship?.sample?.client?.locale ?? null;
  return isLocale(raw) ? raw : null;
}

/** «бой» / «узор «…»» из lib/shipments.ts → язык документа. Прочее (подпись плиты) — данные БД. */
export function localizeLineWhat(what: string, locale: Locale): string {
  const d = waybill[locale].doc;
  if (what === "бой") return d.whatBroken;
  if (what === "остаток") return d.whatRemnant;
  if (what === "объём из партии") return d.whatBatchVolume;
  const pattern = /^узор «(.*)»$/s.exec(what);
  if (pattern) return d.whatPattern(pattern[1]);
  return what;
}

/** «118×64×1,8 см · толщина не указана» → «118×64×1,8 sm · qalinlik ko‘rsatilmagan». */
export function localizeGabarit(gabarit: string, locale: Locale): string {
  const d = waybill[locale].doc;
  return gabarit
    .replace(/ см(?=$|\s|·)/g, ` ${d.cm}`)
    .replace("толщина не указана", d.thicknessUnknown);
}

function qtyText(n: number | null): string {
  return n != null && n > 0 ? String(n) : "—";
}
function areaText(n: number | null): string {
  return n != null && n > 0 ? formatArea2(n) : "—";
}

/** «отгружено 2 пл., 3,50 м²» — только у частично выданной строки. */
function partialNote(l: ShipmentDocLine, locale: Locale): string | null {
  if (l.fullyShipped) return null;
  const d = waybill[locale].doc;
  const parts: string[] = [];
  if (l.shippedSlabs > 0) parts.push(d.slabs(l.shippedSlabs));
  if (l.shippedAreaM2 > 0) parts.push(d.area(formatArea2(l.shippedAreaM2)));
  return parts.length > 0 ? d.shippedPartly(parts.join(", ")) : null;
}

export type WaybillMetaRow = {
  label: string;
  value: string;
  /** Вторая часть значения: адрес объекта (блоком) или время выдачи (в строку). */
  note?: { text: string; block: boolean };
};

export type WaybillView = {
  locale: Locale;
  company: string;
  titlePrefix: string;
  number: string;
  dated: string;
  kindLabel: string;
  cancelled: string | null;
  meta: WaybillMetaRow[];
  columns: {
    no: string;
    name: string;
    size: string;
    qty: string;
    area: string;
    note: string;
  };
  lines: Array<{
    stoneName: string;
    what: string;
    code: string | null;
    gabarit: string | null;
    location: string | null;
    partial: string | null;
    qty: string;
    area: string;
  }>;
  total: { label: string; qty: string; area: string };
  comment: { label: string; text: string } | null;
  signatures: Array<{ who: string; signature: string; fullName: string; date: string }>;
};

/** Все строки накладной на языке документа. Данные БД (имена, коды, места) — как есть. */
export function buildWaybillView(doc: ShipmentDocument, locale: Locale): WaybillView {
  const d = waybill[locale].doc;
  const totals = shipmentDocTotals(doc.lines);

  // Реквизиты — только то, что есть в отгрузке; пустые строки не печатаем.
  const meta: WaybillMetaRow[] = [
    {
      label: d.recipient,
      value: doc.kind === "SHOWROOM" ? d.showroom : (doc.clientName ?? "—"),
    },
  ];
  if (doc.siteName || doc.siteAddress) {
    meta.push({
      label: d.site,
      value: doc.siteName ?? "",
      ...(doc.siteAddress ? { note: { text: doc.siteAddress, block: true } } : {}),
    });
  }
  if (doc.deliveryMode) {
    meta.push({
      label: d.receiving,
      value: doc.deliveryMode === "PICKUP" ? d.pickup : d.delivery,
    });
  }
  if (doc.plannedAt) {
    meta.push({
      label: d.shipDate,
      value: doc.plannedHasTime
        ? formatTashkentDateTime(doc.plannedAt)
        : formatTashkentDate(doc.plannedAt),
    });
  }
  if (doc.kind === "SAMPLE" && doc.returnDueDate) {
    meta.push({ label: d.returnBy, value: formatTashkentDate(doc.returnDueDate) });
  }
  meta.push({ label: d.manager, value: doc.managerName });
  if (doc.issuedByName) {
    meta.push({
      label: d.issuedBy,
      value: doc.issuedByName,
      ...(doc.issuedAt
        ? { note: { text: formatTashkentDateTime(doc.issuedAt), block: false } }
        : {}),
    });
  }

  return {
    locale,
    company: d.company,
    titlePrefix: d.titlePrefix,
    number: doc.number,
    dated: d.dated(formatTashkentDate(doc.createdAt)),
    kindLabel: d.kind[doc.kind] ?? doc.kind,
    cancelled: doc.status === "CANCELLED" ? d.cancelled : null,
    meta,
    columns: {
      no: d.colNo,
      name: d.colName,
      size: d.colSize,
      qty: d.colQty,
      area: d.colArea,
      note: d.colNote,
    },
    lines: doc.lines.map((l) => ({
      stoneName: l.stoneName,
      what: localizeLineWhat(l.what, locale),
      code: l.code,
      gabarit: l.gabarit ? localizeGabarit(l.gabarit, locale) : null,
      location: l.locationSnapshot ? localizeLocationSnapshot(l.locationSnapshot, locale) : l.locationSnapshot,
      partial: partialNote(l, locale),
      qty: qtyText(l.orderedSlabs),
      area: areaText(l.orderedAreaM2),
    })),
    total: { label: d.total, qty: qtyText(totals.slabs), area: areaText(totals.areaM2) },
    comment: doc.note ? { label: d.comment, text: doc.note } : null,
    signatures: [d.released, d.received].map((who) => ({
      who,
      signature: d.signature,
      fullName: d.fullName,
      date: d.date,
    })),
  };
}
