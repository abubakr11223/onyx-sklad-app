"use client";

// Форма «Разбить камень» (TZ §5.5, §5.6, §6.4) — складчик с телефона.
// Один поток: партия или плита → ИИ-обрез (Фото → Контур → Размер одной
// стороны → Куски) или просто размеры кусков → причина → подтверждение.
// ИИ-обрез только заполняет обычные строки кусков (cut-rows.ts): сервер тот же.
//
// CRIT-02 (ТЗ №4): все поля CONTROLLED — при ошибке сервера введённое и
// снятые фото НЕ слетают. Двойная отправка: кнопка блокируется на время
// записи, а сервер держит квитанцию mutationId (break-receipt.ts).

import {
  startTransition,
  useActionState,
  useMemo,
  useState,
  type ChangeEvent,
} from "react";
import type { ReactNode } from "react";
import { submitBreak, type BreakFormState } from "./actions";
import {
  breakLeftoverItems,
  breakRenderedKeys,
  firstMissingBreakField,
  type BreakMissing,
} from "./break-form-errors";
import { STICKY_CTA } from "@/app/priemka/sticky-cta";
import { FormGroup, SWITCH } from "@/app/_components/ios-form";
import PiecePhoto, { EMPTY_PHOTO, type PiecePhotoValue } from "./PiecePhoto";
import CutDrawing from "./CutDrawing";
import {
  EMPTY_CUT,
  cutForOutline,
  deriveCut,
  emptyPiece,
  keptRefs,
  rectArea,
  syncCutRows,
  toggleKeep,
  withDefaultKeep,
  type BreakMode,
  type CutRef,
  type CutState,
  type PieceVals,
  type RowsState,
} from "./cut-rows";
import { BREAK_CAUSES, breakCauseLabel } from "@/lib/breaking";
import { useLocale } from "@/lib/i18n/client";
import razbit from "@/i18n/razbit";
import common from "@/i18n/common";
import { serializeOutline } from "@/lib/piece-outline";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Field, { inputClass, labelClass } from "@/components/ui/Field";
import Alert from "@/components/ui/Alert";
import WarehouseGridDatalists from "@/components/WarehouseGridDatalists";
import { formatArea2, formatGabarit } from "@/lib/dimensions";
import { formatLocation } from "@/lib/locations";
import WarehouseLocationSelect from "@/components/WarehouseLocationSelect";
import ShapeEditor from "@/components/shape/ShapeEditor";
import {
  draftFieldValue,
  emptyDraft,
  evaluateDraft,
  parseNum,
  type ShapeDraft,
} from "@/components/shape/shape-draft";
import { gabaritIntCm } from "@/lib/geometry";
import shapeDict from "@/i18n/shape";

export interface SlabOption {
  id: string;
  label: string;
  stoneName: string;
  reserved: boolean;
  block: string;
  landmark: string;
  lengthMm?: number | null;
  widthMm?: number | null;
  thicknessMm?: number | null;
  areaM2?: number | null;
  photoId?: string | null;
}

export interface BatchOption {
  id: string;
  stoneName: string;
  arrived: string; // уже отформатированная дата
  qty: string; // «свободно 4 плит / 16,4 м²» — свободный, не принятый (ТЗ №19 B3)
  /** Толщина однородной партии, см — подставляется в кусок. */
  thicknessMm?: number | null;
  /** ТЗ №19 B3 — узоры партии; есть → узор обязателен. */
  patterns?: BatchPatternOption[];
}

/** ТЗ №19 B3 — узор как источник боя. */
export interface BatchPatternOption {
  id: string;
  /** «ТЕСТ светлый 2см · 280×160×2 см · свободно 3 пл. / 13,4 м² · Блок A1» */
  label: string;
  thicknessMm: number | null;
  hasFree: boolean;
}

/** ТЗ №7 §2 — блок из сетки склада для datalist-подсказки. */
export interface BlockOption {
  letter: string;
  landmarks: string[];
}

const initialState: BreakFormState = { errors: {} };

/** U2 — площадь на экране: «0,76» (2 знака, запятая — как везде). */
function areaShown(raw: string): string {
  const n = Number(raw.replace(",", "."));
  return raw.trim() !== "" && Number.isFinite(n) ? formatArea2(n) : raw;
}

/** Ручные стороны непрямоугольного куска (без контура) или пусто. */
function sidesForSubmit(row: PieceVals): string {
  return row.isRect ? "" : row.sides;
}

/** Тендер T-18: JSON формы (стороны + углы) или пусто. */
function shapeForSubmit(row: PieceVals): string {
  return !row.isRect && row.shape ? draftFieldValue(evaluateDraft(row.shape)) : "";
}

