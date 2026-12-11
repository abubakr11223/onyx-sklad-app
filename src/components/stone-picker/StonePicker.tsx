"use client";

// Единый выбор камня — одна панель для всех экранов (продажа, бронь, шоу-рум,
// образцы, подборки, фотозапрос…). Сверху поиск по мере ввода (сервер,
// /api/stone-picker) и «Сканировать QR»; до ввода — породы со счётчиками и
// «Недавние»; дальше вид → партия / узор → плита или кусок. В списке всегда
// одна страница (30 строк) и «Показать ещё» — никаких тысяч строк и
// предупреждений «список ограничен».
//
// Клавиатура: ↑/↓ — строка, Enter — выбрать, Esc — назад к видам / закрыть
// (закрытие — у листа). Что можно выбрать, решает контекст экрана на сервере
// (src/lib/stone-picker.ts); недоступная единица — серая, с причиной.

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type {
  PickerCodeHit,
  PickerContext,
  PickerHome,
  PickerKind,
  PickerType,
  PickerTypesPage,
  PickerUnit,
  PickerUnitsPage,
} from "@/lib/stone-picker";
import { normalizeStoneCode } from "@/lib/stone-code";
import { useLocale } from "@/lib/i18n/client";
import dict from "@/i18n/stone-picker";
import Badge, { chipClass } from "@/components/ui/Badge";
import { LIST_BLOCK, LIST_ITEM, merge } from "@/components/ui/ios";
import { sectionTitleClass } from "@/components/ui/List";
import { QrIcon } from "@/components/shell/hub-icons";
import StoneThumb from "@/app/prodazha/_ui/StoneThumb";
import { SearchIconSlot, searchInputClass } from "@/app/prodazha/_ui/rows";
import {
  fetchPickerCode,
  fetchPickerHome,
  fetchPickerType,
  fetchPickerTypes,
  fetchPickerUnits,
} from "./api";
import QrCamera from "./QrCamera";
import { dropRecentStone, pushRecentStone, useRecentStones } from "./recents";

const DEBOUNCE_MS = 220;

export type PickerCodeTarget = PickerCodeHit["target"];

export interface StonePickerProps {
  context: PickerContext;
  /** «type» — выбирается вид; «unit» — вид, затем его единица. */
  level: "type" | "unit";
  onPickType?: (type: PickerType, target?: PickerCodeTarget) => void;
  onPickUnit?: (unit: PickerUnit, type: PickerType) => void;
  /** Открыть сразу на единицах этого вида (поле уже заполнено). */
  startTypeId?: string | null;
  /** Текущее значение поля — строка отмечена галочкой. */
  selectedValue?: string | null;
  autoFocus?: boolean;
  /** В потоке страницы (шаг формы), а не в листе: список не скроллится сам. */
  inline?: boolean;
  /** id поля поиска (фокус из формы при «не заполнено»). */
  inputId?: string;
  /** Запрос, с которым открывается поиск (глубокая ссылка ?catalogQ=). */
  initialQuery?: string;
}

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return v;
}

type Loaded<T> = { key: string; data: T | null; error: boolean };

function CheckMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-5 shrink-0 text-honey-ink" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function Row({
  id,
  active,
  selected,
  disabled,
  onPick,
  onHover,
  media,
  title,
  subtitle,
  place,
  after,
  chevron,
}: {
  id: string;
  active: boolean;
  selected?: boolean;
  disabled?: boolean;
  onPick: () => void;
  onHover: () => void;
  media: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  place?: ReactNode;
  after?: ReactNode;
  chevron?: boolean;
}) {
  return (
    <li role="presentation" className="group/row">
      <button
        type="button"
        role="option"
        id={id}
        aria-selected={selected ? true : false}
        aria-disabled={disabled || undefined}
        data-active={active || undefined}
        onClick={disabled ? undefined : onPick}
        onMouseMove={onHover}
        className={merge(
          disabled ? LIST_ITEM.content : LIST_ITEM.contentLink,
          "w-full text-left focus-visible:outline-none focus-visible:bg-ink/[0.06]",
          active && !disabled && "bg-honey/25 dark:bg-honey/30",
          disabled && "cursor-default",
        )}
      >
        <div className={merge(LIST_ITEM.media, "items-center", disabled && "opacity-50")}>{media}</div>
        <div className={merge(LIST_ITEM.inner, "min-w-0 group-last/row:hairline-transparent")}>
          <div className={merge(LIST_ITEM.titleWrap, "gap-2")}>
            <div className={merge("min-w-0 flex-1 font-medium leading-snug", disabled && "text-ink-3")}>{title}</div>
            {after && <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">{after}</div>}
            {selected && <CheckMark />}
            {chevron && !selected && (
              <svg viewBox="0 0 8 14" width={8} height={14} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={merge(LIST_ITEM.chevron, "text-ink")}>
                <path d="M1 1l6 6-6 6" />
              </svg>
            )}
          </div>
          {subtitle && (
            <div className={merge(LIST_ITEM.text, "tnum text-[15px] leading-snug", disabled && "text-ink-3")}>{subtitle}</div>
          )}
          {place && <div className="text-[13px] leading-snug text-ink-2">{place}</div>}
        </div>
      </button>
    </li>
  );
}

function RowsSkeleton() {
  return (
    <ul className={LIST_BLOCK} aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <li key={i} className="flex items-center gap-3 px-4 py-3">
          <span className="size-11 shrink-0 animate-pulse rounded-lg bg-stone-100" />
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <span className="h-4 w-2/3 animate-pulse rounded bg-stone-100" />
            <span className="h-3 w-1/2 animate-pulse rounded bg-stone-100" />
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function StonePicker({
  context,
  level,
  onPickType,
  onPickUnit,
  startTypeId = null,
  selectedValue = null,
  autoFocus = false,
  inline = false,
  inputId,
  initialQuery = "",
}: StonePickerProps) {
  const locale = useLocale();
  const t = dict[locale];
  const uid = useId();
  const listId = `${uid}-list`;
  const fieldId = inputId ?? `${uid}-q`;
  const inputRef = useRef<HTMLInputElement>(null);
  const recents = useRecentStones();

  // ── Состояние ──
  const [typeId, setTypeId] = useState<string | null>(level === "unit" ? startTypeId : null);
  const [typesQ, setTypesQ] = useState(initialQuery);
  const [unitsQ, setUnitsQ] = useState("");
  const [rock, setRock] = useState<string | null>(null);
  const [kind, setKind] = useState<PickerKind | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [home, setHome] = useState<PickerHome | null>(null);
  const [typesRes, setTypesRes] = useState<Loaded<PickerTypesPage> | null>(null);
  const [unitsRes, setUnitsRes] = useState<Loaded<PickerUnitsPage> | null>(null);
  const [codeRes, setCodeRes] = useState<{ key: string; hit: PickerCodeHit | null } | null>(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeRaw, setActive] = useState<{ key: string; index: number }>({ key: "", index: -1 });

  const onUnits = typeId !== null;
  const q = onUnits ? unitsQ : typesQ;
  const dTypesQ = useDebounced(typesQ.trim(), typesQ.trim() === "" ? 0 : DEBOUNCE_MS);
  const dUnitsQ = useDebounced(unitsQ.trim(), unitsQ.trim() === "" ? 0 : DEBOUNCE_MS);

  const typesKey = `${context}|${dTypesQ}|${rock ?? ""}|${attempt}`;
  const unitsKey = `${context}|${typeId ?? ""}|${kind ?? ""}|${dUnitsQ}|${attempt}`;

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  // Категории — один раз на открытие.
  useEffect(() => {
    const ac = new AbortController();
    fetchPickerHome(context, ac.signal)
      .then((h) => setHome(h))
      .catch(() => undefined);
    return () => ac.abort();
  }, [context]);

  // Страница видов: запрос / порода → первая страница (прежний запрос отменяется).
  useEffect(() => {
    if (onUnits) return;
    const ac = new AbortController();
    fetchPickerTypes({ context, q: dTypesQ, rock, offset: 0 }, ac.signal)
      .then((page) => setTypesRes({ key: typesKey, data: page, error: false }))
      .catch((e: unknown) => {
        if ((e as { name?: string })?.name === "AbortError") return;
        setTypesRes({ key: typesKey, data: null, error: true });
      });
    return () => ac.abort();
  }, [context, dTypesQ, rock, onUnits, typesKey]);

  // Единицы выбранного вида.
  useEffect(() => {
    if (!typeId) return;
    const ac = new AbortController();
    fetchPickerUnits({ context, type: typeId, kind, q: dUnitsQ, offset: 0 }, ac.signal)
      .then((page) => {
        if (!page) dropRecentStone(typeId);
        setUnitsRes({ key: unitsKey, data: page, error: false });
      })
      .catch((e: unknown) => {
        if ((e as { name?: string })?.name === "AbortError") return;
        setUnitsRes({ key: unitsKey, data: null, error: true });
      });
    return () => ac.abort();
  }, [context, typeId, kind, dUnitsQ, unitsKey]);

  // Набрали (или вставили из сканера) код ONX целиком → та же развязка, что у
  // камеры: /api/stone-picker?op=code. Единица показывается первой строкой.
  const typedCode = normalizeStoneCode(onUnits ? dUnitsQ : dTypesQ);
  const codeKey = `${context}|${typedCode ?? ""}|${attempt}`;
  useEffect(() => {
    if (!typedCode) return;
    const ac = new AbortController();
    fetchPickerCode(context, typedCode, ac.signal)
      .then((hit) => setCodeRes({ key: codeKey, hit }))
      .catch((e: unknown) => {
        if ((e as { name?: string })?.name === "AbortError") return;
        setCodeRes({ key: codeKey, hit: null });
      });
    return () => ac.abort();
  }, [context, typedCode, codeKey]);
  const codeFound = typedCode && codeRes?.key === codeKey ? codeRes.hit : null;
  // Строка «по коду»: в форме с единицами — сама единица (если её можно выбрать
  // здесь; внутри того же вида она и так в списке), в форме с видом — вид с целью.
  const codeHit =
    codeFound &&
    (level === "unit"
      ? codeFound.unit !== null && codeFound.type.id !== typeId
      : !onUnits && codeFound.target.kind !== "STONE_TYPE")
      ? codeFound
      : null;
  // Код есть, но этот камень здесь не выбирают (продан, чужой контекст).
  const codeNotHere =
    level === "unit" && !onUnits && codeFound !== null && codeFound.unit === null && codeFound.target.kind !== "STONE_TYPE";

  const typesPage = typesRes?.data ?? null;
  const typesLoading = !onUnits && typesRes?.key !== typesKey;
  const typesError = !onUnits && typesRes?.key === typesKey && typesRes.error;
  const unitsPage = onUnits && unitsRes?.data?.type.id === typeId ? unitsRes.data : null;
  const unitsLoading = onUnits && unitsRes?.key !== unitsKey;
  const unitsError = onUnits && unitsRes?.key === unitsKey && unitsRes.error;
  const unitsMissing = onUnits && unitsRes?.key === unitsKey && !unitsRes.error && unitsRes.data === null;

  // ── Действия ──
  const openType = useCallback((id: string) => {
    setNotice(null);
    setUnitsQ("");
    setKind(null);
    setTypeId(id);
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  const backToTypes = useCallback(() => {
    setNotice(null);
    setTypeId(null);
    setUnitsQ("");
    setKind(null);
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  const pickType = useCallback(
    (type: PickerType, target?: PickerCodeTarget) => {
      pushRecentStone({ id: type.id, name: type.name, rockType: type.rockType, photoId: type.photoId });
      if (level === "unit") openType(type.id);
      else onPickType?.(type, target);
    },
    [level, onPickType, openType],
  );

  const pickRecent = useCallback(
    async (id: string) => {
      if (level === "unit") return openType(id);
      try {
        const type = await fetchPickerType(context, id);
        if (!type) {
          dropRecentStone(id);
          setNotice(t.empty);
          return;
        }
        pickType(type);
      } catch {
        setNotice(t.failed);
      }
    },
    [context, level, openType, pickType, t.empty, t.failed],
  );

  const pickUnit = useCallback(
    (unit: PickerUnit, type: PickerType) => {
      pushRecentStone({ id: type.id, name: type.name, rockType: type.rockType, photoId: type.photoId });
      onPickUnit?.(unit, type);
    },
    [onPickUnit],
  );

  const loadMore = async () => {
    if (moreBusy) return;
    setMoreBusy(true);
    try {
      if (onUnits && unitsPage?.nextOffset != null && typeId) {
        const key = unitsKey;
        const page = await fetchPickerUnits({ context, type: typeId, kind: unitsPage.kind, q: dUnitsQ, offset: unitsPage.nextOffset });
        if (page) {
          setUnitsRes((cur) =>
            cur?.key === key && cur.data ? { ...cur, data: { ...page, items: [...cur.data.items, ...page.items] } } : cur,
          );
        }
      } else if (!onUnits && typesPage?.nextOffset != null) {
        const key = typesKey;
        const page = await fetchPickerTypes({ context, q: dTypesQ, rock, offset: typesPage.nextOffset });
        if (page) {
          setTypesRes((cur) =>
            cur?.key === key && cur.data ? { ...cur, data: { ...page, items: [...cur.data.items, ...page.items] } } : cur,
          );
        }
      }
    } catch {
      setNotice(t.failed);
    } finally {
      setMoreBusy(false);
    }
  };

  // Скан QR: код → вид и (если можно выбрать здесь) сама единица.
  const onScanText = (raw: string): boolean => {
    const code = normalizeStoneCode(raw);
    if (!code) return false;
    setScanning(false);
    setNotice(null);
    fetchPickerCode(context, code)
      .then((hit) => {
        if (!hit) return setNotice(t.scanNotFound);
        if (level === "type") return pickType(hit.type, hit.target);
        if (hit.unit) return pickUnit(hit.unit, hit.type);
        if (hit.target.kind !== "STONE_TYPE") setNotice(t.scanNotHere);
        pushRecentStone({ id: hit.type.id, name: hit.type.name, rockType: hit.type.rockType, photoId: hit.type.photoId });
        openType(hit.type.id);
      })
      .catch(() => setNotice(t.failed));
    return true;
  };

  // ── Строки для клавиатуры: «Недавние» (до ввода) + виды, либо единицы ──
  const showRecents = !onUnits && typesQ.trim() === "" && rock === null && recents.length > 0;
  type NavRow =
    | { id: string; disabled: false; code: PickerCodeHit }
    | { id: string; disabled: boolean; unit: PickerUnit }
    | { id: string; disabled: false; recentId: string }
    | { id: string; disabled: false; type: PickerType };
  const nav = useMemo(() => {
    const rows: NavRow[] = [];
    if (codeHit) rows.push({ id: "c-code", disabled: false, code: codeHit });
    if (onUnits) {
      for (const u of unitsPage?.items ?? []) rows.push({ id: `u-${u.value}`, disabled: u.disabledReason !== null, unit: u });
      return rows;
    }
    if (showRecents) for (const r of recents) rows.push({ id: `r-${r.id}`, disabled: false, recentId: r.id });
    for (const ty of typesPage?.items ?? []) rows.push({ id: `t-${ty.id}`, disabled: false, type: ty });
    return rows;
  }, [onUnits, unitsPage, showRecents, recents, typesPage, codeHit]);
  const pickCode = (hit: PickerCodeHit) => {
    if (level === "unit" && hit.unit) pickUnit(hit.unit, hit.type);
    else pickType(hit.type, hit.target);
  };
  const runRow = (row: NavRow) => {
    if (row.disabled) return;
    if ("code" in row) pickCode(row.code);
    else if ("unit" in row) {
      if (unitsPage) pickUnit(row.unit, unitsPage.type);
    } else if ("recentId" in row) void pickRecent(row.recentId);
    else pickType(row.type);
  };

  const listKey = `${onUnits ? unitsKey : typesKey}|${codeHit ? codeKey : ""}`;
  // Активная строка сбрасывается при новом списке: с текстом запроса — первая
  // (Enter берёт лучший результат), без него — никакая.
  const active = activeRaw.key === listKey ? activeRaw.index : q.trim() !== "" ? 0 : -1;
  const rowDomId = (rowId: string) => `${uid}-${rowId.replace(/[^A-Za-z0-9_-]/g, "_")}`;
  const navIndex = (rowId: string) => nav.findIndex((r) => r.id === rowId);

  const move = (delta: number) => {
    if (nav.length === 0) return;
    let i = active;
    for (let step = 0; step < nav.length; step++) {
      i = (i + delta + nav.length) % nav.length;
      if (i < 0) i = 0;
      if (!nav[i].disabled) break;
    }
    setActive({ key: listKey, index: i });
    document.getElementById(rowDomId(nav[i].id))?.scrollIntoView?.({ block: "nearest" });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      move(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(-1);
    } else if (e.key === "Enter") {
      // Поиск может стоять внутри формы страницы — Enter её не отправляет.
      e.preventDefault();
      const row = nav[active];
      if (row) runRow(row);
    } else if (e.key === "Escape") {
      if (q !== "") {
        e.stopPropagation();
        if (onUnits) setUnitsQ("");
        else setTypesQ("");
      } else if (onUnits && level === "unit") {
        e.stopPropagation();
        backToTypes();
      }
    } else if (e.key === "Backspace" && q === "" && onUnits) {
      backToTypes();
    }
  };

  const hover = (rowId: string) => {
    const i = navIndex(rowId);
    if (i !== active) setActive({ key: listKey, index: i });
  };
  const isActive = (rowId: string) => active >= 0 && nav[active]?.id === rowId;

  const kindLabel: Record<PickerKind, string> = { batch: t.kindBatches, slab: t.kindSlabs, piece: t.kindPieces };
  const badgeVariant = { warning: "warning", danger: "danger", neutral: "neutral" } as const;

  const retry = (
    <div className="py-6 text-center">
      <p role="alert" className="text-[15px] text-ink-2">
        {t.failed}
      </p>
      <button
        type="button"
        onClick={() => setAttempt((n) => n + 1)}
        className="mt-2 min-h-11 rounded-full px-4 text-[17px] font-medium text-honey-ink active:opacity-60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40"
      >
        {t.retry}
      </button>
    </div>
  );
  const empty = (text: string) => (
    <p className="py-8 text-center text-[17px] font-semibold text-ink">{text}</p>
  );
  const moreButton = (
    <div className="flex justify-center pb-2">
      <button
        type="button"
        onClick={() => void loadMore()}
        disabled={moreBusy}
        className="min-h-11 rounded-full px-5 text-[17px] font-medium text-honey-ink active:opacity-60 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 desk:min-h-9 desk:text-[15px]"
      >
        {moreBusy ? t.loading : t.more}
      </button>
    </div>
  );

  const header = (
    <div className={merge("flex flex-col gap-3", inline ? "mb-4" : "px-4 pb-3 md:px-5")}>
      {onUnits && level === "unit" && (
        <button
          type="button"
          onClick={backToTypes}
          className="-mx-1 flex min-h-11 items-center gap-3 rounded-xl px-1 text-left active:bg-ink/[0.06] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40"
        >
          <svg aria-hidden viewBox="0 0 24 24" className="size-5 shrink-0 text-honey-ink" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
          <StoneThumb photoId={unitsPage?.type.photoId ?? null} size={36} />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 break-words text-[17px] font-semibold text-ink">
              {unitsPage?.type.name ?? recents.find((r) => r.id === typeId)?.name ?? t.loading}
            </span>
            {unitsPage && <span className="block truncate text-[13px] text-ink-2">{unitsPage.type.rockType}</span>}
          </span>
          <span className="shrink-0 text-[15px] text-honey-ink">{t.change}</span>
        </button>
      )}
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <SearchIconSlot />
          <input
            ref={inputRef}
            id={fieldId}
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 && nav[active] ? rowDomId(nav[active].id) : undefined}
            aria-label={t.searchAria}
            placeholder={onUnits ? t.searchUnitsPh : t.searchPh}
            value={q}
            onChange={(e) => {
              setNotice(null);
              if (onUnits) setUnitsQ(e.target.value);
              else setTypesQ(e.target.value);
            }}
            onKeyDown={onKeyDown}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            className={merge(searchInputClass, "pe-10 [&::-webkit-search-cancel-button]:hidden")}
          />
          {q !== "" && (
            <button
              type="button"
              aria-label={t.clear}
              onClick={() => {
                if (onUnits) setUnitsQ("");
                else setTypesQ("");
                inputRef.current?.focus();
              }}
              className="absolute inset-y-0 right-1 grid w-9 place-items-center text-ink-3 active:opacity-60"
            >
              <svg viewBox="0 0 20 20" width={18} height={18} aria-hidden="true">
                <circle cx="10" cy="10" r="9" fill="currentColor" opacity={0.35} />
                <path d="m7 7 6 6M13 7l-6 6" stroke="var(--color-marble)" strokeWidth={1.8} strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>
        <button
          type="button"
          aria-label={scanning ? t.scanStop : t.scan}
          title={scanning ? t.scanStop : t.scan}
          aria-pressed={scanning}
          onClick={() => {
            setNotice(null);
            setScanning((v) => !v);
          }}
          className={merge(
            "flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-[15px] font-medium focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 desk:min-h-9",
            scanning ? "bg-honey text-on-gold" : "bg-ink/[0.07] text-ink active:bg-ink/15",
          )}
        >
          <QrIcon width={20} height={20} />
          <span className="hidden md:inline">{scanning ? t.scanStop : t.scan}</span>
        </button>
      </div>
      {scanning && <QrCamera onText={onScanText} noCameraLabel={t.scanNoCamera} />}
      {(notice ?? (codeNotHere ? t.scanNotHere : null)) && (
        <p role="alert" className="px-1 text-[15px] font-medium text-carnelian">
          {notice ?? t.scanNotHere}
        </p>
      )}
      {!onUnits && home && home.categories.length > 1 && (
        <div role="group" aria-label={t.categories} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:-mx-5 md:px-5 [&::-webkit-scrollbar]:hidden">
          <button type="button" aria-pressed={rock === null} onClick={() => setRock(null)} className={chipClass(rock === null, "shrink-0 gap-1.5")}>
            {t.all}
            <span className="tnum opacity-70">{home.total}</span>
          </button>
          {home.categories.map((c) => (
            <button
              key={c.rockType}
              type="button"
              aria-pressed={rock === c.rockType}
              onClick={() => setRock(rock === c.rockType ? null : c.rockType)}
              className={chipClass(rock === c.rockType, "shrink-0 gap-1.5 first-letter:uppercase")}
            >
              <span className="first-letter:uppercase">{c.rockType}</span>
              <span className="tnum opacity-70">{c.count}</span>
            </button>
          ))}
        </div>
      )}
      {onUnits && unitsPage && unitsPage.kinds.length > 1 && (
        <div role="group" aria-label={unitsPage.type.name} className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {unitsPage.kinds.map((k) => (
            <button
              key={k.kind}
              type="button"
              aria-pressed={unitsPage.kind === k.kind}
              onClick={() => setKind(k.kind)}
              className={chipClass(unitsPage.kind === k.kind, "shrink-0 gap-1.5")}
            >
              {kindLabel[k.kind]}
              <span className="tnum opacity-70">{k.count}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );

  const codeRow = codeHit && (
    <ul role="listbox" aria-label={typedCode ?? undefined} className={merge(LIST_BLOCK, "mb-4")}>
      <Row
        id={rowDomId("c-code")}
        active={isActive("c-code")}
        onPick={() => pickCode(codeHit)}
        onHover={() => hover("c-code")}
        media={<StoneThumb photoId={codeHit.unit?.photoId ?? codeHit.type.photoId} />}
        title={codeHit.type.name}
        subtitle={
          codeHit.targetLabel ??
          [codeHit.unit?.title, codeHit.unit?.subtitle, codeHit.unit?.code].filter(Boolean).join(" · ")
        }
        place={codeHit.unit?.place}
        after={codeHit.unit?.badges.map((b) => (
          <Badge key={b.label} variant={badgeVariant[b.tone]}>
            {b.label}
          </Badge>
        ))}
        chevron={level === "type"}
      />
    </ul>
  );

  let body: ReactNode;
  if (onUnits) {
    body = unitsError ? (
      retry
    ) : unitsMissing ? (
      empty(t.empty)
    ) : !unitsPage ? (
      <RowsSkeleton />
    ) : unitsPage.items.length === 0 ? (
      empty(unitsQ.trim() !== "" ? t.empty : t.emptyUnits)
    ) : (
      <div className={unitsLoading ? "opacity-60 transition-opacity" : "transition-opacity"}>
        <ul id={listId} role="listbox" aria-label={unitsPage.type.name} className={merge(LIST_BLOCK, "mb-3")}>
          {unitsPage.items.map((u) => {
            const rowId = `u-${u.value}`;
            return (
              <Row
                key={u.value}
                id={rowDomId(rowId)}
                active={isActive(rowId)}
                selected={selectedValue === u.value}
                disabled={u.disabledReason !== null}
                onPick={() => pickUnit(u, unitsPage.type)}
                onHover={() => hover(rowId)}
                media={<StoneThumb photoId={u.photoId ?? unitsPage.type.photoId} />}
                title={u.title}
                subtitle={u.subtitle}
                place={[u.code, u.place].filter(Boolean).join(" · ") || undefined}
                after={
                  u.badges.length > 0
                    ? u.badges.map((b) => (
                        <Badge key={b.label} variant={badgeVariant[b.tone]}>
                          {b.label}
                        </Badge>
                      ))
                    : undefined
                }
              />
            );
          })}
        </ul>
        {unitsPage.nextOffset !== null && moreButton}
      </div>
    );
  } else {
    const items = typesPage?.items ?? [];
    body = (
      <>
        {showRecents && (
          <section className="mb-5">
            <h3 className={sectionTitleClass}>{t.recents}</h3>
            <ul role="listbox" aria-label={t.recents} className={LIST_BLOCK}>
              {recents.map((r) => {
                const rowId = `r-${r.id}`;
                return (
                  <Row
                    key={r.id}
                    id={rowDomId(rowId)}
                    active={isActive(rowId)}
                    onPick={() => void pickRecent(r.id)}
                    onHover={() => hover(rowId)}
                    media={<StoneThumb photoId={r.photoId} />}
                    title={r.name}
                    subtitle={r.rockType}
                    chevron
                  />
                );
              })}
            </ul>
          </section>
        )}
        {typesError ? (
          retry
        ) : !typesPage ? (
          <RowsSkeleton />
        ) : items.length === 0 ? (
          empty(t.empty)
        ) : (
          <section className={typesLoading ? "opacity-60 transition-opacity" : "transition-opacity"}>
            <h3 className={sectionTitleClass}>
              <span className="first-letter:uppercase">{typesQ.trim() !== "" ? t.results : (rock ?? t.types)}</span>
              <span className="tnum text-[15px] font-normal">{typesPage.total}</span>
            </h3>
            <ul id={listId} role="listbox" aria-label={t.types} className={merge(LIST_BLOCK, "mb-3")}>
              {items.map((ty) => {
                const rowId = `t-${ty.id}`;
                return (
                  <Row
                    key={ty.id}
                    id={rowDomId(rowId)}
                    active={isActive(rowId)}
                    selected={level === "type" && selectedValue === ty.id}
                    onPick={() => pickType(ty)}
                    onHover={() => hover(rowId)}
                    media={<StoneThumb photoId={ty.photoId} />}
                    title={ty.name}
                    subtitle={[ty.rockType, ty.color].filter(Boolean).join(" · ")}
                    place={ty.facts || undefined}
                    chevron
                  />
                );
              })}
            </ul>
            {typesPage.nextOffset !== null && moreButton}
          </section>
        )}
      </>
    );
  }

  if (inline) {
    return (
      <div>
        {header}
        <div aria-busy={typesLoading || unitsLoading || undefined}>
          {codeRow}
          {body}
        </div>
      </div>
    );
  }
  return (
    <>
      {header}
      <div
        aria-busy={typesLoading || unitsLoading || undefined}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 pb-[calc(var(--onyx-kb,0px)+env(safe-area-inset-bottom)+1.5rem)] md:px-5 md:pb-5"
      >
        {codeRow}
        {body}
      </div>
    </>
  );
}
