"use client";

// ТЗ №14 §3 — форма правки партии (см). Количество readonly без canEditQuantity.
//
// Поля КОНТРОЛИРУЕМЫЕ (value из state) — как в IntakeForm (BUG-01): React 19
// useActionState при возврате { errors } авто-сбрасывает только
// неконтролируемые input'ы; здесь значения живут в state и переживают ответ
// сервера. Файловые input'ы остаются неконтролируемыми (браузер не даёт
// программно восстановить выбранный файл).
//
// ТЗ №18 §3 — «Что здесь»: у каждой строки локации селект узора (как в
// приёмке). Строки существующих локаций несут hidden locId — сервер правит их
// НА МЕСТЕ, а не пересоздаёт: так переживают привязка узора и фотозапросы.
//
// U2 — отправка через onSubmit + startTransition (как IntakeForm/BreakForm),
// не `action=`: после ответа сервера с ошибкой React 19 сбрасывал форму, и
// управляемые <select> (блок, ориентир, «Что здесь») показывали «— выберите —»,
// хотя в состоянии — выбранное; повтор уходил с пустыми полями.

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { submitBatchEdit, type BatchEditFormState } from "./edit-actions";
import Button, { buttonClass } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Field, { inputClass } from "@/components/ui/Field";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import { formatLocation } from "@/lib/locations";
import { orderedErrorMessages } from "@/lib/form-errors";
import WarehouseLocationSelect from "@/components/WarehouseLocationSelect";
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
  sameSlabSizes,
  slabSizesText,
  visibleSlabRows,
  type SlabSize,
  type SlabSizeRaw,
} from "@/lib/slab-sizes";
import AreaHint from "./AreaHint";
import { STICKY_CTA } from "./sticky-cta";
import { useLocale } from "@/lib/i18n/client";
import priemka from "@/i18n/priemka";
import common from "@/i18n/common";
import { numberLocale } from "@/lib/i18n/locale";
import { formatMegabytes, photoSubmitBlock, usePhotoShrink } from "@/lib/client-image";

export type EditPattern = {
  id: string;
  description: string;
  thicknessMm: number | null;
  lengthMm: number | null;
  widthMm: number | null;
  /** W11-A — размеры плит, если разные (null/нет — один размер). */
  slabSizes?: SlabSize[] | null;
  slabsCount: number;
  areaM2: number;
  /** ТЗ №22 — м² узора введены руками (иначе считаются из размера). */
  areaManual: boolean;
  slabsSold: number;
  areaSoldM2: number;
  /** Latest SAMPLE photo id (proxy /api/photo/[id]), if any. */
  photoId: string | null;
  /**
   * W8-A — почему узор нельзя убрать («Есть продажи — убрать нельзя»);
   * null — можно (нет движений и связей). Сервер проверяет заново.
   */
  removeBlockedText?: string | null;
  /**
   * W10-A — сколько плит / м² узора уже ушло со склада (продано, бой,
   * выделено); в локациях лежит «плит узора − ушло». Нет — 0.
   */
  goneSlabs?: number;
  goneArea?: number;
};

export type EditLocation = {
  /** id строки BatchLocation — правка на месте (фотозапросы, «Что здесь»). */
  id: string;
  block: string;
  landmark: string;
  slabsHere: number | null;
  areaHereM2: number | null;
  /** ТЗ №18 §3 — «Что здесь»: id узора; null = «весь приход». */
  batchPatternId: string | null;
};

export type EditBatchProps = {
  batchId: string;
  stoneName: string;
  /** ТЗ №16 B — уже приложенные фото партии (kind BATCH). */
  batchPhotos: Array<{ id: string }>;
  canEditQuantity: boolean;
  hasMovements: boolean;
  minSlabsHint: number | null;
  freeSlabs: number | null;
  freeArea: number | null;
  reservedSlabs: number;
  reservedArea: number;
  slabsTotal: number | null;
  areaTotalM2: number | null;
  /** ТЗ №22 — площадь партии ручная (true) или из плит × размера (false). */
  areaManual: boolean;
  /**
   * W10-A — однородная партия: сколько уже ушло со склада (итог − остаток по
   * freeRemainderFromAggregate). null — плиты / м² не ведутся. Нет — 0.
   */
  goneSlabs?: number | null;
  goneArea?: number | null;
  slabsSoldDirect: number;
  areaSoldDirectM2: number;
  lengthMm: number | null;
  widthMm: number | null;
  thicknessMm: number | null;
  supplierNote: string | null;
  arrivedAtIso: string;
  patterns: EditPattern[];
  locations: EditLocation[];
  blocks: { letter: string; landmarks: string[] }[];
};

const initial: BatchEditFormState = { errors: {} };

function n(v: number | null | undefined): string {
  return v === null || v === undefined ? "" : String(v);
}

function nArea(v: number | null | undefined): string {
  if (v === null || v === undefined) return "";
  return String(v).replace(".", ",");
}

/** Число из поля формы («12,5» → 12.5); NaN — пусто/мусор. */
function num(raw: string): number {
  return Number.parseFloat((raw ?? "").replace(",", "."));
}

/** «280×160» (без единицы) — для заголовка узора и «Что здесь»; "" — не введено. */
function sizeText(l: string, w: string): string {
  const a = l.trim();
  const b = w.trim();
  return /^\d+$/.test(a) && /^\d+$/.test(b) ? `${a}×${b}` : "";
}

/** Стоит ли м² строки локации на авто: пусто в БД или совпало с долей. */
function isAutoLocArea(stored: number | null, auto: number | null): boolean {
  if (stored === null) return true;
  return auto !== null && Math.abs(stored - auto) < 0.0011;
}

/** Контролируемые значения одной строки локации. */
type LocRow = {
  /** React-key строки (стабилен при добавлении/удалении). */
  key: number;
  /** id существующей BatchLocation; null = новая строка. */
  id: string | null;
  block: string;
  landmark: string;
  slabsHere: string;
  /** W7-A B6 — то, что ввели руками; "" = авто (плит здесь × м² плиты). */
  areaHereM2: string;
  /** «Что здесь»: id узора; "" = весь приход. */
  pattern: string;
};

/** W8-A — patId нового узора (в БД его ещё нет): «new:<n>». */
const NEW_PAT_PREFIX = "new:";

/** Контролируемые текстовые значения одного узора. */
type PatRow = {
  /** id узора в БД; у нового — «new:<n>» (так он уходит в patId/locPattern). */
  id: string;
  /** Исходный узор из БД; null — добавлен в этой правке. */
  orig: EditPattern | null;
  description: string;
  thicknessMm: string;
  lengthMm: string;
  widthMm: string;
  slabsCount: string;
  /** У владельца — то, что ввели руками ("" = авто); у склада — как в БД. */
  areaM2: string;
  /** ТЗ №22 — "1" вручную, "" авто. */
  areaManual: string;
  /** W11-A — "1" = у каждой плиты свой размер (sizes), "" — один L×W. */
  perSlab: string;
  /** Строки размеров; лишние (плит стало меньше) хранятся, но не видны. */
  sizes: SlabSizeRaw[];
};