/** Черновик формы → строка: замкнутый контур сам заполняет габарит, стороны и площадь. */
function withShapeDraft(prev: PieceVals, draft: ShapeDraft): PieceVals {
  const ev = evaluateDraft(draft);
  if (!ev.ok || !ev.points || ev.areaM2 === null) return { ...prev, shape: draft };
  const g = gabaritIntCm(ev.points);
  return {
    ...prev,
    shape: draft,
    len: String(g.length),
    width: String(g.width),
    sides: draft.sides.map((v) => String(Math.max(1, Math.round(parseNum(v) ?? 0)))).join(", "),
    area: String(ev.areaM2).replace(".", ","),
    cutEdited: prev.cut !== undefined ? true : prev.cutEdited,
  };
}

/** «98 × 58 см» — размер куска на экране. */
function sizeText(len: string | number, width: string | number, cm: string): string {
  return `${len} × ${width} ${cm}`;
}

/**
 * Один логический бой = один mutationId. Минтуется на монтирование формы и
 * не меняется от неудачной проверки: повтор после исправления — тот же бой.
 * Новый id — только после успеха (страница перемонтирует форму по ?r=).
 */
function newMutationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** Звёздочка «обязательное поле» для текстовых полей (без HTML required:
 *  проверку делает сервер, ошибки рисуются на полях). */
function Req() {
  return <span className="text-carnelian">*</span>;
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = map.get(k);
    if (group) group.push(item);
    else map.set(k, [item]);
  }
  return map;
}

