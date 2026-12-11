// «История» (TZ §8 + §3) — журнал действий: кто / что / когда. Читает AuditLog,
// который пишется транзакционно вместе с каждой операцией (приёмка, продажа,
// бронь, разбитие, перемещение…).
//
// Ролевой гейт (defense-in-depth, как /karta-sklada): журнал видит ТОЛЬКО OWNER
// (canSeeHistory) — «Владелец видит действия сотрудников» (TZ §3). Менеджер,
// складчик и дизайнер-партнёр → <NoAccess/>.
//
// W8-B: архив продаж (фильтр + пагинация) живёт на /prodazha?view=history — менеджер
// видит свои, владелец — все. Здесь только явная ссылка (AuditLog ≠ SaleRecord).
//
// ТЗ №19 E2: строка показывает содержание — объект, количество, узор, локацию,
// для правок «было → стало» (describeHistoryEntry). Имена камня/клиента/узора,
// которых нет в payload, догружаются ПАКЕТНО: по одному findMany на тип
// сущности для всей страницы (не N+1).
//
// Server component; force-dynamic — всегда актуальное состояние журнала.

import type { Metadata } from "next";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { formatTashkentDateTime } from "@/lib/datetime";
import { roleLabel } from "@/lib/role-labels";
import {
  historyActionLabel,
  historyActionVariant,
  collectHistoryRefs,
  describeHistoryEntry,
  type HistoryLookups,
  type HistoryRow,
} from "@/lib/history-labels";
import type { Role } from "@/lib/permissions";
import NoAccess from "@/components/NoAccess";
import EmptyState from "@/components/ui/EmptyState";
import Badge from "@/components/ui/Badge";
import PageHeader from "@/components/ui/PageHeader";
import { ListRow, ListSection } from "@/components/ui/List";
import { LIST_BLOCK } from "@/components/ui/ios";
import { LIST_MAIN, RichRow } from "@/app/_ui-office/ios";
import CollapsibleList from "@/components/ui/CollapsibleList";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import istoriya from "@/i18n/istoriya";
import common from "@/i18n/common";
import Link from "next/link";
import { buttonClass } from "@/components/ui/Button";
import { isPhoneRequest } from "@/lib/device";
import { SLAB_NAME_SELECT, slabName } from "@/lib/slab-name";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: istoriya[await getLocale()].metaTitle };
}

/** Сколько последних записей показываем (v1 — без пагинации, TZ §9). */
const HISTORY_LIMIT = 100;
/** Первая страница на телефоне и потолок «Показать ещё». */
const HISTORY_PHONE_PAGE = 30;
const HISTORY_MAX = 500;

const ids = (set: Set<string>) => [...set];
const dec = (v: { toString(): string } | null | undefined): number | null =>
  v == null ? null : Number(v.toString());

/**
 * Справочники для describeHistoryEntry: один запрос на тип сущности, все
 * параллельно. Пустой набор id → запрос не делается.
 */
