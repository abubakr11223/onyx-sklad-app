"use client";

import { intakeDraftHasData } from "./intake-draft";
// Форма приёмки партии (TZ §5.1, §6.3): партия целиком, без поимённых плит
// (ADR-004). Крупные touch-поля — складчик работает с телефона.
// C-pilot: разметка переведена на бренд-дизайн-систему (Button/Field/Card/Alert).
//
// BUG-01: поля КОНТРОЛИРУЕМЫЕ (value из state) — React 19 useActionState при
// возврате { errors } авто-сбрасывает только неконтролируемые input'ы; здесь
// значения живут в state и переживают ответ сервера. Валидация тем же чистым
// validateIntake прогоняется на КЛИЕНТЕ до отправки: невалидно ⇒ submit
// блокируется, ошибки показываются inline, фокус уходит на первое проблемное
// поле. Серверный submitIntake остаётся defense-in-depth (валидирует повторно
// и отдаёт ошибки уровня БД).
//
// U2 — порядок однородной партии: Вид → Размер → Количество → Место →
// «Принять партию». «Разные размеры…» — переключатель в карточке размера;
// дата, поставщик и фото свёрнуты в одну строку. Отправка — onSubmit +
// startTransition (не `action=`): иначе после ответа сервера с ошибкой
// React 19 сбрасывал форму, и выбранные блок/ориентир/вид слетали в «—».

import { AlertTriangleIcon, ChevronDownIcon } from "@/components/ui/Icons";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { submitIntake, type IntakeFormState } from "./actions";
import {
  parsePositiveInt,
  soleLocationPatternSlabs,
  validateIntake,
  validateIntakeStone,
  type IntakeErrors,
  type IntakeInput,
} from "@/lib/validators/intake";
import { STONE_APPLICATIONS } from "@/lib/stone-specs";
import { suggestApplications } from "@/lib/stone-applications";
import specsDict from "@/i18n/specs";
import razbitDict from "@/i18n/razbit";
import slabsDict from "@/i18n/slabs";
import { parseMutationId } from "@/lib/intake-receipt";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { FILE_INPUT, FormGroup, SUBGROUP, SWITCH, TOTAL_PILL } from "@/app/_components/ios-form";
import { Chip } from "@/components/ui/Badge";
import Field, { inputClass } from "@/components/ui/Field";
import Alert from "@/components/ui/Alert";
import { orderedErrorMessages } from "@/lib/form-errors";
import WarehouseLocationSelect from "@/components/WarehouseLocationSelect";
// Тендер ТЗ T-21 — поставщик из справочника и подсказка места.
import SupplierPicker, { type SupplierOption } from "./SupplierPicker";
import LocationSuggest from "./LocationSuggest";
import type { PlaceHints } from "@/lib/location-suggest";
import {
  autoAreaM2Text,
  formatArea2,
  formatThickness,
  parseThicknessCm,
  shareAreaM2,
} from "@/lib/dimensions";
import {
  autoAreaFromRowsText,
  encodeSlabSizesField,
  growSlabRows,
  MAX_SLAB_SIZE_ROWS,
  normalizeSlabSizes,
  parseSlabSizeRows,
  slabSizesText,
  visibleSlabRows,
  type SlabSizeRaw,
} from "@/lib/slab-sizes";
import { formatLocation } from "@/lib/locations";
import AreaHint from "./AreaHint";
import TrackSlabsToggle from "./TrackSlabsToggle";
import { STICKY_CTA } from "./sticky-cta";
import { formatMegabytes, photoSubmitBlock, usePhotoShrink } from "@/lib/client-image";
import { useLocale } from "@/lib/i18n/client";
import priemka from "@/i18n/priemka";
import common from "@/i18n/common";
import StonePickerField, { type StonePick } from "@/components/stone-picker/StonePickerField";
import { fetchPickerType } from "@/components/stone-picker/api";
import OfflineQueuedNotice from "@/components/OfflineQueuedNotice";
import { enqueueForm, isOffline } from "@/lib/offline/client";

/** W7-A2 — mint client mutationId (crypto.randomUUID when available). */
function newMutationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Fallback (non-secure): still unique enough for de-dupe key shape.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export interface StoneTypeOption {
  id: string;
  name: string;
  rockType: string;
}

const initialState: IntakeFormState = { errors: {} };

/** Значения одной локации (контролируемые поля строки). */
interface LocValues {
  block: string;
  landmark: string;
  slabsHere: string;
  areaHereM2: string;
  /**
   * ТЗ №18 §3 — «Что здесь»: id СТРОКИ узора (patRowIds), не индекс — строки
   * узоров добавляются/убираются, а id стабилен. "" = «весь приход».
   * В submit уходит индекс (buildInput пересчитывает по patRowIds).
   */
  pattern: string;
}
const emptyLoc = (): LocValues => ({
  block: "",
  landmark: "",
  slabsHere: "",
  areaHereM2: "",
  pattern: "",
});

/**
 * ТЗ №3 — значения одной узор-подгруппы (контролируемые поля строки).
 * ТЗ №19 A5 — lengthMm/widthMm/thicknessMm хранят САНТИМЕТРЫ (суффикс `Mm`
 * исторический; ключи оставлены ради совместимости офлайн-черновиков).
 */
interface PatValues {
  description: string;
  thicknessMm: string;
  lengthMm: string;
  widthMm: string;
  slabs: string;
  areaM2: string;
  /**
   * ТЗ №22 — "1" = м² введены руками (авто-расчёт не трогает). "" = м²
   * считаются сами из длина × ширина × плит. Нет поля (старый черновик) —
   * ручным считается непустое areaM2.
   */
  areaManual?: string;
  /**
   * W11-A — "1" = «Размер у каждой плиты свой»: вместо одного L×W строки
   * sizes (по одной на плиту). Нет поля (старый черновик) — один размер.
   */
  perSlab?: string;
  /** Строки размеров; лишние (плит стало меньше) хранятся, но не видны. */
  sizes?: SlabSizeRaw[];
}
const emptyPat = (): PatValues => ({
  description: "",
  thicknessMm: "",
  lengthMm: "",
  widthMm: "",
  slabs: "",
  areaM2: "",
  areaManual: "",
});

/** ТЗ №22 — м² узора: ручные, если складчик их правил, иначе L×W×плит. */
function patAreaManual(p: PatValues): boolean {
  return p.areaManual === undefined
    ? (p.areaM2 ?? "").trim() !== ""
    : p.areaManual === "1";
}
/** W11-A — у плит узора свои размеры. */
function patPerSlab(p: PatValues | undefined): boolean {
  return p?.perSlab === "1";
}
/** W11-A — строки размеров, которые видны и уходят на сервер (по числу плит). */
function patSizeRows(p: PatValues): SlabSizeRaw[] {
  return visibleSlabRows(p.sizes, p.slabs);
}
/** Авто-м² узора: сумма плит (свой размер) или плит × L × W. */
function patAutoArea(p: PatValues): string {
  return patPerSlab(p)
    ? autoAreaFromRowsText(patSizeRows(p))
    : autoAreaM2Text(p.lengthMm, p.widthMm, p.slabs);
}
function patAreaOf(p: PatValues): string {
  return patAreaManual(p) ? (p.areaM2 ?? "") : patAutoArea(p);
}

/**
 * «280×160» (без единицы) — для заголовка узора и «Что здесь»; "" — не
 * введено. W11-A — у плит свои размеры: «280×160, 278×158».
 */
function patSizeText(p: PatValues | undefined): string {
  if (p && patPerSlab(p)) {
    const sizes = parseSlabSizeRows(patSizeRows(p));
    if (sizes === null) return "";
    const mixed = normalizeSlabSizes(sizes);
    return mixed ? slabSizesText(mixed) : `${sizes[0].lengthMm}×${sizes[0].widthMm}`;
  }
  const l = (p?.lengthMm ?? "").trim();
  const w = (p?.widthMm ?? "").trim();
  return /^\d+$/.test(l) && /^\d+$/.test(w) ? `${l}×${w}` : "";
}

/**
 * G3 — узор заполнен (плиты, размер, м² есть): его карточку можно свернуть в
 * одну строку. Строгая проверка — validateIntake; здесь только «готово ли».
 */
function patComplete(p: PatValues | undefined): boolean {
  if (!p) return false;
  if (!/^\d+$/.test(p.slabs.trim()) || Number(p.slabs) <= 0) return false;
  if (patSizeText(p) === "") return false;
  if ((p.thicknessMm ?? "").trim() !== "" && parseThicknessCm(p.thicknessMm) === undefined) {
    return false;
  }
  return num(patAreaOf(p)) > 0;
}

/** G3 — значения «Отдельной плиты» (контролируемые поля карточки, см). */
interface SepValues {
  lengthMm: string;
  widthMm: string;
  thicknessMm: string;
  priceNote: string;
}
const emptySep = (): SepValues => ({
  lengthMm: "",
  widthMm: "",
  thicknessMm: "",
  priceNote: "",
});
/** Поля карточки отдельной плиты по порядку — для фокуса и баннера. */
const SEP_FIELDS = [
  ["length", "sepLength"],
  ["width", "sepWidth"],
  ["thickness", "sepThickness"],
  ["priceNote", "sepPriceNote"],
] as const;
/** м² отдельной плиты (длина × ширина), "" — размер не введён. */
function sepAreaText(s: SepValues | undefined): string {
  return s ? autoAreaM2Text(s.lengthMm, s.widthMm, "1") : "";
}
/** Карточка отдельной плиты заполнена (размер есть, толщина не кривая). */
function sepComplete(s: SepValues | undefined): boolean {
  if (!s || sepAreaText(s) === "") return false;
  return (s.thicknessMm ?? "").trim() === "" || parseThicknessCm(s.thicknessMm) !== undefined;
}

/**
 * Правка 43 — значения одного куска боя (см). Место у каждого куска своё:
 * новый кусок берёт место и толщину прошлого.
 */
interface PieceValues {
  lengthCm: string;
  widthCm: string;
  sides: string;
  thickness: string;
  area: string;
  block: string;
  landmark: string;
}
const emptyPiece = (): PieceValues => ({
  lengthCm: "",
  widthCm: "",
  sides: "",
  thickness: "",
  area: "",
  block: "",
  landmark: "",
});
/** Поля куска по порядку — для фокуса и баннера (ключ ошибки → id поля). */
const PIECE_FIELDS = [
  ["length", "pcLength"],
  ["width", "pcWidth"],
  ["sides", "pcSides"],
  ["thickness", "pcThickness"],
  ["area", "pcArea"],
  ["block", "locBlock"],
  ["landmark", "locLandmark"],
] as const;
/** Индекс WarehouseLocationSelect куска: id не пересекаются с местами партии. */
const PIECE_LOC_BASE = 1000;
/** id поля куска i (место — id селекта WarehouseLocationSelect). */
function pieceFieldId(dom: string, i: number): string {
  return dom.startsWith("loc") ? `${dom}-${PIECE_LOC_BASE + i}` : `${dom}-${i}`;
}

/** Число из поля формы («12,5» → 12.5); NaN — пусто/мусор. */
function num(raw: string): number {
  return Number.parseFloat((raw ?? "").replace(",", "."));
}

/** Поля узора по порядку в карточке — для фокуса и порядка баннера. */
const PAT_FIELDS = [
  ["description", "patDescription"],
  ["length", "patLength"],
  ["width", "patWidth"],
  ["thickness", "patThickness"],
  ["slabs", "patSlabs"],
  ["area", "patArea"],
] as const;

// Ошибка-ключ локации → id DOM-элемента строки (для перевода фокуса).
const LOC_FIELD_ID: Record<keyof LocValues, (i: number) => string> = {
  block: (i) => `locBlock-${i}`,
  landmark: (i) => `locLandmark-${i}`,
  pattern: (i) => `locPattern-${i}`,
  slabsHere: (i) => `locSlabsHere-${i}`,
  areaHereM2: (i) => `locAreaHereM2-${i}`,
};

/** «2026-12-05» → «05.12.2026» (как дата в списке партий). */
function isoToRuDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

/** Звёздочка «обязательное поле». */
function Req() {
  return <span className="text-carnelian">*</span>;
}

/** Номер шага в заголовке блока формы (ТЗ №20 §8: «1 · Вид»). */
function Step({ n }: { n: number }) {
  return <span className="tnum mr-1.5 font-mono text-ink-2" aria-hidden="true">{n} ·</span>;
}

/** Кросс-полевая ошибка (не привязана к одному input — quantity/locations). */
function CrossError({ msg }: { msg?: string }) {
  if (!msg) return null;
  return <p className="text-sm font-medium text-carnelian">{msg}</p>;
}

