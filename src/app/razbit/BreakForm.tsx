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
import { formatArea2 } from "@/lib/dimensions";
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
import StonePickerField, { type StonePick } from "@/components/stone-picker/StonePickerField";
import { loadBreakBatch, loadBreakSlab } from "./source-actions";
import { cachedRead, withOfflineQueue } from "@/lib/offline/client";
import OfflineQueuedNotice from "@/components/OfflineQueuedNotice";
import { OFFLINE_LABEL_FIELD } from "@/lib/offline/outbox";
import { toast } from "@/components/ui/toast";
import offlineDict from "@/i18n/offline";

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
  /** Правка 42 — единственное место партии (иначе null): место куска по умолчанию. */
  location?: { block: string; landmark: string } | null;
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

/**
 * Предвыбор из ссылки (/razbit?slab=<id> с карточки плиты, ?batch=<id> с
 * карточки партии / узора / куска). Собирает сервер по правилам выбора камня
 * (resolveBreakPreselect) — чужой или недоступный id сюда не попадает.
 */
export type BreakInitial =
  | { mode: "slab"; pick: StonePick; info: SlabOption | null }
  | { mode: "direct"; pick: StonePick; info: BatchOption | null; patternId: string };

/** Толщина (см) → текст поля куска: «1,8». */
function thicknessText(t: number | null | undefined): string {
  return t == null ? "" : String(t).replace(".", ",");
}

/** Толщина, которую предвыбранный источник подставляет в первый кусок. */
function initialThickness(initial: BreakInitial | undefined): string {
  if (!initial || initial.mode !== "direct" || !initial.info) return "";
  const pats = initial.info.patterns ?? [];
  if (pats.length === 0) return thicknessText(initial.info.thicknessMm);
  return thicknessText(pats.find((p) => p.id === initial.patternId)?.thicknessMm);
}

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