async function loadHistoryLookups(
  rows: readonly HistoryRow[],
  locale: Locale,
): Promise<HistoryLookups> {
  const pieceOrOffcut = istoriya[locale].pieceOrOffcut;
  const r = collectHistoryRefs(rows);
  const stone = { select: { stoneType: { select: { name: true } } } };
  // ТЗ №21 А8 — вид камня для «Фотозапрос» и «Текстура 3D» (вместо id).
  const photoRequestIds = rows.filter((x) => x.entityType === "PhotoRequest").map((x) => x.entityId);
  const textureIds = rows.filter((x) => x.entityType === "StoneTexture").map((x) => x.entityId);
  const [photoReqs, textures] = await Promise.all([
    photoRequestIds.length
      ? db.photoRequest.findMany({
          where: { id: { in: [...new Set(photoRequestIds)] } },
          select: { id: true, batch: stone },
        })
      : [],
    textureIds.length
      ? db.stoneTexture.findMany({
          where: { id: { in: [...new Set(textureIds)] } },
          select: { id: true, stoneType: { select: { name: true } } },
        })
      : [],
  ]);
  const [batches, slabs, pieces, patterns, clients, sales, locations, shipments, samples] =
    await Promise.all([
      r.batchIds.size
        ? db.batch.findMany({
            where: { id: { in: ids(r.batchIds) } },
            select: { id: true, stoneType: { select: { name: true } } },
          })
        : [],
      r.slabIds.size
        ? db.slab.findMany({
            where: { id: { in: ids(r.slabIds) } },
            select: { id: true, ...SLAB_NAME_SELECT, stoneType: { select: { name: true } } },
          })
        : [],
      r.pieceIds.size
        ? db.piece.findMany({
            where: { id: { in: ids(r.pieceIds) } },
            select: { id: true, stoneType: { select: { name: true } } },
          })
        : [],
      r.patternIds.size
        ? db.batchPattern.findMany({
            where: { id: { in: ids(r.patternIds) } },
            select: { id: true, description: true },
          })
        : [],
      r.clientIds.size
        ? db.client.findMany({
            where: { id: { in: ids(r.clientIds) } },
            select: { id: true, name: true },
          })
        : [],
      r.saleIds.size
        ? db.saleRecord.findMany({
            where: { id: { in: ids(r.saleIds) } },
            select: { id: true, customerName: true },
          })
        : [],
      r.locationIds.size
        ? db.batchLocation.findMany({
            where: { id: { in: ids(r.locationIds) } },
            select: { id: true, block: true, landmark: true, batch: stone },
          })
        : [],
      r.shipmentIds.size
        ? db.shipment.findMany({
            where: { id: { in: ids(r.shipmentIds) } },
            select: {
              id: true,
              client: { select: { name: true } },
              saleRecord: { select: { customerName: true } },
              lines: {
                select: {
                  id: true,
                  locationSnapshot: true,
                  batchPattern: { select: { description: true } },
                  batch: stone,
                  slab: { select: { ...SLAB_NAME_SELECT, stoneType: { select: { name: true } } } },
                  piece: { select: { stoneType: { select: { name: true } } } },
                },
              },
            },
          })
        : [],
      r.sampleIds.size
        ? db.sample.findMany({
            where: { id: { in: ids(r.sampleIds) } },
            select: {
              id: true,
              qtySlabs: true,
              qtyAreaM2: true,
              client: { select: { name: true } },
              batchPattern: { select: { description: true } },
              batch: stone,
              slab: { select: { ...SLAB_NAME_SELECT, stoneType: { select: { name: true } } } },
              piece: { select: { stoneType: { select: { name: true } } } },
            },
          })
        : [],
    ]);

  return {
    entityStones: new Map([
      ...photoReqs.map((x) => [x.id, x.batch.stoneType.name] as [string, string]),
      ...textures.map((x) => [x.id, x.stoneType.name] as [string, string]),
    ]),
    batches: new Map(batches.map((b) => [b.id, { stoneName: b.stoneType.name }])),
    slabs: new Map(
      // Плита — номером, размером и кодом (номера повторяются между партиями).
      slabs.map((s) => [s.id, { stoneName: s.stoneType.name, label: slabName(s, locale) }]),
    ),
    pieces: new Map(pieces.map((p) => [p.id, { stoneName: p.stoneType.name }])),
    patterns: new Map(patterns.map((p) => [p.id, p.description])),
    clients: new Map(clients.map((c) => [c.id, c.name])),
    sales: new Map(sales.map((s) => [s.id, { customerName: s.customerName }])),
    locations: new Map(
      locations.map((l) => [
        l.id,
        { stoneName: l.batch.stoneType.name, block: l.block, landmark: l.landmark },
      ]),
    ),
    shipments: new Map(
      shipments.map((s) => [
        s.id,
        {
          clientName: s.client?.name ?? s.saleRecord?.customerName ?? null,
          lines: s.lines.map((l) => ({
            id: l.id,
            stoneName:
              l.batch?.stoneType.name ??
              l.slab?.stoneType.name ??
              l.piece?.stoneType.name ??
              null,
            patternLabel: l.batchPattern?.description ?? null,
            location: l.locationSnapshot,
            unitLabel: l.slab ? slabName(l.slab, locale) : l.piece ? pieceOrOffcut : null,
          })),
        },
      ]),
    ),
    samples: new Map(
      samples.map((s) => [
        s.id,
        {
          stoneName:
            s.batch?.stoneType.name ??
            s.slab?.stoneType.name ??
            s.piece?.stoneType.name ??
            null,
          clientName: s.client.name,
          unitLabel: s.slab ? slabName(s.slab, locale) : s.piece ? pieceOrOffcut : null,
          patternLabel: s.batchPattern?.description ?? null,
          qtySlabs: s.qtySlabs,
          qtyAreaM2: dec(s.qtyAreaM2),
        },
      ]),
    ),
  };
}

