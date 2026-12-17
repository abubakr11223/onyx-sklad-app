"use client";

// Форма продажи (TZ §5.4, §6.1 шаг 8, §6.2, §7.6) — телефонный флоу по шагам:
// вид камня → цель (плита / кусок / объём партии / вся партия) → продажа
// (сколько, кому, цена, объект, отгрузка) → оплата и подтверждение.
// Конфликт («уже продан», чужая бронь, не хватает остатка) показывается
// КРУПНО (TZ §7.1).
//
// F2-B — вид iOS по прототипу p3 (Square-like): inset-списки на травертине,
// строки-поля вместо веб-формы, липкая «Оплатить · сумма» внизу, экран
// «Оплата» с крупной суммой и способами строками (наличные со «Сдачей»,
// карта, перечисление, в долг, несколько способов), чек перед отправкой.
// Поведение, имена полей и контракт валидации НЕ менялись: на сервер уходят
// те же скрытые поля (mode, unitId/batchId/…, clientId, price, payments …).

import type { LeadSalePrefill } from "@/lib/partners";
import { partnerTypeLabel } from "@/lib/partner-labels";
import { PAY_METHODS, payMethodLabel, type PayMethod } from "@/lib/payment-rows";
import {
  useActionState,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { submitSale, type SaleFormState, type SaleMode } from "./actions";
import { cachedRead, withOfflineQueue } from "@/lib/offline/client";
import { newMutationId } from "@/lib/offline/mutation-id";
import { OFFLINE_LABEL_FIELD } from "@/lib/offline/outbox";
import OfflineQueuedNotice from "@/components/OfflineQueuedNotice";
import { toast } from "@/components/ui/toast";
import offlineDict from "@/i18n/offline";
import {
  fieldErrorItems as buildFieldErrorItems,
  sampleFieldErrorItems,
} from "./sale-form-errors";
import { issueSampleAction } from "@/app/obraztsy/actions";
import { emptyIssueSampleState } from "@/app/obraztsy/issue-sample-state";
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
import Badge, { chipClass } from "@/components/ui/Badge";
import BottomActionBar from "@/components/ui/BottomActionBar";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Stepper from "@/components/ui/Stepper";
import { ListRow, ListSection } from "@/components/ui/List";
import {
  currencyLabel,
  type PaymentMethod,
  type SaleCurrency,
} from "@/lib/validators/sale-payment";
import { siteTypeLabel, type SiteType } from "@/lib/clients";
import { useLocale } from "@/lib/i18n/client";
import prodazhaDict from "@/i18n/prodazha";
import slabsDict from "@/i18n/slabs";
import { editLinkedQty, relinkQty, submittedQty, type LinkedQty } from "@/lib/slab-qty";
import common from "@/i18n/common";
import salesLabels from "@/i18n/sales-labels";
import salesUi from "@/i18n/sales-ui";
import { formatVolumeQtyDisplay } from "@/lib/validators/volume-qty";
import {
  applyMoneyInputChange,
  formatMoneyGrouped,
  normalizeMoneyForSubmit,
} from "./money-input";
import { firstMissingSaleStep, type SaleStepMissing } from "./sale-step-missing";
import {
  BigAmount,
  BlockRow,
  FormRow,
  RowSelect,
  rowInputClass,
  rowInputLeftClass,
  rowSelectClass,
} from "./_ui/rows";
import { merge } from "@/components/ui/ios";
import { formatMoney, formatMoneyShort } from "@/lib/money";
import StoneThumb from "./_ui/StoneThumb";
import StonePicker, { type PickerCodeTarget } from "@/components/stone-picker/StonePicker";
import { loadSaleStone } from "./stone-actions";
import {
  BankIcon,
  CardIcon,
  CashIcon,
  CheckIcon,
  HandCoinsIcon,
  SplitIcon,
} from "./_ui/icons";

export interface SlabOption {
  id: string;
  label: string;
  status: "AVAILABLE" | "RESERVED";
  needsCheck: boolean;
  /** «280×190 см · 5,3 м²» — готовая строка с сервера. */
  detail: string;
  /** U2-C — «5,3 м²» отдельной строкой на подтверждении (null — не измерена). */
  areaText?: string | null;
  place: string;
  /** Имя менеджера активной брони (только для RESERVED). */
  reservedBy: string | null;
  /** F2-B — фото плиты (последний снимок) для миниатюры; null — заглушка. */
  photoId?: string | null;
  /** T-17 — сколько дефектов отмечено (бейдж «Дефект»). */
  defects?: number;
  /** Правка №34 — площадь плиты числом (сумма строки чека); null — не измерена. */
  areaM2?: number | null;
}

export interface PieceOption {
  id: string;
  kindRu: string;
  needsCheck: boolean;
  /** T-17 — сколько дефектов отмечено. */
  defects?: number;
  detail: string;
  areaText?: string | null;
  place: string;
  /**
   * W1-T1: имя клиента активной брони — только для кусков под СВОЕЙ бронью
   * (или все — для владельца); чужие RESERVED-куски сервер в список не кладёт.
   */
  reservedFor?: string | null;
  /** Правка №32 (этап 2) — подбор обломка: партия, площадь, толщина, свободен ли. */
  batchId?: string | null;
  areaM2?: number | null;
  thicknessCm?: number | null;
  available?: boolean;
  /** «160×90 см» — габарит для предложения обломка. */
  dimsText?: string;
}

/** W1-T1: своя активная volume-бронь на партию — для чекбокса «закрыть бронь». */
export interface MyVolumeReservation {
  id: string;
  /** «клиент: Иван, ≈10 м²» — готовая строка с сервера. */
  label: string;
  /** U2-C — чей это клиент: бронь выбранного клиента отмечается сама. */
  clientId?: string | null;
  customerName?: string;
}

/** ТЗ №19 — место хранения как источник списания («Блок A1 · 3 пл.»). */
export interface SourceLocationOption {
  id: string;
  label: string;
}

/** ТЗ №3 — узор-подгруппа как цель продажи (B2C). */
export interface PatternOption {
  id: string;
  description: string;
  /**
   * ТЗ №19 — единая строка источника с сервера:
   * «ТЕСТ светлый 2см · 280×160×2 см · свободно 3 пл. / 13,4 м² · Блок A1».
   */
  remainText: string;
  hasFree: boolean;
  /** ТЗ №19 B1 — места узора; больше одного → спрашиваем, откуда брать. */
  locations: SourceLocationOption[];
  /** Правка №32 — м² одной плиты узора (плиты ⇄ м²); null — неизвестно. */
  unitAreaM2?: number | null;
  /** Правка №32 (этап 2) — толщина плиты узора, см (подбор обломка). */
  thicknessCm?: number | null;
}

export interface BatchOption {
  id: string;
  title: string;
  /** «свободно: ~12 плит · ≈60 м²» — вычислено на сервере (ADR-005). */
  freeText: string;
  /** U2-C — «≈60 м²» свободного остатка (подтверждение «целиком»). */
  freeAreaText?: string | null;
  needsCheck: boolean;
  hasFree: boolean;
  /**
   * ТЗ №3 — узоры этой партии (если заведены). ТЗ №19 B1: есть узоры →
   * «Продать объём» скрыт, продажа только узором или «Выкупить целиком».
   */
  patterns: PatternOption[];
  /** ТЗ №19 — места однородной партии (выбор «откуда брать»). */
  locations: SourceLocationOption[];
  /** W1-T1: мои активные volume-брони на эту партию (для явного погашения). */
  myReservations: MyVolumeReservation[];
  /** Правка №32 — м² одной плиты однородной партии (плиты ⇄ м²). */
  unitAreaM2?: number | null;
  /** Правка №32 (этап 2) — толщина плит партии, см (подбор обломка). */
  thicknessCm?: number | null;
  /** Правка №34 — свободная площадь числом («целиком» в чеке). */
  freeAreaM2?: number | null;
}

export interface StoneTypeGroup {
  id: string;
  name: string;
  rockType: string;
  slabs: SlabOption[];
  pieces: PieceOption[];
  batches: BatchOption[];
  /** ТЗ №20 C — ниже «Минимального остатка»: «4 плиты / 10» (null — не мало). */
  lowStock?: string | null;
  /** ТЗ №20 H — «Ориентир цены» («450 000 сум/м² · $35/м²»); только подсказка. */
  priceHint?: string | null;
  /** F2-B — миниатюра вида (фото одной из плит); null — заглушка. */
  photoId?: string | null;
  /** Правка №34 — ориентир числом (цена строки чека); только с canSeePriceHint. */
  priceUzsM2?: number | null;
  priceUsdM2?: number | null;
}

interface Target {
  mode: SaleMode;
  id: string;
  title: string;
  subtitle: string;
  /** U2-C — площадь для строки «Площадь» на подтверждении. */
  areaText?: string | null;
  /** W1-T1: мои volume-брони на выбранную партию (объёмные режимы). */
  myReservations?: MyVolumeReservation[];
  /** ТЗ №19 — места источника (узора / однородной партии). */
  locations?: SourceLocationOption[];
  /** F2-B — миниатюра в строке камня. */
  photoId?: string | null;
  /** Правка №32 — м² одной плиты (объёмные режимы): плиты ⇄ м². */
  unitAreaM2?: number | null;
}

/** ТЗ №20 A — строка «Оплата сейчас» (auto — сумма = цена, пока не правили). */
interface PayRowState {
  id: number;
  amount: string;
  method: PayMethod;
  auto: boolean;
}

/** F2-B — выбор на экране «Оплата»: один способ на всю сумму, долг, или смесь. */
type PayMode = PayMethod | "CREDIT" | "SPLIT";

/** Способ большей суммы — сводное поле продажи (отчёты считают по платежам). */
function summaryPayMethod(rows: { amount: number; method: PayMethod }[]): PayMethod {
  const by = new Map<PayMethod, number>();
  for (const r of rows) if (r.amount > 0) by.set(r.method, (by.get(r.method) ?? 0) + r.amount);
  return [...by.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "CASH";
}

const initialState: SaleFormState = { errors: {}, conflict: null };

const PAY_ICON: Record<PayMode, ReactNode> = {
  CASH: <CashIcon />,
  CARD: <CardIcon />,
  TRANSFER: <BankIcon />,
  CREDIT: <HandCoinsIcon />,
  SPLIT: <SplitIcon />,
};

// T-17 — у плиты / куска отмечены дефекты (видно до выбора).
function DefectBadge({ n }: { n: number }) {
  return <Badge variant="danger">{slabsDict[useLocale()].defectBadge(n)}</Badge>;
}

// «требует проверки» — предупреждение (ЯНТАРНЫЙ), а не ошибка (TZ §7.1, аудит).
function NeedsCheckBadge() {
  const t = prodazhaDict[useLocale()].f;
  return <Badge variant="warning">{t.needsCheck}</Badge>;
}

/** Ключ-значение чека: подпись слева, значение справа (переносится). */
function InfoRow({ label, value, strong = false }: { label: ReactNode; value: ReactNode; strong?: boolean }) {
  return (
    <ListRow
      title={<span className="text-ink-2">{label}</span>}
      after={
        <span className={"max-w-[62vw] whitespace-normal text-right md:max-w-[420px] " + (strong ? "font-semibold text-ink" : "text-ink")}>
          {value}
        </span>
      }
    />
  );
}

/** «2026-12-20» из <input type="date"> → «20.12.2026» для чека (иное — как есть). */
function dmy(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

/** Округления «Получено» для чипов наличных (UZS — тысячи, USD — десятки). */
function cashQuickAmounts(price: number, currency: SaleCurrency): number[] {
  if (!(price > 0)) return [];
  const steps = currency === "USD" ? [10, 50, 100] : [10_000, 50_000, 100_000];
  const out = [price];
  for (const s of steps) {
    const v = Math.ceil(price / s) * s;
    if (v > price && !out.includes(v)) out.push(v);
  }
  return out.slice(0, 4);
}

/** W7-B: deep-link bilan ochilganda boshlang'ich tanlov (server validatsiyadan). */
export type SaleFormInitialPick = {
  stoneTypeId: string;
  mode: SaleMode;
  unitId: string;
  title: string;
  subtitle: string;
};

export function initialStoneAndTarget(
  stoneTypes: StoneTypeGroup[],
  initialPick: SaleFormInitialPick | null | undefined,
  t: (typeof prodazhaDict)["ru"]["f"],
): { stone: StoneTypeGroup | null; target: Target | null; focusBatchId?: string | null } {
  if (!initialPick) return { stone: null, target: null };
  const st = stoneTypes.find((s) => s.id === initialPick.stoneTypeId) ?? null;
  if (!st) return { stone: null, target: null };
  // G2 — QR узора / партии: узор (однородная партия) — сразу цель, если есть
  // свободное; иначе (или у партии с узорами) — шаг 2 только по этой партии.
  if (initialPick.mode === "PATTERN_VOLUME" || initialPick.mode === "BATCH_VOLUME") {
    const b =
      initialPick.mode === "PATTERN_VOLUME"
        ? st.batches.find((x) => x.patterns.some((p) => p.id === initialPick.unitId))
        : st.batches.find((x) => x.id === initialPick.unitId);
    if (!b) return { stone: st, target: null };
    const pat =
      initialPick.mode === "PATTERN_VOLUME"
        ? b.patterns.find((p) => p.id === initialPick.unitId)
        : undefined;
    if (pat && !b.needsCheck && pat.hasFree) {
      return {
        stone: st,
        target: {
          mode: "PATTERN_VOLUME",
          id: pat.id,
          title: t.titlePattern(st.name, pat.description),
          subtitle: `${b.title} · ${pat.remainText}`,
          myReservations: b.myReservations,
          locations: pat.locations,
          photoId: st.photoId ?? null,
          unitAreaM2: pat.unitAreaM2 ?? null,
        },
      };
    }
    if (!pat && b.patterns.length === 0 && !b.needsCheck && b.hasFree) {
      return {
        stone: st,
        target: {
          mode: "BATCH_VOLUME",
          id: b.id,
          title: t.titleVolume(st.name),
          subtitle: `${b.title} · ${b.freeText}`,
          myReservations: b.myReservations,
          locations: b.locations,
          photoId: st.photoId ?? null,
          unitAreaM2: b.unitAreaM2 ?? null,
        },
      };
    }
    return { stone: st, target: null, focusBatchId: b.id };
  }
  // Plita/piece hali picker ro'yxatida bo'lishi shart (SOLD filterlangan).
  const inList =
    initialPick.mode === "SLAB"
      ? st.slabs.some((s) => s.id === initialPick.unitId && !s.needsCheck)
      : st.pieces.some((p) => p.id === initialPick.unitId && !p.needsCheck);
  if (!inList) return { stone: null, target: null };
  const slab = initialPick.mode === "SLAB" ? st.slabs.find((s) => s.id === initialPick.unitId) : undefined;
  const areaText =
    initialPick.mode === "SLAB"
      ? slab?.areaText
      : st.pieces.find((p) => p.id === initialPick.unitId)?.areaText;
  return {
    stone: st,
    target: {
      mode: initialPick.mode,
      id: initialPick.unitId,
      title: initialPick.title,
      subtitle: initialPick.subtitle,
      areaText: areaText ?? null,
      photoId: slab?.photoId ?? st.photoId ?? null,
    },
  };
}

/** Шаг 2: сколько плит / кусков вида показываем за раз («Показать ещё»). */
const UNITS_PAGE = 30;

/**
 * Единый выбор камня, скан QR: код плиты / куска / партии / узора → цель
 * продажи по тем же правилам, что у глубокой ссылки (initialStoneAndTarget).
 */
function pickFromCode(
  group: StoneTypeGroup,
  hint: PickerCodeTarget,
  t: (typeof prodazhaDict)["ru"]["f"],
): { target: Target | null; focusBatchId?: string | null } {
  const mode: SaleMode | null =
    hint.kind === "SLAB"
      ? "SLAB"
      : hint.kind === "PIECE"
        ? "PIECE"
        : hint.kind === "PATTERN"
          ? "PATTERN_VOLUME"
          : hint.kind === "BATCH"
            ? "BATCH_VOLUME"
            : null;
  if (!mode) return { target: null };
  const slab = mode === "SLAB" ? group.slabs.find((x) => x.id === hint.id) : undefined;
  const piece = mode === "PIECE" ? group.pieces.find((x) => x.id === hint.id) : undefined;
  const res = initialStoneAndTarget(
    [group],
    {
      stoneTypeId: group.id,
      mode,
      unitId: hint.id,
      title: slab ? `${group.name} — ${slab.label}` : piece ? `${group.name} — ${piece.kindRu}` : "",
      subtitle: slab ? `${slab.detail} · ${slab.place}` : piece ? `${piece.detail} · ${piece.place}` : "",
    },
    t,
  );
  return { target: res.target, focusBatchId: res.focusBatchId ?? null };
}

export default function SaleForm({
  stoneTypes,
  initialPick = null,
  leadPrefill = null,
  kind = "sale",
  initialStoneId = null,
  initialQuery = "",
  initialClient = null,
}: {
  /**
   * Уже загруженные виды (цели продажи): только те, что известны из ссылки
   * (?slab=, заявка партнёра, ?catalogQ=). Остальные вид подгружает по выбору
   * в едином StonePicker (loadSaleStone) — весь каталог в форму не приходит.
   */
  stoneTypes: StoneTypeGroup[];
  /** Server tomonda resolve qilingan preselect; null = oddiy ochilish. */
  initialPick?: SaleFormInitialPick | null;
  /** ТЗ №20 L (§13.3) — продажа из заявки партнёра: камень, объём, объект. */
  leadPrefill?: LeadSalePrefill | null;
  /**
   * U2-C — «sample»: те же шаги, но выдача образца (/obraztsy/vydat) — срок
   * возврата и залог вместо оплаты. В форме продажи галочки «образец» больше нет.
   */
  kind?: "sale" | "sample";
  /** Вид открыт сразу (ссылка с карточки камня) — шаг 2. */
  initialStoneId?: string | null;
  /** Запрос в поиске выбора камня (?catalogQ= без точного совпадения). */
  initialQuery?: string;
  /** Правка №39 — «Продать» с карточки клиента: клиент и его объекты уже выбраны. */
  initialClient?: { client: ClientHit; sites: SiteHit[] } | null;
}) {
  const locale = useLocale();
  const t = prodazhaDict[locale].f;
  const boot0 = initialStoneAndTarget(stoneTypes, initialPick, t);
  // Заявка партнёра: камень выбран сразу (партию/узор менеджер выбирает сам).
  const boot =
    !boot0.stone && leadPrefill
      ? { stone: stoneTypes.find((s) => s.id === leadPrefill.stoneTypeId) ?? null, target: null }
      : !boot0.stone && initialStoneId
        ? { stone: stoneTypes.find((s) => s.id === initialStoneId) ?? null, target: null }
        : boot0;
  const cm = common[locale];
  const sl = salesLabels[locale];
  const ui = salesUi[locale];
  const formId = useId();
  // Офлайн: продажа без сети записывается на телефоне и уходит сама
  // (src/lib/offline/*); сервер по mutationId не продаст её дважды.
  const [mutationId] = useState(newMutationId);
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
  const [state, formAction, pending] = useActionState(saleAction, initialState);
  const [stone, setStone] = useState<StoneTypeGroup | null>(boot.stone);
  const [target, setTarget] = useState<Target | null>(boot.target);
  const [confirming, setConfirming] = useState(false);
  // U1-C — что показали после тапа «Далее» без данных (поле + сообщение).
  const [stepMissing, setStepMissing] = useState<SaleStepMissing | null>(null);
  // F2-B — то же для экрана «Оплата» (переплата, долг без телефона).
  const [payMissing, setPayMissing] = useState<SaleStepMissing | null>(null);
  // G2 — QR партии: шаг 2 показывает только её (пока не нажали «Все партии»).
  const [focusBatchId, setFocusBatchId] = useState<string | null>(
    "focusBatchId" in boot ? (boot.focusBatchId ?? null) : null,
  );
  // ТЗ №19 B1 — из какого места брать (узор/партия лежит в нескольких).
  const [batchLocationId, setBatchLocationId] = useState(boot.target?.locations?.[0]?.id ?? "");
  // TZ №10+11 §6 — клиент из справочника (не свободный текст); поиск и
  // создание — в общем ClientPicker (тот же, что в брони).
  const [selectedClient, setSelectedClient] = useState<ClientHit | null>(initialClient?.client ?? null);
  // Единый выбор камня: вид выбран в StonePicker — его цели подгружаются с
  // сервера (loadSaleStone); пока идёт загрузка, шаг 1 показывает «Загрузка…».
  const [stoneLoading, setStoneLoading] = useState<string | null>(null);
  const [stoneLoadError, setStoneLoadError] = useState(false);
  // Шаг 2: длинные списки плит / кусков — по 30, «Показать ещё».
  const [unitsShown, setUnitsShown] = useState(UNITS_PAGE);
  // Объект (необязательно)
  const [siteMode, setSiteMode] = useState<"none" | "existing" | "new">("none");
  const [sites, setSites] = useState<SiteHit[]>(initialClient?.sites ?? []);
  const [selectedSiteId, setSelectedSiteId] = useState("");
  const [showNewSite, setShowNewSite] = useState(false);
  const [newSiteName, setNewSiteName] = useState("");
  const [newSiteType, setNewSiteType] = useState<SiteType>("RESIDENTIAL");
  const [newSiteAddress, setNewSiteAddress] = useState("");
  const [newSiteContact, setNewSiteContact] = useState("");
  const [newSiteBusy, setNewSiteBusy] = useState(false);
  const [newSiteError, setNewSiteError] = useState<string | null>(null);
  /** Display only — may contain grouping spaces («200 007 666»). */
  const [priceDisplay, setPriceDisplay] = useState("");
  /** Digits for validator / hidden name="price" — never grouped. */
  const [priceSubmit, setPriceSubmit] = useState("");
  const priceInputRef = useRef<HTMLInputElement>(null);
  const priceCaretRef = useRef<number | null>(null);
  // ТЗ №20 A — «Оплата сейчас»: список платежей. По умолчанию одна строка,
  // сумма которой следует за ценой (auto), — обычная продажа без лишних действий.
  const [payRows, setPayRows] = useState<PayRowState[]>([
    { id: 0, amount: "", method: "CASH", auto: true },
  ]);
  const payRowSeq = useRef(1);
  // F2-B — выбранная строка «Способ оплаты» (по умолчанию — наличные целиком,
  // как прежняя единственная auto-строка CASH).
  const [payMode, setPayMode] = useState<PayMode>("CASH");
  // F2-B — «Получено» наличными: только подсказка сдачи, на сервер не уходит.
  const [cashGot, setCashGot] = useState("");
  // U2-C — выдача образца — отдельный экран (/obraztsy/vydat), не галочка.
  const issueAsSample = kind === "sample";
  const [returnDueDateSample, setReturnDueDateSample] = useState("");
  const [depositAmount, setDepositAmount] = useState("");
  const [sampleComment, setSampleComment] = useState("");
  const [sampleState, sampleAction, samplePending] = useActionState(
    issueSampleAction,
    emptyIssueSampleState(),
  );
  const [currency, setCurrency] = useState<SaleCurrency>("UZS");
  const [debtDueDate, setDebtDueDate] = useState("");
  // ТЗ №20 B — когда клиент заберёт (необязательно) и как.
  const [plannedDate, setPlannedDate] = useState("");
  const [plannedTime, setPlannedTime] = useState("");
  const [deliveryMode, setDeliveryMode] = useState<"" | "PICKUP" | "DELIVERY">("");
  const [debtComment, setDebtComment] = useState("");
  // Правка №32 — плиты ⇄ м²: правишь одно поле — второе считается
  // (м² → плиты всегда вверх). source — какое поле набрано последним.
  const [qty, setQty] = useState<LinkedQty>(() =>
    relinkQty(
      { qtySlabs: leadPrefill?.qtySlabs ?? "", qtyAreaM2: leadPrefill?.qtyAreaM2 ?? "", source: null },
      boot.target?.unitAreaM2,
    ),
  );
  const { qtySlabs, qtyAreaM2 } = qty;

  // ТЗ №20 L — плашка «продажа по заявке партнёра» (шаги 2–4).
  const leadBanner = leadPrefill ? (
    <Alert
      variant="info"
      className="mb-6"
      title={
        t.leadTitle(leadPrefill.partnerName) +
        (leadPrefill.partnerType
          ? ` (${partnerTypeLabel(leadPrefill.partnerType, locale).toLowerCase()})`
          : "")
      }
    >
      <p>
        {[
          leadPrefill.stoneName,
          [
            leadPrefill.qtySlabs && t.leadSlabs(leadPrefill.qtySlabs),
            leadPrefill.qtyAreaM2 && `${leadPrefill.qtyAreaM2} ${sl.m2}`,
          ]
            .filter(Boolean)
            .join(" · ") || null,
          leadPrefill.due ? t.leadDue(leadPrefill.due) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {leadPrefill.siteText && <p>{t.leadSite(leadPrefill.siteText)}</p>}
    </Alert>
  ) : null;
  // W1-T1: id СВОЕЙ брони, которую менеджер ЯВНО закрывает этой продажей.
  // U2-C: пока менеджер галочку не трогал, она отмечена сама, если бронь —
  // на выбранного клиента (matchingReservationId); иначе снята.
  const [consumeReservationId, setConsumeReservationId] = useState("");
  const [consumeTouched, setConsumeTouched] = useState(false);
  // ТЗ №20 §8: на широком экране (≥1280px) справа — липкая колонка «Итого».
  // Только отображение уже введённых значений; на отправку не влияет.
  // До монтирования (SSR, тесты в jsdom) — false: колонка не рисуется.
  const [isXl, setIsXl] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(min-width: 1280px)");
    const sync = () => setIsXl(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);
  const e = state.errors;
  const priceNum = Number(priceSubmit || normalizeMoneyForSubmit(priceDisplay)) || 0;
  const payRowsResolved = payRows.map((r) => ({
    method: r.method,
    amount: r.auto ? priceNum : Number(normalizeMoneyForSubmit(r.amount)) || 0,
  }));
  const paidTotal = payRowsResolved.reduce((s, r) => s + r.amount, 0);
  const debtLeft = Math.round((priceNum - paidTotal) * 100) / 100;
  const overpaid = debtLeft < 0;
  // Остаток в долг → срок/комментарий долга и обязательный телефон клиента.
  const isCredit = priceNum > 0 && debtLeft > 0;
  const paymentMethod: PaymentMethod | "" =
    priceNum <= 0 ? "" : paidTotal <= 0 ? "CREDIT" : summaryPayMethod(payRowsResolved);
  const paymentsJson = JSON.stringify(
    payRowsResolved.filter((r) => r.amount > 0),
  );
  const hasSubmitError =
    Boolean(state.conflict) || Object.keys(state.errors).length > 0;
  const hasSampleError =
    Boolean(sampleState.conflict) ||
    Object.keys(sampleState.errors).length > 0;
  /** Step-4 sample banner: preferred keys + leftovers (unknown keys never silent). */
  const sampleErrorList = [
    sampleState.conflict,
    ...sampleFieldErrorItems(sampleState.errors),
  ].filter((m): m is string => Boolean(m));
  // Dedupe while preserving order (form often mirrors first field error).
  const sampleErrorListUnique = [...new Set(sampleErrorList)];
  const curLabel = currencyLabel(currency, locale);
  // Единый вид денег приложения: «$1 234,50» / «1 234 сум» (src/lib/money.ts).
  const money = (n: number) => formatMoney(n, currency, locale);
  const priceText = priceDisplay.trim() ? money(priceNum) : "";
  // Кнопка на телефоне — одна строка: длинная сумма сокращается, полная — выше.
  const priceShort = priceDisplay.trim() ? formatMoneyShort(priceNum, currency, locale) : "";
  // Подпись записи в офлайн-очереди: что, кому, сколько.
  const queueLabel = [stone?.name, target?.title, selectedClient?.name, priceShort]
    .filter(Boolean)
    .join(" · ");

  // After a rejected submit, stay on confirmation (step 4) so the error is
  // where the user just pressed «Подтвердить». Controlled fields keep values.
  // TZ14 BUG-01: same for sampleAction — field-only errors must not leave
  // the user on step 4 with no banner.
  //
  // react-hooks/set-state-in-effect ОСОЗНАННО подавлен (аудит 2026-08-10).
  // Правило право в общем случае, но переписывание этого шага на «производное
  // состояние» меняет ровно то поведение, которое чинили дважды: ошибка обязана
  // показываться на шаге, где нажали кнопку. Это самый регрессивный класс багов
  // в проекте (см. docs/tz-audit-2026-08-09.md §4, пять инцидентов).
  // Менять — только с ручным прогоном продажи в браузере, не «под линтер».
  useEffect(() => {
    if ((hasSubmitError || hasSampleError) && target) {
      /* eslint-disable-next-line react-hooks/set-state-in-effect -- см. выше: сохраняем шаг с ошибкой */
      setConfirming(true);
    }
  }, [
    hasSubmitError,
    hasSampleError,
    state.conflict,
    state.errors,
    sampleState.conflict,
    sampleState.errors,
    target,
  ]);

  // Restore caret after re-grouping (useLayoutEffect = before paint, less jump).
  useLayoutEffect(() => {
    const el = priceInputRef.current;
    const c = priceCaretRef.current;
    if (el && c !== null && document.activeElement === el) {
      el.setSelectionRange(c, c);
    }
    priceCaretRef.current = null;
  }, [priceDisplay]);

  const onPriceChange = (ev: ChangeEvent<HTMLInputElement>) => {
    const next = ev.target.value;
    const sel = ev.target.selectionStart;
    const { display, submit, caret } = applyMoneyInputChange(next, sel);
    priceCaretRef.current = caret;
    setPriceDisplay(display);
    setPriceSubmit(submit);
  };

  // ── Шаги и «Назад» ──
  const saleStep = !stone ? 1 : !target ? 2 : !confirming ? 3 : 4;
  const stepRef = useRef(saleStep);
  const pushedRef = useRef(0); // наши записи в history (по одной на шаг вперёд)
  const fromPopRef = useRef(false);
  const ignorePopRef = useRef(0);
  const backOneStep = () => {
    const cur = stepRef.current;
    if (cur >= 3) setConfirming(false);
    if (cur === 3) setTarget(null);
    if (cur === 2) {
      setFocusBatchId(null);
      setStone(null);
    }
  };
  const backOneStepRef = useRef(backOneStep);
  useEffect(() => {
    backOneStepRef.current = backOneStep;
  });
  useEffect(() => {
    const prev = stepRef.current;
    stepRef.current = saleStep;
    if (fromPopRef.current) {
      fromPopRef.current = false;
      return;
    }
    if (saleStep > prev) {
      for (let i = prev; i < saleStep; i++) window.history.pushState(null, "");
      pushedRef.current += saleStep - prev;
    } else if (saleStep < prev) {
      // Назад не через историю (тап по строке камня и т.п.) — убираем
      // лишние записи, чтобы системная «назад» не шагала вхолостую.
      const n = Math.min(pushedRef.current, prev - saleStep);
      if (n > 0) {
        pushedRef.current -= n;
        ignorePopRef.current += 1;
        window.history.go(-n);
      }
    }
  }, [saleStep]);
  useEffect(() => {
    const onPop = () => {
      if (ignorePopRef.current > 0) {
        ignorePopRef.current -= 1;
        return;
      }
      if (pushedRef.current > 0 && stepRef.current > 1) {
        pushedRef.current -= 1;
        fromPopRef.current = true;
        backOneStepRef.current();
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const stepBack = () => {
    if (pushedRef.current > 0) window.history.back();
    else backOneStep();
  };

  const pickTarget = (t: Target) => {
    setTarget(t);
    // Правка №32 — другая партия / узор: вычисленное поле — по её плите.
    setQty((q) => relinkQty(q, t.unitAreaM2));
    setConfirming(false);
    // W1-T1: согласие на закрытие брони относится к КОНКРЕТНОЙ партии —
    // при смене цели сбрасывается (снова «как у клиента»).
    setConsumeReservationId("");
    setConsumeTouched(false);
    setBatchLocationId(t.locations?.[0]?.id ?? "");
  };

  // Выбор/сброс клиента в ClientPicker: объекты клиента подгружаются сразу.
  const onClientChange = async (c: ClientHit | null) => {
    setSelectedClient(c);
    setSites([]);
    setSelectedSiteId("");
    setSiteMode("none");
    setShowNewSite(false);
    if (!c) return;
    const res = await cachedRead(`sale:sites:${c.id}`, () => listSitesForClient(c.id), {
      keep: (r) => r.ok,
    }).catch(() => null);
    if (res?.ok) setSites(res.sites);
  };

  const submitNewSite = async () => {
    if (!selectedClient) return;
    setNewSiteBusy(true);
    setNewSiteError(null);
    try {
      const res = await createSiteForSale({
        clientId: selectedClient.id,
        name: newSiteName,
        type: newSiteType,
        address: newSiteAddress,
        contactPerson: newSiteContact,
      });
      if (!res.ok) {
        setNewSiteError(res.error);
        return;
      }
      setSites((prev) => [...prev, res.site]);
      setSelectedSiteId(res.site.id);
      setSiteMode("existing");
      setShowNewSite(false);
      setNewSiteName("");
      setNewSiteAddress("");
      setNewSiteContact("");
    } finally {
      setNewSiteBusy(false);
    }
  };

  // F2-B — выбор способа на экране «Оплата». Один способ = одна auto-строка
  // (сумма следует за ценой, как раньше); «В долг» = оплачено 0; «Несколько» —
  // ручные строки ТЗ №20 A (первая — на всю цену, дальше правит менеджер).
  const choosePay = (m: PayMode) => {
    setPayMissing(null);
    setPayMode(m);
    if (m === "CREDIT") {
      setPayRows([{ id: payRowSeq.current++, amount: "", method: "CASH", auto: false }]);
    } else if (m === "SPLIT") {
      setPayRows((rows) =>
        rows.length === 1 && (rows[0].auto || payMode === "CREDIT")
          ? [
              {
                id: payRowSeq.current++,
                amount: priceNum > 0 ? formatMoneyGrouped(String(priceNum)) : "",
                method: rows[0].method,
                auto: false,
              },
            ]
          : rows,
      );
    } else {
      setPayRows([{ id: payRowSeq.current++, amount: "", method: m, auto: true }]);
    }
  };

  // ── Колонка «Итого» (≥1280px) ──
  const summaryRows: { label: string; value: string; strong?: boolean }[] = [];
  if (stone) summaryRows.push({ label: cm.stone, value: stone.name, strong: true });
  if (target) {
    summaryRows.push({ label: t.sumWhat, value: target.title });
    const volumeMode =
      target.mode === "BATCH_VOLUME" || target.mode === "PATTERN_VOLUME";
    summaryRows.push({
      label: t.sumVolume,
      value: volumeMode
        ? formatVolumeQtyDisplay(qtySlabs, qtyAreaM2, locale) || "—"
        : target.mode === "WHOLE_BATCH"
          ? t.wholeRemainder
          : target.subtitle || "—",
    });
    summaryRows.push({ label: cm.client, value: selectedClient?.name ?? "—" });
    if (issueAsSample) {
      summaryRows.push({ label: t.sumType, value: t.sample, strong: true });
      summaryRows.push({ label: t.returnDue, value: dmy(returnDueDateSample) || "—" });
    } else {
      summaryRows.push({
        label: cm.sum,
        value: priceText || "—",
        strong: true,
      });
      const paidRows = payRowsResolved.filter((r) => r.amount > 0);
      summaryRows.push({
        label: t.sumPayment,
        value:
          priceNum <= 0
            ? "—"
            : (paidRows.length === 0
                ? t.allCredit
                : paidRows
                    .map(
                      (r) => `${payMethodLabel(r.method, locale)} ${money(r.amount)}`,
                    )
                    .join(" + ")) +
              (isCredit ? t.creditPart(money(debtLeft)) : ""),
      });
    }
  }
  // Кнопка «Назад» на шагах 2–4 (раньше назад вела только неочевидная
  // строка камня). Системная «назад» (браузер, Android) тоже шагает назад.
  const backBar =
    saleStep > 1 ? (
      <button
        type="button"
        onClick={stepBack}
        className="-ms-2 mb-3 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-[17px] font-medium text-honey-ink hover:bg-honey-soft/40 desk:min-h-9"
      >
        <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M15 18l-6-6 6-6" />
        </svg>
        {ui.back}
      </button>
    ) : null;
  const withSummary = (body: ReactNode) => {
    const node = (
      <>
        {backBar}
        {body}
      </>
    );
    return isXl ? (
      <div className="grid !max-w-none grid-cols-[minmax(0,760px)_320px] items-start gap-8">
        <div className="min-w-0">{node}</div>
        <aside aria-label={cm.total} className="sticky top-6 self-start">
          <ListSection title={cm.total}>
            {summaryRows.length === 0 ? (
              <ListRow title={<span className="text-ink-2">{t.noStone}</span>} />
            ) : (
              summaryRows.map((r) => (
                <ListRow
                  key={r.label}
                  header={r.label}
                  title={<span className={"tnum " + (r.strong ? "font-semibold" : "")}>{r.value}</span>}
                />
              ))
            )}
          </ListSection>
        </aside>
      </div>
    ) : (
      node
    );
  };

  if (queued) {
    return <OfflineQueuedNotice kind="sale" label={queueLabel} />;
  }

  // ── Шаг 1: вид камня ──
  if (!stone) {
    // Единый выбор камня (как на всех экранах): поиск на сервере, породы,
    // «Недавние», QR. Выбрали вид — подгружаем только его цели продажи.
    const chooseStone = async (type: { id: string }, hint?: PickerCodeTarget) => {
      setStoneLoadError(false);
      setUnitsShown(UNITS_PAGE);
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
      // QR плиты / куска / партии / узора — сразу цель (те же правила, что у
      // ссылки ?slab= / ?batch=): недоступное остаётся на шаге 2.
      const hinted = hint && hint.kind !== "STONE_TYPE" ? pickFromCode(group, hint, t) : null;
      setStone(group);
      if (hinted?.target) pickTarget(hinted.target);
      else if (hinted?.focusBatchId) setFocusBatchId(hinted.focusBatchId);
    };
    return withSummary(
      <>
        {stoneLoadError && (
          <Alert variant="danger" className="mb-4">
            {t.nothingToSell}
          </Alert>
        )}
        <div className={stoneLoading ? "pointer-events-none opacity-60 transition-opacity" : undefined} aria-busy={stoneLoading ? true : undefined}>
          <StonePicker
            context={kind === "sample" ? "sample" : "sale"}
            level="type"
            inline
            initialQuery={initialQuery}
            onPickType={(type, hint) => void chooseStone(type, hint)}
          />
        </div>
      </>,
    );
  }

  // ── Шаг 2: цель продажи ──
  if (!target) {
    const nothing =
      stone.slabs.length === 0 && stone.pieces.length === 0 && stone.batches.length === 0;
    // G2 — открыли по QR партии/узора: только эта партия.
    const focused = focusBatchId ? stone.batches.find((b) => b.id === focusBatchId) : undefined;
    const batchesShown = focused ? [focused] : stone.batches;
    return withSummary(
      <>
        {leadBanner}
        <ListSection>
          <ListRow
            onClick={() => {
              setFocusBatchId(null);
              setStone(null);
            }}
            chevron
            header={cm.stoneType}
            media={<StoneThumb photoId={stone.photoId} />}
            title={<span className="font-semibold">{stone.name}</span>}
            subtitle={stone.rockType}
            after={
              stone.lowStock ? <Badge variant="warning">{t.lowWith(stone.lowStock)}</Badge> : undefined
            }
          />
        </ListSection>

        <h2 className="sr-only">{issueAsSample ? ui.targetTitleSample : ui.targetTitle}</h2>

        {!focused && stone.slabs.length > 0 && (
          <ListSection title={t.slabsHeading}>
            {stone.slabs.slice(0, unitsShown).map((s) => {
              const badge = (
                <>
                  {s.status === "RESERVED" && s.reservedBy && (
                    <Badge variant="warning">{t.reservedBy(s.reservedBy)}</Badge>
                  )}
                  {s.needsCheck && <NeedsCheckBadge />}
                  {(s.defects ?? 0) > 0 && <DefectBadge n={s.defects ?? 0} />}
                </>
              );
              return (
                <ListRow
                  key={s.id}
                  onClick={
                    s.needsCheck
                      ? undefined
                      : () =>
                          pickTarget({
                            mode: "SLAB",
                            id: s.id,
                            title: `${stone.name} — ${s.label}`,
                            subtitle: `${s.detail} · ${s.place}`,
                            areaText: s.areaText ?? null,
                            photoId: s.photoId ?? null,
                          })
                  }
                  chevron={!s.needsCheck}
                  media={<StoneThumb photoId={s.photoId} />}
                  title={<span className={s.needsCheck ? "text-ink-3" : "font-medium"}>{s.label}</span>}
                  subtitle={`${s.detail} · ${s.place}`}
                  after={s.needsCheck || s.status === "RESERVED" ? badge : undefined}
                />
              );
            })}
            {stone.slabs.length > unitsShown && (
              <ListRow tone="honey" onClick={() => setUnitsShown((n) => n + UNITS_PAGE)} title={cm.showMore} />
            )}
          </ListSection>
        )}

        {!focused && stone.pieces.length > 0 && (
          <ListSection title={t.piecesHeading}>
            {stone.pieces.slice(0, unitsShown).map((p) => (
              <ListRow
                key={p.id}
                onClick={
                  p.needsCheck
                    ? undefined
                    : () =>
                        pickTarget({
                          mode: "PIECE",
                          id: p.id,
                          title: `${stone.name} — ${p.kindRu}`,
                          subtitle: `${p.detail} · ${p.place}`,
                          areaText: p.areaText ?? null,
                        })
                }
                chevron={!p.needsCheck}
                title={<span className={p.needsCheck ? "text-ink-3" : "font-medium"}>{p.kindRu}</span>}
                subtitle={`${p.detail} · ${p.place}`}
                after={
                  p.reservedFor || p.needsCheck || (p.defects ?? 0) > 0 ? (
                    <>
                      {p.reservedFor && <Badge variant="warning">{t.reservedFor(p.reservedFor)}</Badge>}
                      {p.needsCheck && <NeedsCheckBadge />}
                      {(p.defects ?? 0) > 0 && <DefectBadge n={p.defects ?? 0} />}
                    </>
                  ) : undefined
                }
              />
            ))}
            {stone.pieces.length > unitsShown && (
              <ListRow tone="honey" onClick={() => setUnitsShown((n) => n + UNITS_PAGE)} title={cm.showMore} />
            )}
          </ListSection>
        )}

        {batchesShown.length > 0 &&
          batchesShown.map((b) => {
            const off = b.needsCheck || !b.hasFree;
            return (
              <ListSection
                key={b.id}
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    {b.title}
                    {b.needsCheck && <NeedsCheckBadge />}
                  </span>
                }
                footer={b.freeText}
              >
                {/* ТЗ №19 B1 — у партии с узорами «объём из партии» нет:
                    продажа не может обойти узор. */}
                {b.patterns.length === 0 && (
                  <ListRow
                    tone={off ? "default" : "honey"}
                    onClick={
                      off
                        ? undefined
                        : () =>
                            pickTarget({
                              mode: "BATCH_VOLUME",
                              id: b.id,
                              title: t.titleVolume(stone.name),
                              subtitle: `${b.title} · ${b.freeText}`,
                              myReservations: b.myReservations,
                              locations: b.locations,
                              photoId: stone.photoId ?? null,
                              unitAreaM2: b.unitAreaM2 ?? null,
                            })
                    }
                    chevron={!off}
                    title={
                      <span className={off ? "text-ink-3" : "font-medium"}>
                        {issueAsSample ? t.pickVolume : t.sellVolume}
                      </span>
                    }
                  />
                )}
                {b.patterns.map((pat) => {
                  const pOff = b.needsCheck || !pat.hasFree;
                  return (
                    <ListRow
                      key={pat.id}
                      header={issueAsSample ? t.patternHeading : t.sellPattern}
                      onClick={
                        pOff
                          ? undefined
                          : () =>
                              pickTarget({
                                mode: "PATTERN_VOLUME",
                                id: pat.id,
                                title: t.titlePattern(stone.name, pat.description),
                                subtitle: `${b.title} · ${pat.remainText}`,
                                myReservations: b.myReservations,
                                locations: pat.locations,
                                photoId: stone.photoId ?? null,
                                unitAreaM2: pat.unitAreaM2 ?? null,
                              })
                      }
                      chevron={!pOff}
                      title={
                        <span className={pOff ? "text-ink-3" : "font-medium"}>{pat.description}</span>
                      }
                      subtitle={<span className="tnum">{pat.remainText}</span>}
                      after={
                        pOff ? undefined : (
                          <span className="text-[15px] text-honey-ink">{issueAsSample ? t.pick : t.sell}</span>
                        )
                      }
                    />
                  );
                })}
                {/* Образец «всей партией» не выдаётся (сервер откажет). */}
                {!issueAsSample && (
                  <ListRow
                    tone={off ? "default" : "honey"}
                    onClick={
                      off
                        ? undefined
                        : () =>
                            pickTarget({
                              mode: "WHOLE_BATCH",
                              id: b.id,
                              title: t.titleWhole(stone.name),
                              subtitle: `${b.title} · ${b.freeText}`,
                              areaText: b.freeAreaText ?? null,
                              myReservations: b.myReservations,
                              photoId: stone.photoId ?? null,
                            })
                    }
                    chevron={!off}
                    title={<span className={off ? "text-ink-3" : "font-medium"}>{t.buyWhole}</span>}
                    subtitle={ui.wholeBatchSub}
                  />
                )}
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
      </>,
    );
  }

  const isVolume =
    target.mode === "BATCH_VOLUME" || target.mode === "PATTERN_VOLUME";
  // W1-T1: продажа из объёма партии (в т.ч. «целиком») может ЯВНО закрыть
  // свою бронь; на единичные SLAB/PIECE чекбокс не распространяется.
  const isBatchSale = isVolume || target.mode === "WHOLE_BATCH";
  const myReservations = isBatchSale ? (target.myReservations ?? []) : [];
  // U2-C — бронь выбранного клиента закрывается этой продажей по умолчанию
  // (галочка отмечена сама); тронул галочку — действует выбор менеджера.
  const autoConsumeId = matchingReservationId(myReservations, selectedClient);
  const effectiveConsumeId = issueAsSample
    ? ""
    : consumeTouched
      ? consumeReservationId
      : autoConsumeId;
  const consumedReservation =
    myReservations.find((r) => r.id === effectiveConsumeId) ?? null;
  // Use " · " not " / " so "12 плит · 55 м²" cannot be misread as one number.
  const qtyText = formatVolumeQtyDisplay(qtySlabs, qtyAreaM2, locale);
  const stepInput = {
    asSample: issueAsSample,
    isVolume,
    qtySlabs,
    qtyAreaM2,
    hasClient: Boolean(selectedClient),
    clientPhone: selectedClient?.phone ?? "",
    siteModeExisting: siteMode === "existing",
    siteId: selectedSiteId,
    price: priceSubmit || normalizeMoneyForSubmit(priceDisplay),
    priceNum,
    overpaid,
    isCredit,
    sampleDueDate: returnDueDateSample,
    sampleDeposit: depositAmount,
    debtDueDate,
  };
  const siteName =
    siteMode === "existing" && selectedSiteId
      ? (sites.find((s) => s.id === selectedSiteId)?.name ?? "—")
      : t.noSiteShort;

  // Строка камня (шаги 3–4): тап — вернуться к выбору цели.
  const targetRow = (
    <ListRow
      onClick={() => {
        setConfirming(false);
        setTarget(null);
      }}
      chevron
      media={<StoneThumb photoId={target.photoId} />}
      title={<span className="font-semibold">{target.title}</span>}
      subtitle={target.subtitle}
    />
  );

  // ── Шаг 3: продажа — сколько, кому, цена, объект, отгрузка (TZ9 §3) ──
  // useEffect forces confirming=true after a failed submit so the user stays on
  // step 4 with the error. «Изменить данные» sets confirming=false freely.
  if (!confirming) {
    // U1-C — кнопка «Далее» всегда активна. Тап без данных: сообщение у
    // первого пустого поля (по порядку экрана) и фокус на нём — как в брони
    // и приёмке. Сообщение держится, пока это поле не заполнено.
    // F2-B: оплата (переплата, долг) проверяется на экране «Оплата».
    const liveMissing = firstMissingSaleStep(
      { ...stepInput, overpaid: false, isCredit: false, debtDueDate: "" },
      locale,
    );
    const shownMissing =
      stepMissing &&
      liveMissing &&
      liveMissing.key === stepMissing.key &&
      liveMissing.fieldId === stepMissing.fieldId
        ? liveMissing
        : null;
    const missMsg = (key: SaleStepMissing["key"]) =>
      shownMissing?.key === key ? shownMissing.message : undefined;
    const goNext = () => {
      if (liveMissing) {
        setStepMissing(liveMissing);
        // Field не пробрасывает ref — фокус по стабильному id (как в приёмке).
        requestAnimationFrame(() => {
          const el = document.getElementById(liveMissing.fieldId);
          if (!el) return;
          el.scrollIntoView?.({ block: "center" });
          el.focus({ preventScroll: true });
        });
        return;
      }
      setStepMissing(null);
      setPayMissing(null);
      setConfirming(true);
      window.scrollTo?.({ top: 0 });
    };
    const qtyErr = missMsg("qtySlabs") ?? e.qtySlabs;
    const slabsNum = Number(qtySlabs.trim()) || 0;

    return withSummary(
      <>
        {leadBanner}
        <h2 className="sr-only">{issueAsSample ? t.step3Sample : t.step3}</h2>

        <ListSection title={cm.stone}>
          {targetRow}
          {/* ТЗ №19 B1 — «если локаций несколько — спросить, из какой». */}
          {isVolume && (target.locations?.length ?? 0) > 1 && (
            <FormRow
              label={t.whereFrom}
              htmlFor="f-batchLocation"
            >
              <RowSelect>
                <select
                  id="f-batchLocation"
                  className={rowSelectClass}
                  value={batchLocationId}
                  onChange={(ev) => setBatchLocationId(ev.target.value)}
                >
                  {target.locations!.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </RowSelect>
            </FormRow>
          )}
        </ListSection>

        {isVolume && (
          <ListSection title={cm.quantity}>
            <FormRow label={ui.slabsRow} htmlFor="f-qtySlabs" error={qtyErr}>
              <input
                id="f-qtySlabs"
                inputMode="numeric"
                placeholder="0"
                value={qtySlabs}
                onChange={(ev) =>
                  setQty((q) => editLinkedQty(q, "slabs", ev.target.value, target.unitAreaM2))
                }
                aria-invalid={qtyErr ? true : undefined}
                className={`${rowInputClass} max-w-20`}
              />
              <Stepper
                label={ui.slabsRow}
                value={slabsNum}
                min={0}
                onChange={(v) =>
                  setQty((q) => editLinkedQty(q, "slabs", v > 0 ? String(v) : "", target.unitAreaM2))
                }
                format={() => null}
                className="[&>span:first-child]:hidden"
              />
            </FormRow>
            <FormRow label={ui.areaRow} htmlFor="f-qtyArea" error={e.qtyAreaM2}>
              <input
                id="f-qtyArea"
                inputMode="decimal"
                placeholder={sl.eg("12,5")}
                value={qtyAreaM2}
                onChange={(ev) =>
                  setQty((q) => editLinkedQty(q, "area", ev.target.value, target.unitAreaM2))
                }
                aria-invalid={e.qtyAreaM2 ? true : undefined}
                className={rowInputClass}
              />
            </FormRow>
            {e.qty && (
              <li className="px-4 pb-3 text-[13px] font-medium text-carnelian">{e.qty}</li>
            )}
          </ListSection>
        )}

        {/* TZ №10+11 §6 — клиент из справочника + объект (опц.) */}
        <ClientPicker
          value={selectedClient}
          onChange={(c) => void onClientChange(c)}
          inputId="f-client-search"
          boxId="f-client-box"
          error={
            missMsg("clientId") ??
            e.clientId ??
            missMsg("clientPhone") ??
            e.customerName ??
            (issueAsSample ? sampleState.errors.clientId : undefined)
          }
        />

        {/* W1-T1: явное закрытие СВОЕЙ volume-брони этой продажей. Без галочки
            бронь остаётся hold'ом и её объём в продажу не входит. U2-C: бронь
            выбранного клиента отмечена сама. */}
        {!issueAsSample && myReservations.length > 0 && (
          <ListSection
            title={t.myResTitle}
          >
            {myReservations.map((r) => (
              <li key={r.id} className="group/row">
                <label className="flex min-h-11 cursor-pointer items-center gap-3 ps-4 active:bg-ink/[0.06]">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-honey"
                    checked={effectiveConsumeId === r.id}
                    onChange={(ev) => {
                      setConsumeTouched(true);
                      setConsumeReservationId(ev.target.checked ? r.id : "");
                    }}
                  />
                  <span className="hairline-b min-w-0 flex-1 py-3 pe-4 text-[17px] text-ink group-last/row:hairline-transparent">
                    {t.closeMyRes(r.label)}
                  </span>
                </label>
              </li>
            ))}
          </ListSection>
        )}

        {!issueAsSample && (
          <ListSection
            title={ui.priceTitle}
            footer={
              stone?.priceHint ? (
                <>
                  {/* ТЗ №20 H — ориентир владельца. Поле цены НЕ заполняем:
                      цену менеджер вводит сам, ориентир — только подсказка. */}
                  {t.priceHint} <span className="tnum font-semibold text-ink">{stone.priceHint}</span>
                </>
              ) : undefined
            }
          >
            <FormRow
              label={t.salePrice}
              htmlFor="f-price"
              required
              error={missMsg("price") ?? e.price}
            >
              <input
                ref={priceInputRef}
                id="f-price"
                inputMode="decimal"
                autoComplete="off"
                placeholder={sl.eg("200 000")}
                value={priceDisplay}
                onChange={onPriceChange}
                aria-invalid={missMsg("price") ?? e.price ? true : undefined}
                className={`${rowInputClass} font-semibold`}
              />
              <span className="shrink-0 text-[17px] text-ink-2">{curLabel}</span>
            </FormRow>
            <BlockRow className="py-2.5">
              <SegmentedControl
                label={t.currency}
                options={(["UZS", "USD"] as const).map((v) => ({
                  value: v,
                  label: currencyLabel(v, locale),
                }))}
                value={currency}
                onChange={setCurrency}
              />
              {e.currency && <p className="pt-1.5 text-[13px] font-medium text-carnelian">{e.currency}</p>}
            </BlockRow>
          </ListSection>
        )}

        {selectedClient && !issueAsSample && (
          <ListSection title={<>{t.siteTitle} <span className="font-normal">{t.optional}</span></>}>
            <FormRow label={t.siteTitle} htmlFor="f-site" error={missMsg("siteId") ?? e.siteId}>
              <RowSelect>
                <select
                  id="f-site"
                  className={rowSelectClass}
                  value={siteMode === "existing" ? selectedSiteId : ""}
                  aria-invalid={missMsg("siteId") ?? e.siteId ? true : undefined}
                  onChange={(ev) => {
                    const v = ev.target.value;
                    setSelectedSiteId(v);
                    setSiteMode(v ? "existing" : "none");
                    setShowNewSite(false);
                  }}
                >
                  <option value="">{t.noSiteShort}</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                      {s.status === "COMPLETED" ? t.completed : ""}
                    </option>
                  ))}
                </select>
              </RowSelect>
            </FormRow>
            <ListRow
              tone="honey"
              title={showNewSite ? t.hide : t.newSite}
              onClick={() => {
                setShowNewSite((v) => !v);
                if (!showNewSite) setSiteMode("new");
                else setSiteMode(selectedSiteId ? "existing" : "none");
              }}
            />
            {showNewSite && (
              <>
                <FormRow label={t.siteName} htmlFor="f-new-site-name" stacked error={e.newSiteName}>
                  <input
                    id="f-new-site-name"
                    className={rowInputLeftClass}
                    placeholder={t.siteNamePh}
                    value={newSiteName}
                    onChange={(ev) => setNewSiteName(ev.target.value)}
                  />
                </FormRow>
                <BlockRow className="py-2.5">
                  <SegmentedControl
                    label={t.sumType}
                    options={(["RESIDENTIAL", "COMMERCIAL", "OTHER"] as const).map((tp) => ({
                      value: tp,
                      label: siteTypeLabel(tp, locale),
                    }))}
                    value={newSiteType}
                    onChange={setNewSiteType}
                    dense
                  />
                </BlockRow>
                <FormRow label={t.address} htmlFor="f-new-site-addr" stacked>
                  <input
                    id="f-new-site-addr"
                    className={rowInputLeftClass}
                    placeholder={t.optionalPh}
                    value={newSiteAddress}
                    onChange={(ev) => setNewSiteAddress(ev.target.value)}
                  />
                </FormRow>
                <FormRow label={t.siteContact} htmlFor="f-new-site-contact" stacked>
                  <input
                    id="f-new-site-contact"
                    className={rowInputLeftClass}
                    placeholder={t.optionalPh}
                    value={newSiteContact}
                    onChange={(ev) => setNewSiteContact(ev.target.value)}
                  />
                </FormRow>
                <BlockRow className="py-2.5">
                  {newSiteError && (
                    <p className="pb-2 text-[13px] font-medium text-carnelian">{newSiteError}</p>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full"
                    disabled={newSiteBusy || !newSiteName.trim()}
                    onClick={() => void submitNewSite()}
                  >
                    {newSiteBusy ? t.savingShort : t.saveSite}
                  </Button>
                </BlockRow>
              </>
            )}
          </ListSection>
        )}

        {/* ТЗ №20 B — плановая отгрузка: складчик готовит камень заранее.
            Пусто = «как можно скорее», как раньше. */}
        {!issueAsSample && (
          <ListSection title={t.shipment}>
            <FormRow label={t.whenPickup} htmlFor="f-plannedDate" error={e.plannedDate}>
              <input
                id="f-plannedDate"
                type="date"
                value={plannedDate}
                onChange={(ev) => setPlannedDate(ev.target.value)}
                className={rowInputClass}
              />
            </FormRow>
            <FormRow label={t.time} htmlFor="f-plannedTime">
              <input
                id="f-plannedTime"
                type="time"
                value={plannedTime}
                onChange={(ev) => setPlannedTime(ev.target.value)}
                disabled={!plannedDate}
                className={rowInputClass}
              />
            </FormRow>
            <BlockRow className="py-2.5">
              <SegmentedControl
                label={t.shipment}
                options={[
                  { value: "PICKUP" as const, label: t.pickup },
                  { value: "DELIVERY" as const, label: t.delivery },
                ]}
                value={deliveryMode as "PICKUP" | "DELIVERY"}
                onChange={(v) => setDeliveryMode(v)}
              />
            </BlockRow>
          </ListSection>
        )}

        {/* U2-C — выдача образца (/obraztsy/vydat): срок возврата и залог. */}
        {issueAsSample && (
          <ListSection title={t.sample}>
            <FormRow
              label={t.sampleDue}
              htmlFor="f-sample-due"
              required
              error={missMsg("returnDueDate") ?? sampleState.errors.returnDueDate}
            >
              <input
                id="f-sample-due"
                type="date"
                value={returnDueDateSample}
                onChange={(ev) => setReturnDueDateSample(ev.target.value)}
                aria-invalid={missMsg("returnDueDate") ?? sampleState.errors.returnDueDate ? true : undefined}
                className={rowInputClass}
              />
            </FormRow>
            <FormRow
              label={t.deposit}
              htmlFor="f-deposit"
              error={missMsg("depositAmount") ?? sampleState.errors.depositAmount}
            >
              <input
                id="f-deposit"
                inputMode="decimal"
                placeholder="0"
                value={depositAmount}
                onChange={(ev) => setDepositAmount(ev.target.value)}
                aria-invalid={missMsg("depositAmount") ?? sampleState.errors.depositAmount ? true : undefined}
                className={rowInputClass}
              />
              <span className="shrink-0 text-[17px] text-ink-2">{curLabel}</span>
            </FormRow>
            <BlockRow className="py-2.5">
              <SegmentedControl
                label={t.currency}
                options={(["UZS", "USD"] as const).map((v) => ({
                  value: v,
                  label: currencyLabel(v, locale),
                }))}
                value={currency}
                onChange={setCurrency}
              />
            </BlockRow>
            <FormRow label={cm.comment} htmlFor="f-sample-comment" stacked>
              <input
                id="f-sample-comment"
                className={rowInputLeftClass}
                value={sampleComment}
                onChange={(ev) => setSampleComment(ev.target.value)}
              />
            </FormRow>
          </ListSection>
        )}

        <BottomActionBar>
          <Button type="button" size="lg" onClick={goNext} className="w-full">
            {issueAsSample
              ? t.nextSample
              : priceNum > 0
                ? ui.payCta(priceShort)
                : ui.payCtaEmpty}
          </Button>
        </BottomActionBar>
      </>,
    );
  }

  // ── Шаг 4: оплата и подтверждение ──
  const fieldErrorItems = buildFieldErrorItems(e);
  const quick = cashQuickAmounts(priceNum, currency);
  const cashNum = Number(normalizeMoneyForSubmit(cashGot)) || 0;
  const cashDiff = Math.round((cashNum - priceNum) * 100) / 100;
  const paidRowsShown = payRowsResolved.filter((r) => r.amount > 0);

  // F2-B — полная проверка перед отправкой (переплата, долг без телефона);
  // сообщение — у способа оплаты, экшен не зовётся.
  const onSubmitSale = (ev: FormEvent<HTMLFormElement>) => {
    if (issueAsSample) return;
    const miss = firstMissingSaleStep(stepInput, locale);
    if (!miss) {
      setPayMissing(null);
      return;
    }
    ev.preventDefault();
    if (miss.key === "payments" || miss.key === "clientPhone" || miss.key === "debtDueDate") {
      setPayMissing(miss);
      requestAnimationFrame(() => {
        const el =
          document.getElementById(
            miss.key === "payments"
              ? "f-pay-amount-0"
              : miss.key === "debtDueDate"
                ? "f-debtDue"
                : "f-pay-error",
          ) ?? document.getElementById("f-pay-error");
        el?.scrollIntoView?.({ block: "center" });
        (el as HTMLElement | null)?.focus?.({ preventScroll: true });
      });
      return;
    }
    // Поле прошлого шага (не должно случаться — шаг 3 уже проверил).
    setStepMissing(miss);
    setConfirming(false);
  };

  const receipt = (
    <ListSection title={issueAsSample ? ui.sampleTitle : ui.receipt}>
      {targetRow}
      {/* U2-C — площадь отдельной строкой: плита/кусок — своя, объём —
          введённые м², «целиком» — свободный остаток. */}
      {(() => {
        const area = isVolume
          ? qtyAreaM2.trim()
            ? `${qtyAreaM2.trim()} ${sl.m2}`
            : null
          : (target.areaText ?? null);
        return area ? <InfoRow label={t.areaLabel} value={<span className="tnum">{area}</span>} strong /> : null;
      })()}
      {isVolume && qtyText && <InfoRow label={t.sumVolume} value={qtyText} strong />}
      {isVolume && (target.locations?.length ?? 0) > 0 && (
        <InfoRow
          label={t.from}
          value={
            (target.locations!.find((l) => l.id === batchLocationId) ?? target.locations![0]).label
          }
        />
      )}
      {target.mode === "WHOLE_BATCH" && <InfoRow label={t.sumVolume} value={t.wholeRemainder} strong />}
      {consumedReservation && !issueAsSample && (
        <InfoRow label={t.closeRes} value={consumedReservation.label} strong />
      )}
      <InfoRow label={cm.client} value={selectedClient ? selectedClient.name : "—"} strong />
      {selectedClient && (
        <InfoRow label={cm.phone} value={<span className="tnum">{selectedClient.phone}</span>} />
      )}
      {!issueAsSample && <InfoRow label={t.siteTitle} value={siteName} />}
      {!issueAsSample && (plannedDate || deliveryMode) && (
        <InfoRow
          label={t.pickupWhen}
          value={[
            plannedDate && `${dmy(plannedDate)}${plannedTime ? `, ${plannedTime}` : ""}`,
            deliveryMode === "PICKUP" && t.pickupLower,
            deliveryMode === "DELIVERY" && t.deliveryLower,
          ]
            .filter(Boolean)
            .join(" · ")}
        />
      )}
      {!issueAsSample && (
        <InfoRow
          label={t.sumPayment}
          value={
            (paidRowsShown.length === 0
              ? t.allCredit
              : paidRowsShown
                  .map((r) => `${payMethodLabel(r.method, locale)} ${money(r.amount)}`)
                  .join(" + ")) + (isCredit ? t.creditPart(money(debtLeft)) : "")
          }
        />
      )}
      {!issueAsSample && isCredit && debtDueDate.trim() && <InfoRow label={t.debtTerm} value={dmy(debtDueDate)} />}
      {!issueAsSample && isCredit && debtComment.trim() && <InfoRow label={t.debtComment} value={debtComment} />}
      {!issueAsSample && (
        <InfoRow label={cm.price} value={<span className="tnum">{priceText || "—"}</span>} strong />
      )}
      {issueAsSample && (
        <>
          <InfoRow label={t.sumType} value={t.sample} strong />
          <InfoRow label={t.returnDue} value={dmy(returnDueDateSample) || "—"} />
          {depositAmount.trim() && (
            <InfoRow
              label={t.deposit}
              value={
                <span className="tnum">
                  {money(Number(depositAmount.replace(/\s/g, "").replace(",", ".")) || 0)}
                </span>
              }
            />
          )}
        </>
      )}
      <ListRow tone="honey" title={t.editData} onClick={() => setConfirming(false)} />
    </ListSection>
  );

  return withSummary(
    <>
      <h2 className="sr-only">{issueAsSample ? t.step4Sample : t.step4Sale}</h2>

      {/* TZ14 BUG-01 + round2 leftover — sample failures never silent on step 4. */}
      {sampleErrorListUnique.length > 0 && (
        <Alert variant="danger" title={t.sampleFailTitle} className="mb-6">
          {sampleErrorListUnique.length === 1 ? (
            <p className="text-base font-semibold">{sampleErrorListUnique[0]}</p>
          ) : (
            <ul className="list-disc space-y-1 pl-4 text-sm">
              {sampleErrorListUnique.map((msg) => (
                <li key={msg}>{msg}</li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-sm">{t.fixAndRetry}</p>
        </Alert>
      )}

      {/* Domain conflict (INSUFFICIENT_REMAINDER, ALREADY_SOLD, …) — large, top. */}
      {!issueAsSample && state.conflict && (
        <Alert variant="danger" title={t.saleFailTitle} className="mb-6">
          <p className="text-base font-semibold">{state.conflict}</p>
          <p className="mt-2 text-sm">{t.fixAndRetry}</p>
        </Alert>
      )}

      {/* Field / form validation — MUST include qty* (salebug: silent reject). */}
      {!issueAsSample && fieldErrorItems.length > 0 && (
        <Alert variant="danger" title={t.saleNotDoneTitle} className="mb-6">
          <ul className="list-disc space-y-1 pl-4 text-sm">
            {fieldErrorItems.map((msg) => (
              <li key={msg}>{msg}</li>
            ))}
          </ul>
          <p className="mt-2 text-sm">{t.fixAndRetry}</p>
        </Alert>
      )}

      {!issueAsSample && (
        <>
          <BigAmount
            label={ui.toPay}
            amount={priceText || money(0)}
            sub={[selectedClient?.name, ui.positions].filter(Boolean).join(" · ")}
          />

          <ListSection
            id="f-pay-section"
            title={ui.methodTitle}
            footer={
              payMissing && payMissing.key !== "debtDueDate" ? (
                <span id="f-pay-error" tabIndex={-1} className="font-medium text-carnelian focus:outline-none">
                  {payMissing.message}
                </span>
              ) : undefined
            }
          >
            {(["CASH", "CARD", "TRANSFER", "CREDIT", "SPLIT"] as const).map((m) => {
              const on = payMode === m;
              return (
                <ListRow
                  key={m}
                  onClick={() => choosePay(m)}
                  media={<span className="text-honey-ink">{PAY_ICON[m]}</span>}
                  title={
                    <span className={on ? "font-semibold" : ""}>
                      {m === "SPLIT"
                        ? ui.splitTitle
                        : m === "CREDIT"
                          ? sl.payMethod.CREDIT
                          : payMethodLabel(m, locale)}
                    </span>
                  }
                  after={
                    on ? (
                      <span className="text-honey-ink">
                        <CheckIcon />
                        <span className="sr-only">{ui.selected}</span>
                      </span>
                    ) : undefined
                  }
                />
              );
            })}
          </ListSection>

          {payMode === "CASH" && priceNum > 0 && (
            <ListSection title={payMethodLabel("CASH", locale)}>
              <FormRow label={ui.received} htmlFor="f-cash-got">
                <input
                  id="f-cash-got"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder={ui.receivedPh}
                  value={cashGot}
                  onChange={(ev) => setCashGot(formatMoneyGrouped(ev.target.value))}
                  className={`${rowInputClass} font-semibold`}
                />
                <span className="shrink-0 text-[17px] text-ink-2">{curLabel}</span>
              </FormRow>
              <BlockRow className="py-2.5">
                <div className="-mx-1 flex gap-2 overflow-x-auto px-1 [scrollbar-width:none]">
                  {quick.map((v, i) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setCashGot(formatMoneyGrouped(String(v)))}
                      className={chipClass(cashNum === v, "tnum min-h-11 shrink-0 desk:min-h-8")}
                    >
                      {i === 0 ? `${ui.exact} · ` : ""}
                      {money(v)}
                    </button>
                  ))}
                </div>
              </BlockRow>
              {cashNum > 0 && (
                <ListRow
                  title={
                    <span
                      aria-live="polite"
                      className={"text-[20px] font-semibold " + (cashDiff >= 0 ? "text-malachite" : "text-carnelian")}
                    >
                      {cashDiff >= 0 ? ui.change(money(cashDiff)) : ui.short(money(-cashDiff))}
                    </span>
                  }
                />
              )}
            </ListSection>
          )}

          {/* ТЗ №20 A — «Оплата сейчас»: несколько способов (50/50, 70/30),
              меньше цены → остаток уходит в долг, 0 → вся продажа в долг. */}
          {payMode === "SPLIT" && (
            <ListSection
              title={t.payNow}
              footer={
                <span className={`tnum ${overpaid ? "font-medium text-carnelian" : ""}`}>
                  {t.paid} {money(paidTotal)} ·{" "}
                  {overpaid ? t.overpaid : t.inDebt(money(Math.max(0, debtLeft)))}
                </span>
              }
            >
              {payRows.map((r, i) => (
                <BlockRow key={r.id} className="py-1.5">
                  <div className="flex items-center gap-2">
                    <input
                      id={`f-pay-amount-${i}`}
                      aria-label={t.payAmountAria(i + 1)}
                      inputMode="decimal"
                      placeholder="0"
                      className={merge(rowInputLeftClass, "flex-1 font-semibold")}
                      value={r.auto ? (priceDisplay ? formatMoneyGrouped(priceDisplay) : "") : r.amount}
                      aria-invalid={overpaid ? true : undefined}
                      onChange={(ev) =>
                        setPayRows((rows) =>
                          rows.map((x) =>
                            x.id === r.id
                              ? { ...x, auto: false, amount: formatMoneyGrouped(ev.target.value) }
                              : x,
                          ),
                        )
                      }
                    />
                    <RowSelect>
                      <select
                        aria-label={t.payMethodAria(i + 1)}
                        className={`${rowSelectClass} w-auto`}
                        value={r.method}
                        onChange={(ev) =>
                          setPayRows((rows) =>
                            rows.map((x) =>
                              x.id === r.id ? { ...x, method: ev.target.value as PayMethod } : x,
                            ),
                          )
                        }
                      >
                        {PAY_METHODS.map((pm) => (
                          <option key={pm} value={pm}>
                            {payMethodLabel(pm, locale)}
                          </option>
                        ))}
                      </select>
                    </RowSelect>
                    <button
                      type="button"
                      aria-label={t.removeRow}
                      className="grid min-h-11 min-w-11 place-items-center rounded-full text-[22px] leading-none text-ink-3 active:bg-ink/[0.06]"
                      onClick={() =>
                        setPayRows((rows) =>
                          rows.length === 1
                            ? [{ ...rows[0], auto: false, amount: "" }]
                            : rows.filter((x) => x.id !== r.id),
                        )
                      }
                    >
                      ×
                    </button>
                  </div>
                </BlockRow>
              ))}
              <ListRow
                tone="honey"
                title={t.addMethod}
                onClick={() =>
                  setPayRows((rows) => [
                    // первая строка перестаёт «следовать за ценой» — дальше суммы ручные
                    ...rows.map((x) =>
                      x.auto ? { ...x, auto: false, amount: formatMoneyGrouped(String(priceNum)) } : x,
                    ),
                    { id: payRowSeq.current++, amount: "", method: "CARD", auto: false },
                  ])
                }
              />
              {(e.payments ?? e.paymentMethod) && (
                <li className="px-4 pb-3 text-[13px] font-medium text-carnelian">
                  {e.payments ?? e.paymentMethod}
                </li>
              )}
            </ListSection>
          )}

          {isCredit && (
            <ListSection title={ui.debtTitle}>
              <InfoRow
                label={ui.debtRow}
                value={<span className="tnum font-semibold text-carnelian">{money(debtLeft)}</span>}
              />
              <FormRow
                label={t.debtDue}
                htmlFor="f-debtDue"
                error={(payMissing?.key === "debtDueDate" ? payMissing.message : undefined) ?? e.debtDueDate}
              >
                <input
                  id="f-debtDue"
                  type="date"
                  value={debtDueDate}
                  onChange={(ev) => {
                    setDebtDueDate(ev.target.value);
                    if (payMissing?.key === "debtDueDate") setPayMissing(null);
                  }}
                  className={rowInputClass}
                />
              </FormRow>
              <FormRow label={t.debtComment} htmlFor="f-debtComment" stacked error={e.debtComment}>
                <input
                  id="f-debtComment"
                  className={rowInputLeftClass}
                  placeholder={t.debtCommentPh}
                  value={debtComment}
                  onChange={(ev) => setDebtComment(ev.target.value)}
                />
              </FormRow>
            </ListSection>
          )}
        </>
      )}

      {receipt}

      <form
        id={formId}
        action={issueAsSample ? sampleAction : formAction}
        onSubmit={onSubmitSale}
        data-offline-ok={issueAsSample ? undefined : ""}
      >
        <input type="hidden" name="mode" value={target.mode} />
        {!issueAsSample && <input type="hidden" name="mutationId" value={mutationId} />}
        {!issueAsSample && <input type="hidden" name={OFFLINE_LABEL_FIELD} value={queueLabel} />}
        {leadPrefill && <input type="hidden" name="leadId" value={leadPrefill.leadId} />}
        {target.mode === "SLAB" || target.mode === "PIECE" ? (
          <input type="hidden" name="unitId" value={target.id} />
        ) : target.mode === "PATTERN_VOLUME" ? (
          <input type="hidden" name="batchPatternId" value={target.id} />
        ) : (
          <input type="hidden" name="batchId" value={target.id} />
        )}
        {isVolume && batchLocationId && (
          <input type="hidden" name="batchLocationId" value={batchLocationId} />
        )}
        <input type="hidden" name="clientId" value={selectedClient?.id ?? ""} />
        <input
          type="hidden"
          name="siteId"
          value={siteMode === "existing" ? selectedSiteId : ""}
        />
        <input
          type="hidden"
          name="siteMode"
          value={siteMode === "existing" && selectedSiteId ? "existing" : "none"}
        />
        <input type="hidden" name="customerName" value={selectedClient?.name ?? ""} />
        <input
          type="hidden"
          name="customerContact"
          value={selectedClient?.phone ?? ""}
        />
        {issueAsSample ? (
          <>
            <input type="hidden" name="returnDueDate" value={returnDueDateSample} />
            <input type="hidden" name="depositAmount" value={depositAmount} />
            <input type="hidden" name="depositCurrency" value={currency} />
            <input type="hidden" name="sampleComment" value={sampleComment} />
          </>
        ) : (
          <>
            <input
              type="hidden"
              name="price"
              value={priceSubmit || normalizeMoneyForSubmit(priceDisplay)}
            />
            <input type="hidden" name="paymentMethod" value={paymentMethod} />
            <input type="hidden" name="payments" value={paymentsJson} />
            <input type="hidden" name="plannedDate" value={plannedDate} />
            <input type="hidden" name="plannedTime" value={plannedDate ? plannedTime : ""} />
            <input type="hidden" name="deliveryMode" value={deliveryMode} />
            <input type="hidden" name="currency" value={currency} />
            <input type="hidden" name="debtDueDate" value={debtDueDate} />
            <input type="hidden" name="debtComment" value={debtComment} />
            {isBatchSale && (
              <input
                type="hidden"
                name="consumeReservationId"
                value={effectiveConsumeId}
              />
            )}
          </>
        )}
        {isVolume && <input type="hidden" name="qtySlabs" value={qtySlabs} />}
        {isVolume && <input type="hidden" name="qtyAreaM2" value={submittedQty(qty).qtyAreaM2} />}
      </form>

      <BottomActionBar>
        <Button
          type="submit"
          form={formId}
          size="lg"
          pending={issueAsSample ? samplePending : pending}
          className="w-full"
        >
          {issueAsSample
            ? samplePending
              ? t.issuing
              : t.confirmSample
            : pending
              ? t.processing
              : priceShort
                ? ui.confirmAmount(priceShort)
                : t.confirmSale}
        </Button>
      </BottomActionBar>
    </>,
  );
}