export default function IntakeForm({
  stoneTypes = [],
  defaultDate,
  blocks = [],
  canSeePrices = false,
  suppliers = [],
  placeHints,
  rockTypes = [],
}: {
  /** Виды, известные вызывающему (имя без запроса); выбор — единый выбор камня. */
  stoneTypes?: StoneTypeOption[];
  defaultDate: string;
  // ТЗ №6 §5.4 — сетка склада для подсказок блока/ориентира (datalist).
  blocks?: { letter: string; landmarks: string[] }[];
  /**
   * W6-C: базовая цена на «Новом виде» — только canSeePrices (OWNER/MANAGER).
   * WAREHOUSE цен не видит (§3); сервер тоже игнорирует поле без этого флага.
   */
  canSeePrices?: boolean;
  /** Тендер ТЗ T-21 — справочник поставщиков (не в архиве). */
  suppliers?: SupplierOption[];
  /** Тендер ТЗ T-21 — где уже лежит камень / где есть место. */
  placeHints?: PlaceHints;
  /** Правка 37 — справочник пород (+ породы из базы) для нового вида. */
  rockTypes?: string[];
}) {
  const [state, formAction, pending] = useActionState(submitIntake, initialState);
  // W10-A — фото ужимаются в браузере сразу после выбора (лимит запроса).
  const { shrinking, onPhotoChange } = usePhotoShrink();
  const locale = useLocale();
  const tr = priemka[locale];
  const co = common[locale];
  const ck = tr.chk;
  const spc = specsDict[locale];
  const [isNewType, setIsNewType] = useState(false);
  // Выбранный вид (имя, фото) — для поля и сводки; в форму уходит
  // values.stoneTypeId (он же живёт в черновике).
  const [pickedStone, setPickedStone] = useState<StonePick | null>(null);
  const [rowIds, setRowIds] = useState<number[]>([0]);
  const nextRowId = useRef(1);

  // ── Контролируемые значения формы (переживают авто-сброс React) ──
  const [values, setValues] = useState({
    stoneTypeId: "",
    newName: "",
    newRockType: "",
    newColor: "",
    newDescription: "",
    newBasePrice: "",
    slabsTotal: "",
    areaTotalM2: "",
    // ТЗ №22 — "1" = площадь партии введена руками; "" = считается сама.
    areaManual: "",
    lengthMm: "",
    widthMm: "",
    thicknessMm: "",
    supplierNote: "",
    arrivedAt: defaultDate,
  });
  const [locs, setLocs] = useState<Record<number, LocValues>>({ 0: emptyLoc() });

  // ── ТЗ №3 — узоры в партии (подгруппы) ──
  const [patternsEnabled, setPatternsEnabled] = useState(false);
  const [patRowIds, setPatRowIds] = useState<number[]>([0]);
  const nextPatId = useRef(1);
  const [pats, setPats] = useState<Record<number, PatValues>>({ 0: emptyPat() });

  // ── G3 — «Отдельная плита» (дорогая / нестандартная, поштучно) ──
  const [sepRowIds, setSepRowIds] = useState<number[]>([]);
  const nextSepId = useRef(1);
  const [seps, setSeps] = useState<Record<number, SepValues>>({});
  // G3 — свёрнутые карточки узоров («p-<id>») и отдельных плит («s-<id>»).
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  // ── Правка 43 — что пришло: плиты или уже разбитый камень (бой) ──
  const [mode, setMode] = useState<"slabs" | "pieces">("slabs");
  const [pieceRowIds, setPieceRowIds] = useState<number[]>([0]);
  const nextPieceId = useRef(1);
  const [pcs, setPcs] = useState<Record<number, PieceValues>>({ 0: emptyPiece() });
  const [pcPhotoOpen, setPcPhotoOpen] = useState<Record<number, boolean>>({});

  // ── Правка 9 — «Применение» нового вида: галочки по породе, человек
  // проверяет. Тронул чип руками — смена породы его выбор не перетирает.
  const [newApps, setNewApps] = useState<string[]>([]);
  const [appsTouched, setAppsTouched] = useState(false);
  // Правка 37 — порода из справочника; «Другая…» — своя строкой.
  const [rockOther, setRockOther] = useState(false);

  // ── T-17 / правка 44 — поштучно и «есть сломанные углы» ──
  const [trackOn, setTrackOn] = useState(false);
  const [cornersOn, setCornersOn] = useState(false);

  // Ошибки клиентской валидации; null = клиент не блокировал, показываем серверные.
  const [clientErrors, setClientErrors] = useState<IntakeErrors | null>(null);
  // Вид из черновика приходит одним id — имя берём из известных видов или
  // дозапрашиваем; пока его нет, поле просит выбрать, id в форме сохранён.
  const knownStone = stoneTypes.find((st) => st.id === values.stoneTypeId);
  const stonePick: StonePick | null =
    values.stoneTypeId === ""
      ? null
      : pickedStone?.type.id === values.stoneTypeId
        ? pickedStone
        : knownStone
          ? { type: { ...knownStone, photoId: null }, unit: null }
          : null;
  const stoneToLoad = values.stoneTypeId !== "" && !stonePick ? values.stoneTypeId : "";
  useEffect(() => {
    if (!stoneToLoad) return;
    const ac = new AbortController();
    fetchPickerType("intake", stoneToLoad, ac.signal)
      .then((type) => {
        if (type) setPickedStone({ type, unit: null });
      })
      .catch(() => {});
    return () => ac.abort();
  }, [stoneToLoad]);

  const e = clientErrors ?? state.errors;

  // §7/§8 — офлайн-черновик: приёмка не теряется при слабой связи. Значения
  // формы сохраняются в localStorage; при обрыве связи submit не уходит (данные
  // остаются черновиком), при возврате на страницу — восстанавливаются.
  //
  // W7-A2 mutationId rotation rule:
  //  • Mint once per logical intake (restore from draft if present).
  //  • KEEP across validation errors, offline block, online auto-resubmit.
  //  • ROTATE only when starting a new logical intake: success (?ok=1 clears
  //    draft + new id) or explicit clearDraft (full reload).
  // Rotating on every submit would defeat de-dupe; never rotating would make
  // two real intakes share one id after success.
  const DRAFT_KEY = "onyx-intake-draft-v1";
  const [offlineMsg, setOfflineMsg] = useState<string | null>(null);
  // Приёмка записана в офлайн-очередь — вместо формы «Сохранено на телефоне».
  const [queuedLabel, setQueuedLabel] = useState<string | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);
  // U2 — «Дата, поставщик, фото» свёрнуты в одну строку (дата = сегодня).
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Для восстановления черновика при монтировании (эффект без зависимостей).
  const defaultDateRef = useRef(defaultDate);
  const detailsShown = detailsOpen || Boolean(e.arrivedAt);
  // Mint once per mount; restore may overwrite. Not in save-effect deps —
  // otherwise empty mount would write a draft (breaks hydrated-gate tests).
  const [mutationId, setMutationId] = useState(newMutationId);
  // BUG-08 + W2-B-FIX: gate — useRef (state emas!).
  // Sabab: setHydrated(true) save effect deps orqali qayta ishga tushib
  // ?ok=1 / bo'sh tashrifda default formani draft qilib QAYTA yozardi.
  // Ref flip re-render bermaydi → save faqat values o'zgaganda (restore
  // setState yoki user input) yozadi. Eski pre-W2-B xulq.
  // setState effect body da SINXRON emas → queueMicrotask (set-state-in-effect).
  const draftReady = useRef(false);

  // Сохраняем черновик при каждом изменении (но не раньше restore gate).
  // mutationId is bundled into the payload but NOT a dep: rotating id alone
  // must not create an empty draft (W2-B-FIX gate).
  useEffect(() => {
    if (!draftReady.current) return;
    try {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          values,
          // W3-T6 — режим «Из каталога / Новый вид» тоже в черновике: без него
          // restore показывал каталог, поля нового вида были скрыты, и складчик
          // думал, что черновик потерял данные (live 2026-08-28).
          isNewType,
          locs,
          rowIds,
          patternsEnabled,
          patRowIds,
          pats,
          sepRowIds,
          seps,
          // Правки 43 / 9 / 44 — бой, применение, поштучно / углы.
          mode,
          pieceRowIds,
          pcs,
          newApps,
          appsTouched,
          rockOther,
          trackOn,
          cornersOn,
          mutationId,
        }),
      );
    } catch {
      /* localStorage может быть недоступен — не критично */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mutationId intentionally omitted (see comment above)
  }, [
    values,
    isNewType,
    locs,
    rowIds,
    patternsEnabled,
    patRowIds,
    pats,
    sepRowIds,
    seps,
    mode,
    pieceRowIds,
    pcs,
    newApps,
    appsTouched,
    rockOther,
    trackOn,
    cornersOn,
  ]);

  // При монтировании: успех (?ok=1) → чистим черновик; иначе — восстанавливаем.
  // Microtask: setState sync effect emas. finally: draftReady=true (ref).
  // - restore: setStates → re-render → save tiklangan qiymatni yozadi
  // - ok=1 / no-draft: form values unchanged → save effect does not re-fire
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const sp = new URLSearchParams(window.location.search);
        if (sp.get("ok") === "1") {
          localStorage.removeItem(DRAFT_KEY);
          // New logical intake after success — mint fresh id (values unchanged
          // so save effect will not write an empty draft).
          if (!cancelled) setMutationId(newMutationId());
          return;
        }
        const raw = localStorage.getItem(DRAFT_KEY);
        if (!raw) return;
        // Пустой черновик (только переключили «Новый вид» и т.п.) — не
        // восстанавливаем и не пугаем баннером: удаляем молча.
        if (!intakeDraftHasData(JSON.parse(raw), defaultDateRef.current)) {
          localStorage.removeItem(DRAFT_KEY);
          return;
        }
        const d = JSON.parse(raw) as {
          // Partial: старые черновики не содержат полей, добавленных позже
          // (newDescription, newBasePrice, размеры…) — см. merge ниже.
          values?: Partial<typeof values>;
          isNewType?: boolean;
          locs?: typeof locs;
          rowIds?: number[];
          patternsEnabled?: boolean;
          patRowIds?: number[];
          pats?: typeof pats;
          sepRowIds?: number[];
          seps?: typeof seps;
          mode?: string;
          pieceRowIds?: number[];
          pcs?: typeof pcs;
          newApps?: string[];
          appsTouched?: boolean;
          rockOther?: boolean;
          trackOn?: boolean;
          cornersOn?: boolean;
          mutationId?: string;
        };
        // BUG-01: МЕРЖ поверх дефолтов, не замена. Черновик, записанный старой
        // версией формы, не содержит полей, добавленных позже (newDescription,
        // newBasePrice, размеры) — при замене они стали бы undefined, input'ы
        // превратились бы в НЕконтролируемые, и ответ submitIntake с { errors }
        // авто-сбросил бы введённое складчиком. Явный arrivedAt из черновика
        // по-прежнему побеждает; отсутствующий — остаётся defaultDate.
        if (d.values) {
          // U2 — в черновике есть поставщик или своя дата → строка
          // «Дата, поставщик, фото» открыта: введённое видно сразу.
          if (
            (d.values.supplierNote ?? "").trim() !== "" ||
            (d.values.arrivedAt !== undefined &&
              d.values.arrivedAt !== defaultDateRef.current)
          ) {
            setDetailsOpen(true);
          }
          // ТЗ №22 — черновик до авто-площади: введённая площадь = ручная.
          const legacyManual =
            d.values.areaManual === undefined &&
            (d.values.areaTotalM2 ?? "").trim() !== "";
          setValues((v) => ({
            ...v,
            ...d.values,
            ...(legacyManual ? { areaManual: "1" } : {}),
          }));
        }
        // W3-T6 — восстанавливаем режим «Новый вид». Старый черновик без поля:
        // если заполнено название нового вида (а каталожный вид не выбран) —
        // это явно был режим «Новый вид», включаем его, чтобы поля были видны.
        if (typeof d.isNewType === "boolean") {
          setIsNewType(d.isNewType);
        } else if (
          d.values &&
          typeof d.values.newName === "string" &&
          d.values.newName.trim() !== "" &&
          !d.values.stoneTypeId
        ) {
          setIsNewType(true);
        }
        if (d.locs) setLocs(d.locs);
        if (Array.isArray(d.rowIds) && d.rowIds.length) {
          setRowIds(d.rowIds);
          nextRowId.current = Math.max(...d.rowIds) + 1;
        }
        if (typeof d.patternsEnabled === "boolean") {
          setPatternsEnabled(d.patternsEnabled);
        }
        if (Array.isArray(d.patRowIds) && d.patRowIds.length) {
          setPatRowIds(d.patRowIds);
          nextPatId.current = Math.max(...d.patRowIds) + 1;
        }
        if (d.pats) setPats(d.pats);
        // G3 — отдельные плиты из черновика (фото не хранится — выбирают заново).
        if (Array.isArray(d.sepRowIds) && d.sepRowIds.length && d.seps) {
          const sepsD = d.seps;
          setSepRowIds(d.sepRowIds);
          setSeps(sepsD);
          nextSepId.current = Math.max(...d.sepRowIds) + 1;
        }
        // G3 — заполненные карточки черновика — свёрнутыми строками.
        {
          const restored: Record<string, boolean> = {};
          if (d.patternsEnabled && Array.isArray(d.patRowIds) && d.patRowIds.length > 1) {
            for (const id of d.patRowIds) {
              if (patComplete(d.pats?.[id])) restored[`p-${id}`] = true;
            }
          }
          for (const id of d.sepRowIds ?? []) {
            if (sepComplete(d.seps?.[id])) restored[`s-${id}`] = true;
          }
          setCollapsed(restored);
        }
        // Правки 43 / 9 / 44.
        if (d.mode === "pieces") setMode("pieces");
        if (Array.isArray(d.pieceRowIds) && d.pieceRowIds.length && d.pcs) {
          const pcsD = d.pcs;
          setPieceRowIds(d.pieceRowIds);
          setPcs(pcsD);
          nextPieceId.current = Math.max(...d.pieceRowIds) + 1;
        }
        if (Array.isArray(d.newApps)) {
          setNewApps(d.newApps.filter((a) => typeof a === "string"));
        }
        if (d.appsTouched === true) setAppsTouched(true);
        if (d.rockOther === true) setRockOther(true);
        if (d.trackOn === true) setTrackOn(true);
        if (d.cornersOn === true) setCornersOn(true);
        const restoredId = parseMutationId(d.mutationId ?? null);
        if (restoredId) setMutationId(restoredId);
        setDraftRestored(true);
      } catch {
        /* битый черновик — игнорируем */
      } finally {
        // Ref — re-render yo'q. Save effect faqat values o'zgaganda ishlaydi.
        if (!cancelled) draftReady.current = true;
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const clearDraft = () => {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* noop */
    }
    setDraftRestored(false);
    window.location.href = "/priemka";
  };

  // §7/§8 — связь появилась, а был отложенный офлайн-submit → отправляем сами.
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const onOnline = () => {
      if (offlineMsg) {
        setOfflineMsg(null);
        formRef.current?.requestSubmit();
      }
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [offlineMsg]);

  const setField =
    (key: keyof typeof values) =>
    (
      ev: React.ChangeEvent<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >,
    ) =>
      setValues((v) => ({ ...v, [key]: ev.target.value }));
  const setLoc =
    (id: number, key: keyof LocValues) =>
    (ev: React.ChangeEvent<HTMLInputElement>) =>
      setLocs((m) => ({ ...m, [id]: { ...m[id], [key]: ev.target.value } }));

  /** ТЗ №17 §6 — то же, но значением (селекты локации отдают строку). */
  const setLocValue = (id: number, key: keyof LocValues) => (value: string) =>
    setLocs((m) => ({ ...m, [id]: { ...m[id], [key]: value } }));

  /**
   * Смена блока обнуляет ориентир: «ориентир 5» в блоке A1 и в B2 — разные
   * места, и оставленный номер молча записал бы камень не туда.
   */
  const setLocBlock = (id: number) => (value: string) =>
    setLocs((m) => ({ ...m, [id]: { ...m[id], block: value, landmark: "" } }));

  const addRow = () => {
    const id = nextRowId.current++;
    setRowIds((ids) => [...ids, id]);
    setLocs((m) => ({ ...m, [id]: emptyLoc() }));
  };
  const removeRow = (id: number) => {
    // Последнюю строку не удаляем; locs чистим только когда строка реально ушла.
    if (rowIds.length <= 1) return;
    setRowIds((ids) => ids.filter((x) => x !== id));
    setLocs((m) => {
      const next = { ...m };
      delete next[id];
      return next;
    });
  };

  // ── Узор-подгруппы: контроль строк (как локации) ──
  const setPat =
    (id: number, key: keyof PatValues) =>
    (ev: React.ChangeEvent<HTMLInputElement>) =>
      setPats((m) => ({ ...m, [id]: { ...m[id], [key]: ev.target.value } }));
  /** ТЗ №22 — правка м² узора руками отключает авто-расчёт этой строки. */
  const setPatArea = (id: number) => (ev: React.ChangeEvent<HTMLInputElement>) =>
    setPats((m) => ({
      ...m,
      // ТЗ №22 A3 — очистили поле → снова «Авто».
      [id]: {
        ...m[id],
        areaM2: ev.target.value,
        areaManual: ev.target.value.trim() === "" ? "" : "1",
      },
    }));
  /** «Пересчитать» — вернуть м² узора к L×W×плит. */
  const resetPatArea = (id: number) =>
    setPats((m) => ({ ...m, [id]: { ...m[id], areaM2: "", areaManual: "" } }));

  // ── W11-A — «Размер у каждой плиты свой» ──
  /** Плит узора: при своих размерах строк становится столько же. */
  const setPatSlabs = (id: number) => (ev: React.ChangeEvent<HTMLInputElement>) => {
    const raw = ev.target.value;
    setPats((m) => {
      const p = m[id] ?? emptyPat();
      const n = /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : 0;
      const sizes = patPerSlab(p) && n > 0 ? growSlabRows(p.sizes ?? [], n) : p.sizes;
      return { ...m, [id]: { ...p, slabs: raw, sizes } };
    });
  };
  /** «+ Добавить плиту»: ещё одна строка размера (копия последней), плит +1. */
  const addPatSlab = (id: number) =>
    setPats((m) => {
      const p = m[id] ?? emptyPat();
      const n0 = /^\d+$/.test(p.slabs.trim()) ? Number(p.slabs.trim()) : 0;
      const n = Math.min(n0 + 1, MAX_SLAB_SIZE_ROWS);
      const stored = p.sizes ?? [];
      const sizes = stored.length >= n ? stored : growSlabRows(patSizeRows(p), n);
      return { ...m, [id]: { ...p, slabs: String(n), sizes } };
    });
  /**
   * Включить: один L×W → по строке на плиту (копии размера — правят пару см).
   * Плит не указано → 2 (пара — самый частый случай). Выключить: размер
   * узора = первая плита.
   */
  const togglePerSlab = (id: number, on: boolean) =>
    setPats((m) => {
      const p = m[id] ?? emptyPat();
      if (!on) {
        const first = patSizeRows(p)[0];
        return {
          ...m,
          [id]: {
            ...p,
            perSlab: "",
            lengthMm: first?.lengthMm ?? p.lengthMm,
            widthMm: first?.widthMm ?? p.widthMm,
          },
        };
      }
      const n0 = /^\d+$/.test(p.slabs.trim()) ? Number(p.slabs.trim()) : 0;
      const n = n0 > 0 ? n0 : 2;
      return {
        ...m,
        [id]: {
          ...p,
          perSlab: "1",
          slabs: n0 > 0 ? p.slabs : "2",
          sizes: growSlabRows([{ lengthMm: p.lengthMm, widthMm: p.widthMm }], n),
        },
      };
    });
  /**
   * W11-A — однородная партия → один узор со своим размером у каждой плиты:
   * размер, толщина и плиты переезжают в первый узор (ничего не набирать
   * заново). Остальные узоры, если уже были, не трогаем.
   */
  const startPerSlabFromUniform = () => {
    const id = patRowIds[0];
    const p = pats[id] ?? emptyPat();
    const n0 = /^\d+$/.test(values.slabsTotal.trim()) ? Number(values.slabsTotal.trim()) : 0;
    const slabs = n0 > 0 ? values.slabsTotal.trim() : p.slabs.trim() || "2";
    const lengthMm = values.lengthMm || p.lengthMm;
    const widthMm = values.widthMm || p.widthMm;
    setPats((m) => ({
      ...m,
      [id]: {
        ...p,
        lengthMm,
        widthMm,
        thicknessMm: values.thicknessMm || p.thicknessMm,
        slabs,
        perSlab: "1",
        sizes: growSlabRows([{ lengthMm, widthMm }], Number(slabs) || 2),
      },
    }));
    setPatternsEnabled(true);
  };
  const setPatSize =
    (id: number, j: number, key: keyof SlabSizeRaw) =>
    (ev: React.ChangeEvent<HTMLInputElement>) => {
      const v = ev.target.value;
      setPats((m) => {
        const p = m[id] ?? emptyPat();
        const sizes = [...(p.sizes ?? [])];
        sizes[j] = { ...(sizes[j] ?? { lengthMm: "", widthMm: "" }), [key]: v };
        return { ...m, [id]: { ...p, sizes } };
      });
    };

  // W7-A — «+ Ещё узор» берёт толщину и размер предыдущего узора (чаще всего
  // они те же); плиты, описание и фото — свои у каждого узора.
  const addPat = () => {
    const id = nextPatId.current++;
    const prev = pats[patRowIds[patRowIds.length - 1]];
    // G3 — заполненные узоры сворачиваются в строку: список не растёт стеной.
    collapseDone();
    // W11-A — у прошлого узора свои размеры плит → берём размер первой плиты.
    const prevFirst = prev && patPerSlab(prev) ? patSizeRows(prev)[0] : undefined;
    setPatRowIds((ids) => [...ids, id]);
    setPats((m) => ({
      ...m,
      [id]: {
        ...emptyPat(),
        thicknessMm: prev?.thicknessMm ?? "",
        lengthMm: prevFirst?.lengthMm ?? prev?.lengthMm ?? "",
        widthMm: prevFirst?.widthMm ?? prev?.widthMm ?? "",
      },
    }));
  };
  /** G3 — свернуть все заполненные карточки (узоры и отдельные плиты). */
  const collapseDone = () =>
    setCollapsed((c) => {
      const next = { ...c };
      for (const pid of patRowIds) if (patComplete(pats[pid])) next[`p-${pid}`] = true;
      for (const sid of sepRowIds) if (sepComplete(seps[sid])) next[`s-${sid}`] = true;
      return next;
    });
  const setCardCollapsed = (key: string, value: boolean) =>
    setCollapsed((c) => ({ ...c, [key]: value }));

  // ── G3 — отдельные плиты: строки как у узоров ──
  const setSep =
    (id: number, key: keyof SepValues) =>
    (ev: React.ChangeEvent<HTMLInputElement>) =>
      setSeps((m) => ({ ...m, [id]: { ...(m[id] ?? emptySep()), [key]: ev.target.value } }));
  /** Новая плита берёт толщину партии (или прошлой отдельной плиты). */
  const addSep = () => {
    const id = nextSepId.current++;
    const prev = seps[sepRowIds[sepRowIds.length - 1]];
    const thick =
      prev?.thicknessMm ||
      (patternsEnabled ? (pats[patRowIds[0]]?.thicknessMm ?? "") : values.thicknessMm);
    collapseDone();
    setSepRowIds((ids) => [...ids, id]);
    setSeps((m) => ({ ...m, [id]: { ...emptySep(), thicknessMm: thick } }));
  };
  const removeSep = (id: number) => {
    setSepRowIds((ids) => ids.filter((x) => x !== id));
    setSeps((m) => {
      const next = { ...m };
      delete next[id];
      return next;
    });
  };
  const [sepPhotoOpen, setSepPhotoOpen] = useState<Record<number, boolean>>({});

  // W7-A — фото узора свёрнуто в кнопку «+ Фото» (карточка узора короче).
  const [photoOpen, setPhotoOpen] = useState<Record<number, boolean>>({});
  const removePat = (id: number) => {
    if (patRowIds.length <= 1) return;
    setPatRowIds((ids) => ids.filter((x) => x !== id));
    setPats((m) => {
      const next = { ...m };
      delete next[id];
      return next;
    });
  };

  // ── Правка 43 — куски боя ──
  const setPc =
    (id: number, key: keyof PieceValues) =>
    (ev: React.ChangeEvent<HTMLInputElement>) =>
      setPcs((m) => ({ ...m, [id]: { ...(m[id] ?? emptyPiece()), [key]: ev.target.value } }));
  const setPcValue = (id: number, key: keyof PieceValues) => (value: string) =>
    setPcs((m) => ({ ...m, [id]: { ...(m[id] ?? emptyPiece()), [key]: value } }));
  /** Смена блока куска обнуляет ориентир (как у мест партии). */
  const setPcBlock = (id: number) => (value: string) =>
    setPcs((m) => ({ ...m, [id]: { ...(m[id] ?? emptyPiece()), block: value, landmark: "" } }));
  /** Новый кусок берёт толщину и место прошлого: бой обычно лежит вместе. */
  const addPiece = () => {
    const id = nextPieceId.current++;
    const prev = pcs[pieceRowIds[pieceRowIds.length - 1]];
    setPieceRowIds((ids) => [...ids, id]);
    setPcs((m) => ({
      ...m,
      [id]: {
        ...emptyPiece(),
        thickness: prev?.thickness ?? "",
        block: prev?.block ?? "",
        landmark: prev?.landmark ?? "",
      },
    }));
  };
  const removePiece = (id: number) => {
    if (pieceRowIds.length <= 1) return;
    setPieceRowIds((ids) => ids.filter((x) => x !== id));
    setPcs((m) => {
      const next = { ...m };
      delete next[id];
      return next;
    });
  };
  /** м² куска: введённая или длина × ширина (как посчитает сервер). */
  const pieceAreaText = (p: PieceValues | undefined): string =>
    p ? (p.area.trim() !== "" ? p.area.trim() : autoAreaM2Text(p.lengthCm, p.widthCm, "1")) : "";
  const pieceTotals = pieceRowIds.reduce(
    (acc, id) => {
      const a = num(pieceAreaText(pcs[id]));
      return { n: acc.n + 1, area: acc.area + (Number.isFinite(a) ? a : 0) };
    },
    { n: 0, area: 0 },
  );

  // ── Правка 9 — порода → «Применение» (пока человек не тронул чипы) ──
  const setRock = (rock: string) => {
    setValues((v) => ({ ...v, newRockType: rock }));
    if (!appsTouched) setNewApps(suggestApplications(rock));
  };
  const toggleApp = (code: string) => {
    setAppsTouched(true);
    setNewApps((a) =>
      a.includes(code)
        ? a.filter((x) => x !== code)
        : STONE_APPLICATIONS.filter((x) => x === code || a.includes(x)),
    );
  };

  // Живой ИТОГО по узорам (подсказка; строгая проверка — в validateIntake).
  const patTotals = patRowIds.reduce(
    (acc, id) => {
      const p = pats[id] ?? emptyPat();
      const s = Number.parseInt(p.slabs, 10);
      const a = Number.parseFloat(patAreaOf(p).replace(",", "."));
      return {
        slabs: acc.slabs + (Number.isFinite(s) ? s : 0),
        area: acc.area + (Number.isFinite(a) ? a : 0),
      };
    },
    { slabs: 0, area: 0 },
  );

  // ТЗ №19 A1 — с узорами «Плит» и «Площадь» партии = ИТОГО по узорам
  // (только чтение). Без узоров — ручной ввод, как раньше. Сервер считает
  // итог сам (validateIntake), эти строки — показ и hidden-значения формы.
  const patTotalArea = Math.round(patTotals.area * 1000) / 1000;
  // G3 — отдельные плиты: сколько и сколько м² (для итога в «Количестве»).
  const sepTotals = sepRowIds.reduce(
    (acc, id) => {
      const a = num(sepAreaText(seps[id]));
      return { n: acc.n + 1, area: acc.area + (Number.isFinite(a) ? a : 0) };
    },
    { n: 0, area: 0 },
  );
  const effSlabsTotal = patternsEnabled
    ? patTotals.slabs > 0
      ? String(patTotals.slabs)
      : ""
    : values.slabsTotal;
  // ТЗ №22 — без узоров площадь считается сама (длина × ширина × плит), но
  // только когда все три заполнены; ручная правка побеждает до «Пересчитать».
  const autoArea = autoAreaM2Text(values.lengthMm, values.widthMm, values.slabsTotal);
  const areaManual = values.areaManual === "1";
  const effAreaTotal = patternsEnabled
    ? patTotalArea > 0
      ? formatArea2(patTotalArea)
      : ""
    : areaManual
      ? values.areaTotalM2
      : autoArea;

  // ТЗ №19 A2 — «Плит здесь» из узора: узор выбран ровно в одной строке →
  // весь узор лежит здесь. Ключ строки — id строки узора (patRowIds).
  const locPatternKeys = rowIds.map((rid) =>
    patternsEnabled ? (locs[rid]?.pattern ?? "") : "",
  );
  const patSlabsOf = (key: string): number | null => {
    const raw = pats[Number(key)]?.slabs ?? "";
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const autoSlabsAt = (idx: number): number | null =>
    soleLocationPatternSlabs(locPatternKeys, idx, patSlabsOf);
  /** Плит в строке с учётом подстановок (как считает сервер). */
  const effectiveLocSlabs = (loc: LocValues, idx: number): number => {
    const n = Number.parseInt(loc.slabsHere, 10);
    if (Number.isFinite(n)) return n;
    const auto = autoSlabsAt(idx);
    if (auto !== null) return auto;
    // ТЗ №18 (ориентир) §5 — единственная строка «весь приход» = вся партия.
    if (rowIds.length === 1 && (!patternsEnabled || loc.pattern === "")) {
      const t = Number.parseInt(effSlabsTotal, 10);
      return Number.isFinite(t) ? t : 0;
    }
    return 0;
  };

  /**
   * ТЗ №19 A2 — выбор узора в строке локации. Пустое «Плит здесь» (или
   * значение, подставленное прошлым узором) заполняется числом плит узора,
   * если узор лежит только в этой строке. Ручной ввод не трогаем.
   */
  const choosePattern = (id: number, idx: number) => (value: string) =>
    setLocs((m) => {
      const row = m[id] ?? emptyLoc();
      const keys = rowIds.map((rid) =>
        rid === id ? value : (m[rid]?.pattern ?? ""),
      );
      const cur = row.slabsHere.trim();
      const prevAuto = row.pattern !== "" ? patSlabsOf(row.pattern) : null;
      const wasAuto =
        cur === "" || (prevAuto !== null && cur === String(prevAuto));
      const auto = soleLocationPatternSlabs(keys, idx, patSlabsOf);
      return {
        ...m,
        [id]: {
          ...row,
          pattern: value,
          slabsHere: wasAuto ? (auto !== null ? String(auto) : "") : row.slabsHere,
        },
      };
    });

  // Собираем вход валидатора из контролируемого state (порядок локаций = rowIds).
  const buildInput = (): IntakeInput => ({
    stoneTypeId: values.stoneTypeId,
    newStoneType: isNewType,
    newName: values.newName,
    newRockType: values.newRockType,
    newColor: values.newColor,
    newDescription: values.newDescription,
    // Без canSeePrices поле в UI нет — шлём пусто (сервер всё равно гейтит).
    newBasePrice: canSeePrices ? values.newBasePrice : "",
    newApplications: isNewType ? newApps : [],
    // ТЗ №19 A1 — с узорами валидатор всё равно берёт ИТОГО по узорам.
    slabsTotal: effSlabsTotal,
    areaTotalM2: effAreaTotal,
    lengthMm: values.lengthMm,
    widthMm: values.widthMm,
    thicknessMm: values.thicknessMm,
    supplierNote: values.supplierNote,
    arrivedAt: values.arrivedAt,
    locations: rowIds.map((id) => {
      const loc = locs[id] ?? emptyLoc();
      // ТЗ №18: id строки узора → индекс в patterns (порядок = patRowIds).
      // Узор удалили, а строка ссылалась на него → "" (весь приход).
      const pIdx =
        patternsEnabled && loc.pattern !== ""
          ? patRowIds.indexOf(Number(loc.pattern))
          : -1;
      return { ...loc, pattern: pIdx >= 0 ? String(pIdx) : "" };
    }),
    patternsEnabled,
    patterns: patternsEnabled
      ? patRowIds.map((id) => {
          const p = pats[id] ?? emptyPat();
          // W11-A — свой размер у плит: строки уходят отдельно, размер узора
          // = первая плита (валидатор берёт его из строк).
          const rows = patPerSlab(p) ? patSizeRows(p) : undefined;
          return {
            ...p,
            lengthMm: rows ? (rows[0]?.lengthMm ?? "") : p.lengthMm,
            widthMm: rows ? (rows[0]?.widthMm ?? "") : p.widthMm,
            areaM2: patAreaOf(p),
            areaManual: patAreaManual(p),
            slabSizes: rows,
          };
        })
      : [],
    // G3 — отдельные плиты (заметка о цене — только у canSeePrices).
    separateSlabs: sepRowIds.map((id) => {
      const sv = seps[id] ?? emptySep();
      return { ...sv, priceNote: canSeePrices ? sv.priceNote : "" };
    }),
  });

  // Первое проблемное поле (в порядке формы) → id DOM-элемента для фокуса.
  // W7-A B7 — порядок как на экране: партия → узоры → локации → детали.
  const firstErrorFieldId = (errs: IntakeErrors): string | null => {
    // Правка 37 — поставщик и дата теперь первые на экране.
    if (errs.supplierId) return "supplierId";
    if (errs.arrivedAt) return "arrivedAt";
    const simple = [
      "stoneTypeId",
      "newName",
      "newRockType",
      "newDescription",
      "newBasePrice",
      // ТЗ №22 — без узоров размер стоит ДО количества (порядок формы).
      "lengthMm",
      "widthMm",
      "thicknessMm",
      "slabsTotal",
      "areaTotalM2",
    ];
    for (const k of simple) if (errs[k]) return k;
    if (errs.quantity) return "slabsTotal";
    if (mode === "pieces") {
      // Правка 43 — куски боя по порядку.
      if (errs.pieces) return pieceFieldId("pcLength", 0);
      for (let i = 0; i < pieceRowIds.length; i++) {
        for (const [key, dom] of PIECE_FIELDS) {
          if (errs[`piece-${i}-${key}`]) return pieceFieldId(dom, i);
        }
      }
      return null;
    }
    // ТЗ №3 — узоры.
    if (errs.patternsTotals || errs.patterns || errs.patternsSum) {
      return patRowIds.length > 0 ? "patDescription-0" : "slabsTotal";
    }
    for (let i = 0; i < patRowIds.length; i++) {
      for (const [key, dom] of PAT_FIELDS) {
        if (errs[`pattern-${i}-${key}`]) return `${dom}-${i}`;
        // W11-A — строки «Плита N» идут после плит и м² (их число = плит).
        if (key === "area") {
          if (errs[`pattern-${i}-sizes`]) return `patSlabs-${i}`;
          for (let j = 0; j < MAX_SLAB_SIZE_ROWS; j++) {
            if (errs[`pattern-${i}-size-${j}-length`]) return `patSizeL-${i}-${j}`;
            if (errs[`pattern-${i}-size-${j}-width`]) return `patSizeW-${i}-${j}`;
          }
        }
      }
    }
    // G3 — отдельные плиты (шаг «Количество», до мест).
    if (errs.separate && sepRowIds.length > 0) return "sepLength-0";
    for (let i = 0; i < sepRowIds.length; i++) {
      for (const [key, dom] of SEP_FIELDS) {
        if (errs[`sep-${i}-${key}`]) return `${dom}-${i}`;
      }
    }
    if (errs.locations) return "locBlock-0";
    for (let i = 0; i < rowIds.length; i++) {
      for (const f of [
        "block",
        "landmark",
        "pattern",
        "slabsHere",
        "areaHereM2",
      ] as const) {
        if (errs[`loc-${i}-${f}`]) return LOC_FIELD_ID[f](i);
      }
    }
    // ТЗ №18 §4.3 — раскладка не сошлась: ведём к количеству первой строки.
    if (errs.locationsSum) return "locSlabsHere-0";
    if (errs.arrivedAt) return "arrivedAt";
    return null;
  };

  const focusFirstError = (errs: IntakeErrors) => {
    const id = firstErrorFieldId(errs);
    if (!id) return;
    // Field не пробрасывает ref (общий компонент — вне зоны правки), поэтому
    // фокусируемся по стабильному id элемента. W7-A B5/B7 — поле в центр
    // экрана: снизу его не закрывает липкая кнопка «Принять партию».
    requestAnimationFrame(() => {
      const el = document.getElementById(id);
      if (!el) return;
      el.scrollIntoView?.({ block: "center" });
      el.focus({ preventScroll: true });
    });
  };

  /**
   * W7-A B7 — строки баннера в порядке экрана (партия → узоры → локации),
   * с номером узора/локации: «Узор 2: Плиты — целое положительное число».
   * Неизвестные ключи всё равно попадают в конец (orderedErrorMessages).
   */
  const bannerMessages = (errs: IntakeErrors): string[] => {
    const labelled: Record<string, string> = {};
    for (const [k, msg] of Object.entries(errs)) {
      const pm = /^pattern-(\d+)-/.exec(k);
      const lm = /^loc-(\d+)-/.exec(k);
      const sp = /^sep-(\d+)-/.exec(k);
      // W11-A — строка размера плиты: «Узор 1 · Плита 2: Длина, см — …».
      const sm = /^pattern-\d+-size-(\d+)-/.exec(k);
      const pcm = /^piece-(\d+)-/.exec(k);
      if (pcm) {
        labelled[k] = `${ck.pieceN(Number(pcm[1]) + 1)}: ${msg}`;
        continue;
      }
      labelled[k] = pm
        ? `${tr.pattern(Number(pm[1]) + 1)}${sm ? ` · ${tr.slabN(Number(sm[1]) + 1)}` : ""}: ${msg}`
        : lm
          ? `${tr.location(Number(lm[1]) + 1)}: ${msg}`
          : sp
            ? `${tr.separateN(Number(sp[1]) + 1)}: ${msg}`
            : msg;
    }
    // Сервер дублирует первую ошибку в form — без номера она повторилась бы.
    if (
      labelled.form &&
      Object.entries(errs).some(([k, msg]) => k !== "form" && msg === errs.form)
    ) {
      delete labelled.form;
    }
    const order: string[] = [
      "form",
      "supplierId",
      "arrivedAt",
      "stoneTypeId",
      "newName",
      "newRockType",
      "newDescription",
      "newBasePrice",
      "lengthMm",
      "widthMm",
      "thicknessMm",
      "slabsTotal",
      "areaTotalM2",
      "quantity",
      "patterns",
      "patternsTotals",
      "patternsSum",
    ];
    for (let i = 0; i < patRowIds.length; i++) {
      for (const [key] of PAT_FIELDS) {
        order.push(`pattern-${i}-${key}`);
        if (key === "area") {
          order.push(`pattern-${i}-sizes`);
          const rows = patSizeRows(pats[patRowIds[i]] ?? emptyPat());
          for (let j = 0; j < rows.length; j++) {
            order.push(`pattern-${i}-size-${j}-length`, `pattern-${i}-size-${j}-width`);
          }
        }
      }
    }
    order.push("pieces");
    for (let i = 0; i < pieceRowIds.length; i++) {
      for (const [key] of PIECE_FIELDS) order.push(`piece-${i}-${key}`);
    }
    order.push("trackSlabs", "separate");
    for (let i = 0; i < sepRowIds.length; i++) {
      for (const [key] of SEP_FIELDS) order.push(`sep-${i}-${key}`);
    }
    order.push("locations");
    for (let i = 0; i < rowIds.length; i++) {
      for (const f of ["block", "landmark", "pattern", "slabsHere", "areaHereM2"]) {
        order.push(`loc-${i}-${f}`);
      }
    }
    order.push("locationsSum");
    return orderedErrorMessages(labelled, order);
  };

  // BUG-01: клиентская валидация ДО отправки. Невалидно ⇒ экшен не зовём,
  // показываем ошибки, ведём фокус. Валидно ⇒ отправляем сами
  // (startTransition), без авто-сброса формы React 19 (см. шапку файла).
  const handleSubmit = (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (pending) return;
    const form = ev.currentTarget;
    if (mode === "pieces") {
      // Правка 43 — бой: вид + у каждого куска длина, ширина и блок. Строгая
      // проверка (стороны, толщина, м², карта склада) — на сервере (parsePieceRow).
      const errs: IntakeErrors = {};
      validateIntakeStone(buildInput(), errs, locale);
      const rd = razbitDict[locale].dom;
      pieceRowIds.forEach((id, i) => {
        const p = pcs[id] ?? emptyPiece();
        if (!parsePositiveInt(p.lengthCm)) errs[`piece-${i}-length`] = rd.lengthInt;
        if (!parsePositiveInt(p.widthCm)) errs[`piece-${i}-width`] = rd.widthInt;
        if (!p.block.trim()) errs[`piece-${i}-block`] = rd.blockRequired;
      });
      if (Object.keys(errs).length > 0) {
        setClientErrors(errs);
        focusFirstError(errs);
        return;
      }
    } else {
      const result = validateIntake(buildInput(), locale);
      if (!result.ok) {
        setClientErrors(result.errors);
        focusFirstError(result.errors);
        return;
      }
      // T-17 / правка 44 — поштучно (и сломанные углы) без числа плит нельзя:
      // сервер скажет то же, но после отправки.
      if ((trackOn || cornersOn) && !(Number.parseInt(effSlabsTotal, 10) > 0) && sepTotals.n === 0) {
        const msg = slabsDict[locale].trackNeedsCount;
        const errs = { slabsTotal: msg, trackSlabs: msg };
        setClientErrors(errs);
        focusFirstError(errs);
        return;
      }
    }
    setClientErrors(null);
    // W10-A — фото уже ужаты при выборе; вместе — не больше лимита запроса.
    const photoBlock = photoSubmitBlock(form, shrinking);
    if (photoBlock) {
      setClientErrors({
        photos:
          photoBlock.kind === "busy"
            ? tr.photosBusy
            : tr.photosTooBig(formatMegabytes(photoBlock.bytes)),
      });
      requestAnimationFrame(() =>
        document.getElementById("batchPhoto")?.scrollIntoView?.({ block: "center" }),
      );
      return;
    }
    const fd = new FormData(form);
    // Офлайн (или сервер не отвечает): приёмка записывается в очередь на
    // телефоне и уйдёт сама (/api/offline/replay → submitIntake, тот же
    // mutationId — квитанция INTAKE не даст второй партии). Не получилось
    // записать (старый браузер / не вошёл) — прежнее: черновик, «нажмите при связи».
    if (isOffline()) {
      const label = isNewType ? values.newName.trim() : (stonePick?.type.name ?? "");
      void enqueueForm("intake", fd, label).then((ok) => {
        if (!ok) {
          setOfflineMsg(tr.offline);
          return;
        }
        try {
          localStorage.removeItem(DRAFT_KEY);
        } catch {
          /* noop */
        }
        setOfflineMsg(null);
        setDraftRestored(false);
        setQueuedLabel(label || "—");
      });
      return;
    }
    setOfflineMsg(null);
    startTransition(() => formAction(fd));
  };

  // Ошибки уровня БД возвращает сервер через state — тоже показываем и фокусируем.
  useEffect(() => {
    if (clientErrors === null && Object.keys(state.errors).length > 0) {
      focusFirstError(state.errors);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // ТЗ №18 §4.4 — расчёт раскладки (сколько плит/м² уже разложено по
  // локациям). Чистое производное от состояния формы: им пользуются живой
  // счётчик под локациями и сводка справа (ТЗ №20 §8, ≥1280px).
  /**
   * W7-A B8 — авто-м² строки локации без узора (то же, что подставит
   * validateIntake): одна строка — вся партия; несколько — плит здесь × м²
   * одной плиты. «Весь приход» среди нескольких строк с узорами — руками.
   */
  const autoLocArea = (loc: LocValues, idx: number): number | null => {
    const totArea = num(effAreaTotal);
    if (patternsEnabled) {
      return rowIds.length === 1 && loc.pattern === "" && totArea > 0 ? totArea : null;
    }
    if (rowIds.length === 1) return totArea > 0 ? totArea : null;
    void idx;
    const n = Number.parseInt(loc.slabsHere, 10);
    if (!Number.isFinite(n)) return null;
    return shareAreaM2(totArea, Number.parseInt(effSlabsTotal, 10), n);
  };

  const placement = (() => {
      const rows = rowIds.map((id) => locs[id] ?? emptyLoc());
      const tgtSlabs = Number.parseInt(effSlabsTotal, 10);
      const tgtArea = Number.parseFloat(effAreaTotal.replace(",", "."));
      const hasSlabsTgt = Number.isFinite(tgtSlabs) && tgtSlabs > 0;
      const hasAreaTgt = Number.isFinite(tgtArea) && tgtArea > 0;
      if (!hasSlabsTgt && !hasAreaTgt) return null;

      const rowArea = (loc: LocValues, idx: number): number => {
        const patRow =
          patternsEnabled && loc.pattern !== ""
            ? pats[Number(loc.pattern)]
            : null;
        if (patRow) {
          const pa = Number.parseFloat(patAreaOf(patRow).replace(",", "."));
          const ps = Number.parseInt(patRow.slabs, 10);
          const n = effectiveLocSlabs(loc, idx);
          return pa > 0 && ps > 0 && n > 0 ? (pa * n) / ps : 0;
        }
        const a = Number.parseFloat(loc.areaHereM2.replace(",", "."));
        if (Number.isFinite(a)) return a;
        // Пусто = авто (как посчитает сервер).
        return autoLocArea(loc, idx) ?? 0;
      };
      const placedSlabs = rows.reduce(
        (s, l, i) => s + effectiveLocSlabs(l, i),
        0,
      );
      const placedArea = rows.reduce((s, l, i) => s + rowArea(l, i), 0);
      const slabsOk = !hasSlabsTgt || placedSlabs === tgtSlabs;
      const areaOk = !hasAreaTgt || Math.abs(placedArea - tgtArea) <= 0.01;
      const converged = slabsOk && areaOk;

      // Недобор по узорам — только когда складчик реально раскладывает
      // по узорам (есть строки с конкретным узором).
      const anyPatternRow =
        patternsEnabled && rows.some((l) => l.pattern !== "");
      const shortfalls = anyPatternRow
        ? patRowIds
            .map((pid, pidx) => {
              const p = pats[pid] ?? emptyPat();
              const total = Number.parseInt(p.slabs, 10);
              if (!Number.isFinite(total) || total <= 0) return null;
              const placed = rows.reduce(
                (s, l, i) =>
                  l.pattern === String(pid) ? s + effectiveLocSlabs(l, i) : s,
                0,
              );
              if (placed === total) return null;
              const desc = p.description.trim();
              return tr.shortfall(pidx + 1, desc, placed, total);
            })
            .filter((x): x is string => x !== null)
        : [];

      // ТЗ №18 §4.5 — дубль «блок + ориентир + узор»: скорее всего опечатка.
      const seen = new Map<string, number>();
      rows.forEach((l) => {
        if (!l.block || !l.landmark) return;
        const k = `${l.block}|${l.landmark}|${l.pattern}`;
        seen.set(k, (seen.get(k) ?? 0) + 1);
      });
      const hasDup = [...seen.values()].some((n) => n > 1);

    return {
      tgtSlabs,
      tgtArea,
      hasSlabsTgt,
      hasAreaTgt,
      placedSlabs,
      placedArea,
      converged,
      shortfalls,
      hasDup,
    };
  })();

  // Правка 37 — «чего не хватает» (сводка справа / снизу). Только подсказка:
  // отправку решает validateIntake; «Применение» не обязательно, но пустое
  // попадает в список (иначе вид уйдёт в каталог без него).
  const missing: { label: string; target: string }[] = [];
  if (isNewType) {
    if (!values.newName.trim()) missing.push({ label: ck.mStone, target: "newName" });
    if (!values.newRockType.trim()) missing.push({ label: ck.mRock, target: "newRockType" });
    else if (newApps.length === 0) missing.push({ label: ck.mApps, target: "newApps" });
  } else if (!values.stoneTypeId) {
    missing.push({ label: ck.mStone, target: "stoneTypeId" });
  }
  if (mode === "pieces") {
    pieceRowIds.forEach((id, i) => {
      const p = pcs[id] ?? emptyPiece();
      if (!parsePositiveInt(p.lengthCm) || !parsePositiveInt(p.widthCm)) {
        missing.push({ label: ck.mPieceSize(i + 1), target: pieceFieldId("pcLength", i) });
      }
      if (!p.block.trim()) {
        missing.push({ label: ck.mPieceBlock(i + 1), target: pieceFieldId("locBlock", i) });
      }
    });
  } else {
    if (patternsEnabled) {
      const bad = patRowIds.findIndex((id) => patSizeText(pats[id]) === "");
      if (bad >= 0) missing.push({ label: ck.mSize, target: `patSlabs-${bad}` });
      if (patTotals.slabs <= 0) missing.push({ label: ck.mQty, target: "patSlabs-0" });
    } else {
      if (
        !parsePositiveInt(values.lengthMm) ||
        !parsePositiveInt(values.widthMm) ||
        parseThicknessCm(values.thicknessMm) == null
      ) {
        missing.push({ label: ck.mSize, target: "lengthMm" });
      }
      if (!(num(values.slabsTotal) > 0) && !(num(effAreaTotal) > 0) && sepTotals.n === 0) {
        missing.push({ label: ck.mQty, target: "slabsTotal" });
      }
    }
    if (!(locs[rowIds[0]]?.block ?? "")) missing.push({ label: ck.mPlace, target: "locBlock-0" });
  }
  const goTo = (target: string) => {
    const el = document.getElementById(target);
    if (!el) return;
    el.scrollIntoView?.({ block: "center" });
    el.focus({ preventScroll: true });
  };
  const stoneLabel = isNewType ? values.newName.trim() : (stonePick?.type.name ?? "");
  // Итог одной строкой (снизу на телефоне): «12 пл. · 38,40 м²» / «3 куска · 1,2 м²».
  const totalLine =
    mode === "pieces"
      ? ck.piecesTotal(pieceTotals.n, pieceTotals.area > 0 ? formatArea2(pieceTotals.area) : "")
      : [
          effSlabsTotal || sepTotals.n > 0
            ? tr.slabsShort((Number.parseInt(effSlabsTotal, 10) || 0) + sepTotals.n)
            : "",
          effAreaTotal ? `${effAreaTotal} ${co.m2}` : "",
        ]
          .filter(Boolean)
          .join(" · ");

  if (queuedLabel !== null) {
    return <OfflineQueuedNotice kind="intake" label={queuedLabel} againHref="/priemka" />;
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      className="xl:grid xl:grid-cols-[minmax(0,760px)_300px] xl:items-start xl:gap-6"
    >
      <div className="flex min-w-0 flex-col gap-6">
      {/* W7-A2 — same logical intake → same mutationId (de-dupe on server). */}
      <input type="hidden" name="mutationId" value={mutationId} />
      {(() => {
        // Preferred top keys + any leftover (unknown / dynamic not in TOP list
        // still append via orderedErrorMessages). form always listed first.
        const banner = bannerMessages(e);
        if (banner.length === 0) return null;
        return (
          <Alert variant="danger" title={tr.checkData}>
            {banner.length === 1 ? (
              <p className="text-base font-semibold">{banner[0]}</p>
            ) : (
              <ul className="list-disc space-y-1 pl-4 text-sm">
                {banner.map((msg) => (
                  <li key={msg}>{msg}</li>
                ))}
              </ul>
            )}
          </Alert>
        );
      })()}
      {/* §7/§8 — офлайн: данные сохранены черновиком, не потеряны. */}
      {offlineMsg && <Alert variant="warning">{offlineMsg}</Alert>}
      {draftRestored && (
        <Alert variant="success">
          {tr.draftRestored}{" "}
          <button
            type="button"
            onClick={clearDraft}
            className="inline-flex min-h-11 items-center font-semibold underline desk:min-h-0"
          >
            {tr.clearDraft}
          </button>
        </Alert>
      )}
      {/* ТЗ №17 §6 — datalist сетки склада больше не нужен: блок и ориентир
          выбираются селектами (см. WarehouseLocationSelect ниже). */}

      {/* ── 1 · Поставщик (правка 37: чек сверху вниз). Дата и документ —
          свёрнутая строка с датой (по умолчанию сегодня); поля всегда в DOM. ── */}
      <FormGroup title={<><Step n={1} />{ck.supplier}</>}>
        <SupplierPicker suppliers={suppliers} error={e.supplierId} />
        <div className="-mx-4 mt-3 border-t border-line px-4 pt-1.5">
          <button
            type="button"
            id="intakeDetailsToggle"
            aria-expanded={detailsShown}
            aria-controls="intakeDetails"
            onClick={() => setDetailsOpen((o) => !o)}
            className="flex min-h-11 w-full items-center justify-between gap-3 rounded-field text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-honey/40 desk:min-h-9"
          >
            <span className="text-[17px] text-ink desk:text-[15px]">{tr.detailsRow}</span>
            <span className="flex shrink-0 items-center gap-2 text-sm text-ink-2">
              {!detailsShown && <span className="tnum">{isoToRuDate(values.arrivedAt)}</span>}
              <ChevronDownIcon
                className={`transition-transform duration-150 ${detailsShown ? "rotate-180" : ""}`}
              />
            </span>
          </button>
          <div id="intakeDetails" className={detailsShown ? "mt-2 mb-1 flex flex-col gap-4" : "hidden"}>
            <Field
              id="arrivedAt"
              name="arrivedAt"
              type="date"
              value={values.arrivedAt}
              onChange={setField("arrivedAt")}
              label={tr.arrivedAt}
              error={e.arrivedAt}
            />
            <Field
              id="supplierNote"
              name="supplierNote"
              label={tr.supplier}
              placeholder={tr.supplierPlaceholder}
              value={values.supplierNote}
              onChange={setField("supplierNote")}
            />
          </div>
        </div>
      </FormGroup>

      {/* ── 2 · Камень ── */}
      <FormGroup title={<><Step n={2} />{ck.stone}</>}>
        <SegmentedControl
          className="mb-4"
          label={tr.stoneType}
          value={isNewType ? "new" : "catalog"}
          onChange={(v) => setIsNewType(v === "new")}
          options={[
            { value: "catalog", label: tr.fromCatalog },
            { value: "new", label: tr.newType },
          ]}
        />

        {isNewType ? (
          <div className="flex flex-col gap-4">
            <input type="hidden" name="newStoneType" value="1" />
            <Field
              id="newName"
              name="newName"
              label={<>{tr.name} <Req /></>}
              placeholder={tr.namePlaceholder}
              value={values.newName}
              onChange={setField("newName")}
              error={e.newName}
            />
            {/* Правка 37 — порода из справочника; «Другая…» — своя строкой. */}
            {(() => {
              const known = rockTypes.some((r) => r === values.newRockType);
              const other = rockOther || (!known && values.newRockType.trim() !== "");
              return (
                <>
                  <Field id="newRockType" label={<>{tr.rock} <Req /></>} error={other ? undefined : e.newRockType}>
                    <select
                      id={other ? "newRockTypePick" : "newRockType"}
                      name={other ? undefined : "newRockType"}
                      value={other ? "__other__" : values.newRockType}
                      onChange={(ev) => {
                        const v = ev.target.value;
                        if (v === "__other__") {
                          setRockOther(true);
                          setRock("");
                        } else {
                          setRockOther(false);
                          setRock(v);
                        }
                      }}
                      className={inputClass}
                      aria-invalid={e.newRockType && !other ? true : undefined}
                    >
                      <option value="">{ck.rockPick}</option>
                      {rockTypes.map((r) => (
                        <option key={r} value={r}>
                          {r.charAt(0).toLocaleUpperCase("ru") + r.slice(1)}
                        </option>
                      ))}
                      <option value="__other__">{ck.rockOther}</option>
                    </select>
                  </Field>
                  {other && (
                    <Field
                      id="newRockType"
                      name="newRockType"
                      label={<>{ck.rockOtherLabel} <Req /></>}
                      placeholder={tr.rockPlaceholder}
                      value={values.newRockType}
                      onChange={(ev: React.ChangeEvent<HTMLInputElement>) => setRock(ev.target.value)}
                      error={e.newRockType}
                    />
                  )}
                </>
              );
            })()}
            {/* Правка 9 — «Применение»: галочки по породе, человек проверяет. */}
            <div id="newApps" tabIndex={-1} className="flex flex-col gap-2 focus-visible:outline-none">
              <span className="text-[15px] font-medium text-ink-2 desk:text-[13px]">{ck.apps}</span>
              <div role="group" aria-label={ck.apps} className="flex flex-wrap gap-2">
                {STONE_APPLICATIONS.map((a) => {
                  const on = newApps.includes(a);
                  return (
                    <button
                      key={a}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleApp(a)}
                      className="min-h-11 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-honey/40 desk:min-h-9"
                    >
                      <Chip active={on}>{spc.app[a] ?? a}</Chip>
                    </button>
                  );
                })}
              </div>
              {newApps.map((a) => (
                <input key={a} type="hidden" name="newApplications" value={a} />
              ))}
            </div>
            <Field
              id="newColor"
              name="newColor"
              label={tr.color}
              placeholder={tr.colorPlaceholder}
              value={values.newColor}
              onChange={setField("newColor")}
            />
            {/* W6-C / §5.1 — описание опционально: QR/шоу-рум не пустые, приёмка
                не блокируется. Текстовая область — как на /kamen. */}
            <Field
              id="newDescription"
              label={tr.description}
              error={e.newDescription}
            >
              <textarea
                id="newDescription"
                name="newDescription"
                rows={3}
                value={values.newDescription}
                onChange={setField("newDescription")}
                placeholder={tr.descPlaceholder}
                className={inputClass + " min-h-[5.5rem] py-2"}
                aria-invalid={e.newDescription ? true : undefined}
              />
            </Field>
            {canSeePrices && (
              <Field
                id="newBasePrice"
                name="newBasePrice"
                label={tr.basePrice}
                placeholder={tr.eg("95")}
                inputMode="decimal"
                value={values.newBasePrice}
                onChange={setField("newBasePrice")}
                error={e.newBasePrice}
              />
            )}
          </div>
        ) : (
          <Field id="stoneTypeId" label={<>{tr.kind} <Req /></>} error={e.stoneTypeId}>
            <input type="hidden" name="stoneTypeId" value={values.stoneTypeId} />
            <StonePickerField
              context="intake"
              level="type"
              id="stoneTypeId"
              placeholder={tr.pickType}
              value={stonePick}
              onChange={(p) => {
                setPickedStone(p);
                setValues((v) => ({ ...v, stoneTypeId: p?.type.id ?? "" }));
              }}
              invalid={Boolean(e.stoneTypeId)}
              describedBy={e.stoneTypeId ? "stoneTypeId-error" : undefined}
            />
          </Field>
        )}
      </FormGroup>

      {/* ── 2 · Размер плиты (ТЗ №12, см). ТЗ №22 — размер ДО количества:
          площадь считается из него. U2 — «Разные размеры, узоры или
          толщины» — переключатель здесь же (выключен = однородная партия);
          включён → вместо размера узоры, у каждого свой размер. ── */}
      <FormGroup
        title={<><Step n={3} />{ck.slabs}</>}
        footer={patternsEnabled && mode === "slabs" ? tr.sumOfPatterns : undefined}
      >
        {/* Правка 43 — что пришло: плиты или уже разбитый камень (бой). */}
        <input type="hidden" name="intakeMode" value={mode} />
        <SegmentedControl
          className="mb-4"
          label={ck.modeAria}
          value={mode}
          onChange={(v) => setMode(v === "pieces" ? "pieces" : "slabs")}
          options={[
            { value: "slabs", label: ck.modeSlabs },
            { value: "pieces", label: ck.modePieces },
          ]}
        />
        {/* Поля плит остаются в DOM и в режиме боя (скрыты): выбранные фото
            и параллельные массивы формы не теряются при переключении. */}
        <div className={mode === "pieces" ? "hidden" : ""}>
        {patternsEnabled ? (
          <>
            <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-[17px] text-ink desk:min-h-9 desk:text-[15px]">
              {tr.multiPatterns}
              <input
                type="checkbox"
                checked={patternsEnabled}
                onChange={(ev) => setPatternsEnabled(ev.target.checked)}
                className={SWITCH}
              />
            </label>
            <div className="mt-4 flex flex-col gap-4">
              <input type="hidden" name="patternsEnabled" value="1" />
              {/* BUG-02 (ТЗ №4): фото узора не грузится здесь — после приёмки
                  система САМА отправит складчику фотозапрос по каждому узору в
                  Telegram, и фото привяжется к подгруппе (см. карточку камня). */}
              <CrossError msg={e.patternsTotals} />
              <CrossError msg={e.patterns} />

              {patRowIds.map((id, idx) => {
                const p = pats[id] ?? emptyPat();
                // W7-A — заголовок узора говорит, что в нём: размер, толщина, плиты.
                const th = parseThicknessCm(p.thicknessMm);
                const slabsN = Number.parseInt(p.slabs, 10);
                const heading = [
                  tr.pattern(idx + 1),
                  patSizeText(p),
                  typeof th === "number" ? `${formatThickness(th)} ${co.cm}` : "",
                  Number.isFinite(slabsN) && slabsN > 0 ? tr.slabsShort(slabsN) : "",
                ]
                  .filter(Boolean)
                  .join(" · ");
                const autoText = patAutoArea(p);
                const open = photoOpen[id] === true;
                // W11-A — «Размер у каждой плиты свой».
                const perSlab = patPerSlab(p);
                const sizeRows = perSlab ? patSizeRows(p) : [];
                // G3 — заполненный узор можно свернуть в одну строку; с
                // ошибкой — всегда развёрнут (ошибку видно там, где правят).
                const hasErr = Object.keys(e).some((k) => k.startsWith(`pattern-${idx}-`));
                const done = patComplete(p);
                const folded = collapsed[`p-${id}`] === true && done && !hasErr;
                const areaText = patAreaOf(p);
                return (
                  <div key={id} className={SUBGROUP}>
                    <div className={`flex items-center justify-between gap-2 ${folded ? "" : "mb-2"}`}>
                      {folded ? (
                        <button
                          type="button"
                          onClick={() => setCardCollapsed(`p-${id}`, false)}
                          aria-expanded={false}
                          aria-label={`${tr.editCard}: ${heading}`}
                          className="tnum -my-1 flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-field text-left text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-honey/40 desk:min-h-9"
                        >
                          <span className="min-w-0">
                            <span className="font-semibold">{heading}</span>
                            {areaText ? <span className="text-ink-2"> · {areaText} {co.m2}</span> : null}
                          </span>
                          <ChevronDownIcon className="shrink-0 text-ink-2" />
                        </button>
                      ) : (
                        <span className="tnum min-w-0 text-base font-semibold text-ink">{heading}</span>
                      )}
                      {!folded && (
                        <span className="flex shrink-0 items-center gap-1">
                          {patRowIds.length > 1 && (
                            <Button variant="ghost" size="sm" onClick={() => removePat(id)}>
                              {tr.remove}
                            </Button>
                          )}
                          {done && !hasErr && (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-expanded={true}
                              onClick={() => setCardCollapsed(`p-${id}`, true)}
                            >
                              {tr.collapseCard}
                            </Button>
                          )}
                        </span>
                      )}
                    </div>
                    {/* Поля свёрнутого узора остаются в форме (скрыты): параллельные
                        массивы patDescription/patSlabs/patPhoto не должны съезжать. */}
                    <div className={folded ? "hidden" : ""}>
                    <Field
                      id={`patDescription-${idx}`}
                      name="patDescription"
                      label={tr.patternDesc}
                      placeholder={tr.patternDescPlaceholder}
                      value={p.description}
                      onChange={setPat(id, "description")}
                      error={e[`pattern-${idx}-description`]}
                    />
                    {/* W7-A — компактно: размер и толщина одной строкой, плиты и
                        м² — следующей (на ≥sm — всё в одну строку). W11-A — свой
                        размер у плит: толщина, плиты, м² одной строкой, ниже —
                        строка размера на каждую плиту. */}
                    <div
                      className={
                        perSlab
                          ? "mt-3 grid grid-cols-3 gap-3"
                          : "mt-3 grid grid-cols-6 gap-3 sm:grid-cols-5"
                      }
                    >
                      {perSlab ? (
                        <>
                          {/* Параллельные массивы формы: размер узора = первая плита. */}
                          <input type="hidden" name="patLength" value={sizeRows[0]?.lengthMm ?? ""} />
                          <input type="hidden" name="patWidth" value={sizeRows[0]?.widthMm ?? ""} />
                        </>
                      ) : (
                      <>
                      <div className="col-span-2 sm:col-span-1">
                        <Field
                          id={`patLength-${idx}`}
                          name="patLength"
                          inputMode="numeric"
                          label={<>{tr.length}, {co.cm} <Req /></>}
                                    value={p.lengthMm}
                          onChange={setPat(id, "lengthMm")}
                          error={e[`pattern-${idx}-length`]}
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <Field
                          id={`patWidth-${idx}`}
                          name="patWidth"
                          inputMode="numeric"
                          label={<>{tr.width}, {co.cm} <Req /></>}
                                    value={p.widthMm}
                          onChange={setPat(id, "widthMm")}
                          error={e[`pattern-${idx}-width`]}
                        />
                      </div>
                      </>
                      )}
                      <div className={perSlab ? "" : "col-span-2 sm:col-span-1"}>
                        <Field
                          id={`patThickness-${idx}`}
                          name="patThickness"
                          inputMode="decimal"
                          label={`${tr.thickness}, ${co.cm}`}
                                    value={p.thicknessMm}
                          onChange={setPat(id, "thicknessMm")}
                          error={e[`pattern-${idx}-thickness`]}
                        />
                      </div>
                      <div className={perSlab ? "" : "col-span-3 sm:col-span-1"}>
                        <Field
                          id={`patSlabs-${idx}`}
                          name="patSlabs"
                          inputMode="numeric"
                          label={<>{tr.slabsLabel} <Req /></>}
                          placeholder={tr.eg("50")}
                          value={p.slabs}
                          onChange={setPatSlabs(id)}
                          error={e[`pattern-${idx}-slabs`] ?? e[`pattern-${idx}-sizes`]}
                        />
                      </div>
                      <div
                        className={
                          perSlab
                            ? "flex flex-col gap-1"
                            : "col-span-3 flex flex-col gap-1 sm:col-span-1"
                        }
                      >
                        <Field
                          id={`patArea-${idx}`}
                          name="patArea"
                          inputMode="decimal"
                          label={co.m2}
                          // W7-A B1 — пусто = авто, расчёт виден подсказкой.
                          placeholder={autoText || tr.auto}
                          value={patAreaManual(p) ? (p.areaM2 ?? "") : ""}
                          onChange={setPatArea(id)}
                          error={e[`pattern-${idx}-area`]}
                        />
                        <input
                          type="hidden"
                          name="patAreaManual"
                          value={patAreaManual(p) ? "1" : "0"}
                        />
                        <AreaHint
                          compact
                          slabs={p.slabs}
                          lengthCm={p.lengthMm}
                          widthCm={p.widthMm}
                          sizes={perSlab ? sizeRows : undefined}
                          manual={patAreaManual(p)}
                          value={p.areaM2 ?? ""}
                          onRecalc={() => resetPatArea(id)}
                        />
                      </div>
                    </div>

                    {/* W11-A — строка «Плита N: длина × ширина» на каждую плиту.
                        Новые строки — копия предыдущей: правят пару см. */}
                    <input
                      type="hidden"
                      name="patSizes"
                      value={perSlab ? encodeSlabSizesField(sizeRows) : ""}
                    />
                    {perSlab && sizeRows.length > 0 && (
                      <div className="mt-3 flex flex-col gap-2" role="group" aria-label={tr.perSlabOn}>
                        <div className="grid grid-cols-[4.5rem_1fr_1rem_1fr] items-end gap-x-2">
                          <span />
                          <span className="text-xs font-medium text-ink-2">
                            {tr.length}, {co.cm} <Req />
                          </span>
                          <span />
                          <span className="text-xs font-medium text-ink-2">
                            {tr.width}, {co.cm} <Req />
                          </span>
                        </div>
                        {sizeRows.map((r, j) => {
                          const errL = e[`pattern-${idx}-size-${j}-length`];
                          const errW = e[`pattern-${idx}-size-${j}-width`];
                          const slabName = tr.slabN(j + 1);
                          return (
                            <div key={j} className="flex flex-col gap-1">
                              <div className="grid grid-cols-[4.5rem_1fr_1rem_1fr] items-center gap-x-2">
                                <span className="text-sm text-ink-2">{slabName}</span>
                                <input
                                  id={`patSizeL-${idx}-${j}`}
                                  inputMode="numeric"
                                  aria-label={`${slabName}: ${tr.length}, ${co.cm}`}
                                  aria-invalid={errL ? true : undefined}
                                  value={r.lengthMm}
                                  onChange={setPatSize(id, j, "lengthMm")}
                                  className={inputClass + " tnum"}
                                />
                                <span className="text-center text-ink-2" aria-hidden="true">×</span>
                                <input
                                  id={`patSizeW-${idx}-${j}`}
                                  inputMode="numeric"
                                  aria-label={`${slabName}: ${tr.width}, ${co.cm}`}
                                  aria-invalid={errW ? true : undefined}
                                  value={r.widthMm}
                                  onChange={setPatSize(id, j, "widthMm")}
                                  className={inputClass + " tnum"}
                                />
                              </div>
                              {(errL || errW) && (
                                <p className="pl-[5rem] text-xs font-medium text-carnelian">
                                  {[errL, errW].filter(Boolean).join(" · ")}
                                </p>
                              )}
                            </div>
                          );
                        })}
                        {sizeRows.length < MAX_SLAB_SIZE_ROWS && (
                          <Button
                            variant="ghost"
                            size="md"
                            className="self-start"
                            onClick={() => addPatSlab(id)}
                          >
                            {tr.addSlabRow}
                          </Button>
                        )}
                      </div>
                    )}
                    <Button
                      variant="ghost"
                      size="md"
                      className="mt-2 self-start"
                      onClick={() => togglePerSlab(id, !perSlab)}
                    >
                      {perSlab ? tr.perSlabOff : tr.perSlabOn}
                    </Button>

                    {/* ТЗ №7 §3 (BUG-02) — фото узора прямо в приёмке: менеджер
                        покажет готовое фото B2C-клиенту без нового фотозапроса.
                        Необязательно: без фото узор уйдёт в Telegram-фотозапрос.
                        W7-A — свёрнуто в «+ Фото». Сам input есть всегда (скрыт):
                        patPhoto — параллельный массив с узорами, его индексы не
                        должны съезжать. */}
                    <div className="mt-2 flex flex-col gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="self-start"
                        aria-expanded={open}
                        aria-controls={`patPhotoBox-${idx}`}
                        onClick={() => setPhotoOpen((o) => ({ ...o, [id]: !open }))}
                      >
                        {open ? tr.hidePhoto : tr.addPhoto}
                      </Button>
                      <div
                        id={`patPhotoBox-${idx}`}
                        className={open ? "flex flex-col gap-1.5" : "hidden"}
                      >
                        <label htmlFor={`patPhoto-${idx}`} className="sr-only">
                          {tr.patternPhoto}
                        </label>
                        <input
                          id={`patPhoto-${idx}`}
                          name="patPhoto"
                          type="file"
                          accept="image/*"
                          capture="environment"
                          onChange={onPhotoChange}
                          className={FILE_INPUT}
                        />
                      </div>
                    </div>
                    </div>
                  </div>
                );
              })}

              <Button variant="ghost" onClick={addPat} className="-mx-4 justify-start rounded-none border-t border-line px-4">
                {tr.addPattern}
              </Button>

              {/* BUG-03 (ТЗ №4) → ТЗ №19 A1: живой ИТОГО по узорам. Он же —
                  количество партии (поля «Количество» выше только для чтения),
                  поэтому сверки «не сходится с партией» больше нет. */}
              <p
                className={TOTAL_PILL}
                aria-live="polite"
              >
                {tr.totalLine(patTotals.slabs, formatArea2(patTotalArea))}
              </p>
              <CrossError msg={e.patternsSum} />
            </div>
          </>
        ) : (
          <>
            {/* Правка 37 — однородная партия одной строкой таблицы:
                длина × ширина × толщина · плит · м². */}
            <div className="grid grid-cols-6 gap-3 sm:grid-cols-5">
              <div className="col-span-2 sm:col-span-1">
              <Field
                id="lengthMm"
                name="lengthMm"
                inputMode="numeric"
                label={<>{tr.length} <Req /></>} suffix={co.cm}
                value={values.lengthMm}
                onChange={setField("lengthMm")}
                error={e.lengthMm}
              />
              </div>
              <div className="col-span-2 sm:col-span-1">
              <Field
                id="widthMm"
                name="widthMm"
                inputMode="numeric"
                label={<>{tr.width} <Req /></>} suffix={co.cm}
                value={values.widthMm}
                onChange={setField("widthMm")}
                error={e.widthMm}
              />
              </div>
              <div className="col-span-2 sm:col-span-1">
              <Field
                id="thicknessMm"
                name="thicknessMm"
                inputMode="decimal"
                label={<>{tr.thickness} <Req /></>} suffix={co.cm}
                value={values.thicknessMm}
                onChange={setField("thicknessMm")}
                error={e.thicknessMm}
              />
              </div>
              <div className="col-span-3 sm:col-span-1">
              <Field
                id="slabsTotal"
                name="slabsTotal"
                inputMode="numeric"
                label={tr.slabsLabel}
                placeholder={tr.eg("40")}
                value={values.slabsTotal}
                onChange={setField("slabsTotal")}
                error={e.slabsTotal}
              />
              </div>
              <div className="col-span-3 sm:col-span-1">
              <Field
                id="areaTotalM2"
                name="areaTotalM2"
                inputMode="decimal"
                label={tr.area} suffix={co.m2}
                // W7-A B1 — в поле только то, что ввёл человек; авто-число —
                // подсказкой. Иначе очищенное поле тут же заполнялось расчётом,
                // и набранное приписывалось к нему («53,7652,75»).
                placeholder={autoArea || tr.auto}
                value={areaManual ? values.areaTotalM2 : ""}
                onChange={(ev) => {
                  // ТЗ №22 A3 — ввели число руками → «Вручную» (расчёт его
                  // не перезаписывает); очистили поле → снова «Авто».
                  const v = ev.target.value;
                  setValues((x) => ({
                    ...x,
                    areaTotalM2: v,
                    areaManual: v.trim() === "" ? "" : "1",
                  }));
                }}
                error={e.areaTotalM2}
              />
              </div>
            </div>
            <input type="hidden" name="areaManual" value={areaManual ? "1" : "0"} />
            <AreaHint
              slabs={values.slabsTotal}
              lengthCm={values.lengthMm}
              widthCm={values.widthMm}
              manual={areaManual}
              value={values.areaTotalM2}
              onRecalc={() => setValues((x) => ({ ...x, areaTotalM2: "", areaManual: "" }))}
            />
            {/* W11-A — у однородной партии размер один. Плиты с разными
                размерами — это узор со своим размером у каждой плиты: одна
                кнопка включает узоры и переносит туда размер, толщину, плиты. */}
            <Button
              variant="ghost"
              size="md"
              className="mt-2"
              onClick={startPerSlabFromUniform}
            >
              {tr.perSlabOn}
            </Button>
            <label className="-mx-4 mt-3 flex min-h-11 cursor-pointer items-center justify-between gap-3 border-t border-line px-4 pt-3 text-[17px] text-ink desk:min-h-9 desk:text-[15px]">
              {tr.multiPatterns}
              <input
                type="checkbox"
                checked={patternsEnabled}
                onChange={(ev) => setPatternsEnabled(ev.target.checked)}
                className={SWITCH}
              />
            </label>
          </>
        )}
        {/* ── Количество (однородная партия — в строке выше; с узорами —
            ИТОГО по узорам), отдельные плиты, фото, поштучно / углы ── */}
        {patternsEnabled ? (
          // ТЗ №19 A1 — только чтение: = ИТОГО по узорам (складчик не
          // вводит одно и то же дважды и не ловит «не сходится»).
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Field id="slabsTotal" label={tr.slabsFromPatterns}>
              <input
                id="slabsTotal"
                name="slabsTotal"
                value={effSlabsTotal}
                placeholder="—"
                readOnly
                tabIndex={-1}
                className={inputClass + " tnum bg-stone-100 text-ink-2"}
              />
            </Field>
            <Field id="areaTotalM2" label={tr.areaFromPatterns}>
              <input
                id="areaTotalM2"
                name="areaTotalM2"
                value={effAreaTotal}
                placeholder="—"
                readOnly
                tabIndex={-1}
                className={inputClass + " tnum bg-stone-100 text-ink-2"}
              />
            </Field>
          </div>
        ) : null}
        <div className="mt-1.5">
          <CrossError msg={e.quantity} />
        </div>

        {/* G3 — «Отдельная плита»: дорогая / нестандартная плита со своим
            размером. Остальная партия — как выше. Поля всех карточек в форме
            всегда (свёрнутые — скрыты): sep* — параллельные массивы. */}
        <CrossError msg={e.separate} />
        {sepRowIds.map((id, idx) => {
          // Отдельная плита лежит в первом месте партии (шаг «Место»).
          const loc0 = locs[rowIds[0]];
          const firstPlace = loc0?.block ? formatLocation(loc0.block, loc0.landmark, locale) : "";
          const sv = seps[id] ?? emptySep();
          const th = parseThicknessCm(sv.thicknessMm);
          const size =
            /^\d+$/.test(sv.lengthMm.trim()) && /^\d+$/.test(sv.widthMm.trim())
              ? `${sv.lengthMm.trim()}×${sv.widthMm.trim()}`
              : "";
          const areaText = sepAreaText(sv);
          const heading = [
            tr.separateN(idx + 1),
            size,
            typeof th === "number" ? `${formatThickness(th)} ${co.cm}` : "",
          ]
            .filter(Boolean)
            .join(" · ");
          const hasErr = Object.keys(e).some((k) => k.startsWith(`sep-${idx}-`));
          const done = sepComplete(sv);
          const folded = collapsed[`s-${id}`] === true && done && !hasErr;
          const photoOpenS = sepPhotoOpen[id] === true;
          return (
            <div key={id} className={`${SUBGROUP} mt-4`}>
              <div className={`flex items-center justify-between gap-2 ${folded ? "pb-3" : "mb-2"}`}>
                {folded ? (
                  <button
                    type="button"
                    onClick={() => setCardCollapsed(`s-${id}`, false)}
                    aria-expanded={false}
                    aria-label={`${tr.editCard}: ${heading}`}
                    className="tnum -my-1 flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-field text-left text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-honey/40 desk:min-h-9"
                  >
                    <span className="min-w-0">
                      <span className="font-semibold">{heading}</span>
                      {areaText ? <span className="text-ink-2"> · {areaText} {co.m2}</span> : null}
                    </span>
                    <ChevronDownIcon className="shrink-0 text-ink-2" />
                  </button>
                ) : (
                  <span className="tnum min-w-0 text-base font-semibold text-ink">{heading}</span>
                )}
                {!folded && (
                  <span className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => removeSep(id)}
                      className="text-carnelian hover:bg-carnelian-bg"
                    >
                      {tr.remove}
                    </Button>
                    {done && !hasErr && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-expanded={true}
                        onClick={() => setCardCollapsed(`s-${id}`, true)}
                      >
                        {tr.collapseCard}
                      </Button>
                    )}
                  </span>
                )}
              </div>
              <div className={folded ? "hidden" : "pb-1"}>
                <div className="grid grid-cols-3 gap-3">
                  <Field
                    id={`sepLength-${idx}`}
                    name="sepLength"
                    inputMode="numeric"
                    label={<>{tr.length} <Req /></>}
                    suffix={co.cm}
                    value={sv.lengthMm}
                    onChange={setSep(id, "lengthMm")}
                    error={e[`sep-${idx}-length`]}
                  />
                  <Field
                    id={`sepWidth-${idx}`}
                    name="sepWidth"
                    inputMode="numeric"
                    label={<>{tr.width} <Req /></>}
                    suffix={co.cm}
                    value={sv.widthMm}
                    onChange={setSep(id, "widthMm")}
                    error={e[`sep-${idx}-width`]}
                  />
                  <Field
                    id={`sepThickness-${idx}`}
                    name="sepThickness"
                    inputMode="decimal"
                    label={tr.thickness}
                    suffix={co.cm}
                    value={sv.thicknessMm}
                    onChange={setSep(id, "thicknessMm")}
                    error={e[`sep-${idx}-thickness`]}
                  />
                </div>
                <p className="tnum mt-1.5 text-[13px] text-ink-2">
                  {[
                    areaText ? tr.counted(`${areaText} ${co.m2}`) : "",
                    tr.separatePlace(firstPlace),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {/* Цены видят только canSeePrices (владелец, менеджер). */}
                {canSeePrices ? (
                  <div className="mt-3">
                    <Field
                      id={`sepPriceNote-${idx}`}
                      name="sepPriceNote"
                      label={tr.priceNote}
                      placeholder={tr.priceNotePh}
                      value={sv.priceNote}
                      onChange={setSep(id, "priceNote")}
                      error={e[`sep-${idx}-priceNote`]}
                      maxLength={120}
                    />
                  </div>
                ) : (
                  <input type="hidden" name="sepPriceNote" value="" />
                )}
                <div className="mt-2 flex flex-col gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="self-start"
                    aria-expanded={photoOpenS}
                    aria-controls={`sepPhotoBox-${idx}`}
                    onClick={() => setSepPhotoOpen((o) => ({ ...o, [id]: !photoOpenS }))}
                  >
                    {photoOpenS ? tr.hidePhoto : tr.addPhoto}
                  </Button>
                  <div id={`sepPhotoBox-${idx}`} className={photoOpenS ? "flex flex-col gap-1.5" : "hidden"}>
                    <label htmlFor={`sepPhoto-${idx}`} className="sr-only">
                      {tr.slabPhoto}
                    </label>
                    <input
                      id={`sepPhoto-${idx}`}
                      name="sepPhoto"
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={onPhotoChange}
                      className={FILE_INPUT}
                    />
                  </div>
                </div>
              </div>
            </div>
          );
        })}
        <Button
          variant="ghost"
          onClick={addSep}
          className="-mx-4 mt-3 w-[calc(100%+2rem)] justify-start rounded-none border-t border-line px-4"
        >
          {tr.addSeparate}
        </Button>
        {sepTotals.n > 0 && (
          <p className={`${TOTAL_PILL} mt-3`} aria-live="polite">
            {(() => {
              const mixed = Number.parseInt(effSlabsTotal, 10);
              return Number.isFinite(mixed)
                ? tr.separateTotal(mixed + sepTotals.n, sepTotals.n)
                : tr.separateLine(sepTotals.n, formatArea2(sepTotals.area));
            })()}
          </p>
        )}

        {/* ТЗ №16 B — общее фото партии (как поставка пришла: паллета,
            контейнер, состояние). Фото узора — в карточке узора. */}
        <div className="-mx-4 mt-3 flex flex-col gap-1.5 border-t border-line px-4 pt-3">
          <label
            htmlFor="batchPhoto"
            className="text-[15px] font-medium text-ink-2 desk:text-[13px]"
          >
            {tr.batchPhoto}
          </label>
          <input
            id="batchPhoto"
            name="batchPhoto"
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            onChange={onPhotoChange}
            className={FILE_INPUT}
          />
          {e.photos && (
            <p role="alert" className="text-sm font-medium text-carnelian">
              {e.photos}
            </p>
          )}
        </div>

        {/* T-17 — «Учёт поштучно»; правка 44 — «есть сломанные углы». */}
        <TrackSlabsToggle
          on={trackOn}
          onChange={setTrackOn}
          corners={cornersOn}
          onCornersChange={setCornersOn}
          error={e.trackSlabs}
        />
        </div>

        {/* ── Правка 43 — бой (куски): стороны, толщина, фото, место. Куски
            заводятся без партии — ни одна партия не уменьшается. ── */}
        {mode === "pieces" && (
        <div className="flex flex-col gap-4">
          <CrossError msg={e.pieces} />
          {pieceRowIds.map((id, idx) => {
            const p = pcs[id] ?? emptyPiece();
            const autoText = autoAreaM2Text(p.lengthCm, p.widthCm, "1");
            const photoOpenP = pcPhotoOpen[id] === true;
            return (
              <div key={id} className={idx > 0 ? SUBGROUP : ""}>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-base font-semibold text-ink">{ck.pieceN(idx + 1)}</span>
                  {pieceRowIds.length > 1 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => removePiece(id)}
                      className="text-carnelian hover:bg-carnelian-bg"
                    >
                      {tr.remove}
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Field
                    id={`pcLength-${idx}`}
                    name="pcLength"
                    inputMode="numeric"
                    label={<>{tr.length} <Req /></>}
                    suffix={co.cm}
                    value={p.lengthCm}
                    onChange={setPc(id, "lengthCm")}
                    error={e[`piece-${idx}-length`]}
                  />
                  <Field
                    id={`pcWidth-${idx}`}
                    name="pcWidth"
                    inputMode="numeric"
                    label={<>{tr.width} <Req /></>}
                    suffix={co.cm}
                    value={p.widthCm}
                    onChange={setPc(id, "widthCm")}
                    error={e[`piece-${idx}-width`]}
                  />
                  <Field
                    id={`pcThickness-${idx}`}
                    name="pcThickness"
                    inputMode="decimal"
                    label={tr.thickness}
                    suffix={co.cm}
                    value={p.thickness}
                    onChange={setPc(id, "thickness")}
                    error={e[`piece-${idx}-thickness`]}
                  />
                  <Field
                    id={`pcArea-${idx}`}
                    name="pcArea"
                    inputMode="decimal"
                    label={co.m2}
                    placeholder={autoText || tr.auto}
                    value={p.area}
                    onChange={setPc(id, "area")}
                    error={e[`piece-${idx}-area`]}
                  />
                </div>
                <div className="mt-3">
                  <Field
                    id={`pcSides-${idx}`}
                    name="pcSides"
                    inputMode="decimal"
                    label={ck.sides}
                    suffix={co.cm}
                    placeholder={ck.sidesPh}
                    value={p.sides}
                    onChange={setPc(id, "sides")}
                    error={e[`piece-${idx}-sides`]}
                  />
                </div>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <WarehouseLocationSelect
                    blocks={blocks}
                    index={PIECE_LOC_BASE + idx}
                    block={p.block}
                    landmark={p.landmark}
                    onBlockChange={setPcBlock(id)}
                    onLandmarkChange={setPcValue(id, "landmark")}
                    blockError={e[`piece-${idx}-block`]}
                    landmarkError={e[`piece-${idx}-landmark`]}
                    blockName="pcBlock"
                    landmarkName="pcLandmark"
                  />
                </div>
                <div className="mt-2 flex flex-col gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="self-start"
                    aria-expanded={photoOpenP}
                    aria-controls={`pcPhotoBox-${idx}`}
                    onClick={() => setPcPhotoOpen((o) => ({ ...o, [id]: !photoOpenP }))}
                  >
                    {photoOpenP ? tr.hidePhoto : tr.addPhoto}
                  </Button>
                  <div id={`pcPhotoBox-${idx}`} className={photoOpenP ? "flex flex-col gap-1.5" : "hidden"}>
                    <label htmlFor={`pcPhoto-${idx}`} className="sr-only">
                      {ck.piecePhoto}
                    </label>
                    <input
                      id={`pcPhoto-${idx}`}
                      name="pcPhoto"
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={onPhotoChange}
                      className={FILE_INPUT}
                    />
                  </div>
                </div>
              </div>
            );
          })}
          <Button
            variant="ghost"
            onClick={addPiece}
            className="-mx-4 w-[calc(100%+2rem)] justify-start rounded-none border-t border-line px-4"
          >
            {ck.addPiece}
          </Button>
          <p className={TOTAL_PILL} aria-live="polite">
            {ck.piecesTotal(pieceTotals.n, pieceTotals.area > 0 ? formatArea2(pieceTotals.area) : "")}
          </p>
        </div>
        )}
      </FormGroup>

      {/* ── 4 · Место (локации). U2 — одно место однородной партии = блок и
          ориентир: «плит / м² здесь» пустые = весь приход, поэтому скрыты,
          пока мест одно и в них ничего нет; со второго места — видны. ── */}
      <FormGroup title={<><Step n={4} />{tr.place}</>} className={mode === "pieces" ? "hidden" : ""}>
        {e.locations && (
          <div className="mb-3">
            <CrossError msg={e.locations} />
          </div>
        )}
        {/* Тендер ТЗ T-21 — «Куда положить»: тап подставляет место в первую строку. */}
        <LocationSuggest
          hints={placeHints}
          stoneTypeId={isNewType ? "__new__" : values.stoneTypeId}
          lengthCm={patternsEnabled ? "" : values.lengthMm}
          widthCm={patternsEnabled ? "" : values.widthMm}
          currentBlock={locs[rowIds[0]]?.block ?? ""}
          currentLandmark={locs[rowIds[0]]?.landmark ?? ""}
          onPick={(block, landmark) =>
            setLocs((m) => ({ ...m, [rowIds[0]]: { ...(m[rowIds[0]] ?? emptyLoc()), block, landmark: landmark ?? "" } }))
          }
        />
        <div className="flex flex-col gap-4">
          {rowIds.map((id, idx) => {
            const loc = locs[id] ?? emptyLoc();
            const several = rowIds.length > 1;
            const compactRow =
              !several &&
              !patternsEnabled &&
              loc.slabsHere.trim() === "" &&
              loc.areaHereM2.trim() === "" &&
              !e[`loc-${idx}-slabsHere`] &&
              !e[`loc-${idx}-areaHereM2`] &&
              !e.locationsSum;
            return (
              <div
                key={id}
                className={several && idx > 0 ? SUBGROUP : ""}
              >
                {several && (
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-base font-semibold text-ink">{tr.location(idx + 1)}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => removeRow(id)}
                      className="text-carnelian hover:bg-carnelian-bg"
                    >
                      {tr.remove}
                    </Button>
                </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  {/* ТЗ №17 §6 — блок и ориентир выбираются из карты склада.
                      Свободный ввод убран: он плодил дубли справочника.
                      W7-A B11 — на телефоне по одному в строке: «— выберите
                      блок —» в половину ширины 390 px обрезался. */}
                  <div className="col-span-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <WarehouseLocationSelect
                    blocks={blocks}
                    index={idx}
                    block={loc.block}
                    landmark={loc.landmark}
                    onBlockChange={setLocBlock(id)}
                    onLandmarkChange={setLocValue(id, "landmark")}
                    blockError={e[`loc-${idx}-block`]}
                    landmarkError={e[`loc-${idx}-landmark`]}
                  />
                  </div>
                  {/* ТЗ №18 §3 — «Что здесь»: какой узор лежит в этом месте.
                      Список — из уже заполненных узоров ЭТОЙ формы, по описанию
                      (складчику говорит «тёмный с прожилками», а не «Узор 2»). */}
                  {patternsEnabled && (
                    <div className="col-span-2">
                      <Field
                        id={`locPattern-${idx}`}
                        label={<>{tr.whatHere} <Req /></>}
                        error={e[`loc-${idx}-pattern`]}
                      >
                        <select
                          id={`locPattern-${idx}`}
                          value={loc.pattern}
                          onChange={(ev) =>
                            choosePattern(id, idx)(ev.target.value)
                          }
                          className={inputClass}
                          aria-invalid={
                            e[`loc-${idx}-pattern`] ? true : undefined
                          }
                        >
                          <option value="">{tr.wholeArrival}</option>
                          {patRowIds.map((pid, pidx) => {
                            const desc = (pats[pid]?.description ?? "").trim();
                            return (
                              <option key={pid} value={String(pid)}>
                                {tr.patternOption(pidx + 1, patSizeText(pats[pid]), desc)}
                              </option>
                            );
                          })}
                        </select>
                      </Field>
                    </div>
                  )}
                  {compactRow ? (
                    // Пусто = весь приход (сервер подставит); массивы формы
                    // остаются выровненными с locBlock.
                    <>
                      <input type="hidden" name="locSlabsHere" value="" />
                      <input type="hidden" name="locAreaHereM2" value="" />
                    </>
                  ) : (
                  <>
                  {(() => {
                    // ТЗ №18 (ориентир) §5 — при ЕДИНСТВЕННОЙ локации «плит
                    // здесь» дублирует общее количество партии: складчик вводит
                    // одно и то же дважды. Оставляем поле (партию можно принять
                    // частями и потом дописать), но не требуем: пусто → сервер
                    // подставит весь объём. Обязательным становится с двух
                    // локаций, где распределение действительно несёт смысл.
                    const whole =
                      rowIds.length === 1 &&
                      (!patternsEnabled || loc.pattern === "");
                    // ТЗ №19 A2 — узор только в этой строке: пусто = весь узор.
                    const auto = autoSlabsAt(idx);
                    const optional = whole || auto !== null;
                    const hint =
                      !e[`loc-${idx}-slabsHere`] && !whole && auto !== null
                        ? tr.fromPattern(auto)
                        : undefined;
                    return (
                      <Field
                        id={`locSlabsHere-${idx}`}
                        name="locSlabsHere"
                        inputMode="numeric"
                        label={optional ? tr.slabsHere : <>{tr.slabsHere} <Req /></>}
                        placeholder={auto !== null ? String(auto) : tr.eg("25")}
                        value={loc.slabsHere}
                        onChange={setLoc(id, "slabsHere")}
                        error={e[`loc-${idx}-slabsHere`]}
                        hint={hint}
                      />
                    );
                  })()}
                  {(() => {
                    // ТЗ №18 §5 — м² здесь считается из узора (плит × м²/плиту),
                    // руками не вводится. «Весь приход» — ручной ввод.
                    const patRow =
                      patternsEnabled && loc.pattern !== ""
                        ? pats[Number(loc.pattern)]
                        : null;
                    if (patRow) {
                      // W7-A B4 — м² узора с учётом авто-расчёта (patAreaOf):
                      // сырое areaM2 пусто, пока узор «авто».
                      const n = effectiveLocSlabs(loc, idx);
                      const computed =
                        n > 0
                          ? shareAreaM2(
                              num(patAreaOf(patRow)),
                              Number.parseInt(patRow.slabs, 10),
                              n,
                            )
                          : null;
                      return (
                        <Field
                          id={`locAreaHereM2-${idx}`}
                          label={tr.m2HereAuto}
                        >
                          <input
                            id={`locAreaHereM2-${idx}`}
                            name="locAreaHereM2"
                            value={computed === null ? "" : formatArea2(computed)}
                            readOnly
                            tabIndex={-1}
                            className={inputClass + " bg-stone-100 text-ink-2"}
                          />
                        </Field>
                      );
                    }
                    return (
                      <Field
                        id={`locAreaHereM2-${idx}`}
                        name="locAreaHereM2"
                        inputMode="decimal"
                        label={
                          // ТЗ №18 (ориентир) §5 — единственная локация «весь
                          // приход»: площадь подставится из итога партии.
                          patternsEnabled &&
                          !(rowIds.length === 1 && loc.pattern === "") ? (
                            <>{tr.m2Here} <Req /></>
                          ) : (
                            tr.m2Here
                          )
                        }
                        // W7-A B8 — пусто = авто (плит здесь × м² плиты).
                        placeholder={(() => {
                          const a = autoLocArea(loc, idx);
                          return a === null ? tr.eg("137,5") : formatArea2(a);
                        })()}
                        value={loc.areaHereM2}
                        onChange={setLoc(id, "areaHereM2")}
                        error={e[`loc-${idx}-areaHereM2`]}
                      />
                    );
                  })()}
                  </>
                  )}
                  {/* Параллельные массивы формы: locPattern уходит ИНДЕКСОМ для
                      каждой строки (в т.ч. "" = весь приход), чтобы сервер
                      выровнял его с locBlock/locSlabsHere. */}
                  <input
                    type="hidden"
                    name="locPattern"
                    value={(() => {
                      if (!patternsEnabled || loc.pattern === "") return "";
                      const pIdx = patRowIds.indexOf(Number(loc.pattern));
                      return pIdx >= 0 ? String(pIdx) : "";
                    })()}
                  />
                </div>
              </div>
            );
          })}
        </div>
        <Button
          variant="ghost"
          onClick={addRow}
          className="-mx-4 mt-3 w-[calc(100%+2rem)] justify-start rounded-none border-t border-line px-4"
        >
          {tr.addLocation}
        </Button>

        {/* ТЗ №18 §4.4 — живой счётчик раскладки: сошлось/не сошлось видно
            ПОКА складчик стоит у камня, а не через месяц в «Отгрузках». */}
        {placement && (() => {
          const {
            tgtSlabs,
            tgtArea,
            hasSlabsTgt,
            hasAreaTgt,
            placedSlabs,
            placedArea,
            converged,
            shortfalls,
            hasDup,
          } = placement;
          return (
            <div
              className={`mt-3 rounded-card px-3 py-2 text-sm ${
                converged ? "bg-malachite-bg" : "bg-amber-bg"
              }`}
            >
              <p className={`font-medium ${converged ? "text-malachite" : "text-amber"}`}>
                {tr.placed} {hasSlabsTgt ? tr.ofSlabs(placedSlabs, tgtSlabs) : ""}
                {hasSlabsTgt && hasAreaTgt ? " · " : ""}
                {hasAreaTgt
                  ? tr.ofArea(
                      placedArea.toFixed(1).replace(".", ","),
                      tgtArea.toFixed(1).replace(".", ","),
                    )
                  : ""}{" "}
                {!converged && hasSlabsTgt && placedSlabs < tgtSlabs
                  ? tr.notPlaced(tgtSlabs - placedSlabs)
                  : null}
                {converged ? (
                  <span aria-hidden="true" className="ml-1">✓</span>
                ) : (
                  <AlertTriangleIcon className="ml-1 inline align-[-2px]" />
                )}
              </p>
              {!converged &&
                shortfalls.map((s) => (
                  <p key={s} className="mt-0.5 text-ink-2">
                    {s}
                  </p>
                ))}
              {hasDup && (
                <p className="mt-0.5 font-medium text-amber">
                  {tr.dupRows}
                </p>
              )}
            </div>
          );
        })()}
        <div className="mt-2">
          <CrossError msg={e.locationsSum} />
        </div>
      </FormGroup>

      {/* Липкая нижняя панель отправки — большой палец достаёт CTA: на
          телефоне над нижним меню, на планшете (меню нет) — у края экрана;
          с мышью (desk:) — в обычном потоке. */}
      {/* Правка 37 — на телефоне и планшете итог и «чего не хватает» —
          в той же липкой панели, что и кнопка (≥1280 — сводка справа). */}
      <div className={STICKY_CTA}>
        <div className="flex min-w-0 flex-1 flex-col xl:hidden" aria-live="polite">
          {(totalLine || stoneLabel) && (
            <span className="tnum truncate text-[15px] font-semibold text-ink">
              {totalLine || stoneLabel}
            </span>
          )}
          {missing.length > 0 ? (
            <button
              type="button"
              onClick={() => goTo(missing[0].target)}
              className="truncate text-left text-[13px] font-medium text-amber focus-visible:outline-none focus-visible:underline"
            >
              {ck.missing}: {missing.map((x) => x.label).join(", ")}
            </button>
          ) : (
            <span className="text-[13px] font-medium text-malachite">{ck.ready}</span>
          )}
        </div>
        <Button
          type="submit"
          size="lg"
          pending={pending}
          className="shrink-0 px-6 xl:w-full"
        >
          {pending ? tr.saving : mode === "pieces" ? ck.acceptPieces : tr.accept}
        </Button>
      </div>
      </div>

      {/* ТЗ №20 §8 — липкая сводка справа (≥1280px): вид, плит, м², узоры,
          локации. Только показ уже введённых значений — отправка, проверки
          и кнопка «Принять партию» остаются в форме, одна. */}
      <aside
        aria-label={tr.summaryAria}
        className="sticky top-6 hidden self-start xl:block"
      >
        <Card className="text-sm">
          <h2 className="mb-3 text-base font-semibold text-ink">{tr.summary}</h2>
          <dl className="flex flex-col gap-2.5">
            <div>
              <dt className="text-xs font-medium text-ink-2">{tr.kind}</dt>
              <dd className="mt-0.5 text-ink">
                {isNewType
                  ? values.newName.trim() || "—"
                  : (stonePick?.type.name ?? "—")}
              </dd>
            </div>
            {mode === "pieces" ? (
              <div>
                <dt className="text-xs font-medium text-ink-2">{ck.modePieces}</dt>
                <dd className="tnum mt-0.5 text-ink">
                  {ck.piecesTotal(pieceTotals.n, pieceTotals.area > 0 ? formatArea2(pieceTotals.area) : "")}
                </dd>
              </div>
            ) : (
              <>
            <div className="flex gap-6">
              <div>
                <dt className="text-xs font-medium text-ink-2">{tr.slabsLabel}</dt>
                <dd className="tnum mt-0.5 text-ink">{effSlabsTotal || "—"}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-ink-2">{tr.areaM2}</dt>
                <dd className="tnum mt-0.5 text-ink">{effAreaTotal || "—"}</dd>
              </div>
            </div>
            {patternsEnabled && (
              <div>
                <dt className="text-xs font-medium text-ink-2">{tr.patterns}</dt>
                <dd className="tnum mt-0.5 text-ink">{patRowIds.length}</dd>
              </div>
            )}
            {sepTotals.n > 0 && (
              <div>
                <dt className="text-xs font-medium text-ink-2">{tr.separateSlabs}</dt>
                <dd className="tnum mt-0.5 text-ink">
                  {tr.sepQty(sepTotals.n, formatArea2(sepTotals.area))}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-xs font-medium text-ink-2">{tr.locations}</dt>
              <dd className="tnum mt-0.5 text-ink">
                {rowIds.length}
                {placement && (
                  <span
                    className={`mt-0.5 block ${
                      placement.converged ? "text-malachite" : "text-amber"
                    }`}
                  >
                    {tr.placed}{" "}
                    {placement.hasSlabsTgt
                      ? tr.ofSlabs(placement.placedSlabs, placement.tgtSlabs)
                      : ""}
                    {placement.hasSlabsTgt && placement.hasAreaTgt ? " · " : ""}
                    {placement.hasAreaTgt
                      ? tr.ofArea(
                          placement.placedArea.toFixed(1).replace(".", ","),
                          placement.tgtArea.toFixed(1).replace(".", ","),
                        )
                      : ""}
                  </span>
                )}
              </dd>
            </div>
              </>
            )}
            {isNewType && newApps.length > 0 && (
              <div>
                <dt className="text-xs font-medium text-ink-2">{ck.apps}</dt>
                <dd className="mt-0.5 text-ink">{newApps.map((a) => spc.app[a] ?? a).join(", ")}</dd>
              </div>
            )}
          </dl>
          {/* Правка 37 — «чего не хватает»: тап ведёт к полю. */}
          <div className="mt-4 border-t border-line pt-3">
            {missing.length > 0 ? (
              <>
                <h3 className="text-xs font-medium text-ink-2">{ck.missing}</h3>
                <ul className="mt-1 flex flex-col">
                  {missing.map((x) => (
                    <li key={x.target + x.label}>
                      <button
                        type="button"
                        onClick={() => goTo(x.target)}
                        className="min-h-9 text-left font-medium text-amber hover:underline focus-visible:outline-none focus-visible:underline"
                      >
                        {x.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="font-medium text-malachite">{ck.ready}</p>
            )}
          </div>
        </Card>
      </aside>
    </form>
  );
}