export default async function IstoriyaPage({
  searchParams,
}: {
  searchParams: Promise<{ n?: string | string[] }>;
}) {
  // Ролевой гейт — ПЕРВЫМ делом (как /karta-sklada).
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const m = istoriya[locale];
  if (!caps.canSeeHistory) {
    return (
      <main className={LIST_MAIN}>
        <NoAccess />
      </main>
    );
  }

  // Последние записи журнала + имя/роль актёра (userId может быть null —
  // системное действие, например cron RESERVE_EXPIRE).
  // Телефон: карточка записи высокая — первые 30, дальше «Показать ещё»
  // (?n=, до HISTORY_MAX). Широкий экран — как раньше, последние 100.
  const phone = await isPhoneRequest();
  const nRaw = (await searchParams).n;
  const asked = Number.parseInt((Array.isArray(nRaw) ? nRaw[0] : nRaw) ?? "", 10);
  const base = phone ? HISTORY_PHONE_PAGE : HISTORY_LIMIT;
  const limit = Math.min(HISTORY_MAX, Math.max(base, Number.isFinite(asked) ? asked : base));
  const rowsPlus = await db.auditLog.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    select: {
      id: true,
      action: true,
      entityType: true,
      entityId: true,
      payload: true,
      createdAt: true,
      user: { select: { name: true, role: true } },
    },
  });
  const entries = rowsPlus.slice(0, limit);
  const hasMore = rowsPlus.length > limit && limit < HISTORY_MAX;
  const lookups = await loadHistoryLookups(entries, locale);

  return (
    <main className={LIST_MAIN}>
      <PageHeader title={m.title} subtitle={m.intro(entries.length)} />
      <ListSection>
        <ListRow href="/prodazha?view=history" tone="honey" title={m.salesArchive} />
      </ListSection>

      {entries.length === 0 ? (
        <EmptyState title={m.empty} />
      ) : (
        // ТЗ №20 §8: плотная таблица (строка ~36px, 13px) — дата, кто,
        // действие, объект, было → стало (моно, «было» зачёркнуто ink-3).
        // На телефоне — карточки (§9), таблица прокручивается внутри рамки.
        <>
        {/* До 1280px — список iOS; таблица — только на широком экране. */}
        <ul className={`${LIST_BLOCK} mb-6 xl:hidden`}>
          {entries.map((e) => {
            const d = describeHistoryEntry(e, lookups, locale);
            const actor = e.user
              ? `${e.user.name} · ${roleLabel(e.user.role as Role, locale)}`
              : m.system;
            return (
              <RichRow
                key={e.id}
                header={
                  <span className="flex items-center justify-between gap-2 text-[13px]">
                    <Badge variant={historyActionVariant(e)}>{historyActionLabel(e, locale)}</Badge>
                    <span className="tnum">{formatTashkentDateTime(e.createdAt)}</span>
                  </span>
                }
                title={<span className="font-medium">{d.summary}</span>}
              >
                <div className="text-[15px] leading-snug">
                  <Changes changes={d.changes} className="mt-1" locale={locale} />
                  <p className="mt-1 text-ink-2">{actor}</p>
                </div>
              </RichRow>
            );
          })}
        </ul>
        <div className="onyx-table-wrap hidden xl:block">
          <table className="onyx-table text-[13px] leading-[18px]">
            <thead>
              <tr>
                <th className="py-2 pl-3 pr-2">{m.colWhen}</th>
                <th className="hidden py-2 pr-2 lg:table-cell">{m.colWho}</th>
                <th className="py-2 pr-2">{m.colAction}</th>
                <th className="py-2 pr-3">{m.colObject}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => {
                const d = describeHistoryEntry(e, lookups, locale);
                const actor = e.user
                  ? `${e.user.name} · ${roleLabel(e.user.role as Role, locale)}`
                  : m.system;
                return (
                  <tr key={e.id} className="align-top">
                    <td className="tnum whitespace-nowrap py-2 pl-3 pr-2 text-ink-2">
                      {formatTashkentDateTime(e.createdAt)}
                    </td>
                    <td className="hidden py-2 pr-2 text-ink-2 lg:table-cell">{actor}</td>
                    <td className="py-2 pr-2">
                      <Badge variant={historyActionVariant(e)}>
                        {historyActionLabel(e, locale)}
                      </Badge>
                    </td>
                    <td className="min-w-[14rem] py-2 pr-3">
                      <span className="font-medium text-ink">{d.summary}</span>
                      <Changes changes={d.changes} className="mt-0.5" locale={locale} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}
      {hasMore && (
        <div className="mt-4">
          <Link
            href={`/istoriya?n=${limit + base}`}
            scroll={false}
            className={buttonClass("secondary", "md", "w-full sm:w-auto")}
          >
            {common[locale].showMore}
          </Link>
        </div>
      )}
    </main>
  );
}

/** До стольких правок строка журнала показывает их сразу; больше — свёрнуто. */
const CHANGES_INLINE_MAX = 3;

/**
 * W1-B — правки записи. Короткий список — как есть; длинный (правка партии с
 * узорами даёт по строке на поле каждого узора) — строка «8 изменений» и
 * полный список по шеврону, чтобы одна запись не растягивала журнал.
 */
function Changes({
  changes,
  className,
  locale,
}: {
  changes: string[];
  className: string;
  locale: Locale;
}) {
  if (changes.length === 0) return null;
  const list = (
    <ul className="space-y-0.5">
      {changes.map((c, i) => (
        <li key={i}>
          <ChangeLine text={c} />
        </li>
      ))}
    </ul>
  );
  if (changes.length <= CHANGES_INLINE_MAX) return <div className={className}>{list}</div>;
  return (
    <CollapsibleList
      className={className}
      count={changes.length}
      summary={istoriya[locale].changes(changes.length)}
    >
      {list}
    </CollapsibleList>
  );
}

/**
 * «Поле: было → стало» — значения моно, «было» зачёркнуто ink-3 (ТЗ №20 §8).
 * Строки другого вида показываются как есть.
 */
function ChangeLine({ text }: { text: string }) {
  const arrow = text.indexOf(" → ");
  if (arrow < 0) return <span className="tnum text-ink">{text}</span>;
  const colon = text.lastIndexOf(": ", arrow);
  const label = colon >= 0 ? text.slice(0, colon + 1) : "";
  const before = text.slice(colon >= 0 ? colon + 2 : 0, arrow);
  const after = text.slice(arrow + 3);
  return (
    <span className="text-ink">
      {label && <span className="text-ink-2">{label} </span>}
      <span className="font-mono text-ink-3 line-through">{before}</span>
      <span className="text-ink-2"> → </span>
      <span className="font-mono">{after}</span>
    </span>
  );
}
