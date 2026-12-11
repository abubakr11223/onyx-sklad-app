// «Карта склада» (TZ §4.5, ТЗ №6) — где какой камень физически лежит + РЕДАКТОР
// сетки склада (блоки/ориентиры), независимой от камня. Стратегия внедрения
// (§10): сначала разметить склад, потом заносить камень. Пустой блок — норма.
//
// Просмотр: OWNER/MANAGER/WAREHOUSE (canSeeExactRemainder). Редактирование сетки
// (?edit=1): ТОЛЬКО Владелец (getRealSessionUser). Данные сетки — WarehouseBlock/
// WarehouseLandmark; камень — BatchLocation (по букве/номеру). На карте — объединение.

import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { getCapabilities, getRealSessionUser } from "@/lib/session";
import { capabilitiesForUser } from "@/lib/permissions";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import { Section } from "@/app/kamen/_ui/ios-blocks";
import EmptyState from "@/components/ui/EmptyState";
import Badge from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import Alert from "@/components/ui/Alert";
import { inputClass } from "@/components/ui/Field";
import { DisclosureChevron, FlagIcon, summaryClass } from "@/components/ui/Icons";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import { compareBlockCodes } from "@/lib/warehouse-grid";
import {
  MAP_CELL_LIMIT,
  SLAB_ON_PLACE_STATUSES,
  groupCellStones,
  mapCellParam,
  mergeMapRows,
} from "@/lib/warehouse-map";
import { isUnknownBlock } from "@/lib/locations";
import { isPhoneRequest } from "@/lib/device";
import { SearchBar } from "@/app/_ui-office/ios";
import { formatDim, formatThickness, thicknessToNumber } from "@/lib/dimensions";
import { getLocale } from "@/lib/i18n/server";
import karta from "@/i18n/karta";
import common from "@/i18n/common";
import {
  addBlock,
  renameBlock,
  deleteBlock,
  setBlockMeta,
  addLandmark,
  removeLandmark,
} from "./actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: karta[await getLocale()].metaTitle };
}

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const collator = new Intl.Collator("ru-RU", { numeric: true, sensitivity: "base" });

type StoneHere = {
  stoneTypeId: string;
  name: string;
  /** Код партии (ONX-…) — строка партии под итогом камня ведёт на неё. */
  batchCode: string;
  /** W8-A — место привязано к узору: «Узор 2»; "" — нет. */
  pattern: string;
  /**
   * W8-A — размер: узора («280×160 · 2 см») или однородной партии; "" — не
   * задан / «весь приход» партии с узорами (размеры у узоров разные).
   */
  size: string;
  slabsHere: number | null;
  areaHereM2: number | null;
};