export default function BreakForm({
  blocks = [],
  before,
  initialQuery,
  initial,
}: {
  blocks?: BlockOption[];
  /** Источник, выбранный ссылкой с карточки камня (?slab= / ?batch=). */
  initial?: BreakInitial;
  /** Запрос, с которым открывается выбор камня (?q= с карточки камня). */
  initialQuery?: string;
  /** Содержимое над формой (баннер успеха, фильтр) — вне <form>. */
  before?: ReactNode;
}) {
  const locale = useLocale();
  // Офлайн: бой без сети записывается на телефоне и уходит сама
  // (src/lib/offline/*); квитанция mutationId не даст записать его дважды.
  const [savedOffline, setSavedOffline] = useState(false);
  const breakAction = useMemo(
    () =>
      withOfflineQueue(submitBreak, {
        kind: "break",
        onQueued: () => setSavedOffline(true),
        onUnsaved: () => toast(offlineDict[locale].submitOffline, "danger"),
      }),
    [locale],
  );
  const [state, formAction, pending] = useActionState(breakAction, initialState);
  const m = razbit[locale];
  const c = common[locale];
  // Обычный случай на складе — бой из партии; выделенная плита — реже.
  const [mode, setModeRaw] = useState<BreakMode>(initial?.mode ?? "direct");
  const [soldPart, setSoldPart] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [mutationId] = useState(newMutationId);

  const initSlab = initial?.mode === "slab" ? initial : null;
  const initBatch = initial?.mode === "direct" ? initial : null;
  const [batchId, setBatchId] = useState(initBatch?.pick.unit?.id ?? "");
  const [batchPatternId, setBatchPatternId] = useState(initBatch?.patternId ?? "");
  const [slabId, setSlabId] = useState(initSlab?.pick.unit?.id ?? "");
  // Выбор — единый выбор камня; данные выбранного (карточка плиты, толщина,
  // узоры партии) дозагружаются по id. Ответ не про текущий выбор — игнор.
  const [slabPick, setSlabPick] = useState<StonePick | null>(initSlab?.pick ?? null);
  const [batchPick, setBatchPick] = useState<StonePick | null>(initBatch?.pick ?? null);
  const [slabInfo, setSlabInfo] = useState<SlabOption | null>(initSlab?.info ?? null);
  const [batchInfo, setBatchInfo] = useState<BatchOption | null>(initBatch?.info ?? null);
  const [breakCause, setBreakCause] = useState("");
  // Строки кусков — одним состоянием: ИИ-обрез меняет порядок и значения
  // разом, а ответ фото приходит асинхронно (функциональное обновление не
  // затрёт то, что складчик успел ввести за это время).
  const [pieceRows, setPieceRows] = useState<RowsState>(() => ({
    rowIds: [0],
    rows: { 0: { ...emptyPiece(), thickness: initialThickness(initial) } },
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

  const selectedSlab = slabInfo && slabInfo.id === slabId ? slabInfo : null;

  // Правка 42 — кусок лежит там же, где была плита (или единственное место партии), и той же толщины:
  // подставляем в пустые поля (менять можно как раньше).
  const fillPlace = (s: { block: string; landmark: string; thicknessMm?: number | null } | null | undefined) => {
    if (!s) return;
    const b = blocks.find((x) => x.letter === s.block);
    const lm = b && b.landmarks.includes(s.landmark) ? s.landmark : "";
    setRows((m) =>
      Object.fromEntries(
        Object.entries(m).map(([k, v]) => [
          k,
          {
            ...v,
            thickness: v.thickness.trim() || s.thicknessMm == null ? v.thickness : thicknessText(s.thicknessMm),
            ...(b && !v.block.trim() ? { block: b.letter, landmark: lm } : {}),
          },
        ]),
      ),
    );
  };
  // Предвыбранная плита (с карточки) — один раз при монтировании.
  const [slabFilled, setSlabFilled] = useState(false);
  if (!slabFilled && (initSlab?.info || initBatch?.info?.location)) {
    setSlabFilled(true);
    if (initSlab?.info) fillPlace(initSlab.info);
    else fillPlace({ ...initBatch!.info!.location!, thicknessMm: null });
  }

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

  const selectedBatch = batchInfo && batchInfo.id === batchId ? batchInfo : null;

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
  // Правка 42 — «Разбить» по умолчанию: фото + длина + ширина (+ место и
  // причина, без них бой не записать). Вид куска, толщина, площадь, ИИ-обрез,
  // несколько кусков и распил — под «Подробнее»; раскрывается само, если там
  // уже что-то есть или ошибка. Поля в DOM остаются (уходят на сервер как раньше).
  const [more, setMore] = useState(false);
  const hiddenError = Object.keys(e).some(
    (k) => /^p-\d+-(kind|thicknessMm|areaM2|sidesMm|shape)$/.test(k) || k === "soldCustomerName" || k === "soldPrice",
  );
  const forced =
    rowIds.length > 1 ||
    rowIds.some((id) => rows[id]?.cut !== undefined || rows[id]?.isRect === false || rows[id]?.kind === "OFFCUT") ||
    soldPart ||
    cut.sides.some((v) => v.trim() !== "") ||
    hiddenError;
  const showAll = more || forced;
  const adv = showAll ? "contents" : "hidden";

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
        : slabPick?.unit
          ? `${slabPick.type.name} · ${slabPick.unit.title}`
          : null
      : selectedBatch
        ? `${selectedBatch.stoneName} · ${selectedBatch.arrived}`
        : batchPick?.unit
          ? `${batchPick.type.name} · ${batchPick.unit.title}`
          : null;
  const summaryCause = BREAK_CAUSES.some((x) => x.code === breakCause)
    ? breakCauseLabel(breakCause, locale)
    : null;
  const queueLabel = [summaryWhat, summaryCause].filter(Boolean).join(" · ");

  if (savedOffline) {
    return (
      <div className="flex flex-col gap-4">
        {before}
        <OfflineQueuedNotice kind="break" label={queueLabel} />
      </div>
    );
  }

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
      data-offline-ok=""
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
      <input type="hidden" name={OFFLINE_LABEL_FIELD} value={queueLabel} />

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
            <>
          <Field id="slabId" label={m.slab} required error={e.slabId}>
            <input type="hidden" name="slabId" value={slabId} />
            <StonePickerField
              context="breakSlab"
              level="unit"
              id="slabId"
              placeholder={m.pickSlab}
              initialQuery={initialQuery}
              value={slabPick}
              onChange={(p) => {
                const id = p?.unit?.id ?? "";
                setSlabPick(p);
                setSlabId(id);
                if (id)
                  void cachedRead(`break:slab:${id}`, () => loadBreakSlab(id)).then((s) => {
                    setSlabInfo(s);
                    fillPlace(s);
                  }, () => undefined);
              }}
              invalid={Boolean(e.slabId)}
              describedBy={e.slabId ? "slabId-error" : undefined}
            />
          </Field>
          {/* Карточка плиты (фото, габарит, место) — в самом поле выбора;
              здесь остаётся только предупреждение о брони. */}
          {selectedSlab?.reserved && (
            <Badge variant="warning" className="mt-2 self-start">{m.reservedBadge}</Badge>
          )}
            </>
        ) : (
          <div className="flex flex-col gap-4">
            <Field id="batchId" label={m.batch} required error={e.batchId}>
              <input type="hidden" name="batchId" value={batchId} />
              <StonePickerField
                context="breakBatch"
                level="unit"
                id="batchId"
                placeholder={m.pickBatch}
                initialQuery={initialQuery}
                value={batchPick}
                onChange={(p) => {
                  const id = p?.unit?.id ?? "";
                  setBatchPick(p);
                  setBatchId(id);
                  setBatchPatternId("");
                  if (!id) return;
                  void cachedRead(`break:batch:${id}`, () => loadBreakBatch(id)).then(
                    (b) => {
                      setBatchInfo(b);
                      if (b?.location) fillPlace({ ...b.location, thicknessMm: null });
                      // ТЗ №19 B3 — толщина куска из партии (редактируемая).
                      if (b && !b.patterns?.length) fillThickness(b.thicknessMm ?? null);
                    },
                    () => undefined,
                  );
                }}
                invalid={Boolean(e.batchId)}
                describedBy={e.batchId ? "batchId-error" : undefined}
              />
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

      {showAll && photo.outline && (
        <FormGroup title={m.stepOutline}>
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

      {showAll && photo.outline && cut.sideIdx !== null && (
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

      {showAll && derived.k != null && (
        <FormGroup
          title={m.stepPieces}
          blockClassName="py-1"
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

              <div className={adv}>
              <SegmentedControl
                label={m.pieceKind(idx + 1)}
                value={row.kind}
                onChange={(kind) => updateRow(id, (prev) => ({ ...prev, kind }))}
                options={[
                  { value: "BROKEN", label: m.kindBroken },
                  { value: "OFFCUT", label: m.kindOffcut },
                ]}
              />
              </div>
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
                <div className={adv}>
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
                </div>
                {/* U2 — прямоугольник: площадь только чтение, на экране 2 знака
                    («0,76»), на сервер — как посчитана (3 знака). */}
                {row.isRect && <input type="hidden" name="pArea" value={row.area} />}
                <div className={adv}>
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
                </div>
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
                <div className={showAll ? "flex flex-col gap-4" : "hidden"}>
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
                </div>
              )}
            </div>
          </FormGroup>
        );
      })}
      {showAll && (
        <Button
          variant="ghost"
          onClick={addRow}
          className="w-full justify-start rounded-card bg-marble px-4"
        >
          {m.addPiece}
        </Button>
      )}
      {!forced && (
        <Button
          variant="ghost"
          onClick={() => setMore(!more)}
          aria-expanded={more}
          className="w-full justify-start whitespace-normal rounded-card px-4 text-left"
        >
          {more ? m.less : m.more}
        </Button>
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
      {mode === "slab" && showAll && (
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