/** W11-A — видимые строки размеров узора (по числу плит). */
function rowSizes(r: PatRow): SlabSizeRaw[] {
  return r.perSlab === "1" ? visibleSlabRows(r.sizes, r.slabsCount) : [];
}

/** W11-A — авто-м² строки узора: сумма плит (свой размер) или плит × L × W. */
function rowAutoArea(r: PatRow, slabs: string = r.slabsCount): string {
  return r.perSlab === "1"
    ? autoAreaFromRowsText(rowSizes(r))
    : autoAreaM2Text(r.lengthMm, r.widthMm, slabs);
}

/** «280×160» / W11-A «280×160, 278×158» — для заголовка и «Что здесь». */
function rowSizeText(r: PatRow): string {
  if (r.perSlab === "1") {
    const sizes = parseSlabSizeRows(rowSizes(r));
    if (sizes === null) return "";
    const mixed = normalizeSlabSizes(sizes);
    return mixed ? slabSizesText(mixed) : `${sizes[0].lengthMm}×${sizes[0].widthMm}`;
  }
  return sizeText(r.lengthMm, r.widthMm);
}

/** W11-A — поменялся ли размер узора (L×W или размеры плит) против БД. */
function rowSizeChanged(r: PatRow, p: EditPattern): boolean {
  const rows = rowSizes(r);
  const first = r.perSlab === "1" ? rows[0] : { lengthMm: r.lengthMm, widthMm: r.widthMm };
  if ((first?.lengthMm ?? "").trim() !== n(p.lengthMm)) return true;
  if ((first?.widthMm ?? "").trim() !== n(p.widthMm)) return true;
  const cur = r.perSlab === "1" ? parseSlabSizeRows(rows) : null;
  return !sameSlabSizes(cur, p.slabSizes ?? null);
}

/** Поля узора по порядку в карточке: ключ ошибки → id DOM-элемента. */
const PAT_FIELDS = [
  ["desc", "patDesc"],
  ["th", "patTh"],
  ["len", "patLen"],
  ["wid", "patWid"],
  ["slabs", "patSlabs"],
  ["area", "patArea"],
  ["photo", "patPhoto"],
] as const;