/** «280×160 · 2 см» (размеры в БД — см, колонки *Mm по историческим причинам). */
function sizeLine(
  length: number | null,
  width: number | null,
  thickness: { toString(): string } | null,
  cm: string,
): string {
  const th = thicknessToNumber(thickness);
  return [
    length !== null && width !== null ? `${formatDim(length)}×${formatDim(width)}` : "",
    th !== null ? `${formatThickness(th)} ${cm}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Список камня внутри одной ячейки карты. Вынесен из разметки флажка, потому
 * что ТЗ №18 §3 добавил вторую такую ячейку — группу «без ориентира». Один
 * компонент = одинаковый вид и одинаковые ссылки в обеих.
 */
function StoneList({
  stones,
  m,
  m2,
  moreHref,
  moreLabel,
  batchesLabel,
}: {
  stones: StoneHere[];
  /** «3 партии» — сколько партий камня в ячейке. */
  batchesLabel: (n: number) => string;
  m: (typeof karta)["ru"];
  m2: string;
  /** Ссылка «раскрыть ячейку»; null — ячейка уже раскрыта. */
  moreHref: string | null;
  moreLabel: string;
}) {
  if (stones.length === 0) {
    return <p className="text-[15px] text-ink-2">{m.empty}</p>;
  }
  // Несколько партий одного камня в ячейке — одна строка с итогом, партии
  // раскрываются под ней (иначе один и тот же камень идёт строкой за строкой).
  const groups = groupCellStones(stones);
  // Ячейка с десятками видов камня не рисуется целиком: первые строки + ссылка.
  const capped = moreHref !== null && groups.length > MAP_CELL_LIMIT;
  const shown = capped ? groups.slice(0, MAP_CELL_LIMIT) : groups;
  const qtyOf = (s: { slabsHere: number | null; areaHereM2: number | null }): string => {
    const qty: string[] = [];
    if (s.slabsHere !== null) qty.push(m.slabsApprox(s.slabsHere));
    if (s.areaHereM2 !== null) qty.push(`≈${m2Fmt.format(s.areaHereM2)} ${m2}`);
    return qty.join(" · ");
  };
  const rowClass =
    "flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 py-2 text-[17px] text-ink active:opacity-70 hover:text-honey-ink";
  const detail = (s: StoneHere) =>
    (s.pattern || s.size) && (
      <span className="text-[15px] text-ink-2">
        {s.pattern}
        {s.pattern && s.size && " · "}
        {s.size && <span className="tnum font-mono">{s.size}</span>}
      </span>
    );
  return (
    <>
    <ul className="divide-y divide-line">
      {shown.map((g) => {
        const first = g.items[0];
        if (g.items.length === 1) {
          const qty = qtyOf(first);
          return (
            <li key={g.stoneTypeId}>
              <Link href={"/kamen/" + g.stoneTypeId} className={rowClass}>
                <span className="font-medium">{first.name}</span>
                {detail(first)}
                {qty && <Badge variant="neutral">{qty}</Badge>}
              </Link>
            </li>
          );
        }
        const total = qtyOf(g);
        return (
          <li key={g.stoneTypeId}>
            <details>
              <summary
                className={`${summaryClass} ${rowClass} flex-nowrap rounded-field focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-honey/40`}
              >
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium">{first.name}</span>
                  <span className="text-[15px] text-ink-2">{batchesLabel(g.items.length)}</span>
                  {total && <Badge variant="neutral">{total}</Badge>}
                </span>
                <DisclosureChevron />
              </summary>
              <ul className="mb-1 border-l-2 border-line pl-3">
                {g.items.map((s, i) => {
                  const qty = qtyOf(s);
                  return (
                    <li key={s.batchCode + "|" + i}>
                      <Link href={"/k/" + s.batchCode} className={`${rowClass} text-[15px]`}>
                        <span className="tnum font-mono">{s.batchCode}</span>
                        {detail(s)}
                        {qty && <Badge variant="neutral">{qty}</Badge>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </details>
          </li>
        );
      })}
    </ul>
    {capped && (
      <Link
        href={moreHref}
        scroll={false}
        className="flex min-h-11 items-center text-[15px] font-medium text-honey-ink active:opacity-70"
      >
        {moreLabel} · {groups.length - shown.length}
      </Link>
    )}
    </>
  );
}

export default async function KartaSkladaPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string; ok?: string; err?: string; cell?: string; q?: string }>;
}) {
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const m = karta[locale];
  const c = common[locale];
  if (!caps.canSeeExactRemainder) {
    return (
      <main className="mx-auto w-full max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const sp = await searchParams;
  const [gridBlocks, locations, slabGroups, me] = await Promise.all([
    db.warehouseBlock.findMany({
      orderBy: { sortOrder: "asc" },
      select: {
        id: true,
        letter: true,
        areaM2: true,
        note: true,
        isFull: true,
        sortOrder: true,
        landmarks: { select: { id: true, number: true } },
      },
    }),
    db.batchLocation.findMany({
      select: {
        block: true,
        landmark: true,
        slabsHere: true,
        areaHereM2: true,
        batchId: true,
        batchPatternId: true,
      },
    }),
    // Плиты лежат на СВОИХ местах (Slab.block/landmark): у поштучной партии
    // «масса» места = 0, весь камень — здесь. Агрегат, не строки плит.
    db.slab.groupBy({
      by: ["block", "landmark", "batchId", "batchPatternId"],
      where: { status: { in: [...SLAB_ON_PLACE_STATUSES] } },
      _count: { _all: true },
      _sum: { areaM2: true },
    }),
    getRealSessionUser(),
  ]);
  const batchIds = [
    ...new Set([...locations.map((l) => l.batchId), ...slabGroups.map((g) => g.batchId)]),
  ];
  const batchRows = batchIds.length
    ? await db.batch.findMany({
        where: { id: { in: batchIds } },
        select: {
          id: true,
          code: true,
          stoneTypeId: true,
          trackSlabs: true,
          stoneType: { select: { name: true } },
          lengthMm: true,
          widthMm: true,
          thicknessMm: true,
          // Номер узора «Узор N» — по порядку приёмки, как в правке партии.
          patterns: {
            orderBy: { createdAt: "asc" },
            select: { id: true, lengthMm: true, widthMm: true, thicknessMm: true },
          },
        },
      })
    : [];
  const batchById = new Map(batchRows.map((b) => [b.id, b]));
  const cellRows = mergeMapRows(
    locations.map((l) => ({
      block: l.block,
      landmark: l.landmark,
      batchId: l.batchId,
      batchPatternId: l.batchPatternId,
      tracked: batchById.get(l.batchId)?.trackSlabs ?? false,
      slabsHere: l.slabsHere,
      areaHereM2: l.areaHereM2 === null ? null : Number(l.areaHereM2),
    })),
    slabGroups.map((g) => ({
      block: g.block,
      landmark: g.landmark,
      batchId: g.batchId,
      batchPatternId: g.batchPatternId,
      count: g._count._all,
      areaSum: g._sum.areaM2 === null ? 0 : Number(g._sum.areaM2),
    })),
  );

  // ТЗ №17 §6 — размечать карту может владелец ИЛИ зав. складом: блоки заводит
  // не складчик, но и не только владелец — иначе приёмка встанет в очередь к нему.
  // T-14 — по праву canEditWarehouseMap (учитывает настраиваемую роль),
  // тот же критерий, что у серверного requireWarehouseMapEditor.
  const canEditMap = !!me && capabilitiesForUser(me).canEditWarehouseMap;
  const editMode = canEditMap && sp.edit === "1";
  const okMsg = sp.ok ? m.ok[sp.ok] : undefined;
  const errMsg = sp.err ? (m.errors[sp.err] ?? m.errFallback) : undefined;

  // ── Объединяем сетку (WarehouseBlock) и камень (BatchLocation) по букве блока ──
  type BEntry = {
    blockId: string | null;
    areaM2: number | null;
    note: string | null;
    isFull: boolean;
    sortOrder: number;
    landmarks: Map<string, { landmarkId: string | null; stones: StoneHere[] }>;
    /** ТЗ №18 §3 — камень, числящийся за блоком целиком (ориентир не указан). */
    noLandmark: StoneHere[];
    /** Есть записи камня (в т.ч. скрытые пустые) — блок удалять нельзя. */
    occupied: boolean;
  };
  const map = new Map<string, BEntry>();

  for (const gb of gridBlocks) {
    const lm = new Map<string, { landmarkId: string | null; stones: StoneHere[] }>();
    for (const l of gb.landmarks) lm.set(l.number, { landmarkId: l.id, stones: [] });
    map.set(gb.letter, {
      blockId: gb.id,
      areaM2: gb.areaM2 === null ? null : Number(gb.areaM2),
      note: gb.note,
      isFull: gb.isFull,
      sortOrder: gb.sortOrder,
      landmarks: lm,
      noLandmark: [],
      occupied: false,
    });
  }
  const entryFor = (block: string): BEntry => {
    let b = map.get(block);
    if (!b) {
      b = { blockId: null, areaM2: null, note: null, isFull: false, sortOrder: 1e9, landmarks: new Map(), noLandmark: [], occupied: false };
      map.set(block, b);
    }
    return b;
  };
  // Место партии держит блок и ориентир на карте, даже когда строка камня
  // скрыта (пустая строка поштучной партии): сервер такой блок не удалит.
  const occupiedLandmarks = new Set<string>();
  for (const loc of locations) {
    const b = entryFor(loc.block);
    b.occupied = true;
    const lmKey = loc.landmark.trim();
    if (lmKey !== "") {
      occupiedLandmarks.add(mapCellParam(loc.block, lmKey));
      if (!b.landmarks.has(loc.landmark)) b.landmarks.set(loc.landmark, { landmarkId: null, stones: [] });
    }
  }
  for (const loc of cellRows) {
    const batch = batchById.get(loc.batchId);
    if (!batch) continue;
    const b = entryFor(loc.block);
    b.occupied = true;
    // W8-A — место привязано к узору → номер и размер узора; однородная
    // партия → её размер. «Весь приход» партии с узорами — без размера
    // (размеры у узоров разные).
    let pattern = "";
    let size = "";
    const pi = loc.batchPatternId
      ? batch.patterns.findIndex((p) => p.id === loc.batchPatternId)
      : -1;
    if (pi >= 0) {
      const bp = batch.patterns[pi];
      pattern = m.pattern(pi + 1);
      size = sizeLine(bp.lengthMm, bp.widthMm, bp.thicknessMm, c.cm);
    } else if (batch.patterns.length === 0) {
      size = sizeLine(batch.lengthMm, batch.widthMm, batch.thicknessMm, c.cm);
    }
    const stone: StoneHere = {
      stoneTypeId: batch.stoneTypeId,
      name: batch.stoneType.name,
      batchCode: batch.code,
      pattern,
      size,
      slabsHere: loc.slabsHere,
      areaHereM2: loc.areaHereM2,
    };
    // ТЗ №18 §3 — локация без ориентира: камень лежит в этом блоке, точная
    // позиция не указана. Раньше он попал бы в «ориентир ""» — карточку с
    // пустым флажком, а по факту рисковал не отобразиться нигде. Отдельная
    // группа: камень, принятый в блок без ориентира, ВИДЕН на карте.
    if (loc.landmark.trim() === "") {
      b.noLandmark.push(stone);
      continue;
    }
    let l = b.landmarks.get(loc.landmark);
    if (!l) {
      l = { landmarkId: null, stones: [] };
      b.landmarks.set(loc.landmark, l);
    }
    l.stones.push(stone);
  }

  // ТЗ №18 §6 — по коду блока, а не по порядку создания: ряды одного блока
  // стоят рядом, D1 перед D2, F перед H. Сортировка естественная — A2 раньше
  // A10 (см. compareBlockCodes). Ручной сортировки нет: порядок одинаков на
  // карте и во всех выпадающих списках.
  // Строки ячейки — по названию камня: порядок не скачет между заходами.
  const byName = (x: StoneHere, y: StoneHere) =>
    collator.compare(x.name, y.name) || collator.compare(x.pattern, y.pattern);
  for (const b of map.values()) {
    b.noLandmark.sort(byName);
    for (const l of b.landmarks.values()) l.stones.sort(byName);
  }
  const blocks = [...map.entries()]
    // Плиты без места (UNKNOWN_BLOCK) — отдельной группой в конце, не «блок ?».
    .sort(
      (a, b) =>
        Number(isUnknownBlock(a[0])) - Number(isUnknownBlock(b[0])) || compareBlockCodes(a[0], b[0]),
    )
    .map(([letter, b]) => ({
      letter,
      unknown: isUnknownBlock(letter),
      blockId: b.blockId,
      areaM2: b.areaM2,
      note: b.note,
      isFull: b.isFull,
      occupied: b.occupied,
      noLandmark: b.noLandmark,
      landmarks: [...b.landmarks.entries()]
        .sort((x, y) => collator.compare(x[0], y[0]))
        .map(([number, l]) => ({
          number,
          landmarkId: l.landmarkId,
          stones: l.stones,
          occupied: l.stones.length > 0 || occupiedLandmarks.has(mapCellParam(letter, number)),
        })),
    }));
  // ?cell=A~3 — одна ячейка раскрыта целиком, остальные — первые строки.
  const openCell = sp.cell ?? "";

  // Поиск по карте: название камня или код ONX (партии, плиты, куска) →
  // остаются только блоки и ячейки, где он лежит, уже раскрытые.
  const q = editMode ? "" : (typeof sp.q === "string" ? sp.q : "").trim().slice(0, 60);
  const qLow = q.toLocaleLowerCase("ru-RU");
  // Код плиты/куска: где лежит эта единица (блок, ориентир, партия).
  const unitHit = q
    ? ((await db.slab.findFirst({
        where: { code: { equals: q, mode: "insensitive" }, status: { in: [...SLAB_ON_PLACE_STATUSES] } },
        select: { block: true, landmark: true, batch: { select: { code: true } } },
      })) ??
      (await db.piece.findFirst({
        where: { code: { equals: q, mode: "insensitive" }, status: { in: [...SLAB_ON_PLACE_STATUSES] } },
        select: { block: true, landmark: true, batch: { select: { code: true } } },
      })))
    : null;
  const stoneMatches = (s: StoneHere, block: string, landmark: string): boolean =>
    s.name.toLocaleLowerCase("ru-RU").includes(qLow) ||
    s.batchCode.toLocaleLowerCase("ru-RU").includes(qLow) ||
    (unitHit !== null &&
      unitHit.block === block &&
      unitHit.landmark.trim() === landmark &&
      unitHit.batch?.code === s.batchCode);
  const viewBlocks = q
    ? blocks
        .map((b) => ({
          ...b,
          noLandmark: b.noLandmark.filter((s) => stoneMatches(s, b.letter, "")),
          landmarks: b.landmarks
            .map((l) => ({ ...l, stones: l.stones.filter((s) => stoneMatches(s, b.letter, l.number.trim())) }))
            .filter((l) => l.stones.length > 0),
        }))
        .filter((b) => b.noLandmark.length > 0 || b.landmarks.length > 0)
    : blocks;
  // Телефон: блоки свёрнуты в аккордеон (шапка с итогами), широкий экран —
  // вся карта раскрыта, как раньше. Поиск, правка и ?cell= раскрывают блок.
  const phone = await isPhoneRequest();
  const blockTotals = (b: (typeof blocks)[number]) => {
    const all = [...b.noLandmark, ...b.landmarks.flatMap((l) => l.stones)];
    const slabs = all.reduce((n, s) => n + (s.slabsHere ?? 0), 0);
    const area = all.reduce((n, s) => n + (s.areaHereM2 ?? 0), 0);
    const free = b.landmarks.filter((l) => !l.occupied).length;
    return { slabs, area, free };
  };
  const moreHref = (block: string, landmark: string): string | null => {
    const key = mapCellParam(block, landmark);
    if (key === openCell) return null;
    const q = new URLSearchParams();
    if (editMode) q.set("edit", "1");
    q.set("cell", key);
    return `/karta-sklada?${q.toString()}`;
  };

  return (
    <main className="mx-auto w-full max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
      <PageHeader
        title={m.title}
        actions={
          /* ТЗ №6 / №17 §6 — режим редактирования: владелец или зав. складом. */
          canEditMap &&
          (editMode ? (
            <Link href="/karta-sklada" className={buttonClass("primary", "md")}>
              {m.done}
            </Link>
          ) : (
            <Link href="/karta-sklada?edit=1" className={buttonClass("secondary", "md")}>
              {m.editMap}
            </Link>
          ))
        }
      />

      {okMsg && (
        <Alert variant="success" className="mb-4">
          {okMsg}
        </Alert>
      )}
      {errMsg && (
        <Alert variant="danger" className="mb-4">
          {errMsg}
        </Alert>
      )}

      {/* Режим редактирования: добавить новый блок. */}
      {editMode && (
        <Section
          title={m.addBlockTitle}
          className="md:max-w-[760px]"
          footer={
            /* ТЗ №17 §3.1 — код блока только латиницей: подсказка совпадает
               с текстом ошибки, чтобы не вводить в заблуждение. */
            m.codeHint
          }
        >
          <form action={addBlock} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-end">
            <input
              name="letter"
              placeholder={m.codePlaceholder}
              required
              aria-label={m.codeAria}
              className={`${inputClass} sm:max-w-[8rem]`}
            />
            <input
              name="areaM2"
              inputMode="decimal"
              placeholder={m.areaPlaceholder}
              aria-label={m.blockAreaAria}
              className={`${inputClass} sm:max-w-[12rem]`}
            />
            <SubmitButton className="w-full sm:w-auto">
              {m.addBlock}
            </SubmitButton>
          </form>
        </Section>
      )}

      {!editMode && blocks.length > 0 && (
        <form role="search" className="mb-4 md:max-w-[480px]">
          <SearchBar
            id="map-q"
            defaultValue={q}
            placeholder={m.searchPlaceholder}
            label={c.search}
            submitLabel={m.find}
          />
        </form>
      )}

      {q && viewBlocks.length === 0 ? (
        <EmptyState
          title={c.nothingFound}
          action={
            <Link href="/karta-sklada" className={buttonClass("secondary", "md")}>
              {m.showAll}
            </Link>
          }
        />
      ) : blocks.length === 0 ? (
        <EmptyState
          title={m.emptyTitle}
          action={
            canEditMap && !editMode ? (
              <Link href="/karta-sklada?edit=1" className={buttonClass("secondary", "md")}>
                {m.editMap}
              </Link>
            ) : undefined
          }
        >
          {editMode
            ? m.emptyEdit
            : canEditMap
              ? undefined
              : m.emptyReadonly}
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
          {viewBlocks.map((blk) => {
            const totals = blockTotals(blk);
            const totalsLine = [
              totals.slabs > 0 ? m.slabsApprox(totals.slabs) : "",
              totals.area > 0 ? `≈${m2Fmt.format(totals.area)} ${c.m2}` : "",
              totals.free > 0 ? m.freePlaces(totals.free) : "",
            ]
              .filter(Boolean)
              .join(" · ");
            const open =
              !phone || editMode || q !== "" || openCell.startsWith(mapCellParam(blk.letter, ""));
            // ТЗ №7 §4 — идентификатор блока для форм правки: сетевой блок шлёт
            // blockId, авто-блок (из приёмки) — свою букву (fromLetter), сервер
            // материализует его при первой правке. Так все блоки редактируются.
            const idField = blk.blockId ? (
              <input type="hidden" name="blockId" value={blk.blockId} />
            ) : (
              <input type="hidden" name="fromLetter" value={blk.letter} />
            );
            // ТЗ №18 §9.2 — блок с камнем не удаляем: кнопка гаснет, а не
            // «срабатывает и молча отказывает». Здесь виден только партийный
            // камень (BatchLocation); плиты и куски знает сервер — он и
            // остаётся последней защитой (blockHasStone).
            const stonesInBlock = blk.occupied ? 1 : 0;
            return (
            <details
              key={blk.letter}
              id={`blk-${blk.letter}`}
              open={open}
              className="relative min-w-0 scroll-mt-24 overflow-hidden rounded-card bg-marble px-4"
            >
              <summary
                className={`${summaryClass} flex min-h-14 cursor-pointer items-center gap-2 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-honey/40`}
              >
                <span className="min-w-0 flex-1">
                  {blk.unknown ? (
                    <span className="block text-[17px] font-semibold text-ink">{m.unknownPlace}</span>
                  ) : (
                    <span className="flex items-baseline gap-2">
                      <span className="font-mono text-[22px] font-semibold leading-none text-ink">
                        {blk.letter}
                      </span>
                      <span className="text-[15px] text-ink-2">{m.blockWord}</span>
                    </span>
                  )}
                  {totalsLine && (
                    <span className="tnum mt-1 block text-[13px] leading-snug text-ink-2">{totalsLine}</span>
                  )}
                </span>
                {!blk.unknown && (
                  <Badge variant={blk.isFull ? "warning" : "success"}>
                    {blk.isFull ? m.full : m.hasRoom}
                  </Badge>
                )}
                <DisclosureChevron />
              </summary>
              <div className="pb-4">

              {/* Площадь + заметка (просмотр). */}
              {(blk.areaM2 !== null || blk.note) && (
                <p className="mb-3 text-[15px] text-ink-2">
                  {blk.areaM2 !== null && <>≈{m2Fmt.format(blk.areaM2)} {c.m2}</>}
                  {blk.areaM2 !== null && blk.note && " · "}
                  {blk.note}
                </p>
              )}

              {/* ── Режим редактирования: правки блока (все блоки, ТЗ №7 §4) ── */}
              {editMode && !blk.unknown && (
                <div className="mb-3 flex flex-col gap-2 rounded-field bg-honey-soft p-3">
                  {!blk.blockId && (
                    <p className="text-[13px] text-ink-2">
                      {m.fromIntake}
                    </p>
                  )}
                  <form action={renameBlock} className="flex flex-wrap items-end gap-1.5">
                    {idField}
                    <input
                      name="letter"
                      defaultValue={blk.letter}
                      placeholder={m.codePlaceholder}
                      aria-label={m.codeAria}
                      className={`${inputClass} max-w-[6rem]`}
                    />
                    <SubmitButton variant="secondary">
                      {m.rename}
                    </SubmitButton>
                  </form>
                  {/* ТЗ №21 А13: поля формы неуправляемые (defaultValue) — после
                      сохранения React сбрасывает их к СТАРОМУ значению, и блок
                      показывал прежнюю заметку при баннере «Сохранено». key из
                      сохранённых значений пересоздаёт форму со свежими данными. */}
                  <form
                    key={`${blk.letter}|${blk.note ?? ""}|${blk.areaM2 ?? ""}|${blk.isFull ? 1 : 0}`}
                    action={setBlockMeta}
                    className="flex flex-col gap-1.5"
                  >
                    {idField}
                    <input
                      name="areaM2"
                      inputMode="decimal"
                      defaultValue={blk.areaM2 ?? ""}
                      placeholder={m.areaPlaceholder}
                      aria-label={m.areaAria}
                      className={inputClass}
                    />
                    <input
                      name="note"
                      defaultValue={blk.note ?? ""}
                      placeholder={m.notePlaceholder}
                      aria-label={m.noteAria}
                      className={inputClass}
                    />
                    <label className="flex min-h-11 items-center gap-2 text-[17px] text-ink desk:min-h-0 desk:text-[15px]">
                      <input
                        type="checkbox"
                        name="isFull"
                        value="1"
                        defaultChecked={blk.isFull}
                        className="size-[22px] accent-[var(--color-honey)] desk:size-4"
                      />
                      {m.fullCheckbox}
                    </label>
                    <SubmitButton variant="secondary">
                      {c.save}
                    </SubmitButton>
                  </form>
                  <form action={deleteBlock} className="flex flex-col gap-1">
                    {idField}
                    <ConfirmSubmitButton
                      size="md"
                      disabled={stonesInBlock > 0}
                      message={m.deleteBlockConfirm(blk.letter, blk.landmarks.length)}
                      title={
                        stonesInBlock > 0
                          ? m.deleteBlockBlocked
                          : undefined
                      }
                    >
                      {m.deleteBlock}
                    </ConfirmSubmitButton>
                    {stonesInBlock > 0 && (
                      <p className="text-[13px] text-ink-2">
                        {m.blockHasStone}
                      </p>
                    )}
                  </form>
                </div>
              )}

              {/* Ориентиры. */}
              <div className="space-y-3">
                {/* ТЗ №18 §3 — камень, принятый в блок без ориентира. Стоит
                    ПЕРВЫМ и без флажка: это не «недозаполненный ориентир», а
                    адрес до уровня блока. Если бы такой камень не отображался
                    на карте, приёмка без ориентира была бы хуже блокировки. */}
                {blk.noLandmark.length > 0 && (
                  <div className="rounded-field bg-travertine px-3 py-2">
                    {!blk.unknown && (
                      <div className="mb-1 mt-1 inline-flex items-center rounded-full bg-stone-100 px-2.5 py-1 text-[15px] font-medium text-ink-2">
                        {m.noLandmark}
                      </div>
                    )}
                    <StoneList
                      stones={blk.noLandmark}
                      m={m}
                      m2={c.m2}
                      moreHref={moreHref(blk.letter, "")}
                      moreLabel={c.showMore}
                      batchesLabel={c.batches}
                    />
                  </div>
                )}
                {blk.landmarks.length === 0 && blk.noLandmark.length === 0 && (
                  <p className="text-[15px] text-ink-2">{m.noLandmarks}</p>
                )}
                {blk.landmarks.map((lm) => (
                  <div
                    key={lm.number}
                    className="rounded-field bg-travertine px-3 py-2"
                  >
                    <div className="mb-1 mt-1 flex items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5 rounded-full bg-marble px-2.5 py-1 font-mono text-[15px] font-medium text-ink">
                        <FlagIcon className="h-4 w-4" />
                        <span>{lm.number}</span>
                      </div>
                      {editMode && lm.landmarkId && (
                        <form action={removeLandmark}>
                          <input type="hidden" name="landmarkId" value={lm.landmarkId} />
                          {/* ТЗ №18 §9.2 — то же подтверждение, что у блока. */}
                          <ConfirmSubmitButton
                            variant="ghost"
                            size="md"
                            className="text-carnelian"
                            disabled={lm.occupied}
                            message={m.removeLandmarkConfirm(lm.number, blk.letter)}
                            title={
                              lm.occupied
                                ? m.removeLandmarkBlocked
                                : undefined
                            }
                          >
                            {m.remove}
                          </ConfirmSubmitButton>
                        </form>
                      )}
                    </div>
                    <StoneList
                      stones={lm.stones}
                      m={m}
                      m2={c.m2}
                      moreHref={moreHref(blk.letter, lm.number)}
                      moreLabel={c.showMore}
                      batchesLabel={c.batches}
                    />
                  </div>
                ))}

                {/* Добавить ориентир в блок — все блоки (ТЗ №7 §4). */}
                {editMode && !blk.unknown && (
                  <form
                    action={addLandmark}
                    className="flex flex-wrap items-end gap-1.5 pt-1"
                  >
                    {idField}
                    <input
                      name="number"
                      placeholder={m.numberPlaceholder}
                      required
                      aria-label={m.numberAria}
                      className={`${inputClass} max-w-[8rem]`}
                    />
                    <SubmitButton variant="secondary">
                      {m.addLandmark}
                    </SubmitButton>
                  </form>
                )}
              </div>
              </div>
            </details>
            );
          })}
        </div>
      )}
    </main>
  );
}