export default function BreakForm({
  slabs,
  batches,
  blocks = [],
  before,
}: {
  slabs: SlabOption[];
  batches: BatchOption[];
  blocks?: BlockOption[];
  /** Содержимое над формой (баннер успеха, фильтр) — вне <form>. */
  before?: ReactNode;
}) {
  const [state, formAction, pending] = useActionState(submitBreak, initialState);
  const locale = useLocale();
  const m = razbit[locale];
  const c = common[locale];
  // Обычный случай на складе — бой из партии; выделенная плита — реже.
  const [mode, setModeRaw] = useState<BreakMode>("direct");
  const [soldPart, setSoldPart] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [mutationId] = useState(newMutationId);

  const [batchId, setBatchId] = useState("");
  const [batchPatternId, setBatchPatternId] = useState("");
  const [slabId, setSlabId] = useState("");
  const [breakCause, setBreakCause] = useState("");
  // Строки кусков — одним состоянием: ИИ-обрез меняет порядок и значения
  // разом, а ответ фото приходит асинхронно (функциональное обновление не
  // затрёт то, что складчик успел ввести за это время).
  const [pieceRows, setPieceRows] = useState<RowsState>(() => ({
    rowIds: [0],
    rows: { 0: emptyPiece() },
    nextId: 1,
  }));
  const { rowIds, rows } = pieceRows;
  const setRows = (
    f: (prev: Record<number, PieceVals>) => Record<number, PieceVals>,
  ) => setPieceRows((st) => ({ ...st, rows: f(st.rows) }));

  const updateRow = (id: number, patch: (prev: PieceVals) => PieceVals) =>
    setRows((m) => ({ ...m, [id]: patch(m[id] ?? emptyPiece()) }));

  // ── ИИ-обрез: одно фото камня → контур → одна сторона → куски ──
  const [photo, setPhoto] = useState<PiecePhotoValue>(EMPTY_PHOTO);
  const [cut, setCut] = useState<CutState>(EMPTY_CUT);
  const aspect = photo.aspect ?? 1;
  const derived = useMemo(
    () => deriveCut(photo.outline, aspect, cut),
    [photo.outline, aspect, cut],
  );

  // ТЗ №19 B3 — выбор узора/партии подставляет толщину во все куски
  // (поле остаётся редактируемым: кусок может быть другой толщины).
  const fillThickness = (t: number | null) => {
    if (t == null) return;
    const txt = String(t).replace(".", ",");
    setRows((m) =>
      Object.fromEntries(
        Object.entries(m).map(([k, v]) => [k, { ...v, thickness: txt }]),
      ),
    );
  };
  const setPiece =
    (id: number, key: "sides" | "len" | "width" | "thickness" | "area") =>
    (ev: ChangeEvent<HTMLInputElement>) =>
      updateRow(id, (prev) => {
        const next = { ...prev, [key]: ev.target.value };
        // Размер из обреза поправили руками — обрез его больше не меняет.
        if (prev.cut !== undefined && key !== "thickness") next.cutEdited = true;
        // ТЗ №13 §5.5: прямоугольник → площадь из L×W (см → м²), read-only.
        if (next.isRect && (key === "len" || key === "width")) {
          next.area = rectArea(next.len, next.width) ?? next.area;
        }
        return next;
      });

  const setPieceRect = (id: number, isRect: boolean) =>
    updateRow(id, (prev) => ({
      ...prev,
      isRect,
      sides: isRect ? "" : prev.sides,
      area: isRect ? (rectArea(prev.len, prev.width) ?? prev.area) : prev.area,
    }));

  const selectedSlab = slabs.find((s) => s.id === slabId) ?? null;

  // CRIT-01 (ТЗ №4): при ошибке ВЫХОДИМ из шага подтверждения, чтобы ошибки
  // полей стали видны. «Adjusting state when props change» — в рендере, не в effect.
  const [prevActionState, setPrevActionState] = useState(state);
  if (state !== prevActionState) {
    setPrevActionState(state);
    if (Object.keys(state.errors).length > 0) {
      setConfirming(false);
    }
  }

  const addRow = () =>
    setPieceRows((st) => ({
      rowIds: [...st.rowIds, st.nextId],
      rows: { ...st.rows, [st.nextId]: emptyPiece() },
      nextId: st.nextId + 1,
    }));

  /** Толщина/место для новой строки из обреза — как у уже заполненных строк. */
  const cutDefaults = (st: RowsState) => {
    const filled = st.rowIds.map((id) => st.rows[id]).filter(Boolean);
    const withBlock = filled.find((r) => r.block.trim());
    const pat = selectedBatch?.patterns?.find((p) => p.id === batchPatternId);
    const t =
      filled.find((r) => r.thickness.trim())?.thickness ??
      (mode === "slab" ? selectedSlab?.thicknessMm : pat?.thicknessMm ?? selectedBatch?.thicknessMm);
    return {
      thickness: t == null ? "" : String(t).replace(".", ","),
      block: withBlock?.block ?? "",
      landmark: withBlock?.landmark ?? "",
    };
  };

  /** Новое состояние обреза → строки кусков следом (одним махом). */
  const applyCut = (
    nextCut: CutState,
    outline = photo.outline,
    nextAspect = aspect,
  ) => {
    let nc = nextCut;
    let d = deriveCut(outline, nextAspect, nc);
    nc = withDefaultKeep(nc, d);
    d = deriveCut(outline, nextAspect, nc);
    const refs = keptRefs(nc, d);
    setCut(nc);
    setPieceRows((st) => syncCutRows(st, refs, d, cutDefaults(st)));
  };

  const onPhoto = (next: PiecePhotoValue) => {
    setPhoto(next);
    applyCut(cutForOutline(next.outline, next.aspect ?? 1), next.outline, next.aspect ?? 1);
  };
  const setCutSide = (i: number, value: string) => {
    const sides = [...cut.sides];
    sides[i] = value;
    applyCut({ ...cut, sides });
  };
  const setKeep = (ref: CutRef, checked: boolean) => applyCut(toggleKeep(cut, ref, checked));
  const setMode = (next: BreakMode) => {
    setModeRaw(next);
    applyCut(cut);
  };

  const removeRow = (id: number) => {
    const ref = rows[id]?.cut;
    // Строка из обреза — снять её отметку (строка уйдёт вместе с ней).
    if (ref !== undefined) {
      setKeep(ref, false);
      return;
    }
    setPieceRows((st) =>
      st.rowIds.length > 1 ? { ...st, rowIds: st.rowIds.filter((x) => x !== id) } : st,
    );
  };

  // Фото камня ложится в строки из обреза; если таких нет — в первую строку
  // (как раньше: снимок без контура тоже сохраняется у куска).
  const photoRowIdx = rowIds.some((id) => rows[id]?.cut !== undefined) ? -1 : 0;

  const slabGroups = groupBy(slabs, (s) => s.stoneName);
  const batchGroups = groupBy(batches, (b) => b.stoneName);
  const selectedBatch = batches.find((b) => b.id === batchId) ?? null;

  // U2 — «Продолжить» не бывает молча: тап с пустым обязательным полем →
  // сообщение у этого поля и фокус на нём (паттерн брони/продажи). Сообщение
  // держится, пока поле не заполнено; форматы и остаток проверяет сервер.
  const [missing, setMissing] = useState<BreakMissing | null>(null);
  const liveMissing = firstMissingBreakField(
    {
      mode,
      slabId,
      batchId,
      batchHasPatterns: (selectedBatch?.patterns?.length ?? 0) > 0,
      batchPatternId,
      pieces: rowIds.map((id) => {
        const r = rows[id] ?? emptyPiece();
        return {
          len: r.len,
          width: r.width,
          block: r.block,
          outlineSides: null,
        };
      }),
      breakCause,
    },
    {
      slab: m.errPickSlab,
      batch: m.errPickBatch,
      pattern: m.missPattern,
      length: m.missLength,
      width: m.missWidth,
      block: m.missBlock,
      sides: m.errSidesForOutline,
      cause: m.missCause,
    },
  );
  const shownMissing =
    missing && liveMissing && liveMissing.key === missing.key ? liveMissing : null;
  const e: Record<string, string | undefined> = shownMissing
    ? { [shownMissing.key]: shownMissing.message }
    : state.errors;
  const goConfirm = () => {
    const miss = liveMissing;
    if (miss) {
      setMissing(miss);
      // Field не пробрасывает ref — фокус по стабильному id (как в приёмке).
      requestAnimationFrame(() => {
        const el = document.getElementById(miss.fieldId);
        if (!el) return;
        el.scrollIntoView?.({ block: "center" });
        el.focus({ preventScroll: true });
      });
      return;
    }
    setMissing(null);
    setConfirming(true);
  };

  // soldPart edge + unknown keys: anything not on a mounted Field → banner.
  const leftovers = breakLeftoverItems(
    e,
    breakRenderedKeys({
      mode,
      soldPart,
      pieceRowCount: rowIds.length,
    }),
  );
  const topMessages = [
    ...new Set([...(e.form ? [e.form] : []), ...leftovers]),
  ];

  // ТЗ №20 §8 — сводка справа (≥1280px): только чтение из состояния формы.
  const parseNum = (v: string) => {
    const n = Number(v.replace(",", "."));
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const summaryArea = rowIds.reduce((sum, id) => sum + parseNum(rows[id]?.area ?? ""), 0);
  const summaryBroken = rowIds.filter((id) => (rows[id]?.kind ?? "BROKEN") === "BROKEN").length;
  const summaryWhat =
    mode === "slab"
      ? selectedSlab
        ? `${selectedSlab.stoneName} · ${selectedSlab.label}`
        : null
      : selectedBatch
        ? `${selectedBatch.stoneName} · ${selectedBatch.arrived}`
        : null;
  const summaryCause = BREAK_CAUSES.some((x) => x.code === breakCause)
    ? breakCauseLabel(breakCause, locale)
    : null;

  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,760px)_320px] xl:items-start xl:gap-6">
    <div className="min-w-0">
    {before}
    <form
      // Не `action={formAction}`: после action React 19 сбрасывает форму, и
      // controlled <select> (партия, блок, причина) визуально слетали в
      // «— выберите —» при ошибке проверки, а повтор уходил с пустыми полями.
      // Ручной вызов в transition формы не сбрасывает (правило «не терять ввод»).
      onSubmit={(ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.currentTarget);
        startTransition(() => formAction(fd));
      }}
      className="flex flex-col gap-6"
    >
      {topMessages.length > 0 && (
        <Alert variant="danger" title={m.checkData}>
          {topMessages.length === 1 ? (
            <p className="text-base font-semibold">{topMessages[0]}</p>
          ) : (
            <ul className="list-disc space-y-1 pl-4 text-sm">
              {topMessages.map((msg) => (
                <li key={msg}>{msg}</li>
              ))}
            </ul>
          )}
        </Alert>
      )}
      <input type="hidden" name="mode" value={mode} />
      <input type="hidden" name="mutationId" value={mutationId} />

      {/* ТЗ №7 §2 / #14 — общий компонент datalist сетки склада. */}
      <WarehouseGridDatalists blocks={blocks} />

      {/* ── Что разбиваем ── */}
      <FormGroup title={m.whatLabel}>
        <SegmentedControl
          className="mb-4"
          label={m.whatLabel}
          value={mode}
          onChange={setMode}
          options={[
            { value: "direct", label: m.fromBatch },
            { value: "slab", label: m.slab },
          ]}
        />

        {mode === "slab" ? (
          slabs.length === 0 ? (
            <p className="text-sm text-ink-2">
              {m.noSlabs}
            </p>
          ) : (
            <>
          <Field id="slabId" label={m.slab} required error={e.slabId}>
            <select
              id="slabId"
              name="slabId"
              className={inputClass}
              value={slabId}
              onChange={(ev) => setSlabId(ev.target.value)}
              aria-invalid={e.slabId ? true : undefined}
              aria-describedby={e.slabId ? "slabId-error" : undefined}
            >
              <option value="" disabled>
                {m.pickSlab}
              </option>
              {[...slabGroups.entries()].map(([stone, group]) => (
                <optgroup key={stone} label={stone}>
                  {group.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} — {formatLocation(s.block, s.landmark, locale)}
                      {s.reserved ? m.reservedTag : ""}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Field>
          {selectedSlab && (
            /* ТЗ №20 §7.5 — карточка камня: фото 72×72 слева, справа вид,
               плита, габарит и локация моно, бронь — бейджем. */
            <div className="mt-3 flex gap-3 rounded-field bg-ink/[0.04] p-3 text-sm text-ink">
              {selectedSlab.photoId ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={"/api/photo/" + selectedSlab.photoId}
                  alt={selectedSlab.label}
                  className="h-[72px] w-[72px] shrink-0 rounded-field object-cover"
                />
              ) : (
                <div className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-field bg-stone-100 text-center text-xs text-ink-2">
                  {m.noPhoto}
                </div>
              )}
              <div className="min-w-0">
                <p className="font-medium">{selectedSlab.stoneName}</p>
                <p className="mt-0.5 font-mono text-xs text-ink-2">
                  {selectedSlab.label}
                </p>
                <p className="mt-1 text-ink-2">
                  {m.gabarit}{" "}
                  <span className="font-mono text-ink">
                    {formatGabarit(
                      selectedSlab.lengthMm,
                      selectedSlab.widthMm,
                      selectedSlab.thicknessMm,
                      locale,
                    )}
                  </span>
                  {selectedSlab.areaM2 != null
                    ? ` · ${formatArea2(selectedSlab.areaM2)} ${c.m2}`
                    : ""}
                </p>
                <p className="mt-0.5 text-ink-2">
                  {m.location}{" "}
                  <span className="font-mono text-ink">
                    {formatLocation(selectedSlab.block, selectedSlab.landmark, locale)}
                  </span>
                </p>
                {selectedSlab.reserved && (
                  <Badge variant="warning" className="mt-1.5">{m.reservedBadge}</Badge>
                )}
              </div>
            </div>
          )}
            </>
          )
        ) : (
          <div className="flex flex-col gap-4">
            <Field id="batchId" label={m.batch} required error={e.batchId}>
              <select
                id="batchId"
                name="batchId"
                className={inputClass}
                value={batchId}
                onChange={(ev) => {
                  setBatchId(ev.target.value);
                  setBatchPatternId("");
                  // ТЗ №19 B3 — толщина куска из партии (редактируемая).
                  const b = batches.find((x) => x.id === ev.target.value);
                  if (b && !b.patterns?.length) fillThickness(b.thicknessMm ?? null);
                }}
                aria-invalid={e.batchId ? true : undefined}
                aria-describedby={e.batchId ? "batchId-error" : undefined}
              >
                <option value="" disabled>
                  {m.pickBatch}
                </option>
                {[...batchGroups.entries()].map(([stone, group]) => (
                  <optgroup key={stone} label={stone}>
                    {group.map((b) => (
                      <option key={b.id} value={b.id}>
                        {m.batchOption(b.stoneName, b.arrived, b.qty)}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </Field>
            {/* ТЗ №19 B3 — смешанная партия: бой списывается из узора. */}
            {(selectedBatch?.patterns?.length ?? 0) > 0 && (
              <Field id="batchPatternId" label={m.pattern} required error={e.batchPatternId}>
                <select
                  id="batchPatternId"
                  name="batchPatternId"
                  className={inputClass}
                  value={batchPatternId}
                  onChange={(ev) => {
                    setBatchPatternId(ev.target.value);
                    const pat = selectedBatch?.patterns?.find((p) => p.id === ev.target.value);
                    fillThickness(pat?.thicknessMm ?? null);
                  }}
                >
                  <option value="" disabled>
                    {m.pickPattern}
                  </option>
                  {selectedBatch!.patterns!.map((p) => (
                    <option key={p.id} value={p.id} disabled={!p.hasFree}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>
        )}
      </FormGroup>

      {/* ── ИИ-обрез: Фото → Контур → Размер одной стороны → Куски ── */}
      <FormGroup title={m.stepPhoto}>
        <PiecePhoto index={0} value={photo} onChange={onPhoto} />
      </FormGroup>

      {photo.outline && (
        <FormGroup title={m.stepOutline} footer={m.tapSide}>
          <div className="flex justify-center">
            <CutDrawing
              poly={derived.poly}
              title={m.outlineTitle}
              sideName={m.side}
              selected={cut.sideIdx}
              onSelectSide={(i) => applyCut({ ...cut, sideIdx: i })}
              sideLabels={derived.poly.map((_, i) =>
                derived.sidesCm
                  ? `${derived.auto[i] ? m.approx : ""}${derived.sidesCm[i]}`
                  : String(i + 1),
              )}
              pieces={derived.plan.pieces.map((p, i) => ({
                corners: p.corners.map((pt) => ({
                  x: pt.x / derived.k!,
                  y: pt.y / derived.k!,
                })),
                label: m.cutPieceLabel(i + 1, `${p.lengthCm}×${p.widthCm}`),
                kept: Boolean(cut.keep[i]),
              }))}
            />
          </div>
        </FormGroup>
      )}

      {photo.outline && cut.sideIdx !== null && (
        <FormGroup title={m.stepSide}>
          <Field
            id="cutSide-main"
            inputMode="decimal"
            label={<>{m.side(cut.sideIdx + 1)} <Req /></>}
            suffix={c.cm}
            placeholder={
              derived.sidesCm
                ? `${m.approx} ${derived.sidesCm[cut.sideIdx]}`
                : m.eg("120")
            }
            value={cut.sides[cut.sideIdx] ?? ""}
            onChange={(ev) => setCutSide(cut.sideIdx!, ev.target.value)}
          />
          {derived.sidesCm && (
            <div className="mt-4 grid grid-cols-3 gap-3">
              {derived.sidesCm.map((v, i) =>
                i === cut.sideIdx ? null : (
                  <div key={i} className="flex min-w-0 flex-col gap-1.5">
                    <label htmlFor={`cutSide-${i + 1}`} className={labelClass}>
                      {m.side(i + 1)}
                    </label>
                    <div className="relative">
                      {derived.auto[i] && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-ink-2 desk:text-sm"
                        >
                          {m.approx}
                        </span>
                      )}
                      <input
                        id={`cutSide-${i + 1}`}
                        inputMode="decimal"
                        className={`${inputClass} tnum ${derived.auto[i] ? "pl-7 text-ink-2" : ""}`}
                        value={cut.sides[i]?.trim() ? cut.sides[i] : String(v)}
                        onFocus={(ev) => ev.currentTarget.select()}
                        onChange={(ev) => setCutSide(i, ev.target.value)}
                      />
                    </div>
                  </div>
                ),
              )}
            </div>
          )}
        </FormGroup>
      )}

      {derived.k != null && (
        <FormGroup
          title={m.stepPieces}
          blockClassName="py-1"
          footer={mode === "direct" ? m.eachPieceHint : undefined}
        >
          {derived.plan.pieces.length === 0 && (
            <p className="py-3 text-[15px] text-ink-2">{m.noCutPieces}</p>
          )}
          {derived.plan.pieces.map((p, i) => {
            const linked = rowIds.map((id) => rows[id]).find((r) => r?.cut === i);
            const len = linked?.len || String(p.lengthCm);
            const wid = linked?.width || String(p.widthCm);
            const area = rectArea(len, wid);
            return (
              <label
                key={i}
                className="flex min-h-14 cursor-pointer items-center gap-3 border-b border-line py-2 last:border-b-0"
              >
                <input
                  type="checkbox"
                  checked={Boolean(cut.keep[i])}
                  onChange={(ev) => setKeep(i, ev.target.checked)}
                  aria-label={m.cutPieceAria(i + 1, sizeText(len, wid, c.cm))}
                  className="size-6 shrink-0 accent-honey"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-[17px] text-ink desk:text-[15px]">{m.keepPiece}</span>
                  <span className="tnum block text-[15px] text-ink-2 desk:text-[13px]">
                    №{i + 1} · {sizeText(len, wid, c.cm)}
                    {area ? ` · ${areaShown(area)} ${c.m2}` : ""}
                  </span>
                </span>
              </label>
            );
          })}
          {derived.whole && (
            <label className="flex min-h-14 cursor-pointer items-center gap-3 py-2">
              <input
                type="checkbox"
                checked={cut.whole}
                onChange={(ev) => setKeep("whole", ev.target.checked)}
                className="size-6 shrink-0 accent-honey"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] text-ink desk:text-[15px]">{m.keepWhole}</span>
                <span className="tnum block text-[15px] text-ink-2 desk:text-[13px]">
                  {m.wholeLine(
                    sizeText(derived.whole.lengthCm, derived.whole.widthCm, c.cm),
                    `${formatArea2(derived.whole.areaM2)} ${c.m2}`,
                  )}
                </span>
              </span>
            </label>
          )}
        </FormGroup>
      )}

      {/* ── Строки кусков (их и шлёт форма; обрез только заполняет) ── */}
      {e.pieces && (
        <p className="text-sm font-medium text-carnelian">{e.pieces}</p>
      )}
      {rowIds.map((id, idx) => {
        const row = rows[id] ?? emptyPiece();
        const isWhole = row.cut === "whole";
        const fromCut =
          row.cut === undefined
            ? null
            : row.cut === "whole"
              ? m.rowWhole
              : m.rowFromCut(row.cut + 1);
        const rowErrors = [e[`p-${idx}-photo`], isWhole ? e[`p-${idx}-sidesMm`] : undefined]
          .filter((x): x is string => Boolean(x));
        return (
          <FormGroup
            key={id}
            title={
              <>
                {m.piece(idx + 1)}
                {fromCut && (
                  <span className="ml-2 text-[15px] font-normal text-ink-3">{fromCut}</span>
                )}
              </>
            }
            titleAfter={
              rowIds.length > 1 || row.cut !== undefined ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => removeRow(id)}
                  className="-my-2 text-carnelian hover:bg-carnelian-bg"
                >
                  {m.remove}
                </Button>
              ) : undefined
            }
          >

            {/* Параллельные массивы: каждая строка шлёт все поля, даже пустые. */}
            <input type="hidden" name="pKind" value={row.kind} />
            <input
              type="hidden"
              name="pSides"
              value={
                isWhole && derived.sidesCm
                  ? derived.sidesCm.map((v) => Math.round(v)).join(", ")
                  : sidesForSubmit(row)
              }
            />
            <input type="hidden" name="pShape" value={shapeForSubmit(row)} />
            <input
              type="hidden"
              name="pPhoto"
              value={row.cut !== undefined || idx === photoRowIdx ? photo.photoKey : ""}
            />
            <input
              type="hidden"
              name="pOutline"
              value={isWhole && photo.outline ? serializeOutline(photo.outline) : ""}
            />

            <div className="flex flex-col gap-4">
              {rowErrors.map((msg) => (
                <p key={msg} className="text-xs font-medium text-carnelian">{msg}</p>
              ))}

              <SegmentedControl
                label={m.pieceKind(idx + 1)}
                value={row.kind}
                onChange={(kind) => updateRow(id, (prev) => ({ ...prev, kind }))}
                options={[
                  { value: "BROKEN", label: m.kindBroken },
                  { value: "OFFCUT", label: m.kindOffcut },
                ]}
              />
              {e[`p-${idx}-kind`] && (
                <p className="text-xs font-medium text-carnelian">{e[`p-${idx}-kind`]}</p>
              )}

              <div className="grid grid-cols-2 gap-3">
                <Field
                  id={`pBoundLen-${idx}`}
                  name="pBoundLen"
                  inputMode="numeric"
                  label={<>{m.length} <Req /></>}
                  suffix={c.cm}
                  placeholder={m.eg("118")}
                  value={row.len}
                  onChange={setPiece(id, "len")}
                  error={e[`p-${idx}-boundingLengthMm`]}
                />
                <Field
                  id={`pBoundWidth-${idx}`}
                  name="pBoundWidth"
                  inputMode="numeric"
                  label={<>{m.width} <Req /></>}
                  suffix={c.cm}
                  placeholder={m.eg("64")}
                  value={row.width}
                  onChange={setPiece(id, "width")}
                  error={e[`p-${idx}-boundingWidthMm`]}
                />
                <Field
                  id={`pThickness-${idx}`}
                  name="pThickness"
                  inputMode="decimal"
                  label={m.thickness}
                  suffix={c.cm}
                  placeholder={m.thicknessPlaceholder}
                  value={row.thickness}
                  onChange={setPiece(id, "thickness")}
                  error={e[`p-${idx}-thicknessMm`]}
                />
                {/* U2 — прямоугольник: площадь только чтение, на экране 2 знака
                    («0,76»), на сервер — как посчитана (3 знака). */}
                {row.isRect && <input type="hidden" name="pArea" value={row.area} />}
                <Field
                  id={`pArea-${idx}`}
                  name={row.isRect ? undefined : "pArea"}
                  inputMode="decimal"
                  label={row.isRect ? m.areaAuto : m.area}
                  suffix={c.m2}
                  placeholder={row.isRect ? undefined : m.eg("0,50")}
                  value={row.isRect ? areaShown(row.area) : row.area}
                  onChange={setPiece(id, "area")}
                  error={e[`p-${idx}-areaM2`]}
                  readOnly={row.isRect}
                />
                {/* ТЗ №17 §6 — локация куска только из карты склада. */}
                <WarehouseLocationSelect
                  blocks={blocks}
                  index={idx}
                  blockName="pBlock"
                  landmarkName="pLandmark"
                  block={row.block}
                  landmark={row.landmark}
                  onBlockChange={(value) =>
                    // Смена блока обнуляет ориентир: тот же номер — другое место.
                    updateRow(id, (prev) => ({ ...prev, block: value, landmark: "" }))
                  }
                  onLandmarkChange={(value) =>
                    updateRow(id, (prev) => ({ ...prev, landmark: value }))
                  }
                  blockError={e[`p-${idx}-block`]}
                  landmarkError={e[`p-${idx}-landmark`]}
                />
              </div>

              {/* Без контура: непрямоугольный кусок — стороны вручную (тихая опция). */}
              {!isWhole && (
                <>
                  <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-[17px] text-ink desk:text-[15px]">
                    {m.notRect}
                    <input
                      type="checkbox"
                      checked={!row.isRect}
                      onChange={(ev) => setPieceRect(id, !ev.target.checked)}
                      className={SWITCH}
                    />
                  </label>
                  {!row.isRect && !row.shape && (
                    <Field
                      id={`pSides-${idx}`}
                      inputMode="numeric"
                      label={m.sides}
                      suffix={c.cm}
                      placeholder={m.eg("118, 64, 95")}
                      value={row.sides}
                      onChange={setPiece(id, "sides")}
                      error={e[`p-${idx}-sidesMm`]}
                    />
                  )}
                  {/* Тендер T-18 — стороны и углы с живым чертежом. */}
                  {!row.isRect && (
                    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-[17px] text-ink desk:text-[15px]">
                      {shapeDict[locale].breakRow.byAngles}
                      <input
                        type="checkbox"
                        checked={row.shape !== undefined}
                        onChange={(ev) =>
                          updateRow(id, (prev) => ({
                            ...prev,
                            shape: ev.target.checked ? emptyDraft("poly") : undefined,
                          }))
                        }
                        className={SWITCH}
                      />
                    </label>
                  )}
                  {!row.isRect && row.shape && (
                    <ShapeEditor
                      value={row.shape}
                      idPrefix={`pShape-${idx}`}
                      allowRect={false}
                      error={e[`p-${idx}-shape`]}
                      onChange={(draft) => updateRow(id, (prev) => withShapeDraft(prev, draft))}
                    />
                  )}
                </>
              )}
            </div>
          </FormGroup>
        );
      })}
      <Button
        variant="ghost"
        onClick={addRow}
        className="w-full justify-start rounded-card bg-marble px-4"
      >
        {m.addPiece}
      </Button>
      {mode === "direct" && derived.k == null && rowIds.length > 1 && (
        <p className="-mt-4 px-4 text-[13px] text-ink-2">{m.eachPieceHint}</p>
      )}

      {/* TZ §5.6 — причина (AuditLog + экран успеха). */}
      <FormGroup>
        <Field id="breakCause" label={m.cause_} required error={e.breakCause}>
          <select
            id="breakCause"
            name="breakCause"
            className={inputClass}
            value={breakCause}
            onChange={(ev) => setBreakCause(ev.target.value)}
            required
            aria-invalid={e.breakCause ? true : undefined}
            aria-describedby={e.breakCause ? "breakCause-error" : undefined}
          >
            <option value="" disabled>
              {m.pickCause}
            </option>
            {BREAK_CAUSES.map((x) => (
              <option key={x.code} value={x.code}>
                {breakCauseLabel(x.code, locale)}
              </option>
            ))}
          </select>
        </Field>
        {breakCause === "OTHER" && (
          <div className="mt-3">
            <Field
              id="breakCauseNote"
              name="breakCauseNote"
              label={m.causeNote}
              placeholder={m.causeNotePlaceholder}
            />
          </div>
        )}
      </FormGroup>

      {/* ── Распил: часть ушла клиенту (только для плиты) ── */}
      {mode === "slab" && (
        <FormGroup blockClassName="py-2">
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-[17px] text-ink desk:text-[15px]">
            {m.soldPart}
            <input
              type="checkbox"
              name="soldPart"
              value="1"
              checked={soldPart}
              onChange={(ev) => setSoldPart(ev.target.checked)}
              className={SWITCH}
            />
          </label>
          {soldPart && (
            <div className="mt-3 flex flex-col gap-4">
              <Field
                id="soldCustomerName"
                name="soldCustomerName"
                label={<>{m.soldTo} <Req /></>}
                placeholder={m.soldToPlaceholder}
                error={e.soldCustomerName}
              />
              <Field
                id="soldPrice"
                name="soldPrice"
                inputMode="decimal"
                label={m.soldPrice}
                placeholder={m.eg("250")}
                error={e.soldPrice}
              />
            </div>
          )}
        </FormGroup>
      )}

      {/* Липкая нижняя панель — CTA под большим пальцем: телефон — над
          нижним меню, планшет — у края экрана, мышь — в потоке (U2). */}
      <div className={STICKY_CTA}>
        {confirming ? (
          <div className="flex w-full flex-col gap-3">
            <p className="text-[15px] font-medium text-ink">
              {mode === "slab" ? m.confirmSlab : m.confirmBatch}
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="lg"
                onClick={() => setConfirming(false)}
                className="shrink-0"
              >
                {c.back}
              </Button>
              <Button
                type="submit"
                size="lg"
                pending={pending}
                className="flex-1"
              >
                {pending ? m.writing : m.write}
              </Button>
            </div>
          </div>
        ) : (
          <Button
            type="button"
            size="lg"
            onClick={goConfirm}
            className="w-full"
          >
            {m.next}
          </Button>
        )}
      </div>
    </form>
    </div>
    <aside className="sticky top-6 hidden flex-col gap-4 xl:flex">
      <Card>
        <h2 className="text-base font-semibold text-ink">{m.summary}</h2>
        <dl className="mt-3 flex flex-col gap-3 text-sm">
          <div>
            <dt className="text-xs font-medium text-ink-2">{m.whatLabel}</dt>
            <dd className="mt-0.5 text-ink">
              {mode === "slab" ? m.slab : m.fromBatch}
              {summaryWhat ? (
                <span className="block font-mono text-sm">{summaryWhat}</span>
              ) : (
                <span className="block text-ink-2">{m.notChosen}</span>
              )}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-xs font-medium text-ink-2">{m.piecesTitle}</dt>
            <dd className="tnum text-ink">
              {rowIds.length}
              {rowIds.length > 0 && (
                <span className="text-ink-2">
                  {m.piecesSplit(summaryBroken, rowIds.length - summaryBroken)}
                </span>
              )}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-xs font-medium text-ink-2">{m.areaM2}</dt>
            <dd className="tnum text-ink">
              {summaryArea > 0 ? formatArea2(summaryArea) : "—"}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-xs font-medium text-ink-2">{m.cause_}</dt>
            <dd className="text-right text-ink">{summaryCause ?? "—"}</dd>
          </div>
        </dl>
      </Card>
    </aside>
    </div>
  );
}