export default function BatchEditForm(props: EditBatchProps) {
  const [state, action, pending] = useActionState(submitBatchEdit, initial);
  const locale = useLocale();
  const m = priemka[locale];
  const c = common[locale];
  const e = state.errors;
  const bannerRef = useRef<HTMLDivElement>(null);
  // W10-A — фото ужимаются в браузере сразу после выбора (лимит запроса).
  const { shrinking, onPhotoChange } = usePhotoShrink();
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  const onSubmit = (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (pending) return;
    const form = ev.currentTarget;
    const block = photoSubmitBlock(form, shrinking);
    if (!block) {
      setPhotoErr(null);
      const fd = new FormData(form);
      startTransition(() => action(fd));
      return;
    }
    setPhotoErr(block.kind === "busy" ? m.photosBusy : m.photosTooBig(formatMegabytes(block.bytes)));
    requestAnimationFrame(() =>
      document.getElementById("batchPhoto")?.scrollIntoView?.({ block: "center" }),
    );
  };
  const areaFmt = new Intl.NumberFormat(numberLocale(locale), { maximumFractionDigits: 2 });

  // ТЗ №22 — «Авто»: м² = плит × длина × ширина (пока все три заданы); правит
  // количество только владелец. W7-A B1 — в поле площади только то, что ввёл
  // человек; авто-число — подсказкой (placeholder). Иначе очищенное поле тут
  // же заполнялось расчётом обратно.
  const autoOn = props.canEditQuantity;
  const batchAutoInit =
    autoOn &&
    !props.areaManual &&
    autoAreaM2Text(n(props.lengthMm), n(props.widthMm), n(props.slabsTotal)) !== "";

  const [vals, setVals] = useState(() => ({
    slabsTotal: n(props.slabsTotal),
    areaTotalM2: batchAutoInit ? "" : nArea(props.areaTotalM2),
    areaManual: batchAutoInit ? "" : "1",
    lengthMm: n(props.lengthMm),
    widthMm: n(props.widthMm),
    thicknessMm: nArea(props.thicknessMm), // «1,8» — с запятой, как вводят
    arrivedAt: props.arrivedAtIso,
    supplierNote: props.supplierNote ?? "",
  }));
  const setVal =
    (key: keyof typeof vals) => (ev: React.ChangeEvent<HTMLInputElement>) =>
      setVals((v) => ({ ...v, [key]: ev.target.value }));

  const [patRows, setPatRows] = useState<PatRow[]>(() =>
    props.patterns.map((p) => {
      // W11-A — свои размеры плит: строка на плиту.
      const perSlab = p.slabSizes && p.slabSizes.length > 0 ? "1" : "";
      const sizes: SlabSizeRaw[] = (p.slabSizes ?? []).map((x) => ({
        lengthMm: String(x.lengthMm),
        widthMm: String(x.widthMm),
      }));
      const auto =
        autoOn &&
        !p.areaManual &&
        (perSlab
          ? autoAreaFromRowsText(sizes)
          : autoAreaM2Text(n(p.lengthMm), n(p.widthMm), n(p.slabsCount))) !== "";
      return {
        id: p.id,
        orig: p,
        description: p.description,
        thicknessMm: nArea(p.thicknessMm),
        lengthMm: n(p.lengthMm),
        widthMm: n(p.widthMm),
        slabsCount: n(p.slabsCount),
        areaM2: auto ? "" : nArea(p.areaM2),
        areaManual: auto ? "" : "1",
        perSlab,
        sizes,
      };
    }),
  );

  /**
   * м² узора, как их сохранит сервер. Владелец: «Вручную» — введённое, «Авто» —
   * плит × размер. Склад (W7-A B3): количество не правит, но размер — да; у
   * авто-узора новый размер сразу пересчитывает м² (те же плиты).
   */
  const patAreaOf = (r: PatRow): string => {
    if (autoOn) {
      return r.areaManual === "1" ? r.areaM2 : rowAutoArea(r);
    }
    const p = r.orig;
    // W11-A — размеры плит тоже размер: поменяли — авто-м² следуют.
    if (p && !p.areaManual && rowSizeChanged(r, p)) {
      const a = rowAutoArea(r, n(p.slabsCount));
      if (a !== "") return a;
    }
    return r.areaM2;
  };
  // ТЗ №19 §D — у партии с узорами «Плиты / Площадь» = Σ узоров (только
  // чтение; сервер считает итог сам — applyBatchEdit). Без узоров — как было.
  const hasPatterns = props.patterns.length > 0;
  // W8-A — узоры, отмеченные «Убрать» (только владелец): до сохранения их
  // можно вернуть; в форму они не уходят, их id — в patRemove.
  const [removed, setRemoved] = useState<string[]>([]);
  const removedSet = new Set(removed);
  const visiblePats = patRows.filter((r) => !removedSet.has(r.id));
  const canAddRemove = props.canEditQuantity && hasPatterns;
  const patSum = visiblePats.reduce(
    (acc, r) => {
      const sc = Number.parseInt(r.slabsCount, 10);
      const ar = num(patAreaOf(r));
      return {
        slabs: acc.slabs + (Number.isFinite(sc) ? sc : 0),
        area: acc.area + (Number.isFinite(ar) ? ar : 0),
      };
    },
    { slabs: 0, area: 0 },
  );
  const shownSlabsTotal = hasPatterns ? String(patSum.slabs) : vals.slabsTotal;
  const batchAreaManual = !autoOn || vals.areaManual === "1";
  const batchAutoText = autoAreaM2Text(vals.lengthMm, vals.widthMm, vals.slabsTotal);
  // Склад: авто-площадь однородной партии следует за новым размером (B3).
  const warehouseBatchArea = (() => {
    if (autoOn || hasPatterns || props.areaManual) return vals.areaTotalM2;
    const sizeChanged =
      vals.lengthMm.trim() !== n(props.lengthMm) ||
      vals.widthMm.trim() !== n(props.widthMm);
    if (!sizeChanged) return vals.areaTotalM2;
    return autoAreaM2Text(vals.lengthMm, vals.widthMm, n(props.slabsTotal)) || vals.areaTotalM2;
  })();
  /** Значение в поле площади партии (у владельца-«Авто» — пусто). */
  const shownAreaTotal = hasPatterns
    ? patSum.area > 0
      ? formatArea2(patSum.area)
      : ""
    : autoOn
      ? batchAreaManual
        ? vals.areaTotalM2
        : ""
      : warehouseBatchArea;
  /** Площадь партии, как её сохранит сервер (для авто-м² локаций). */
  const effAreaTotal = hasPatterns
    ? patSum.area
    : num(autoOn && !batchAreaManual ? batchAutoText : warehouseBatchArea);

  const setPatArea = (id: string) => (ev: React.ChangeEvent<HTMLInputElement>) => {
    const v = ev.target.value;
    setPatRows((rows) =>
      rows.map((r) =>
        r.id === id ? { ...r, areaM2: v, areaManual: v.trim() === "" ? "" : "1" } : r,
      ),
    );
  };
  const resetPatArea = (id: string) =>
    setPatRows((rows) =>
      rows.map((r) => (r.id === id ? { ...r, areaM2: "", areaManual: "" } : r)),
    );

  const setPat =
    (id: string, key: keyof Omit<PatRow, "id" | "orig" | "sizes">) =>
    (ev: React.ChangeEvent<HTMLInputElement>) =>
      setPatRows((rows) =>
        rows.map((r) => {
          if (r.id !== id) return r;
          const next = { ...r, [key]: ev.target.value };
          // W11-A — плит больше → строк размеров столько же (копия последней).
          if (key === "slabsCount" && r.perSlab === "1") {
            const k = /^\d+$/.test(ev.target.value.trim()) ? Number(ev.target.value.trim()) : 0;
            if (k > 0) next.sizes = growSlabRows(r.sizes, k);
          }
          return next;
        }),
      );
  /**
   * W11-A — «Размер у каждой плиты свой»: L×W → строка на плиту (копии).
   * Выключить — размер узора = первая плита.
   */
  const togglePerSlab = (id: string, on: boolean) =>
    setPatRows((rows) =>
      rows.map((r) => {
        if (r.id !== id) return r;
        if (!on) {
          const first = rowSizes(r)[0];
          return {
            ...r,
            perSlab: "",
            lengthMm: first?.lengthMm ?? r.lengthMm,
            widthMm: first?.widthMm ?? r.widthMm,
          };
        }
        const k0 = /^\d+$/.test(r.slabsCount.trim()) ? Number(r.slabsCount.trim()) : 0;
        // Плит не указано (новый узор) → пара, как в приёмке.
        const k = k0 > 0 ? k0 : 2;
        return {
          ...r,
          perSlab: "1",
          slabsCount: k0 > 0 ? r.slabsCount : "2",
          sizes: growSlabRows([{ lengthMm: r.lengthMm, widthMm: r.widthMm }], k),
        };
      }),
    );
  const setPatSize =
    (id: string, j: number, key: keyof SlabSizeRaw) =>
    (ev: React.ChangeEvent<HTMLInputElement>) => {
      const v = ev.target.value;
      setPatRows((rows) =>
        rows.map((r) => {
          if (r.id !== id) return r;
          const sizes = [...r.sizes];
          sizes[j] = { ...(sizes[j] ?? { lengthMm: "", widthMm: "" }), [key]: v };
          return { ...r, sizes };
        }),
      );
    };

  // W8-A — «+ Ещё узор», как в приёмке: толщина и размер — с последнего узора,
  // плиты, описание и фото — свои. м² — авто (L×W×плит), руками — можно.
  const nextPatKey = useRef(1);
  const addPat = () => {
    const last = visiblePats[visiblePats.length - 1];
    // W11-A — у прошлого узора свои размеры плит → размер первой плиты.
    const lastFirst = last ? rowSizes(last)[0] : undefined;
    const id = `${NEW_PAT_PREFIX}${nextPatKey.current++}`;
    setPatRows((rows) => [
      ...rows,
      {
        id,
        orig: null,
        description: "",
        thicknessMm: last?.thicknessMm ?? "",
        lengthMm: lastFirst?.lengthMm ?? last?.lengthMm ?? "",
        widthMm: lastFirst?.widthMm ?? last?.widthMm ?? "",
        slabsCount: "",
        areaM2: "",
        areaManual: "",
        perSlab: "",
        sizes: [],
      },
    ]);
  };
  /** Убрать узор: новый — сразу, существующий — пометка до сохранения. */
  const removePat = (r: PatRow) => {
    if (r.orig) {
      setRemoved((ids) => (ids.includes(r.id) ? ids : [...ids, r.id]));
      return;
    }
    setPatRows((rows) => rows.filter((x) => x.id !== r.id));
    // Строки «Что здесь» с этим новым узором — снова «весь приход».
    setLocRows((rows) =>
      rows.map((l) => (l.pattern === r.id ? { ...l, pattern: "" } : l)),
    );
  };

  // W7-A — фото узора свёрнуто в «+ Фото» (карточка узора короче).
  const [photoOpen, setPhotoOpen] = useState<Record<string, boolean>>({});

  const emptyLocRow = (key: number): LocRow => ({
    key,
    id: null,
    block: "",
    landmark: "",
    slabsHere: "",
    areaHereM2: "",
    pattern: "",
  });
  const [locRows, setLocRows] = useState<LocRow[]>(() => {
    const rows = props.locations.map((l, i) => {
      // W7-A B6 — м² строки, совпадающие с долей по плитам, — «авто» (пусто,
      // число подсказкой): поменяли плиты здесь или размер — м² следуют.
      let auto: number | null = null;
      if (l.slabsHere !== null) {
        const p = l.batchPatternId
          ? props.patterns.find((x) => x.id === l.batchPatternId)
          : undefined;
        if (p) auto = shareAreaM2(p.areaM2, p.slabsCount, l.slabsHere);
        else if (!hasPatterns) {
          auto = shareAreaM2(props.areaTotalM2, props.slabsTotal, l.slabsHere);
        }
      }
      const autoRow = l.slabsHere !== null && isAutoLocArea(l.areaHereM2, auto);
      return {
        key: i,
        id: l.id,
        block: l.block,
        landmark: l.landmark,
        slabsHere: n(l.slabsHere),
        areaHereM2: autoRow ? "" : nArea(l.areaHereM2),
        pattern: l.batchPatternId ?? "",
      };
    });
    return rows.length > 0 ? rows : [emptyLocRow(0)];
  });
  const nextLocKey = useRef(Math.max(1, props.locations.length));
  const setLoc =
    (rowKey: number, key: keyof Omit<LocRow, "key" | "id">) => (value: string) =>
      setLocRows((rows) =>
        rows.map((r) => (r.key === rowKey ? { ...r, [key]: value } : r)),
      );
  // W8-A — локации убранного узора уходят вместе с ним: не показываем и не
  // отправляем (сервер удалит их в той же транзакции). «Вернуть» — вернёт.
  const visibleLocs = locRows.filter((l) => !removedSet.has(l.pattern));

  /** «Узор 2 · 280×160 · 2 см · 5 пл.» — заголовок карточки узора. */
  // label — для убранного узора: его описание, а не номер (номера у
  // оставшихся сдвигаются, и «Узор 3» мог бы совпасть с новым узором).
  const patSummary = (r: PatRow, i: number, label?: string): string => {
    const th = parseThicknessCm(r.thicknessMm);
    const sc = Number.parseInt(r.slabsCount, 10);
    return [
      label || m.pattern(i + 1),
      rowSizeText(r),
      typeof th === "number" ? `${formatThickness(th)} ${c.cm}` : "",
      Number.isFinite(sc) && sc > 0 ? m.slabsShort(sc) : "",
    ]
      .filter(Boolean)
      .join(" · ");
  };

  /** W7-A B6 — авто-м² строки локации (то же, что подставит сервер). */
  const autoLocArea = (loc: LocRow): number | null => {
    const sh = Number.parseInt(loc.slabsHere, 10);
    if (!Number.isFinite(sh)) return null;
    if (loc.pattern) {
      const r = visiblePats.find((x) => x.id === loc.pattern);
      if (!r) return null;
      return shareAreaM2(num(patAreaOf(r)), Number.parseInt(r.slabsCount, 10), sh);
    }
    if (hasPatterns) return null;
    return shareAreaM2(effAreaTotal, Number.parseInt(vals.slabsTotal, 10), sh);
  };

  // ── W10-A — «Разложено X из Y (остаток)»: локации держат то, что ещё на
  // складе (итог − продано/бой/выделено), — так же сверяет сервер. ──
  const intOf = (raw: string): number | null =>
    /^\d+$/.test(raw.trim()) ? Number.parseInt(raw, 10) : null;
  const patRemainSlabs = (r: PatRow): number =>
    Math.max(0, (intOf(r.slabsCount) ?? 0) - (r.orig?.goneSlabs ?? 0));
  const placement = (() => {
    const placedSlabs = visibleLocs.reduce((s, l) => s + (intOf(l.slabsHere) ?? 0), 0);
    const placedArea = visibleLocs.reduce((s, l) => {
      const a = num(l.areaHereM2);
      return s + (Number.isFinite(a) ? a : (autoLocArea(l) ?? 0));
    }, 0);
    let tgtSlabs: number | null = null;
    let tgtArea: number | null = null;
    if (hasPatterns) {
      tgtSlabs = visiblePats.reduce((s, r) => s + patRemainSlabs(r), 0);
      tgtArea = visiblePats.reduce((s, r) => {
        const a = num(patAreaOf(r));
        return s + Math.max(0, (Number.isFinite(a) ? a : 0) - (r.orig?.goneArea ?? 0));
      }, 0);
    } else {
      const st = intOf(shownSlabsTotal);
      if (st !== null && props.goneSlabs !== null) {
        tgtSlabs = Math.max(0, st - (props.goneSlabs ?? 0));
      }
      if (Number.isFinite(effAreaTotal) && effAreaTotal > 0 && props.goneArea !== null) {
        tgtArea = Math.max(0, effAreaTotal - (props.goneArea ?? 0));
      }
    }
    if (tgtSlabs === null && tgtArea === null) return null;
    if (!visibleLocs.some((l) => intOf(l.slabsHere) !== null || l.areaHereM2.trim() !== "")) {
      return null;
    }
    const converged =
      (tgtSlabs === null || placedSlabs === tgtSlabs) &&
      (tgtArea === null || Math.abs(placedArea - tgtArea) <= 0.01);
    const anyPatternRow = hasPatterns && visibleLocs.some((l) => l.pattern !== "");
    const patLines = anyPatternRow
      ? visiblePats
          .map((r, i) => {
            const placed = visibleLocs
              .filter((l) => l.pattern === r.id)
              .reduce((s, l) => s + (intOf(l.slabsHere) ?? 0), 0);
            const remain = patRemainSlabs(r);
            if (placed === remain) return null;
            const d = r.description.trim();
            const desc = d === m.pattern(i + 1) || d === `Узор ${i + 1}` ? "" : d;
            return m.patPlacedRemain(i + 1, desc, placed, remain);
          })
          .filter((x): x is string => x !== null)
      : [];
    return { placedSlabs, placedArea, tgtSlabs, tgtArea, converged, patLines };
  })();

  // ── W7-A B5/B7 — ошибки: у своего поля, в баннере — в порядке экрана с
  // номером узора/локации; после ответа сервера — фокус на первое поле.
  const errorOrder = (): Array<[string, string]> => {
    const order: Array<[string, string]> = [
      ["lengthMm", "lengthMm"],
      ["widthMm", "widthMm"],
      ["thicknessMm", "thicknessMm"],
      ["slabsTotal", "slabsTotal"],
      ["areaTotalM2", "areaTotalM2"],
      ["arrivedAt", "arrivedAt"],
      ["patterns", "patDesc-0"],
    ];
    for (let i = 0; i < visiblePats.length; i++) {
      for (const [k, dom] of PAT_FIELDS) {
        order.push([`pat-${i}-${k}`, `${dom}-${i}`]);
        // W11-A — строки «Плита N» — после плит и м² (их число = плит).
        if (k === "area") {
          order.push([`pat-${i}-sizes`, `patSlabs-${i}`]);
          const rows = rowSizes(visiblePats[i]);
          for (let j = 0; j < Math.min(rows.length, MAX_SLAB_SIZE_ROWS); j++) {
            order.push([`pat-${i}-size-${j}-len`, `patSizeL-${i}-${j}`]);
            order.push([`pat-${i}-size-${j}-wid`, `patSizeW-${i}-${j}`]);
          }
        }
      }
    }
    order.push(["locations", "locBlock-0"]);
    for (let i = 0; i < visibleLocs.length; i++) {
      order.push([`loc-${i}`, `locBlock-${i}`]);
      order.push([`loc-${i}-slabs`, `locSlabs-${i}`]);
      order.push([`loc-${i}-area`, `locArea-${i}`]);
    }
    return order;
  };

  const bannerMessages = (errs: Record<string, string | undefined>): string[] => {
    const labelled: Record<string, string> = {};
    for (const [k, msg] of Object.entries(errs)) {
      if (!msg) continue;
      const pm = /^pat-(\d+)-/.exec(k);
      const lm = /^loc-(\d+)(?:-|$)/.exec(k);
      // W11-A — строка размера плиты: «Узор 1 · Плита 2: …».
      const sm = /^pat-\d+-size-(\d+)-/.exec(k);
      labelled[k] = pm
        ? `${m.pattern(Number(pm[1]) + 1)}${sm ? ` · ${m.slabN(Number(sm[1]) + 1)}` : ""}: ${msg}`
        : lm
          ? `${m.location(Number(lm[1]) + 1)}: ${msg}`
          : msg;
    }
    // Сервер дублирует ошибку поля в form — без номера она повторилась бы.
    if (
      labelled.form &&
      Object.entries(errs).some(([k, msg]) => k !== "form" && msg === errs.form)
    ) {
      delete labelled.form;
    }
    return orderedErrorMessages(labelled, ["form", ...errorOrder().map(([k]) => k)]);
  };

  useEffect(() => {
    const errs = state.errors;
    if (Object.keys(errs).length === 0) return;
    const hit = errorOrder().find(([k]) => errs[k]);
    const el =
      (hit ? document.getElementById(hit[1]) : null) ?? bannerRef.current;
    if (!el) return;
    // Поле — в центр экрана: снизу его не закрывает липкая кнопка «Сохранить».
    el.scrollIntoView?.({ block: "center" });
    if (el !== bannerRef.current) el.focus({ preventScroll: true });
    // Только на новый ответ сервера, не на каждый ввод.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const photoInputClass =
    "block w-full rounded-card border border-dashed border-line-strong bg-marble p-3 text-sm text-ink-2 file:mr-3 file:rounded-field file:border file:border-line-strong file:bg-marble file:px-3 file:py-2 file:text-sm file:font-medium file:text-ink hover:file:bg-stone-100";

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      <input type="hidden" name="batchId" value={props.batchId} />
      <input
        type="hidden"
        name="expectedSlabsTotal"
        value={n(props.slabsTotal)}
      />
      <input
        type="hidden"
        name="expectedAreaTotalM2"
        value={nArea(props.areaTotalM2)}
      />
      <input
        type="hidden"
        name="expectedSlabsSoldDirect"
        value={String(props.slabsSoldDirect)}
      />
      <input
        type="hidden"
        name="expectedAreaSoldDirectM2"
        value={nArea(props.areaSoldDirectM2) || "0"}
      />
      <input type="hidden" name="expectedLengthMm" value={n(props.lengthMm)} />
      <input type="hidden" name="expectedWidthMm" value={n(props.widthMm)} />
      <input
        type="hidden"
        name="expectedThicknessMm"
        value={n(props.thicknessMm)}
      />
      <input
        type="hidden"
        name="expectedSupplierNote"
        value={props.supplierNote ?? ""}
      />
      <input type="hidden" name="expectedArrivedAt" value={props.arrivedAtIso} />


      {(() => {
        const banner = bannerMessages(photoErr ? { ...e, photos: photoErr } : e);
        if (banner.length === 0) return null;
        return (
          <div ref={bannerRef} tabIndex={-1} className="scroll-mt-4 outline-none">
            <Alert variant="danger" title={m.checkData}>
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
          </div>
        );
      })()}

      <Alert variant="info" title={props.stoneName}>
        {props.hasMovements ? (
          <p>
            {m.hasMovements}
            {props.minSlabsHint !== null && (
              <>
                {" "}
                {m.minSlabs} <strong>{props.minSlabsHint}</strong>.
              </>
            )}
          </p>
        ) : null}
        {(props.freeSlabs !== null || props.freeArea !== null) && (
          <p className="mt-1 text-sm text-ink-2">
            {m.freeLabel}{" "}
            {props.freeSlabs !== null && c.slabs(props.freeSlabs)}
            {props.freeSlabs !== null && props.freeArea !== null && " / "}
            {props.freeArea !== null &&
              `${props.freeArea.toFixed(2).replace(".", ",")} ${c.m2}`}
            {(props.reservedSlabs > 0 || props.reservedArea > 0) &&
              m.inHolds(props.reservedSlabs, props.reservedArea.toFixed(2).replace(".", ","))}
          </p>
        )}
        {!props.canEditQuantity && (
          // W7-A — склад сразу видит, что ему можно менять.
          <p className="mt-1 text-sm font-medium text-amber">
            {m.warehouseCanEdit}
          </p>
        )}
      </Alert>

      {/* ТЗ №22 A4 — размер до количества: площадь считается из него.
          W10-A — у партии с узорами размер живёт в каждом узоре: общий блок
          (всегда пустой) не показываем, значения уходят как были. */}
      {hasPatterns ? (
        <>
          <input type="hidden" name="lengthMm" value={vals.lengthMm} />
          <input type="hidden" name="widthMm" value={vals.widthMm} />
          <input type="hidden" name="thicknessMm" value={vals.thicknessMm} />
        </>
      ) : (
      <Card>
        <h2 className="mb-3 text-base font-semibold text-ink">{m.slabSize}</h2>
        <div className="grid grid-cols-3 gap-3">
          <Field
            id="lengthMm"
            name="lengthMm"
            label={m.length} suffix={c.cm}
            inputMode="numeric"
            value={vals.lengthMm}
            onChange={setVal("lengthMm")}
            error={e.lengthMm}
          />
          <Field
            id="widthMm"
            name="widthMm"
            label={m.width} suffix={c.cm}
            inputMode="numeric"
            value={vals.widthMm}
            onChange={setVal("widthMm")}
            error={e.widthMm}
          />
          <Field
            id="thicknessMm"
            name="thicknessMm"
            label={
              // ТЗ №19 A3 — однородной партии толщина обязательна; с узорами
              // она задаётся в каждом узоре.
              hasPatterns ? (
                m.thickness
              ) : (
                <>
                  {m.thickness} <span className="text-carnelian">*</span>
                </>
              )
            }
            suffix={c.cm}
            inputMode="decimal"
            value={vals.thicknessMm}
            onChange={setVal("thicknessMm")}
            error={e.thicknessMm}
          />
        </div>
      </Card>
      )}

      <Card>
        <h2 className="mb-3 text-base font-semibold text-ink">{m.quantity}</h2>
        {hasPatterns && (
          <p className="-mt-2 mb-3 text-sm text-ink-2">
            {m.sumEditHint}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field
            id="slabsTotal"
            name="slabsTotal"
            label={hasPatterns ? m.slabsPluralFromPatterns : m.slabsPlural}
            inputMode="numeric"
            value={shownSlabsTotal}
            onChange={setVal("slabsTotal")}
            readOnly={hasPatterns || !props.canEditQuantity}
            tabIndex={hasPatterns ? -1 : undefined}
            className={hasPatterns ? "tnum bg-stone-100 text-ink-2" : undefined}
            error={e.slabsTotal}
            hint={
              props.minSlabsHint !== null && props.minSlabsHint > 0
                ? m.notLess(props.minSlabsHint)
                : undefined
            }
          />
          <Field
            id="areaTotalM2"
            name="areaTotalM2"
            label={hasPatterns ? m.areaFromPatterns : m.areaM2}
            inputMode="decimal"
            value={shownAreaTotal}
            placeholder={hasPatterns ? undefined : batchAutoText || m.auto}
            onChange={(ev) => {
              // ТЗ №22 A3 — ввели руками → «Вручную»; очистили → «Авто».
              const v = ev.target.value;
              setVals((x) => ({ ...x, areaTotalM2: v, areaManual: v.trim() === "" ? "" : "1" }));
            }}
            readOnly={hasPatterns || !props.canEditQuantity}
            tabIndex={hasPatterns ? -1 : undefined}
            className={hasPatterns ? "tnum bg-stone-100 text-ink-2" : undefined}
            error={e.areaTotalM2}
          />
        </div>
        {!hasPatterns && autoOn && (
          <>
            <input type="hidden" name="areaManual" value={batchAreaManual ? "1" : "0"} />
            <AreaHint
              slabs={vals.slabsTotal}
              lengthCm={vals.lengthMm}
              widthCm={vals.widthMm}
              manual={batchAreaManual}
              value={vals.areaTotalM2}
              onRecalc={() => setVals((x) => ({ ...x, areaTotalM2: "", areaManual: "" }))}
            />
          </>
        )}
      </Card>

      <Card>
        <h2 className="mb-3 text-base font-semibold text-ink">{m.details}</h2>
        <div className="flex flex-col gap-3">
          <Field
            id="arrivedAt"
            name="arrivedAt"
            type="date"
            label={m.arrivedAt}
            value={vals.arrivedAt}
            onChange={setVal("arrivedAt")}
            error={e.arrivedAt}
          />
          <Field
            id="supplierNote"
            name="supplierNote"
            label={m.supplier}
            value={vals.supplierNote}
            onChange={setVal("supplierNote")}
          />

          {/* ТЗ №16 B / §106 — фото партии доступно и в редактировании.
              Только добавление: §1.9 «фото хранится вечно, DELETE нет». */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="batchPhoto"
              className="text-sm font-semibold text-ink"
            >
              {m.batchPhoto}
            </label>
            {props.batchPhotos.length > 0 && (
              <ul className="mb-1 flex flex-wrap gap-2">
                {props.batchPhotos.map((ph) => (
                  <li key={ph.id}>
                    <a
                      href={`/api/photo/${ph.id}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/photo/${ph.id}`}
                        alt={m.batchPhoto}
                        loading="lazy"
                        className="h-16 w-16 rounded-field object-cover"
                      />
                    </a>
                  </li>
                ))}
              </ul>
            )}
            <input
              id="batchPhoto"
              name="batchPhoto"
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              onChange={onPhotoChange}
              className={photoInputClass}
            />
            <p className="text-xs text-ink-2">
              {props.batchPhotos.length > 0
                ? m.newPhotosAdded
                : m.howArrived}
            </p>
            {photoErr && (
              <p className="text-sm font-medium text-carnelian">{photoErr}</p>
            )}
          </div>
        </div>
      </Card>

      {props.patterns.length > 0 && (
        <Card>
          <h2 className="mb-3 text-base font-semibold text-ink">{m.patternsSub}</h2>
          {e.patterns && (
            <p className="mb-3 text-sm font-medium text-carnelian">{e.patterns}</p>
          )}
          <div className="flex flex-col gap-3">
            {visiblePats.map((r, i) => {
              const p = r.orig;
              const isNew = p === null;
              // W7-A — заголовок узора говорит, что в нём: размер, толщина, плиты.
              const heading = patSummary(r, i);
              const shownArea = patAreaOf(r);
              const ownerAuto = autoOn && r.areaManual !== "1";
              const open = photoOpen[r.id] === true || Boolean(e[`pat-${i}-photo`]);
              const blockedText = p?.removeBlockedText ?? null;
              const showRemove = canAddRemove && visiblePats.length > 1;
              // W11-A — «Размер у каждой плиты свой».
              const perSlab = r.perSlab === "1";
              const sizeRows = rowSizes(r);
              return (
                <div
                  key={r.id}
                  className="rounded-card border border-line bg-marble p-3"
                >
                  <input type="hidden" name="patId" value={r.id} />
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <p className="tnum min-w-0 text-base font-semibold text-ink">
                      {heading}
                      {isNew && (
                        <Badge variant="info" className="ml-2 align-middle">
                          {m.newBadge}
                        </Badge>
                      )}
                    </p>
                    {/* W8-A — «Убрать» (только владелец; последний узор не
                        убирается). Узор с продажами/бронями/боем — кнопка
                        погашена, причина видна текстом ниже. */}
                    {showRemove && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={blockedText !== null}
                        aria-describedby={blockedText ? `patBlocked-${i}` : undefined}
                        onClick={() => removePat(r)}
                        className="shrink-0 text-carnelian hover:bg-carnelian-bg"
                      >
                        {m.remove}
                      </Button>
                    )}
                  </div>
                  {showRemove && blockedText && (
                    <p id={`patBlocked-${i}`} className="-mt-1 mb-2 text-xs text-ink-2">
                      {blockedText}
                    </p>
                  )}
                  <Field
                    id={`patDesc-${i}`}
                    name="patDesc"
                    label={m.description}
                    placeholder={m.pattern(i + 1)}
                    value={r.description}
                    onChange={setPat(r.id, "description")}
                    error={e[`pat-${i}-desc`]}
                  />
                  {/* W7-A — компактно: размер и толщина одной строкой, плиты и
                      м² — следующей (на ≥sm — всё в одну строку). */}
                  <div
                    className={
                      perSlab
                        ? "mt-3 grid grid-cols-3 gap-3"
                        : "mt-3 grid grid-cols-6 gap-3 sm:grid-cols-5"
                    }
                  >
                    <div className={perSlab ? "" : "col-span-2 sm:col-span-1"}>
                      <Field
                        id={`patTh-${i}`}
                        name="patThickness"
                        label={m.thickShort}
                        inputMode="decimal"
                                    value={r.thicknessMm}
                        onChange={setPat(r.id, "thicknessMm")}
                        error={e[`pat-${i}-th`]}
                      />
                    </div>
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
                        id={`patLen-${i}`}
                        name="patLength"
                        label={`${m.length}, ${c.cm}`}
                        inputMode="numeric"
                        value={r.lengthMm}
                        onChange={setPat(r.id, "lengthMm")}
                        error={e[`pat-${i}-len`]}
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <Field
                        id={`patWid-${i}`}
                        name="patWidth"
                        label={`${m.width}, ${c.cm}`}
                        inputMode="numeric"
                        value={r.widthMm}
                        onChange={setPat(r.id, "widthMm")}
                        error={e[`pat-${i}-wid`]}
                      />
                    </div>
                    </>
                    )}
                    <div className={perSlab ? "" : "col-span-3 sm:col-span-1"}>
                      <Field
                        id={`patSlabs-${i}`}
                        name="patSlabs"
                        label={p ? m.slabsSold(p.slabsSold) : m.slabsLabel}
                        inputMode="numeric"
                        value={r.slabsCount}
                        onChange={setPat(r.id, "slabsCount")}
                        readOnly={!props.canEditQuantity}
                        error={e[`pat-${i}-slabs`] ?? e[`pat-${i}-sizes`]}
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
                        id={`patArea-${i}`}
                        name="patArea"
                        label={p ? m.m2Sold(areaFmt.format(p.areaSoldM2)) : c.m2}
                        inputMode="decimal"
                        // W7-A B1 — у владельца пусто = авто, расчёт подсказкой;
                        // у склада — м² как сохранятся (с пересчётом по размеру).
                        placeholder={ownerAuto ? rowAutoArea(r) || m.auto : m.auto}
                        value={ownerAuto ? "" : shownArea}
                        onChange={setPatArea(r.id)}
                        readOnly={!props.canEditQuantity}
                        error={e[`pat-${i}-area`]}
                      />
                      {autoOn && (
                        <>
                          <input
                            type="hidden"
                            name="patAreaManual"
                            value={r.areaManual === "1" ? "1" : "0"}
                          />
                          <AreaHint
                            compact
                            slabs={r.slabsCount}
                            lengthCm={r.lengthMm}
                            widthCm={r.widthMm}
                            sizes={perSlab ? sizeRows : undefined}
                            manual={r.areaManual === "1"}
                            value={r.areaM2}
                            onRecalc={() => resetPatArea(r.id)}
                          />
                        </>
                      )}
                      {!autoOn && p && !p.areaManual && (
                        <span className="text-xs text-ink-2">{m.auto}</span>
                      )}
                    </div>
                  </div>
                  {/* W11-A — строка «Плита N: длина × ширина» на каждую плиту. */}
                  <input
                    type="hidden"
                    name="patSizes"
                    value={perSlab ? encodeSlabSizesField(sizeRows) : ""}
                  />
                  {perSlab && sizeRows.length > 0 && (
                    <div className="mt-3 flex flex-col gap-2" role="group" aria-label={m.perSlabOn}>
                      <div className="grid grid-cols-[4.5rem_1fr_1rem_1fr] items-end gap-x-2">
                        <span />
                        <span className="text-xs font-medium text-ink-2">
                          {m.length}, {c.cm}
                        </span>
                        <span />
                        <span className="text-xs font-medium text-ink-2">
                          {m.width}, {c.cm}
                        </span>
                      </div>
                      {sizeRows.map((row, j) => {
                        const errL = e[`pat-${i}-size-${j}-len`];
                        const errW = e[`pat-${i}-size-${j}-wid`];
                        const slabName = m.slabN(j + 1);
                        return (
                          <div key={j} className="flex flex-col gap-1">
                            <div className="grid grid-cols-[4.5rem_1fr_1rem_1fr] items-center gap-x-2">
                              <span className="text-sm text-ink-2">{slabName}</span>
                              <input
                                id={`patSizeL-${i}-${j}`}
                                inputMode="numeric"
                                aria-label={`${slabName}: ${m.length}, ${c.cm}`}
                                aria-invalid={errL ? true : undefined}
                                value={row.lengthMm}
                                onChange={setPatSize(r.id, j, "lengthMm")}
                                className={inputClass + " tnum"}
                              />
                              <span className="text-center text-ink-2" aria-hidden="true">×</span>
                              <input
                                id={`patSizeW-${i}-${j}`}
                                inputMode="numeric"
                                aria-label={`${slabName}: ${m.width}, ${c.cm}`}
                                aria-invalid={errW ? true : undefined}
                                value={row.widthMm}
                                onChange={setPatSize(r.id, j, "widthMm")}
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
                    </div>
                  )}
                  <Button
                    variant="ghost"
                    size="md"
                    className="mt-2"
                    onClick={() => togglePerSlab(r.id, !perSlab)}
                  >
                    {perSlab ? m.perSlabOff : m.perSlabOn}
                  </Button>
                  {/* ТЗ №14 §3 — фото узора: тот же SAMPLE+batchPatternId путь,
                      что приёмка. W7-A — свёрнуто в «+ Фото»; сами input'ы есть
                      всегда (скрыты): patPhoto — параллельный массив с patId. */}
                  <div className="mt-2 flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-expanded={open}
                        aria-controls={`patPhotoBox-${i}`}
                        onClick={() =>
                          setPhotoOpen((o) => ({ ...o, [r.id]: !open }))
                        }
                      >
                        {open ? m.hidePhoto : m.addPhoto}
                      </Button>
                      {p?.photoId ? (
                        <span className="text-sm text-ink-2">
                          {m.now}{" "}
                          <a
                            href={`/api/photo/${p.photoId}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex min-h-11 items-center font-medium text-honey-ink underline desk:min-h-0"
                          >
                            {m.open}
                          </a>
                        </span>
                      ) : (
                        <span className="text-sm text-ink-2">{m.noPhotoYet}</span>
                      )}
                    </div>
                    <div
                      id={`patPhotoBox-${i}`}
                      className={open ? "flex flex-col gap-1.5" : "hidden"}
                    >
                      <label htmlFor={`patPhoto-${i}`} className="sr-only">
                        {m.patternPhoto}
                      </label>
                      <input
                        id={`patPhoto-${i}`}
                        name="patPhoto"
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={onPhotoChange}
                        className={photoInputClass}
                        aria-invalid={e[`pat-${i}-photo`] ? true : undefined}
                      />
                      {e[`pat-${i}-photo`] && (
                        <p className="text-sm font-medium text-carnelian">
                          {e[`pat-${i}-photo`]}
                        </p>
                      )}
                      {p?.photoId && (
                        <label className="mt-1 flex min-h-11 items-center gap-2 text-sm text-ink">
                          <input
                            type="checkbox"
                            name={`patPhotoClear-${p.id}`}
                            value="1"
                            className="h-5 w-5 accent-ink"
                          />
                          {m.removePatternPhoto}
                        </label>
                      )}
                      {p && (
                        <p className="text-xs text-ink-2">
                          {m.oldPhotoArchive}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* W8-A — убранные узоры: видно, что уйдёт при сохранении (вместе
                с локациями); до сохранения — «Вернуть». */}
            {patRows
              .filter((r) => removedSet.has(r.id))
              .map((r) => {
                const locs = locRows
                  .filter((l) => l.pattern === r.id && l.block.trim() !== "")
                  .map((l) => {
                    const where = formatLocation(l.block, l.landmark, locale);
                    const sh = Number.parseInt(l.slabsHere, 10);
                    return Number.isFinite(sh) ? `${where} (${m.slabsShort(sh)})` : where;
                  });
                return (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-dashed border-carnelian bg-carnelian-bg px-3 py-2"
                  >
                    <input type="hidden" name="patRemove" value={r.id} />
                    <div className="min-w-0 text-sm text-ink">
                      <p className="tnum font-semibold line-through">
                        {(() => {
                          const d = (r.orig?.description ?? r.description).trim();
                          return patSummary(r, patRows.indexOf(r), d ? `«${d}»` : undefined);
                        })()}
                      </p>
                      <p className="text-carnelian">{m.willRemove}</p>
                      {locs.length > 0 && (
                        <p className="text-ink-2">{m.goesWithLocs(locs.join(", "))}</p>
                      )}
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setRemoved((ids) => ids.filter((x) => x !== r.id))}
                    >
                      {m.undoRemove}
                    </Button>
                  </div>
                );
              })}

            {canAddRemove && (
              <Button variant="secondary" size="sm" onClick={addPat} className="self-start">
                {m.addPattern}
              </Button>
            )}

            {/* W7-A — живой итог: сколько всего плит и м² в партии. */}
            <p
              className="tnum rounded-card border border-line bg-stone-100 px-3 py-2 text-sm font-semibold text-ink"
              aria-live="polite"
            >
              {m.totalLine(patSum.slabs, formatArea2(patSum.area))}
            </p>
          </div>
        </Card>
      )}

      <Card>
        <h2 className="mb-3 text-base font-semibold text-ink">{m.locations}</h2>
        {e.locations && (
          <p className="mb-3 text-sm font-medium text-carnelian">{e.locations}</p>
        )}
        <div className="flex flex-col gap-4">
          {visibleLocs.map((loc, i) => {
            const autoA = autoLocArea(loc);
            return (
              <div
                key={loc.key}
                className="rounded-card border border-line p-3"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-base font-semibold text-ink">
                    {m.location(i + 1)}
                  </span>
                  {visibleLocs.length > 1 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setLocRows((rows) => rows.filter((r) => r.key !== loc.key))
                      }
                      className="text-carnelian hover:bg-carnelian-bg"
                    >
                      {m.remove}
                    </Button>
                  )}
                </div>
                {/* id существующей строки — сервер правит её на месте (фотозапросы
                    и «Что здесь» переживают правку); пусто = новая строка. */}
                <input type="hidden" name="locId" value={loc.id ?? ""} />
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {/* ТЗ №17 §6 — локация только из карты склада (см. приёмку).
                      W7-A B11 — на телефоне по одному в строке: «— выберите
                      блок —» в половину ширины 390 px обрезался. */}
                  <div className="col-span-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <WarehouseLocationSelect
                      blocks={props.blocks}
                      index={i}
                      block={loc.block}
                      landmark={loc.landmark}
                      onBlockChange={(v) => {
                        setLocRows((rows) =>
                          rows.map((r) =>
                            r.key === loc.key ? { ...r, block: v, landmark: "" } : r,
                          ),
                        );
                      }}
                      onLandmarkChange={setLoc(loc.key, "landmark")}
                      blockError={e[`loc-${i}`]}
                    />
                  </div>
                  {/* ТЗ №18 §3 — «Что здесь»: какой узор лежит в этом месте.
                      Тот же селект, что в приёмке: номер, размер, описание. */}
                  {props.patterns.length > 0 && (
                    <div className="col-span-2 sm:col-span-4">
                      <Field id={`locPattern-${i}`} label={m.whatHere}>
                        <select
                          id={`locPattern-${i}`}
                          name="locPattern"
                          value={loc.pattern}
                          onChange={(ev) => setLoc(loc.key, "pattern")(ev.target.value)}
                          className={inputClass}
                        >
                          <option value="">{m.wholeArrival}</option>
                          {visiblePats.map((p, pidx) => (
                            <option key={p.id} value={p.id}>
                              {m.patternOption(
                                pidx + 1,
                                rowSizeText(p),
                                // «Узор N» — описание по умолчанию: дважды не пишем.
                                p.description.trim() === m.pattern(pidx + 1) ||
                                  p.description.trim() === `Узор ${pidx + 1}`
                                  ? ""
                                  : p.description.trim(),
                              )}
                            </option>
                          ))}
                        </select>
                      </Field>
                    </div>
                  )}
                  <Field
                    id={`locSlabs-${i}`}
                    name="locSlabs"
                    label={m.slabsHere}
                    inputMode="numeric"
                    value={loc.slabsHere}
                    onChange={(ev) => setLoc(loc.key, "slabsHere")(ev.target.value)}
                    error={e[`loc-${i}-slabs`]}
                  />
                  <Field
                    id={`locArea-${i}`}
                    name="locArea"
                    label={m.m2Here}
                    inputMode="decimal"
                    // W7-A B6 — пусто = авто (плит здесь × м² плиты узора или
                    // партии); число видно подсказкой, руками — можно.
                    placeholder={autoA === null ? undefined : formatArea2(autoA)}
                    value={loc.areaHereM2}
                    onChange={(ev) => setLoc(loc.key, "areaHereM2")(ev.target.value)}
                    error={e[`loc-${i}-area`]}
                  />
                </div>
              </div>
            );
          })}
        </div>
        {placement && (
          <div className="mt-3 text-sm" aria-live="polite">
            <p
              className={`tnum font-medium ${
                placement.converged ? "text-malachite" : "text-amber"
              }`}
            >
              {placement.tgtSlabs === null ? `${m.placed} ` : ""}
              {placement.tgtSlabs !== null
                ? m.placedRemain(placement.placedSlabs, placement.tgtSlabs)
                : ""}
              {placement.tgtSlabs !== null && placement.tgtArea !== null ? " · " : ""}
              {placement.tgtArea !== null
                ? m.placedRemainArea(
                    formatArea2(placement.placedArea),
                    formatArea2(placement.tgtArea),
                  )
                : ""}
            </p>
            {placement.patLines.map((line) => (
              <p key={line} className="tnum mt-0.5 text-ink-2">
                {line}
              </p>
            ))}
          </div>
        )}
        <Button
          type="button"
          variant="secondary"
          className="mt-3 w-full border-dashed"
          onClick={() =>
            setLocRows((rows) => [...rows, emptyLocRow(nextLocKey.current++)])
          }
        >
          {m.addLocation}
        </Button>
      </Card>

      {/* U2 — одна главная кнопка (lg), липкая на касании; «Отмена» —
          второстепенная, к списку принятых партий. */}
      <div className={`${STICKY_CTA} flex items-center gap-2 desk:flex-row-reverse desk:justify-start`}>
        <Button type="submit" size="lg" pending={pending} className="flex-1 desk:flex-none">
          {pending ? m.saving : c.save}
        </Button>
        <a href="/priemka?list=1" className={buttonClass("secondary", "md", "desk:flex-none")}>
          {c.cancel}
        </a>
      </div>
    </form>
  );
}
