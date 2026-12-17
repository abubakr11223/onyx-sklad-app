"use client";

// Правка №34 — продажа одной страницей, как чек (макет владельца
// .preview3d/prodazha_maket.png): 1) клиент, 2) камни — корзина, несколько
// камней в одной продаже («+ Добавить камень» — лист поверх страницы),
// 3) цена и оплата (валюта один раз, скидка, несколько оплат, остаток — долг),
// 4) доставка — свёрнута. Справа (на телефоне — снизу, закреплено): итог,
// оплачено, долг, чего не хватает и кнопка.
// Правка №35 — бронь той же формой: «Забронировать» рядом с «Продать».
// Правка №32 (этап 2) — обломок вместо последней неполной плиты.
// Правка №31b — выбор камня в листе: поиск/порода/прокрутка/«Показать ещё»
// не теряются при «Назад» (список не размонтируется).
//
// Сервер: submitSale (cartLines — все строки одной транзакцией) и
// reserveCartAction. Здесь только ввод; правила — на сервере.

import {
  useActionState,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import type { LeadSalePrefill } from "@/lib/partners";
import { PAY_METHODS, payMethodLabel, type PayCurrency, type PayMethod } from "@/lib/payment-rows";
import { reserveCartAction, submitSale, type SaleFormState } from "./actions";
import { cachedRead, withOfflineQueue } from "@/lib/offline/client";
import { newMutationId } from "@/lib/offline/mutation-id";
import { OFFLINE_LABEL_FIELD } from "@/lib/offline/outbox";
import OfflineQueuedNotice from "@/components/OfflineQueuedNotice";
import { toast } from "@/components/ui/toast";
import offlineDict from "@/i18n/offline";
import {
  createSiteForSale,
  listSitesForClient,
  type ClientHit,
  type SiteHit,
} from "./client-actions";
import ClientPicker from "./ClientPicker";
import { matchingReservationId } from "./auto-consume";
import Button from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { ListRow, ListSection } from "@/components/ui/List";
import { inputClass } from "@/components/ui/Field";
import { merge } from "@/components/ui/ios";
import { currencyLabel } from "@/lib/validators/sale-payment";
import { siteTypeLabel, type SiteType } from "@/lib/clients";
import { useLocale } from "@/lib/i18n/client";
import prodazhaDict from "@/i18n/prodazha";
import saleCheckDict from "@/i18n/sale-check";
import common from "@/i18n/common";
import { editLinkedQty, parseAreaM2, relinkQty, type LinkedQty } from "@/lib/slab-qty";
import { formatMoney, formatMoneyShort } from "@/lib/money";
import { formatMoneyGrouped } from "./money-input";
import { leftoverNeed, parseDiscountPct, pickLeftoverPiece } from "@/lib/sale-cart";
import StoneThumb from "./_ui/StoneThumb";
import StonePicker, { type PickerCodeTarget } from "@/components/stone-picker/StonePicker";
import { loadSaleStone } from "./stone-actions";
import {
  initialStoneAndTarget,
  type PieceOption,
  type SaleFormInitialPick,
  type SlabOption,
  type StoneTypeGroup,
} from "./SaleForm";
import {
  checkTotals,
  hintPrice,
  lineArea,
  lineConsumeId,
  lineQtyOk,
  lineSlabs,
  paymentsWire,
  toWire,
  type CartLine,
  type PayRow,
  type VolumeLine,
  type WholeLine,
} from "./sale-check-lines";

/** Бронь, из которой открыта продажа (правка №35: бронь → продажа). */
export interface SaleFromReservation {
  id: string;
  who: string;
  qtySlabs: string;
  qtyAreaM2: string;
}

const UNITS_PAGE = 30;
const initialState: SaleFormState = { errors: {}, conflict: null };
const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

let keySeq = 0;
const newKey = () => `l${++keySeq}`;

/** Поле-пилюля с единицей справа (плиты «шт», «м²», цена «/ м²»). */
function UnitInput({
  id,
  label,
  value,
  onChange,
  unit,
  inputMode = "decimal",
  invalid,
  readOnly,
  className = "",
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  unit: ReactNode;
  inputMode?: "decimal" | "numeric";
  invalid?: boolean;
  readOnly?: boolean;
  className?: string;
}) {
  return (
    <label htmlFor={id} className={merge("block min-w-0", className)}>
      <span className="mb-1 block text-[13px] font-medium text-ink-2">{label}</span>
      <span
        className={merge(
          "flex min-h-11 items-center gap-2 rounded-field border border-transparent bg-ink/[0.06] px-3 desk:min-h-9",
          "focus-within:border-honey focus-within:bg-marble focus-within:ring-[3px] focus-within:ring-honey/25",
          invalid && "border-carnelian ring-[3px] ring-carnelian/15",
          readOnly && "bg-transparent",
        )}
      >
        <input
          id={id}
          inputMode={inputMode}
          autoComplete="off"
          value={value}
          readOnly={readOnly}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={invalid ? true : undefined}
          className="tnum min-w-0 flex-1 bg-transparent text-right text-base font-semibold text-ink placeholder:text-ink-3 focus:outline-none desk:text-sm"
        />
        <span className="shrink-0 text-[15px] text-ink-2 desk:text-[13px]">{unit}</span>
      </span>
    </label>
  );
}

/** Секция чека: номер/галочка + заголовок + белая карточка. */
function CheckSection({
  n,
  done,
  title,
  note,
  children,
  id,
}: {
  n: number;
  done: boolean;
  title: string;
  note?: string;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-t` : undefined} className="mb-5 rounded-card bg-marble p-4 md:p-5">
      <h2 id={id ? `${id}-t` : undefined} className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span
          aria-hidden="true"
          className={merge(
            "grid size-7 shrink-0 place-items-center rounded-full text-[15px] font-semibold",
            done ? "bg-malachite text-marble" : "bg-honey text-on-gold",
          )}
        >
          {done ? (
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          ) : (
            n
          )}
        </span>
        <span className="text-[20px] font-semibold text-ink">{title}</span>
        {note && <span className="text-[15px] text-ink-2">— {note}</span>}
      </h2>
      {children}
    </section>
  );
}

function CloseIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export default function SaleCheckForm({
  stoneTypes,
  initialPick = null,
  leadPrefill = null,
  initialStoneId = null,
  initialQuery = "",
  initialClient = null,
  fromReservation = null,
  intent = "sale",
  canSell = true,
  canReserve = true,
  defaultDays = 3,
}: {
  stoneTypes: StoneTypeGroup[];
  initialPick?: SaleFormInitialPick | null;
  leadPrefill?: LeadSalePrefill | null;
  initialStoneId?: string | null;
  initialQuery?: string;
  initialClient?: ClientHit | null;
  fromReservation?: SaleFromReservation | null;
  /** Открыта как «Новая бронь» (/bron) — главная кнопка «Забронировать». */
  intent?: "sale" | "reserve";
  canSell?: boolean;
  canReserve?: boolean;
  defaultDays?: number;
}) {
  const locale = useLocale();
  const t = saleCheckDict[locale];
  const tf = prodazhaDict[locale].f;
  const cm = common[locale];
  const formId = useId();

  // ── Камни, известные из ссылки (?slab=, ?batch=, бронь, заявка) ──
  const boot = useMemo(() => {
    const r = initialStoneAndTarget(stoneTypes, initialPick, tf);
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- только первый рендер
  }, []);

  const [currency, setCurrency] = useState<PayCurrency>("UZS");
  const makeLineFromTarget = (
    st: StoneTypeGroup,
    target: NonNullable<typeof boot.target>,
    cur: PayCurrency,
    qtyPrefill?: { qtySlabs: string; qtyAreaM2: string } | null,
    consumeId?: string,
    key?: string,
  ): CartLine | null => {
    const base = { key: key ?? newKey(), stone: st, price: hintPrice(st, cur), priceTouched: false, sumManual: "" };
    if (target.mode === "SLAB") {
      const s = st.slabs.find((x) => x.id === target.id);
      return s ? { ...base, kind: "SLABS", slabs: [s] } : null;
    }
    if (target.mode === "PIECE") {
      const p = st.pieces.find((x) => x.id === target.id);
      return p ? { ...base, kind: "PIECE", piece: p } : null;
    }
    const batch =
      target.mode === "PATTERN_VOLUME"
        ? st.batches.find((b) => b.patterns.some((p) => p.id === target.id))
        : st.batches.find((b) => b.id === target.id);
    if (!batch) return null;
    if (target.mode === "WHOLE_BATCH") {
      return {
        ...base,
        kind: "WHOLE",
        batchId: batch.id,
        title: target.title,
        subtitle: target.subtitle,
        freeAreaM2: batch.freeAreaM2 ?? null,
        myReservations: batch.myReservations,
        consumeId: consumeId ?? "",
        consumeTouched: Boolean(consumeId),
      };
    }
    const pat = target.mode === "PATTERN_VOLUME" ? batch.patterns.find((p) => p.id === target.id) : undefined;
    const qty: LinkedQty = relinkQty(
      {
        qtySlabs: qtyPrefill?.qtySlabs ?? "",
        qtyAreaM2: qtyPrefill?.qtyAreaM2 ?? "",
        // Плиты из брони/заявки — м² досчитываются по ним (иначе поле площади пустое).
        source: qtyPrefill?.qtySlabs?.trim() && !qtyPrefill.qtyAreaM2?.trim() ? "slabs" : null,
      },
      target.unitAreaM2,
    );
    return {
      ...base,
      kind: "VOLUME",
      mode: target.mode === "PATTERN_VOLUME" ? "PATTERN_VOLUME" : "BATCH_VOLUME",
      targetId: target.id,
      batchId: batch.id,
      title: target.title,
      subtitle: target.subtitle,
      unitAreaM2: target.unitAreaM2 ?? null,
      thicknessCm: (pat ? pat.thicknessCm : batch.thicknessCm) ?? null,
      qty,
      locations: target.locations ?? [],
      locationId: target.locations?.[0]?.id ?? "",
      myReservations: target.myReservations ?? [],
      consumeId: consumeId ?? "",
      consumeTouched: Boolean(consumeId),
      leftover: null,
      leftoverDeclinedFor: "",
    };
  };

  const [lines, setLines] = useState<CartLine[]>(() => {
    if (!boot.stone || !boot.target) return [];
    const qtyPre = fromReservation
      ? { qtySlabs: fromReservation.qtySlabs, qtyAreaM2: fromReservation.qtyAreaM2 }
      : leadPrefill
        ? { qtySlabs: leadPrefill.qtySlabs, qtyAreaM2: leadPrefill.qtyAreaM2 }
        : null;
    // Ключ первой строки одинаков на сервере и в браузере (иначе гидрация расходится).
    const l = makeLineFromTarget(boot.stone, boot.target, "UZS", qtyPre, fromReservation?.id, "l0");
    return l ? [l] : [];
  });

  // ── Лист «Добавить камень» ──
  const bootSheetStone =
    boot.stone && !boot.target
      ? boot.stone
      : !boot.stone && leadPrefill
        ? (stoneTypes.find((s) => s.id === leadPrefill.stoneTypeId) ?? null)
        : !boot.stone && initialStoneId
          ? (stoneTypes.find((s) => s.id === initialStoneId) ?? null)
          : null;
  const [sheetOpen, setSheetOpen] = useState(
    Boolean(bootSheetStone) || (lines.length === 0 && initialQuery.trim() !== ""),
  );
  const [sheetStone, setSheetStone] = useState<StoneTypeGroup | null>(bootSheetStone);
  const [focusBatchId, setFocusBatchId] = useState<string | null>(
    "focusBatchId" in boot ? (boot.focusBatchId ?? null) : null,
  );
  const [stoneLoading, setStoneLoading] = useState<string | null>(null);
  const [stoneLoadError, setStoneLoadError] = useState(false);
  const [unitsShown, setUnitsShown] = useState(UNITS_PAGE);
  const [pickedSlabs, setPickedSlabs] = useState<string[]>([]);
  const sheetScrollRef = useRef<HTMLDivElement>(null);
  const pickerScrollTop = useRef(0);
  // Количество из заявки / брони — в первую объёмную строку этого камня.
  const [pendingQty, setPendingQty] = useState<{ qtySlabs: string; qtyAreaM2: string } | null>(
    !boot.target && leadPrefill ? { qtySlabs: leadPrefill.qtySlabs, qtyAreaM2: leadPrefill.qtyAreaM2 } : null,
  );

  // ── Клиент, объект, доставка ──
  const [client, setClient] = useState<ClientHit | null>(initialClient);
  const [sites, setSites] = useState<SiteHit[]>([]);
  const [siteId, setSiteId] = useState("");
  const [showNewSite, setShowNewSite] = useState(false);
  const [newSiteName, setNewSiteName] = useState("");
  const [newSiteType, setNewSiteType] = useState<SiteType>("RESIDENTIAL");
  const [newSiteAddress, setNewSiteAddress] = useState("");
  const [newSiteBusy, setNewSiteBusy] = useState(false);
  const [newSiteError, setNewSiteError] = useState<string | null>(null);
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [deliveryMode, setDeliveryMode] = useState<"" | "PICKUP" | "DELIVERY">("");
  const [plannedDate, setPlannedDate] = useState("");
  const [plannedTime, setPlannedTime] = useState("");

  // ── Цена и оплата ──
  const [discount, setDiscount] = useState("");
  const paySeq = useRef(1);
  const [pays, setPays] = useState<PayRow[]>([
    { id: 0, amount: "", method: "CASH", currency: "UZS", rate: "", auto: true },
  ]);
  const [debtDueDate, setDebtDueDate] = useState("");
  const [debtComment, setDebtComment] = useState("");
  const [days, setDays] = useState(String(defaultDays));
  const [showMissing, setShowMissing] = useState(false);

  // ── Отправка ──
  const [saleMutationId] = useState(newMutationId);
  const [resMutationId] = useState(newMutationId);
  const [queued, setQueued] = useState(false);
  const saleAction = useMemo(
    () =>
      withOfflineQueue(submitSale, {
        kind: "sale",
        onQueued: () => setQueued(true),
        onUnsaved: () => toast(offlineDict[locale].submitOffline, "danger"),
      }),
    [locale],
  );
  const [saleState, saleFormAction, salePending] = useActionState(saleAction, initialState);
  const [resState, resFormAction, resPending] = useActionState(reserveCartAction, initialState);
  const [lastIntent, setLastIntent] = useState<"sale" | "reserve">(intent);
  const state = lastIntent === "reserve" ? resState : saleState;
  const pending = salePending || resPending;

  // Объекты клиента подгружаются сразу при выборе.
  const loadSites = async (c: ClientHit | null) => {
    setSites([]);
    setSiteId("");
    setShowNewSite(false);
    if (!c) return;
    const res = await cachedRead(`sale:sites:${c.id}`, () => listSitesForClient(c.id), {
      keep: (r) => r.ok,
    }).catch(() => null);
    if (res?.ok) setSites(res.sites);
  };
  const didLoadInitialSites = useRef(false);
  useEffect(() => {
    if (didLoadInitialSites.current || !initialClient) return;
    didLoadInitialSites.current = true;
    void loadSites(initialClient);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- один раз при открытии
  }, []);

  // Тело страницы не прокручивается под открытым листом.
  useEffect(() => {
    if (!sheetOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSheetOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [sheetOpen]);

  // ── Расчёты ──
  const discountPct = parseDiscountPct(discount);
  const totals = checkTotals(lines, currency, discountPct ?? 0, pays);
  const money = (cents: number) => formatMoney(cents / 100, currency, locale);
  const autoConsume = (l: VolumeLine | WholeLine) => matchingReservationId(l.myReservations, client);
  const inCartSlabIds = new Set(lines.flatMap((l) => (l.kind === "SLABS" ? l.slabs.map((s) => s.id) : [])));
  const inCartPieceIds = new Set(
    lines.flatMap((l) =>
      l.kind === "PIECE" ? [l.piece.id] : l.kind === "VOLUME" && l.leftover ? [l.leftover.id] : [],
    ),
  );

  // Чего не хватает (по порядку экрана): поле, id для фокуса, сообщение.
  type Miss = { key: string; text: string; focus: string; group: "client" | "stones" | "price" | "pay" | "days" };
  const missing: Miss[] = [];
  if (!client) missing.push({ key: "client", text: t.missClient, focus: "sc-client-search", group: "client" });
  if (lines.length === 0) missing.push({ key: "stones", text: t.missStones, focus: "sc-add-stone", group: "stones" });
  lines.forEach((l) => {
    if (!lineQtyOk(l)) {
      missing.push({ key: `qty-${l.key}`, text: t.missQty(l.stone.name), focus: `sc-${l.key}-slabs`, group: "stones" });
    }
  });
  const missingSale: Miss[] = [...missing];
  lines.forEach((l, i) => {
    if (lineQtyOk(l) && totals.grossCents[i] <= 0) {
      const area = lineArea(l);
      missingSale.push({
        key: `price-${l.key}`,
        text: t.missPrice(l.stone.name),
        focus: area === null ? `sc-${l.key}-sum` : `sc-${l.key}-price`,
        group: "price",
      });
    }
  });
  if (discountPct === null) missingSale.push({ key: "discount", text: t.discountBad, focus: "sc-discount", group: "price" });
  if (totals.missingRate) missingSale.push({ key: "rate", text: t.missRate, focus: "sc-pay-rate", group: "pay" });
  if (totals.debtCents < 0) missingSale.push({ key: "over", text: t.overpaid, focus: "sc-pay-0", group: "pay" });
  if (totals.debtCents > 0 && client && !client.phone.trim()) {
    missingSale.push({ key: "phone", text: t.missPhone, focus: "sc-client-box", group: "pay" });
  }
  const missingRes: Miss[] = [...missing];
  if (!/^\d{1,3}$/.test(days.trim()) || Number(days) <= 0) {
    missingRes.push({ key: "days", text: t.missDays, focus: "sc-days", group: "days" });
  }
  const hasWhole = lines.some((l) => l.kind === "WHOLE");

  const showMiss = (list: Miss[], key: string) => (showMissing ? list.find((m) => m.key === key)?.text : undefined);

  // ── Строки ──
  const updateLine = (key: string, fn: (l: CartLine) => CartLine) =>
    setLines((ls) => ls.map((l) => (l.key === key ? fn(l) : l)));
  const removeLine = (key: string) => setLines((ls) => ls.filter((l) => l.key !== key));

  const changeCurrency = (c: PayCurrency) => {
    setCurrency(c);
    setLines((ls) =>
      ls.map((l) => (l.priceTouched ? l : { ...l, price: hintPrice(l.stone, c) })),
    );
    // Первая оплата — всегда в валюте продажи.
    setPays((ps) => ps.map((p, i) => (i === 0 ? { ...p, currency: c } : p)));
  };

  const addLine = (line: CartLine) => {
    setLines((ls) => [...ls, line]);
    setSheetOpen(false);
    setSheetStone(null);
    setFocusBatchId(null);
    setPickedSlabs([]);
  };

  // ── Лист: выбор вида (StonePicker) → цели вида ──
  const openStone = (group: StoneTypeGroup) => {
    pickerScrollTop.current = sheetScrollRef.current?.scrollTop ?? 0;
    setSheetStone(group);
    setUnitsShown(UNITS_PAGE);
    setPickedSlabs([]);
    requestAnimationFrame(() => sheetScrollRef.current?.scrollTo?.({ top: 0 }));
  };
  const backToPicker = () => {
    setSheetStone(null);
    setFocusBatchId(null);
    setPickedSlabs([]);
    requestAnimationFrame(() => {
      sheetScrollRef.current?.scrollTo?.({ top: pickerScrollTop.current });
    });
  };
  const chooseStone = async (type: { id: string }, hint?: PickerCodeTarget) => {
    setStoneLoadError(false);
    let group = stoneTypes.find((x) => x.id === type.id) ?? null;
    if (!group) {
      setStoneLoading(type.id);
      try {
        group = await cachedRead(`sale:stone:${type.id}`, () => loadSaleStone(type.id));
      } catch {
        group = null;
      }
      setStoneLoading(null);
      if (!group) {
        setStoneLoadError(true);
        return;
      }
    }
    // QR плиты / куска / узора / партии — сразу в чек (те же правила, что у ссылки).
    if (hint && hint.kind !== "STONE_TYPE") {
      const mode =
        hint.kind === "SLAB" ? "SLAB" : hint.kind === "PIECE" ? "PIECE" : hint.kind === "PATTERN" ? "PATTERN_VOLUME" : "BATCH_VOLUME";
      const res = initialStoneAndTarget(
        [group],
        { stoneTypeId: group.id, mode, unitId: hint.id, title: "", subtitle: "" },
        tf,
      );
      if (res.target) {
        const already =
          (mode === "SLAB" && inCartSlabIds.has(hint.id)) || (mode === "PIECE" && inCartPieceIds.has(hint.id));
        const line = already ? null : makeLineFromTarget(group, res.target, currency, takePendingQty(group.id));
        if (line) {
          addLine(line);
          return;
        }
      }
      if (res.focusBatchId) setFocusBatchId(res.focusBatchId);
    }
    openStone(group);
  };
  const takePendingQty = (stoneId: string) => {
    if (!pendingQty || leadPrefill?.stoneTypeId !== stoneId) return null;
    setPendingQty(null);
    return pendingQty;
  };

  const addSlabs = (st: StoneTypeGroup, ids: string[]) => {
    const picked = st.slabs.filter((s) => ids.includes(s.id));
    if (picked.length === 0) return;
    const existing = lines.find((l) => l.kind === "SLABS" && l.stone.id === st.id);
    if (existing && existing.kind === "SLABS") {
      updateLine(existing.key, (l) => (l.kind === "SLABS" ? { ...l, slabs: [...l.slabs, ...picked] } : l));
      setSheetOpen(false);
      setSheetStone(null);
      setPickedSlabs([]);
      return;
    }
    addLine({
      key: newKey(),
      stone: st,
      price: hintPrice(st, currency),
      priceTouched: false,
      sumManual: "",
      kind: "SLABS",
      slabs: picked,
    });
  };

  const onSubmit = (ev: FormEvent<HTMLFormElement>) => {
    const submitter = (ev.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const which = submitter?.dataset.intent === "reserve" ? "reserve" : "sale";
    setLastIntent(which);
    const list = which === "reserve" ? missingRes : missingSale;
    if (list.length > 0) {
      ev.preventDefault();
      setShowMissing(true);
      const first = list[0];
      if (first.group === "stones" && lines.length === 0) {
        setSheetOpen(true);
        return;
      }
      requestAnimationFrame(() => {
        const el = document.getElementById(first.focus);
        el?.scrollIntoView?.({ block: "center" });
        (el as HTMLElement | null)?.focus?.({ preventScroll: true });
      });
    }
  };

  if (queued) {
    return (
      <OfflineQueuedNotice
        kind="sale"
        label={[lines.map((l) => l.stone.name).join(", "), client?.name, formatMoneyShort(totals.totalCents / 100, currency, locale)].filter(Boolean).join(" · ")}
      />
    );
  }

  const queueLabel = [lines.map((l) => l.stone.name).join(", "), client?.name, money(totals.totalCents)]
    .filter(Boolean)
    .join(" · ");
  const wire = toWire(lines, totals.netCents, currency, autoConsume);
  const errLine = typeof state.lineIndex === "number" ? state.lineIndex : null;
  const serverMsg = state.conflict ?? state.errors.form ?? state.errors.lines ?? null;
  const primaryIsReserve = intent === "reserve" && canReserve;
  const debtShown = totals.debtCents > 0 && totals.totalCents > 0;

  // ── Строка камня ──
  const lineView = (l: CartLine, i: number) => {
    const area = lineArea(l);
    const gross = totals.grossCents[i];
    const lineErr = errLine === i ? serverMsg : null;
    const qtyMiss = showMiss(missing, `qty-${l.key}`);
    const priceMiss = showMiss(missingSale, `price-${l.key}`);
    const thumbId =
      l.kind === "SLABS" ? (l.slabs[0]?.photoId ?? l.stone.photoId) : l.stone.photoId;
    const subtitle =
      l.kind === "SLABS"
        ? `${t.specificSlabs(l.slabs.length)}: ${l.slabs.map((s) => s.label).join(", ")}`
        : l.kind === "PIECE"
          ? `${l.piece.kindRu} · ${l.piece.detail} · ${l.piece.place}`
          : l.subtitle;
    // Правка №32 — обломок вместо последней неполной плиты.
    let leftoverAsk: ReactNode = null;
    let leftoverTaken: ReactNode = null;
    if (l.kind === "VOLUME") {
      const typedArea = l.qty.source === "area" ? parseAreaM2(l.qty.qtyAreaM2) : null;
      const need = leftoverNeed(typedArea, l.unitAreaM2);
      if (l.leftover && need) {
        const p = l.leftover;
        leftoverTaken = (
          <p className="mt-2 flex flex-wrap items-center gap-x-3 text-[15px] text-ink desk:text-[13px]">
            <span>{t.leftoverTaken(`${p.dimsText ?? ""} (≈${m2Fmt.format(p.areaM2 ?? 0)} ${t.m2})`)}</span>
            <button
              type="button"
              className="min-h-11 text-honey-ink underline desk:min-h-0"
              onClick={() => updateLine(l.key, (x) => (x.kind === "VOLUME" ? { ...x, leftover: null, leftoverDeclinedFor: x.qty.qtyAreaM2 } : x))}
            >
              {t.leftoverUndo}
            </button>
          </p>
        );
      } else if (need && l.leftoverDeclinedFor !== l.qty.qtyAreaM2) {
        const piece = pickLeftoverPiece(
          l.stone.pieces.map((p) => ({
            id: p.id,
            batchId: p.batchId ?? null,
            areaM2: p.areaM2 ?? null,
            thicknessCm: p.thicknessCm ?? null,
            available: p.available ?? false,
            needsCheck: p.needsCheck,
          })),
          need,
          { batchId: l.batchId, thicknessCm: l.thicknessCm },
          inCartPieceIds,
        );
        const full = piece ? l.stone.pieces.find((p) => p.id === piece.id) : undefined;
        if (full) {
          leftoverAsk = (
            <div className="mt-3 flex flex-wrap items-center gap-3 rounded-card border border-dashed border-honey bg-honey/10 px-3 py-2.5">
              <p className="min-w-0 flex-1 text-[15px] text-ink">
                {t.leftoverAsk(
                  need.roundedSlabs,
                  `${l.stone.name} ${full.dimsText ?? ""} (≈${m2Fmt.format(full.areaM2 ?? 0)} ${t.m2})`,
                )}
              </p>
              <span className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => updateLine(l.key, (x) => (x.kind === "VOLUME" ? { ...x, leftover: full } : x))}
                >
                  {t.leftoverYes}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    updateLine(l.key, (x) => (x.kind === "VOLUME" ? { ...x, leftoverDeclinedFor: x.qty.qtyAreaM2 } : x))
                  }
                >
                  {t.leftoverNo}
                </Button>
              </span>
            </div>
          );
        }
      }
    }
    const slabsShown = lineSlabs(l);
    const setQty = (field: "slabs" | "area", v: string) =>
      updateLine(l.key, (x) =>
        x.kind === "VOLUME"
          ? { ...x, qty: editLinkedQty(x.qty, field, v, x.unitAreaM2), leftover: null, leftoverDeclinedFor: "" }
          : x,
      );
    const exactSlabs =
      l.kind === "VOLUME" && l.qty.source === "area" && l.unitAreaM2
        ? (() => {
            const a = parseAreaM2(l.qty.qtyAreaM2);
            if (a === null) return null;
            const exact = a / l.unitAreaM2;
            return Math.abs(exact - Math.round(exact)) > 1e-6 ? exact : null;
          })()
        : null;
    return (
      <li
        key={l.key}
        id={`sc-line-${i}`}
        className={merge("py-4 hairline-b last:hairline-transparent", lineErr && "rounded-card bg-carnelian/5 px-2")}
      >
        <div className="flex items-start gap-3">
          <StoneThumb photoId={thumbId} size={52} />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-x-2 text-[17px] font-semibold text-ink">
              {l.stone.name}
              <Badge variant="neutral">{l.stone.rockType}</Badge>
            </p>
            <p className="text-[15px] text-ink-2 desk:text-[13px]">{subtitle}</p>
            <p className="tnum mt-1 text-[17px] font-semibold text-ink xl:hidden">{gross > 0 ? money(gross) : "—"}</p>
          </div>
          <span className="tnum hidden shrink-0 pt-0.5 text-[17px] font-semibold text-ink xl:block">{gross > 0 ? money(gross) : "—"}</span>
          <button
            type="button"
            aria-label={`${t.remove}: ${l.stone.name}`}
            onClick={() => removeLine(l.key)}
            className="-me-2 grid size-11 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-ink/[0.06] desk:size-8"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 xl:grid-cols-3">
          {l.kind === "VOLUME" ? (
            <>
              <UnitInput
                id={`sc-${l.key}-slabs`}
                label={t.colSlabs}
                inputMode="numeric"
                value={l.leftover && slabsShown !== null ? String(slabsShown) : l.qty.qtySlabs}
                readOnly={Boolean(l.leftover)}
                onChange={(v) => setQty("slabs", v)}
                unit={t.slabsUnit}
                invalid={Boolean(qtyMiss)}
              />
              <UnitInput
                id={`sc-${l.key}-area`}
                label={t.colArea}
                value={l.qty.qtyAreaM2}
                onChange={(v) => setQty("area", v)}
                unit={t.m2}
                invalid={Boolean(qtyMiss)}
              />
            </>
          ) : (
            <p className="col-span-2 self-end pb-2 text-[15px] text-ink-2 desk:text-[13px]">
              {[
                slabsShown !== null && `${slabsShown} ${t.slabsUnit}`,
                area !== null ? `${m2Fmt.format(area)} ${t.m2}` : t.noArea,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          {area === null && l.kind !== "VOLUME" ? (
            <UnitInput
              id={`sc-${l.key}-sum`}
              label={t.lineSum}
              value={l.sumManual}
              onChange={(v) => updateLine(l.key, (x) => ({ ...x, sumManual: formatMoneyGrouped(v) }))}
              unit={currencyLabel(currency, locale)}
              invalid={Boolean(priceMiss)}
              className="col-span-2 xl:col-span-1"
            />
          ) : (
            <UnitInput
              id={`sc-${l.key}-price`}
              label={t.pricePerM2}
              value={l.price}
              onChange={(v) => updateLine(l.key, (x) => ({ ...x, price: formatMoneyGrouped(v), priceTouched: true }))}
              unit={`${currencyLabel(currency, locale)}/${t.m2}`}
              invalid={Boolean(priceMiss)}
              className="col-span-2 xl:col-span-1"
            />
          )}
        </div>
        {exactSlabs !== null && (
          <p className="mt-1 text-[13px] text-honey-ink">
            {t.roundedUp(l.kind === "VOLUME" ? l.qty.qtyAreaM2 : "", m2Fmt.format(Math.round(exactSlabs * 10) / 10))}
          </p>
        )}
        {qtyMiss && <p className="mt-1 text-[13px] font-medium text-carnelian">{qtyMiss}</p>}
        {priceMiss && !qtyMiss && <p className="mt-1 text-[13px] font-medium text-carnelian">{priceMiss}</p>}
        {lineErr && (
          <p role="alert" className="mt-2 text-[15px] font-medium text-carnelian">
            {lineErr}
          </p>
        )}
        {leftoverAsk}
        {leftoverTaken}

        {l.kind === "VOLUME" && l.locations.length > 1 && (
          <label className="mt-3 block">
            <span className="mb-1 block text-[13px] font-medium text-ink-2">{t.whereFrom}</span>
            <select
              className={inputClass}
              value={l.locationId}
              onChange={(e) => updateLine(l.key, (x) => (x.kind === "VOLUME" ? { ...x, locationId: e.target.value } : x))}
            >
              {l.locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {(l.kind === "VOLUME" || l.kind === "WHOLE") &&
          l.myReservations.map((r) => (
            <label key={r.id} className="mt-2 flex min-h-11 cursor-pointer items-center gap-3 desk:min-h-8">
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-honey"
                checked={lineConsumeId(l, autoConsume) === r.id}
                onChange={(e) =>
                  updateLine(l.key, (x) =>
                    x.kind === "VOLUME" || x.kind === "WHOLE"
                      ? { ...x, consumeTouched: true, consumeId: e.target.checked ? r.id : "" }
                      : x,
                  )
                }
              />
              <span className="text-[15px] text-ink">{t.closeMyRes(r.label)}</span>
            </label>
          ))}
      </li>
    );
  };

  // ── Лист: цели выбранного вида ──
  const stoneTargets = (st: StoneTypeGroup) => {
    const focused = focusBatchId ? st.batches.find((b) => b.id === focusBatchId) : undefined;
    const batches = focused ? [focused] : st.batches;
    const nothing = st.slabs.length === 0 && st.pieces.length === 0 && st.batches.length === 0;
    const pick = (mode: "BATCH_VOLUME" | "PATTERN_VOLUME" | "WHOLE_BATCH", id: string) => {
      const res = initialStoneAndTarget([st], { stoneTypeId: st.id, mode: mode === "WHOLE_BATCH" ? "BATCH_VOLUME" : mode, unitId: id, title: "", subtitle: "" }, tf);
      if (mode === "WHOLE_BATCH") {
        const b = st.batches.find((x) => x.id === id);
        if (!b) return;
        addLine({
          key: newKey(),
          stone: st,
          price: hintPrice(st, currency),
          priceTouched: false,
          sumManual: "",
          kind: "WHOLE",
          batchId: b.id,
          title: tf.titleWhole(st.name),
          subtitle: `${b.title} · ${b.freeText}`,
          freeAreaM2: b.freeAreaM2 ?? null,
          myReservations: b.myReservations,
          consumeId: "",
          consumeTouched: false,
        });
        return;
      }
      if (!res.target) return;
      const line = makeLineFromTarget(st, res.target, currency, takePendingQty(st.id));
      if (line) addLine(line);
    };
    return (
      <>
        <ListSection>
          <ListRow
            media={<StoneThumb photoId={st.photoId} />}
            title={<span className="font-semibold">{st.name}</span>}
            subtitle={st.rockType}
            after={st.lowStock ? <Badge variant="warning">{tf.lowWith(st.lowStock)}</Badge> : undefined}
          />
        </ListSection>
        {!focused && st.slabs.length > 0 && (
          <ListSection title={t.slabsHeading}>
            {st.slabs.slice(0, unitsShown).map((s: SlabOption) => {
              const inCart = inCartSlabIds.has(s.id);
              const off = s.needsCheck || inCart;
              const checked = pickedSlabs.includes(s.id);
              return (
                <li key={s.id} className="group/row">
                  <label className={merge("flex min-h-11 items-center gap-3 ps-4", off ? "opacity-60" : "cursor-pointer active:bg-ink/[0.06]")}>
                    <input
                      type="checkbox"
                      className="size-5 shrink-0 accent-honey"
                      disabled={off}
                      checked={checked}
                      onChange={(e) =>
                        setPickedSlabs((ids) => (e.target.checked ? [...ids, s.id] : ids.filter((x) => x !== s.id)))
                      }
                    />
                    <StoneThumb photoId={s.photoId} size={40} />
                    <span className="hairline-b flex min-w-0 flex-1 items-center gap-2 py-2.5 pe-4 group-last/row:hairline-transparent">
                      <span className="min-w-0 flex-1">
                        <span className="block text-[17px] font-medium text-ink">{s.label}</span>
                        <span className="block text-[15px] text-ink-2 desk:text-[13px]">{`${s.detail} · ${s.place}`}</span>
                      </span>
                      {inCart && <Badge variant="neutral">{t.inCart}</Badge>}
                      {s.status === "RESERVED" && s.reservedBy && <Badge variant="warning">{tf.reservedBy(s.reservedBy)}</Badge>}
                      {s.needsCheck && <Badge variant="warning">{tf.needsCheck}</Badge>}
                    </span>
                  </label>
                </li>
              );
            })}
            {st.slabs.length > unitsShown && (
              <ListRow tone="honey" onClick={() => setUnitsShown((n) => n + UNITS_PAGE)} title={cm.showMore} />
            )}
          </ListSection>
        )}
        {!focused && st.pieces.length > 0 && (
          <ListSection title={t.piecesHeading}>
            {st.pieces.slice(0, unitsShown).map((p: PieceOption) => {
              const off = p.needsCheck || inCartPieceIds.has(p.id);
              return (
                <ListRow
                  key={p.id}
                  onClick={
                    off
                      ? undefined
                      : () =>
                          addLine({
                            key: newKey(),
                            stone: st,
                            price: hintPrice(st, currency),
                            priceTouched: false,
                            sumManual: "",
                            kind: "PIECE",
                            piece: p,
                          })
                  }
                  chevron={!off}
                  title={<span className={off ? "text-ink-3" : "font-medium"}>{p.kindRu}</span>}
                  subtitle={`${p.detail} · ${p.place}`}
                  after={
                    inCartPieceIds.has(p.id) ? (
                      <Badge variant="neutral">{t.inCart}</Badge>
                    ) : p.reservedFor ? (
                      <Badge variant="warning">{tf.reservedFor(p.reservedFor)}</Badge>
                    ) : p.needsCheck ? (
                      <Badge variant="warning">{tf.needsCheck}</Badge>
                    ) : undefined
                  }
                />
              );
            })}
            {st.pieces.length > unitsShown && (
              <ListRow tone="honey" onClick={() => setUnitsShown((n) => n + UNITS_PAGE)} title={cm.showMore} />
            )}
          </ListSection>
        )}
        {batches.map((b) => {
          const off = b.needsCheck || !b.hasFree;
          const wholeInCart = lines.some((l) => l.kind === "WHOLE" && l.batchId === b.id);
          return (
            <ListSection
              key={b.id}
              title={
                <span className="flex flex-wrap items-center gap-2">
                  {b.title}
                  {b.needsCheck && <Badge variant="warning">{tf.needsCheck}</Badge>}
                </span>
              }
              footer={b.freeText}
            >
              {b.patterns.length === 0 && (
                <ListRow
                  tone={off ? "default" : "honey"}
                  onClick={off ? undefined : () => pick("BATCH_VOLUME", b.id)}
                  chevron={!off}
                  title={<span className={off ? "text-ink-3" : "font-medium"}>{t.sellVolume}</span>}
                />
              )}
              {b.patterns.map((pat) => {
                const pOff = b.needsCheck || !pat.hasFree;
                return (
                  <ListRow
                    key={pat.id}
                    header={tf.sellPattern}
                    onClick={pOff ? undefined : () => pick("PATTERN_VOLUME", pat.id)}
                    chevron={!pOff}
                    title={<span className={pOff ? "text-ink-3" : "font-medium"}>{pat.description}</span>}
                    subtitle={<span className="tnum">{pat.remainText}</span>}
                  />
                );
              })}
              <ListRow
                tone={off || wholeInCart ? "default" : "honey"}
                onClick={off || wholeInCart ? undefined : () => pick("WHOLE_BATCH", b.id)}
                chevron={!off && !wholeInCart}
                title={<span className={off || wholeInCart ? "text-ink-3" : "font-medium"}>{t.buyWhole}</span>}
                after={wholeInCart ? <Badge variant="neutral">{t.inCart}</Badge> : undefined}
              />
            </ListSection>
          );
        })}
        {focused && (
          <ListSection>
            <ListRow onClick={() => setFocusBatchId(null)} tone="honey" chevron title={t.allBatches} />
          </ListSection>
        )}
        {nothing && (
          <ListSection>
            <ListRow title={<span className="text-ink-2">{t.nothingForType}</span>} />
          </ListSection>
        )}
      </>
    );
  };

  // ── Итог (справа на ПК, снизу на телефоне) ──
  const checklist = (list: Miss[], asReserve: boolean) => {
    const groups: { key: Miss["group"]; label: string }[] = asReserve
      ? [
          { key: "client", label: t.checkClient },
          { key: "stones", label: t.checkStones },
          { key: "days", label: t.reserveDays },
        ]
      : [
          { key: "client", label: t.checkClient },
          { key: "stones", label: t.checkStones },
          { key: "price", label: t.checkPrice },
          { key: "pay", label: t.checkPayment },
        ];
    return (
      <ul className="space-y-1.5 text-[15px] desk:text-[13px]">
        {groups.map((g) => {
          const miss = list.find((m) => m.group === g.key);
          return (
            <li key={g.key} className={merge("flex items-start gap-2", miss ? "text-carnelian" : "text-malachite")}>
              {miss ? (
                <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full bg-carnelian" />
              ) : (
                <svg aria-hidden viewBox="0 0 24 24" className="mt-0.5 size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              )}
              <span>{miss ? miss.text : g.label}</span>
            </li>
          );
        })}
      </ul>
    );
  };

  const saleBtn = canSell ? (
    <Button
      type="submit"
      data-intent="sale"
      size="lg"
      variant={primaryIsReserve ? "secondary" : "primary"}
      formAction={saleFormAction}
      pending={salePending}
      disabled={pending}
      className="w-full"
    >
      {primaryIsReserve ? t.sell : t.submit}
    </Button>
  ) : null;
  const reserveBtn =
    canReserve && !hasWhole ? (
      <Button
        type="submit"
        data-intent="reserve"
        size="lg"
        variant={primaryIsReserve ? "primary" : "secondary"}
        formAction={resFormAction}
        pending={resPending}
        disabled={pending}
        className="w-full"
      >
        {t.reserve}
      </Button>
    ) : null;
  const daysField = canReserve ? (
    <label htmlFor="sc-days" className="flex items-center justify-between gap-3 text-[15px] text-ink-2 desk:text-[13px]">
      {t.reserveDays}
      <input
        id="sc-days"
        name="days"
        inputMode="numeric"
        value={days}
        onChange={(e) => setDays(e.target.value)}
        aria-invalid={showMiss(missingRes, "days") ? true : undefined}
        className={merge(inputClass, "tnum w-20 text-right")}
      />
    </label>
  ) : null;

  const summaryRows = (
    <>
      {lines.length > 0 && (
        <ul className="mb-3 space-y-2 border-b border-line pb-3 text-[15px] desk:text-[14px]">
          {lines.map((l, i) => {
            const a = lineArea(l);
            const n = lineSlabs(l);
            return (
              <li key={l.key} className="flex justify-between gap-3">
                <span className="min-w-0 text-ink">
                  {[l.stone.name, n !== null && `${n} пл`, a !== null && `${m2Fmt.format(a)} ${t.m2}`].filter(Boolean).join(" · ")}
                  {l.kind === "VOLUME" && l.leftover ? ` + ${t.piece}` : ""}
                </span>
                <span className="tnum shrink-0 text-ink">{totals.grossCents[i] > 0 ? money(totals.grossCents[i]) : "—"}</span>
              </li>
            );
          })}
          {totals.discountCents > 0 && discountPct !== null && (
            <li className="flex justify-between gap-3 text-ink-2">
              <span>{t.discountLine(String(discountPct).replace(".", ","))}</span>
              <span className="tnum">−{money(totals.discountCents)}</span>
            </li>
          )}
        </ul>
      )}
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="whitespace-nowrap text-[20px] font-bold text-ink">{t.toPay}</span>
        <span className="tnum ms-auto whitespace-nowrap text-[24px] font-bold text-ink">{money(totals.totalCents)}</span>
      </p>
      <p className="mt-2 flex justify-between gap-3 text-[15px] text-ink">
        <span>{t.paid}</span>
        <span className="tnum">{money(Math.max(0, totals.paidCents))}</span>
      </p>
      <p className="mt-1 flex justify-between gap-3 text-[15px] text-ink">
        <span>{t.debt}</span>
        <span className={merge("tnum", debtShown && "text-carnelian")}>{money(Math.max(0, totals.debtCents))}</span>
      </p>
    </>
  );

  const serverAlert = serverMsg && errLine === null ? (
    <Alert variant="danger" className="mb-3">
      {serverMsg}
    </Alert>
  ) : null;

  return (
    <form
      id={formId}
      onSubmit={onSubmit}
      className="xl:!max-w-none xl:grid xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start xl:gap-8"
      noValidate
    >
      <div className="min-w-0">
        {leadPrefill && (
          <Alert variant="info" className="mb-4" title={tf.leadTitle(leadPrefill.partnerName)}>
            {[leadPrefill.stoneName, leadPrefill.qtySlabs && tf.leadSlabs(leadPrefill.qtySlabs), leadPrefill.qtyAreaM2 && `${leadPrefill.qtyAreaM2} ${t.m2}`, leadPrefill.due && tf.leadDue(leadPrefill.due)]
              .filter(Boolean)
              .join(" · ")}
            {leadPrefill.siteText && <p>{tf.leadSite(leadPrefill.siteText)}</p>}
          </Alert>
        )}
        {fromReservation && (
          <Alert variant="info" className="mb-4">
            {t.fromReservation(fromReservation.who)}
          </Alert>
        )}

        {/* 1 — Клиент */}
        <div className="mb-5 [&>section]:mb-0">
          <ClientPicker
            value={client}
            onChange={(c) => {
              setClient(c);
              void loadSites(c);
            }}
            inputId="sc-client-search"
            boxId="sc-client-box"
            title={t.client}
            error={
              showMiss(missing, "client") ??
              saleState.errors.clientId ??
              resState.errors.clientId ??
              (showMiss(missingSale, "phone") || saleState.errors.customerContact)
            }
          />
        </div>

        {/* 2 — Камни */}
        <CheckSection n={2} done={lines.length > 0 && lines.every(lineQtyOk)} title={t.stones} note={t.stonesNote} id="sc-stones">
          {lines.length === 0 ? (
            <p className="py-2 text-[15px] text-ink-2">{t.noStones}</p>
          ) : (
            <ul>{lines.map(lineView)}</ul>
          )}
          <p className="mt-2 flex flex-wrap items-center gap-x-2">
            <button
              id="sc-add-stone"
              type="button"
              onClick={() => {
                setSheetOpen(true);
                setStoneLoadError(false);
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full text-[17px] font-semibold text-honey-ink focus-visible:ring-[3px] focus-visible:ring-honey/40 focus-visible:outline-none desk:min-h-9"
            >
              <span aria-hidden className="text-[22px] leading-none">+</span>
              {t.addStone}
            </button>
            <span className="text-[15px] text-ink-2 desk:text-[13px]">— {t.addStoneHint}</span>
          </p>
          {showMiss(missing, "stones") && (
            <p className="mt-1 text-[13px] font-medium text-carnelian">{showMiss(missing, "stones")}</p>
          )}
        </CheckSection>

        {/* 3 — Цена и оплата */}
        {canSell && (
          <CheckSection
            n={3}
            done={lines.length > 0 && totals.totalCents > 0 && !missingSale.some((m) => m.group === "price" || m.group === "pay")}
            title={t.pricePay}
            id="sc-pay"
          >
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <span className="mb-1 block text-[13px] font-medium text-ink-2">{t.currency}</span>
                <SegmentedControl
                  label={t.currency}
                  options={(["UZS", "USD"] as const).map((v) => ({ value: v, label: currencyLabel(v, locale) }))}
                  value={currency}
                  onChange={changeCurrency}
                />
              </div>
              <UnitInput
                id="sc-discount"
                label={t.discount}
                value={discount}
                onChange={setDiscount}
                unit="%"
                invalid={discountPct === null}
              />
            </div>

            <div className="mt-4 space-y-3">
              {pays.map((p, i) => {
                const other = p.currency !== currency;
                const amountValue = p.auto ? formatMoneyGrouped(String(totals.totalCents / 100)) : p.amount;
                return (
                  <div key={p.id} className="grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <UnitInput
                      id={`sc-pay-${i}`}
                      label={i === 0 ? t.paidNow : `${t.paidNow} · ${i + 1}`}
                      value={amountValue}
                      onChange={(v) =>
                        setPays((ps) => ps.map((x) => (x.id === p.id ? { ...x, amount: formatMoneyGrouped(v), auto: false } : x)))
                      }
                      unit={currencyLabel(p.currency, locale)}
                      invalid={totals.debtCents < 0 && showMissing}
                    />
                    <div className="flex items-end gap-2">
                      <label className="block min-w-0 flex-1">
                        <span className="mb-1 block text-[13px] font-medium text-ink-2">{t.method}</span>
                        <select
                          className={inputClass}
                          value={p.method}
                          onChange={(e) =>
                            setPays((ps) => ps.map((x) => (x.id === p.id ? { ...x, method: e.target.value as PayMethod } : x)))
                          }
                        >
                          {PAY_METHODS.map((m) => (
                            <option key={m} value={m}>
                              {payMethodLabel(m, locale)}
                            </option>
                          ))}
                        </select>
                      </label>
                      {i > 0 && (
                        <>
                          <SegmentedControl
                            label={t.currency}
                            className="shrink-0"
                            options={(["UZS", "USD"] as const).map((v) => ({ value: v, label: currencyLabel(v, locale) }))}
                            value={p.currency}
                            onChange={(c) => setPays((ps) => ps.map((x) => (x.id === p.id ? { ...x, currency: c } : x)))}
                          />
                          <button
                            type="button"
                            aria-label={t.removePayment}
                            onClick={() => setPays((ps) => ps.filter((x) => x.id !== p.id))}
                            className="grid size-11 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-ink/[0.06] desk:size-9"
                          >
                            <CloseIcon />
                          </button>
                        </>
                      )}
                    </div>
                    {other && (
                      <div className="md:col-span-2">
                        <UnitInput
                          id={i === pays.findIndex((x) => x.currency !== currency) ? "sc-pay-rate" : `sc-pay-rate-${i}`}
                          label={t.rate}
                          value={p.rate}
                          onChange={(v) => setPays((ps) => ps.map((x) => (x.id === p.id ? { ...x, rate: formatMoneyGrouped(v) } : x)))}
                          unit={t.rateSuffix}
                          invalid={showMissing && totals.missingRate && !p.rate.trim()}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
              {pays.length < 4 && (
                <button
                  type="button"
                  onClick={() => {
                    setPays((ps) => [
                      // Первая строка перестаёт следовать за итогом: её сумму правят руками.
                      ...ps.map((x) => (x.auto ? { ...x, auto: false, amount: formatMoneyGrouped(String(totals.totalCents / 100)) } : x)),
                      {
                        id: paySeq.current++,
                        amount: "",
                        method: "CASH",
                        currency: currency === "USD" ? "UZS" : "USD",
                        rate: "",
                        auto: false,
                      },
                    ]);
                  }}
                  className="min-h-11 text-[15px] text-honey-ink desk:min-h-8 desk:text-[13px]"
                >
                  + {t.addPayment}
                </button>
              )}
              {(showMiss(missingSale, "over") || showMiss(missingSale, "rate") || saleState.errors.payments) && (
                <p className="text-[13px] font-medium text-carnelian">
                  {showMiss(missingSale, "over") ?? showMiss(missingSale, "rate") ?? saleState.errors.payments}
                </p>
              )}
            </div>

            {debtShown && (
              <div className="mt-4 grid gap-3 rounded-field bg-carnelian/5 p-3 md:grid-cols-2">
                <p className="flex items-baseline justify-between gap-2 md:col-span-2">
                  <span className="text-[15px] text-ink-2">{t.rest}</span>
                  <span className="tnum text-[20px] font-semibold text-carnelian">{money(totals.debtCents)}</span>
                </p>
                <label className="block">
                  <span className="mb-1 block text-[13px] font-medium text-ink-2">{t.dueBy}</span>
                  <input
                    id="sc-debt-due"
                    type="date"
                    value={debtDueDate}
                    onChange={(e) => setDebtDueDate(e.target.value)}
                    aria-invalid={saleState.errors.debtDueDate ? true : undefined}
                    className={inputClass}
                  />
                  {saleState.errors.debtDueDate && (
                    <span className="mt-1 block text-[13px] font-medium text-carnelian">{saleState.errors.debtDueDate}</span>
                  )}
                </label>
                <label className="block">
                  <span className="mb-1 block text-[13px] font-medium text-ink-2">{t.debtComment}</span>
                  <input value={debtComment} onChange={(e) => setDebtComment(e.target.value)} className={inputClass} />
                </label>
              </div>
            )}
          </CheckSection>
        )}

        {/* 4 — Доставка (необязательно, свёрнута) */}
        <section className="mb-5 rounded-card bg-marble">
          <button
            type="button"
            aria-expanded={deliveryOpen}
            onClick={() => setDeliveryOpen((v) => !v)}
            className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left md:px-5"
          >
            <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-honey text-[15px] font-semibold text-on-gold">
              {canSell ? 4 : 3}
            </span>
            <span className="text-[20px] font-semibold text-ink">{t.delivery}</span>
            <span className="hidden text-[15px] text-ink-2 xl:inline">— {t.optional}</span>
            {(() => {
              const chosen = [deliveryMode === "PICKUP" ? t.pickup : deliveryMode === "DELIVERY" ? t.deliveryMode : "", sites.find((s) => s.id === siteId)?.name, plannedDate]
                .filter(Boolean)
                .join(" · ");
              return (
                <>
                  <span aria-hidden className="flex-1" />
                  <span className={merge("min-w-0 truncate text-[15px] text-ink-2", !chosen && "max-xl:hidden")}>
                    {chosen || t.deliveryHint}
                  </span>
                </>
              );
            })()}
            <svg aria-hidden viewBox="0 0 24 24" className={merge("size-5 shrink-0 text-ink-3 transition-transform", deliveryOpen && "rotate-90")} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
          <div className={merge("space-y-3 px-4 pb-4 md:px-5", !deliveryOpen && !saleState.errors.plannedDate && !saleState.errors.siteId && "hidden")}>
            <SegmentedControl
              label={t.delivery}
              options={[
                { value: "PICKUP" as const, label: t.pickup },
                { value: "DELIVERY" as const, label: t.deliveryMode },
              ]}
              value={deliveryMode as "PICKUP" | "DELIVERY"}
              onChange={(v) => setDeliveryMode(v)}
            />
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-[13px] font-medium text-ink-2">{t.whenPickup}</span>
                <input type="date" value={plannedDate} onChange={(e) => setPlannedDate(e.target.value)} className={inputClass} />
              </label>
              <label className="block">
                <span className="mb-1 block text-[13px] font-medium text-ink-2">{t.time}</span>
                <input type="time" value={plannedTime} disabled={!plannedDate} onChange={(e) => setPlannedTime(e.target.value)} className={inputClass} />
              </label>
            </div>
            {saleState.errors.plannedDate && <p className="text-[13px] font-medium text-carnelian">{saleState.errors.plannedDate}</p>}
            {client && (
              <>
                <label className="block">
                  <span className="mb-1 block text-[13px] font-medium text-ink-2">{t.site}</span>
                  <select value={siteId} onChange={(e) => setSiteId(e.target.value)} className={inputClass}>
                    <option value="">{t.noSite}</option>
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.status === "COMPLETED" ? tf.completed : ""}
                      </option>
                    ))}
                  </select>
                  {saleState.errors.siteId && <span className="mt-1 block text-[13px] font-medium text-carnelian">{saleState.errors.siteId}</span>}
                </label>
                <button type="button" onClick={() => setShowNewSite((v) => !v)} className="min-h-11 text-[15px] text-honey-ink desk:min-h-8">
                  {showNewSite ? tf.hide : t.newSite}
                </button>
                {showNewSite && (
                  <div className="space-y-2">
                    <input placeholder={tf.siteNamePh} value={newSiteName} onChange={(e) => setNewSiteName(e.target.value)} className={inputClass} aria-label={tf.siteName} />
                    <SegmentedControl
                      label={tf.sumType}
                      options={(["RESIDENTIAL", "COMMERCIAL", "OTHER"] as const).map((tp) => ({ value: tp, label: siteTypeLabel(tp, locale) }))}
                      value={newSiteType}
                      onChange={setNewSiteType}
                      dense
                    />
                    <input placeholder={tf.address} value={newSiteAddress} onChange={(e) => setNewSiteAddress(e.target.value)} className={inputClass} aria-label={tf.address} />
                    {newSiteError && <p className="text-[13px] font-medium text-carnelian">{newSiteError}</p>}
                    <Button
                      type="button"
                      variant="secondary"
                      className="w-full"
                      disabled={newSiteBusy || !newSiteName.trim()}
                      onClick={async () => {
                        setNewSiteBusy(true);
                        setNewSiteError(null);
                        try {
                          const res = await createSiteForSale({
                            clientId: client.id,
                            name: newSiteName,
                            type: newSiteType,
                            address: newSiteAddress,
                            contactPerson: "",
                          });
                          if (!res.ok) {
                            setNewSiteError(res.error);
                            return;
                          }
                          setSites((prev) => [...prev, res.site]);
                          setSiteId(res.site.id);
                          setShowNewSite(false);
                          setNewSiteName("");
                          setNewSiteAddress("");
                        } finally {
                          setNewSiteBusy(false);
                        }
                      }}
                    >
                      {newSiteBusy ? tf.savingShort : tf.saveSite}
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        {/* Телефон / планшет: что не заполнено — над закреплённой кнопкой. */}
        <div className="mb-2 xl:hidden">
          {serverAlert}
          {(showMissing || lines.length > 0) && (
            <div className="rounded-card bg-marble p-4">{checklist(lastIntent === "reserve" ? missingRes : missingSale, lastIntent === "reserve" || !canSell)}</div>
          )}
          {canReserve && <div className="mt-3 rounded-card bg-marble p-4">{daysField}</div>}
        </div>
      </div>

      {/* ПК: колонка «Итого» */}
      <aside aria-label={t.total} className="hidden xl:sticky xl:top-6 xl:block xl:self-start">
        <div className="rounded-card bg-marble p-5">
          <h2 className="mb-3 text-[20px] font-semibold text-ink">{t.total}</h2>
          {summaryRows}
          <div className="mt-4">{checklist(lastIntent === "reserve" ? missingRes : missingSale, lastIntent === "reserve" || !canSell)}</div>
          {serverAlert && <div className="mt-4">{serverAlert}</div>}
          <div className="mt-5 space-y-2">
            {primaryIsReserve ? (
              <>
                {reserveBtn}
                {saleBtn}
              </>
            ) : (
              <>
                {saleBtn}
                {reserveBtn}
              </>
            )}
          </div>
          {canReserve && <div className="mt-3">{daysField}</div>}
          {canSell && <p className="mt-3 text-center text-[13px] text-ink-2">{t.afterNote}</p>}
        </div>
      </aside>

      {/* Телефон / планшет: закреплённая панель — итог и кнопки. */}
      <div className="sticky bottom-[calc(var(--onyx-tabbar-h)+env(safe-area-inset-bottom))] z-10 -mx-4 mt-2 bg-travertine/90 px-4 pb-3 pt-3 backdrop-blur-md md:bottom-[env(safe-area-inset-bottom)] md:-mx-6 md:px-6 xl:hidden">
        <p className="mb-2 flex items-baseline justify-between gap-3">
          <span className="text-[15px] text-ink-2">
            {t.toPay}
            {debtShown && canSell && (
              <span className="ms-2 text-carnelian">
                · {t.debt} {money(totals.debtCents)}
              </span>
            )}
          </span>
          <span className="tnum text-[22px] font-bold text-ink">{money(totals.totalCents)}</span>
        </p>
        <div className="flex gap-2 [&>*]:min-w-0 [&>*]:flex-1 [&>*]:whitespace-nowrap max-md:[&>*]:px-3 max-md:[&>*]:text-[16px] max-md:[&>*:last-child]:flex-[1.35]">
          {primaryIsReserve ? (
            <>
              {reserveBtn}
              {saleBtn}
            </>
          ) : (
            <>
              {reserveBtn}
              {saleBtn}
            </>
          )}
        </div>
      </div>

      {/* Поля на сервер */}
      <input type="hidden" name="cartLines" value={JSON.stringify(wire)} />
      <input type="hidden" name="mutationId" value={saleMutationId} />
      <input type="hidden" name="reserveMutationId" value={resMutationId} />
      <input type="hidden" name={OFFLINE_LABEL_FIELD} value={queueLabel} />
      {leadPrefill && <input type="hidden" name="leadId" value={leadPrefill.leadId} />}
      <input type="hidden" name="clientId" value={client?.id ?? ""} />
      <input type="hidden" name="siteId" value={siteId} />
      <input type="hidden" name="siteMode" value={siteId ? "existing" : "none"} />
      <input type="hidden" name="customerContact" value={client?.phone ?? ""} />
      <input type="hidden" name="currency" value={currency} />
      <input type="hidden" name="payments" value={paymentsWire(pays, totals.totalCents)} />
      <input type="hidden" name="debtDueDate" value={debtShown ? debtDueDate : ""} />
      <input type="hidden" name="debtComment" value={debtShown ? debtComment : ""} />
      <input type="hidden" name="plannedDate" value={plannedDate} />
      <input type="hidden" name="plannedTime" value={plannedDate ? plannedTime : ""} />
      <input type="hidden" name="deliveryMode" value={deliveryMode} />

      {/* Лист «Добавить камень»: всегда смонтирован — поиск, порода, прокрутка
          и «Показать ещё» живут, пока лист закрыт и открыт снова (№31b). */}
      <div
        className={merge(
          "onyx-modal-layer fixed inset-0 z-[60] flex items-end justify-center md:items-center md:p-6",
          !sheetOpen && "hidden",
        )}
        onClick={(e) => {
          if (e.target === e.currentTarget) setSheetOpen(false);
        }}
      >
        <div aria-hidden="true" className="onyx-backdrop pointer-events-none absolute inset-0 bg-black/40" />
        <div
          ref={sheetScrollRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="sc-sheet-title"
          className="onyx-sheet relative flex max-h-[92dvh] w-full flex-col overflow-y-auto overscroll-contain rounded-t-4xl bg-marble px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 text-ink shadow-pop md:max-h-[85vh] md:max-w-[640px] md:rounded-card md:p-6"
        >
          <div aria-hidden="true" className="mx-auto mb-3 h-[5px] w-9 shrink-0 rounded-full bg-ink/20 md:hidden" />
          <div className="sticky top-0 z-10 -mx-4 mb-3 flex items-center gap-2 bg-marble px-4 pb-2 md:-mx-6 md:px-6">
            {sheetStone ? (
              <button
                type="button"
                onClick={backToPicker}
                className="-ms-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-[17px] font-medium text-honey-ink desk:min-h-9"
              >
                <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M15 18l-6-6 6-6" />
                </svg>
                {t.back}
              </button>
            ) : null}
            <h3 id="sc-sheet-title" className="min-w-0 flex-1 truncate text-[17px] font-semibold text-ink">
              {sheetStone ? sheetStone.name : t.sheetTitle}
            </h3>
            <button
              type="button"
              aria-label={cm.close}
              onClick={() => setSheetOpen(false)}
              className="grid size-11 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-ink/[0.06] desk:size-9"
            >
              <CloseIcon />
            </button>
          </div>
          {stoneLoadError && (
            <Alert variant="danger" className="mb-4">
              {t.loadError}
            </Alert>
          )}
          <div
            className={merge(sheetStone && "hidden", stoneLoading && "pointer-events-none opacity-60")}
            aria-busy={stoneLoading ? true : undefined}
          >
            <StonePicker
              context="sale"
              level="type"
              inline
              initialQuery={initialQuery}
              onPickType={(type, hint) => void chooseStone(type, hint)}
            />
          </div>
          {sheetStone && stoneTargets(sheetStone)}
          {sheetStone && pickedSlabs.length > 0 && (
            <div className="sticky bottom-0 -mx-4 bg-marble/95 px-4 pt-2 backdrop-blur md:-mx-6 md:px-6">
              <Button type="button" size="lg" className="w-full" onClick={() => addSlabs(sheetStone, pickedSlabs)}>
                {t.pickSlabs(pickedSlabs.length)}
              </Button>
            </div>
          )}
        </div>
      </div>
    </form>
  );
}
