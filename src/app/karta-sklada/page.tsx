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
import NoAccess from "@/components/NoAccess";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import Badge from "@/components/ui/Badge";
import Button, { buttonClass } from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import { inputClass } from "@/components/ui/Field";
import { FlagIcon } from "@/components/ui/Icons";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import { compareBlockCodes } from "@/lib/warehouse-grid";
import { countRu } from "@/lib/list-summary";
import {
  addBlock,
  renameBlock,
  deleteBlock,
  setBlockMeta,
  addLandmark,
  removeLandmark,
} from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Карта склада — Onyx" };

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const collator = new Intl.Collator("ru-RU", { numeric: true, sensitivity: "base" });

type StoneHere = {
  stoneTypeId: string;
  name: string;
  slabsHere: number | null;
  areaHereM2: number | null;
};

/**
 * Список камня внутри одной ячейки карты. Вынесен из разметки флажка, потому
 * что ТЗ №18 §3 добавил вторую такую ячейку — группу «без ориентира». Один
 * компонент = одинаковый вид и одинаковые ссылки в обеих.
 */
function StoneList({ stones }: { stones: StoneHere[] }) {
  if (stones.length === 0) {
    return <p className="text-xs text-ink-2">Пусто</p>;
  }
  return (
    <ul className="space-y-0.5">
      {stones.map((s, i) => {
        const qty: string[] = [];
        if (s.slabsHere !== null) qty.push(`~${countRu(s.slabsHere, "плита", "плиты", "плит")}`);
        if (s.areaHereM2 !== null) qty.push(`≈${m2Fmt.format(s.areaHereM2)} м²`);
        return (
          <li key={s.stoneTypeId + "|" + i}>
            <Link
              href={"/kamen/" + s.stoneTypeId}
              className="flex min-h-11 flex-wrap items-center gap-x-2 text-ink hover:text-gold-deep hover:underline"
            >
              <span className="font-medium">{s.name}</span>
              {qty.length > 0 && <Badge variant="neutral">{qty.join(" · ")}</Badge>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

const ERR_RU: Record<string, string> = {
  denied: "Редактировать карту может только владелец или зав. складом.",
  letter: "Укажите код блока (латиница, например A1).",
  area: "Укажите площадь числом, например 120.",
  number: "Укажите номер ориентира.",
  // ТЗ №17 §3.1 — единый алфавит: латиница (как на бумажном плане).
  letter_not_latin:
    "Введите код блока латиницей и цифрами, например A1.",
  // ТЗ №18 §9.1 — код занят сеткой ИЛИ камнем: объединять блоки молча нельзя.
  block_taken:
    "Этот код уже занят блоком или камнем — выберите другой.",
  landmark_taken: "Ориентир с таким номером уже есть в блоке.",
  block_has_stone: "В блоке есть камень — сначала переместите или спишите его.",
  // ТЗ №17 §7 — ориентир с камнем удалять нельзя (адрес не должен «повиснуть»).
  landmark_has_stone:
    "На ориентире есть камень — сначала переместите его.",
  notfound: "Блок или ориентир не найден — обновите страницу.",
};
const OK_RU: Record<string, string> = {
  block: "Блок добавлен.",
  renamed: "Блок переименован.",
  deleted: "Блок удалён.",
  meta: "Сохранено.",
  landmark: "Ориентир добавлен.",
  landmark_removed: "Ориентир убран.",
};

export default async function KartaSkladaPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string; ok?: string; err?: string }>;
}) {
  const caps = await getCapabilities();
  if (!caps.canSeeExactRemainder) {
    return (
      <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const sp = await searchParams;
  const [gridBlocks, locations, me] = await Promise.all([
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
        batch: {
          select: { stoneTypeId: true, stoneType: { select: { name: true } } },
        },
      },
    }),
    getRealSessionUser(),
  ]);

  // ТЗ №17 §6 — размечать карту может владелец ИЛИ зав. складом: блоки заводит
  // не складчик, но и не только владелец — иначе приёмка встанет в очередь к нему.
  const canEditMap =
    me?.role === "OWNER" || me?.role === "WAREHOUSE_LEAD";
  const editMode = canEditMap && sp.edit === "1";
  const okMsg = sp.ok ? OK_RU[sp.ok] : undefined;
  const errMsg = sp.err ? (ERR_RU[sp.err] ?? "Не удалось сохранить — попробуйте ещё раз.") : undefined;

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
    });
  }
  for (const loc of locations) {
    let b = map.get(loc.block);
    if (!b) {
      b = { blockId: null, areaM2: null, note: null, isFull: false, sortOrder: 1e9, landmarks: new Map(), noLandmark: [] };
      map.set(loc.block, b);
    }
    const stone: StoneHere = {
      stoneTypeId: loc.batch.stoneTypeId,
      name: loc.batch.stoneType.name,
      slabsHere: loc.slabsHere,
      areaHereM2: loc.areaHereM2 === null ? null : Number(loc.areaHereM2),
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
  const blocks = [...map.entries()]
    .sort((a, b) => compareBlockCodes(a[0], b[0]))
    .map(([letter, b]) => ({
      letter,
      blockId: b.blockId,
      areaM2: b.areaM2,
      note: b.note,
      isFull: b.isFull,
      noLandmark: b.noLandmark,
      landmarks: [...b.landmarks.entries()]
        .sort((x, y) => collator.compare(x[0], y[0]))
        .map(([number, l]) => ({ number, landmarkId: l.landmarkId, stones: l.stones })),
    }));

  return (
    <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-display font-semibold text-ink">
            Карта склада
          </h1>
        </div>
        {/* ТЗ №6 / №17 §6 — режим редактирования: владелец или зав. складом. */}
        {canEditMap &&
          (editMode ? (
            <Link href="/karta-sklada" className={buttonClass("primary", "sm")}>
              Готово
            </Link>
          ) : (
            <Link href="/karta-sklada?edit=1" className={buttonClass("secondary", "sm")}>
              Редактировать карту
            </Link>
          ))}
      </header>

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
        <Card className="mb-6 border-honey">
          <h2 className="mb-3 text-base font-semibold text-ink">Добавить блок</h2>
          <form action={addBlock} className="flex flex-wrap items-end gap-2">
            <input
              name="letter"
              placeholder="Код (A1)"
              required
              aria-label="Код блока"
              className={`${inputClass} sm:max-w-[8rem]`}
            />
            <input
              name="areaM2"
              inputMode="decimal"
              placeholder="Площадь, м²"
              aria-label="Площадь блока"
              className={`${inputClass} sm:max-w-[12rem]`}
            />
            <Button type="submit" size="sm">
              Добавить блок
            </Button>
          </form>
          {/* ТЗ №17 §3.1 — код блока только латиницей: подсказка совпадает
              с текстом ошибки, чтобы не вводить в заблуждение. */}
          <p className="mt-2 text-xs text-ink-2">
            Код блока — только латиницей и цифрами, например A1, D3.
          </p>
        </Card>
      )}

      {blocks.length === 0 ? (
        <EmptyState
          title="Склад ещё не размечен"
          action={
            canEditMap && !editMode ? (
              <Link href="/karta-sklada?edit=1" className={buttonClass("secondary", "md")}>
                Редактировать карту
              </Link>
            ) : undefined
          }
        >
          {editMode
            ? "Добавьте первый блок выше."
            : canEditMap
              ? undefined
              : "Блоки добавляет владелец или зав. складом."}
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {blocks.map((blk) => {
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
            const stonesInBlock =
              blk.noLandmark.length +
              blk.landmarks.reduce((n, l) => n + l.stones.length, 0);
            return (
            <section
              key={blk.letter}
              className="relative overflow-hidden rounded-card border border-line bg-marble p-5"
            >
              <div className="mb-2 flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-xl font-medium leading-none text-ink">
                    {blk.letter}
                  </span>
                  <span className="text-xs font-semibold text-ink-2">
                    блок
                  </span>
                </div>
                <Badge variant={blk.isFull ? "warning" : "success"}>
                  {blk.isFull ? "заполнен" : "есть место"}
                </Badge>
              </div>

              {/* Площадь + заметка (просмотр). */}
              {(blk.areaM2 !== null || blk.note) && (
                <p className="mb-3 text-xs text-ink-2">
                  {blk.areaM2 !== null && <>≈{m2Fmt.format(blk.areaM2)} м²</>}
                  {blk.areaM2 !== null && blk.note && " · "}
                  {blk.note}
                </p>
              )}

              {/* ── Режим редактирования: правки блока (все блоки, ТЗ №7 §4) ── */}
              {editMode && (
                <div className="mb-3 flex flex-col gap-2 rounded-field border border-honey bg-travertine p-3">
                  {!blk.blockId && (
                    <p className="text-xs text-ink-2">
                      Блок из приёмки — после правки появится в сетке склада.
                    </p>
                  )}
                  <form action={renameBlock} className="flex flex-wrap items-end gap-1.5">
                    {idField}
                    <input
                      name="letter"
                      defaultValue={blk.letter}
                      placeholder="Код (A1)"
                      aria-label="Код блока"
                      className={`${inputClass} max-w-[6rem]`}
                    />
                    <Button type="submit" variant="secondary" size="sm">
                      Переименовать
                    </Button>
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
                      placeholder="Площадь, м²"
                      aria-label="Площадь"
                      className={inputClass}
                    />
                    <input
                      name="note"
                      defaultValue={blk.note ?? ""}
                      placeholder="Заметка: у ворот, плохой заезд"
                      aria-label="Заметка"
                      className={inputClass}
                    />
                    <label className="flex items-center gap-2 text-sm text-ink">
                      <input
                        type="checkbox"
                        name="isFull"
                        value="1"
                        defaultChecked={blk.isFull}
                        className="h-4 w-4"
                      />
                      Заполнен
                    </label>
                    <Button type="submit" variant="secondary" size="sm">
                      Сохранить
                    </Button>
                  </form>
                  <form action={deleteBlock} className="flex flex-col gap-1">
                    {idField}
                    <ConfirmSubmitButton
                      disabled={stonesInBlock > 0}
                      message={`Удалить блок ${blk.letter}? Вместе с ним исчезнут его ориентиры (${blk.landmarks.length}). Отменить нельзя.`}
                      title={
                        stonesInBlock > 0
                          ? "Сначала переместите камень из блока"
                          : undefined
                      }
                    >
                      Удалить блок
                    </ConfirmSubmitButton>
                    {stonesInBlock > 0 && (
                      <p className="text-xs text-ink-2">
                        В блоке есть камень — сначала переместите его.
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
                  <div className="rounded-field border border-dashed border-line-strong bg-travertine p-3">
                    <div className="mb-2 inline-flex items-center rounded-field bg-stone-100 px-2.5 py-1 text-sm font-medium text-ink-2">
                      без ориентира
                    </div>
                    <StoneList stones={blk.noLandmark} />
                  </div>
                )}
                {blk.landmarks.length === 0 && blk.noLandmark.length === 0 && (
                  <p className="text-xs text-ink-2">Ориентиров пока нет</p>
                )}
                {blk.landmarks.map((lm) => (
                  <div
                    key={lm.number}
                    className="rounded-field border border-line bg-travertine p-3"
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-1.5 rounded-field border border-line bg-marble px-2.5 py-1 font-mono text-sm font-medium text-ink">
                        <FlagIcon className="h-4 w-4" />
                        <span>{lm.number}</span>
                      </div>
                      {editMode && lm.landmarkId && (
                        <form action={removeLandmark}>
                          <input type="hidden" name="landmarkId" value={lm.landmarkId} />
                          {/* ТЗ №18 §9.2 — то же подтверждение, что у блока. */}
                          <ConfirmSubmitButton
                            variant="ghost"
                            className="text-danger"
                            disabled={lm.stones.length > 0}
                            message={`Убрать ориентир ${lm.number} из блока ${blk.letter}?`}
                            title={
                              lm.stones.length > 0
                                ? "Сначала переместите камень с этого ориентира"
                                : undefined
                            }
                          >
                            Убрать
                          </ConfirmSubmitButton>
                        </form>
                      )}
                    </div>
                    <StoneList stones={lm.stones} />
                  </div>
                ))}

                {/* Добавить ориентир в блок — все блоки (ТЗ №7 §4). */}
                {editMode && (
                  <form
                    action={addLandmark}
                    className="flex flex-wrap items-end gap-1.5 pt-1"
                  >
                    {idField}
                    <input
                      name="number"
                      placeholder="Номер"
                      required
                      aria-label="Номер ориентира"
                      className={`${inputClass} max-w-[8rem]`}
                    />
                    <Button type="submit" variant="secondary" size="sm">
                      + Добавить ориентир
                    </Button>
                  </form>
                )}
              </div>
            </section>
            );
          })}
        </div>
      )}
    </main>
  );
}
