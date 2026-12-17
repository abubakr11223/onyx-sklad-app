// Карточка камня (TZ §5, п.1.2) — per-stone detail page.
// Server component. Наличие СЧИТАЕТСЯ так же, как в /poisk (ADR-005): сумма §3
// формулы по партиям (inventory.ts), входы — SQL-агрегат (batch-remainders.ts). Фото — по
// Photo.stoneTypeId, рендер через прокси /api/photo/[id]. Запрос фото —
// server action requestPhoto (тот же, что в поиске).
//
// BATCH-C: разметка переведена на бренд-дизайн-систему (Card/Alert/Badge/Button
// + Icons) и добавлен лайтбокс фото (PhotoLightbox). Данные, server actions,
// имена полей форм и ролевые гейты (canManageWarehouse/canSeePrices/
// canRequestPhoto) НЕ менялись — правка чисто презентационная.
//
// F2-A (iOS): галерея на всю ширину (точки + счётчик), крупный заголовок,
// блок «цена / свободно» строками iOS, внизу липкие «Бронь» и «Продать» (по
// правам и при наличии — как на /k), разделы — заголовок над белым блоком,
// партии / узоры / плиты — строками. Формы — строки «подпись — поле».
import {
  formatLocationsShort,
  loadPatternStock,
  patternsOfBatch,
} from "@/lib/pattern-stock";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import {
  EMPTY_AGGREGATE,
  EMPTY_HOLD,
  freeRemainderFromAggregate,
  getBatchRemainders,
  getBatchReservationHolds,
} from "@/lib/batch-remainders";
import {
  PHOTO_STALE_MONTHS_KEY,
  isPhotoStale,
  parsePhotoStaleMonthsConfig,
  MAX_BATCH_PHOTOS,
  MAX_BATCH_PHOTOS_TOTAL,
} from "@/lib/photos";
import { getCapabilities, getRealSessionUser } from "@/lib/session";
import { formatTashkentDate } from "@/lib/datetime";
import { formatPriceHint } from "@/lib/price-hint";
import { formatMoney, moneyInputValue } from "@/lib/money";
import { loadCostCurrency } from "@/lib/reports/sales";
import { recordPassiveView } from "@/lib/leads";
import { requestPhoto } from "@/app/poisk/actions";
import { requestLead } from "./lead-actions";
import {
  addLocation,
  editStoneType,
  setMinStock,
  setPriceHint,
  setShowInCatalog,
  moveQty,
  setNeedsCheck,
  updateLocation,
  updateSlabLocation,
} from "@/app/kamen/actions";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import slabsDict from "@/i18n/slabs";
import {
  clampPatternRemainder,
  patternStatus,
} from "@/lib/pattern-status";
import { sortNeedsCheckLast } from "@/lib/checks";
import { buttonClass } from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import { BookmarkIcon, CameraIcon, DisclosureChevron, summaryClass } from "@/components/ui/Icons";
import PageHeader from "@/components/ui/PageHeader";
import BottomActionBar from "@/components/ui/BottomActionBar";
import { ListRow, ListSection, RowChevronIcon } from "@/components/ui/List";
import { PhotoImg, PhotoPlaceholder } from "@/components/ui/PhotoGrid";
import {
  BLOCK_INPUT,
  FORM_ROW,
  ROWS,
  ROW_INPUT,
  ROW_SELECT,
  Section,
} from "../_ui/ios-blocks";
import SharePhotoButton from "@/components/SharePhotoButton";
import CollapsibleList from "@/components/ui/CollapsibleList";
import {
  formatQtyParts,
  locationsSummaryLine,
  patternSummaryLine,
} from "@/lib/list-summary";
import PhotoLightbox, { type LightboxPhoto } from "./PhotoLightbox";
import TextureUploader from "./TextureUploader";
import StoneTabs from "./StoneTabs";
import { STONE_TAB_KEYS, pickStoneTab, type StoneTabKey } from "./stone-tabs";
import { saveTraitsAction } from "../traits-actions";
import {
  STONE_PATTERNS,
  STONE_TONES,
  TRAIT_COLORS,
  patternLabel,
  toneLabel,
  traitColorLabel,
} from "@/lib/stone-traits";
import InteriorUploader from "./InteriorUploader";
import StoneSpecsSection from "../_ui/StoneSpecsSection";
import { OwnerStoneSpecsPanel } from "./StoneSpecsEditor";
import StoneApplicationsForm from "./StoneApplicationsForm";
import specsDict from "@/i18n/specs";
import BatchPhotoForm from "../BatchPhotoForm";
import BatchWriteOffForm from "../BatchWriteOffForm";
import { deleteBatchPhoto, uploadBatchPhotos } from "../batch-photo-actions";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import { deleteInteriorPhoto } from "../texture-actions";
import { resolveDriver } from "@/lib/storage/photo-storage";
import { INTERIOR_MAX } from "@/lib/textures";
import AiJobButton from "./AiJobButton";
import { formatThickness, thicknessToNumber } from "@/lib/dimensions";
import { formatPatternGabarit, slabSizesFromJson } from "@/lib/slab-sizes";
import { formatLocation, isUnknownBlock, UNKNOWN_BLOCK } from "@/lib/locations";
import { qrPrintHref } from "@/lib/qr";
import { capabilitiesForUser } from "@/lib/permissions";
import {
  formatStockQty,
  formatThreshold,
  freeInUnit,
  isBelowThreshold,
  loadStockLevels,
  thresholdOf,
} from "@/lib/min-stock";
import { leadErrorText, photoErrorText } from "@/lib/flash-errors";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import common from "@/i18n/common";
import kamen, { type KamenMessages } from "@/i18n/kamen";
import poisk from "@/i18n/poisk";
import { leadTimeAbout, toOrderLabel } from "@/lib/lead-time";

type CommonMessages = (typeof common)["ru"];

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: kamen[await getLocale()].metaTitle };
}

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

// Стиль узкого инлайн-поля склада (SK-1) — бренд-токены, но фиксированная
// ширина под горизонтальную форму (Field даёт w-full/столбец). min-h-11 —
// зона касания 44px (складчик работает с телефона).
// ТЗ №21 А3 — компактное поле в строке «Локаций»: тот же вид, что общее поле
// ТЗ №20 §7.2 (marble, рамка line-strong, фокус honey), только по ширине.
// U2-B — размер по указателю (`desk:`), не по ширине: планшет пальцем
// получает те же 44px / 16px, что телефон (как inputClass в Field).
const inlineInput =
  "min-h-11 desk:min-h-9 rounded-field bg-ink/[0.06] px-3 " +
  "text-base desk:text-sm text-ink placeholder:text-ink-3 " +
  "focus:outline-none focus:ring-[3px] focus:ring-honey/40";

// ТЗ №20 G (§8.1) — постоянный код ONX-… рядом с названием записи.
function CodeTag({ code }: { code: string }) {
  return (
    <span className="tnum inline-flex h-[22px] items-center rounded-badge bg-ink/[0.06] px-2 align-middle font-mono text-[13px] font-medium text-ink-2">
      {code}
    </span>
  );
}

// ТЗ №20 G (§8.3) — кнопка «QR»: открывает печать этикетки в новой вкладке.
// Правка 45 — рядом «PNG»: обычная картинка QR (без этикетки), скачать.
const QR_LINK_CLASS =
  "inline-flex min-h-11 items-center rounded-full px-2 align-middle text-[15px] font-semibold text-honey-ink active:bg-honey/15 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 desk:min-h-8";
function QrLink({ codes, label = "QR" }: { codes: string[]; label?: string }) {
  return (
    <>
      <Link href={qrPrintHref(codes)} target="_blank" className={QR_LINK_CLASS}>
        {label}
      </Link>
      {codes.length === 1 && (
        <a href={`/api/qr/${encodeURIComponent(codes[0]!)}`} download className={QR_LINK_CLASS} aria-label={`QR ${codes[0]} — PNG`}>
          PNG
        </a>
      )}
    </>
  );
}

type ParamValue = string | string[] | undefined;

function firstParam(v: ParamValue): string {
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

/** Prisma Decimal | null → number | null (тот же паттерн, что в /poisk). */
function toNum(d: { toString(): string } | null): number | null {
  return d === null ? null : Number(d.toString());
}

function NeedsCheckBadge({ m }: { m: KamenMessages }) {
  // TZ §5.3: «требует проверки» — ЯНТАРНЫЙ (warning), отделён от danger=ошибка.
  return (
    <Badge variant="warning" className="align-middle">
      {m.needsCheck}
    </Badge>
  );
}

/**
 * SK-2 — Кнопка-toggle пометки «проверить» (пересорт). Рендерится ТОЛЬКО складу
 * (caps.canManageWarehouse) рядом с badge'ем. Скрытое `value` несёт
 * ПРОТИВОПОЛОЖНОЕ текущему needsCheck, поэтому один клик переключает флаг;
 * подпись отражает текущее состояние (поставить/снять). Server action
 * setNeedsCheck делает defense-in-depth проверку и пишет аудит STATUS_CHANGE.
 */
function NeedsCheckToggle({
  entityType,
  entityId,
  needsCheck,
  backTo,
  m,
}: {
  entityType: "Batch" | "Slab" | "Piece";
  entityId: string;
  needsCheck: boolean;
  backTo: string;
  m: KamenMessages;
}) {
  return (
    <form data-offline-kind="check" data-keep-scroll="" action={setNeedsCheck} className="inline">
      <input type="hidden" name="entityType" value={entityType} />
      <input type="hidden" name="entityId" value={entityId} />
      {/* value = ПРОТИВОПОЛОЖНОЕ текущему → toggle */}
      <input type="hidden" name="value" value={needsCheck ? "0" : "1"} />
      <input type="hidden" name="next" value={backTo} />
      <SubmitButton variant="secondary" size="md" className="min-h-11 align-middle desk:min-h-8">
        {needsCheck ? m.checkOff : m.checkOn}
      </SubmitButton>
    </form>
  );
}

/**
 * SK-1b (3) — Правка локации ПЛИТЫ (block/landmark) складом. Инлайн-форма как у
 * локации партии, но без note (у Slab нет такого поля). Server action
 * updateSlabLocation делает defense-in-depth и пишет аудит MOVE.
 */
function SlabLocationForm({
  slabId,
  block,
  landmark,
  backTo,
  m,
  c,
}: {
  slabId: string;
  block: string;
  landmark: string;
  backTo: string;
  m: KamenMessages;
  c: CommonMessages;
}) {
  return (
    <form data-offline-kind="slabLoc" data-keep-scroll=""
      action={updateSlabLocation}
      className="mt-2 flex flex-wrap items-center gap-2 text-[15px]"
    >
      <input type="hidden" name="slabId" value={slabId} />
      <input type="hidden" name="next" value={backTo} />
      <label className="flex items-center gap-1.5 text-ink-2">
        {c.locBlock}
        {/* Место не указано (UNKNOWN_BLOCK) — пустое поле, а не «?». */}
        <input name="block" defaultValue={isUnknownBlock(block) ? "" : block} className={inlineInput + " w-16"} />
      </label>
      <label className="flex items-center gap-1.5 text-ink-2">
        {c.locLandmark}
        <input name="landmark" defaultValue={landmark === UNKNOWN_BLOCK ? "" : landmark} className={inlineInput + " w-20"} />
      </label>
      <SubmitButton variant="secondary" size="md">
        {m.saveSlabLocation}
      </SubmitButton>
    </form>
  );
}

/**
 * SK-1b (2) — Перенос количества из одной локации партии в другую (A→B).
 * Показываем только когда у партии ≥2 локаций (есть куда переносить). Числовые
 * поля — text + inputMode (НЕ type="number"). Server action moveQty берёт
 * FOR UPDATE на обе строки и не даёт уйти в минус.
 */
function MoveQtyForm({
  sourceId,
  others,
  backTo,
  m,
  c,
  locale,
}: {
  sourceId: string;
  others: Array<{ id: string; block: string; landmark: string }>;
  backTo: string;
  m: KamenMessages;
  c: CommonMessages;
  locale: Locale;
}) {
  return (
    <form data-offline-kind="move" data-keep-scroll="" action={moveQty} className="mt-2 flex flex-wrap items-center gap-2">
      <input type="hidden" name="sourceLocationId" value={sourceId} />
      <input type="hidden" name="next" value={backTo} />
      <span className="text-ink-2">{m.moveTo}</span>
      <select
        name="destLocationId"
        defaultValue=""
        className={inlineInput + " w-44"}
      >
        <option value="" disabled>
          {m.pickLocation}
        </option>
        {others.map((o) => (
          <option key={o.id} value={o.id}>
            {formatLocation(o.block, o.landmark, locale)}
          </option>
        ))}
      </select>
      <input
        name="qtySlabs"
        inputMode="numeric"
        placeholder={m.slabsPh}
        aria-label={m.slabsPh}
        className={inlineInput + " w-20"}
      />
      <input
        name="qtyAreaM2"
        inputMode="decimal"
        placeholder={c.m2}
        aria-label={c.m2}
        className={inlineInput + " w-20"}
      />
      <SubmitButton variant="secondary" size="md">
        {m.move}
      </SubmitButton>
    </form>
  );
}

/**
 * SK-1b (1) — Добавить НОВУЮ локацию к партии. block/landmark обязательны,
 * ~плиты/≈м²/примечание — опциональны. Числовые поля — text + inputMode.
 * Server action addLocation проверяет права и пишет аудит MOVE(created).
 */
function AddLocationForm({
  batchId,
  backTo,
  m,
  c,
}: {
  batchId: string;
  backTo: string;
  m: KamenMessages;
  c: CommonMessages;
}) {
  return (
    <form data-offline-kind="locAdd" data-keep-scroll="" action={addLocation} className="mt-3 flex flex-wrap items-center gap-2">
      <input type="hidden" name="batchId" value={batchId} />
      <input type="hidden" name="next" value={backTo} />
      <label className="flex items-center gap-1.5 text-ink-2">
        {c.locBlock}
        <input name="block" placeholder="A1" className={inlineInput + " w-16"} />
      </label>
      <label className="flex items-center gap-1.5 text-ink-2">
        {c.locLandmark}
        <input name="landmark" placeholder="2" className={inlineInput + " w-20"} />
      </label>
      <input
        name="slabsHere"
        inputMode="numeric"
        placeholder={m.slabsPh}
        aria-label={m.slabsPh}
        className={inlineInput + " w-20"}
      />
      <input
        name="areaHereM2"
        inputMode="decimal"
        placeholder={c.m2}
        aria-label={c.m2}
        className={inlineInput + " w-20"}
      />
      <input
        name="note"
        placeholder={m.notePh}
        aria-label={m.notePh}
        className={inlineInput + " w-36"}
      />
      <SubmitButton variant="secondary" size="md">
        {m.addLocation}
      </SubmitButton>
    </form>
  );
}

/** properties (Json) → массив пар ключ/значение для рендера. */
function propertyRows(properties: unknown): Array<[string, string]> {
  if (!properties || typeof properties !== "object" || Array.isArray(properties)) {
    return [];
  }
  return Object.entries(properties as Record<string, unknown>).map(([k, v]) => [
    k,
    v === null || v === undefined
      ? "—"
      : typeof v === "object"
        ? JSON.stringify(v)
        : String(v),
  ]);
}

/**
 * T-17 — плиты в наличии в карточке камня: страницами («Показать ещё», ?sl=N).
 * У каждой плиты свои формы (место, «проверить», QR, фото) — сотни плит разом
 * давали мегабайты HTML. Весь список партии — /priemka/plity (постранично).
 */
const KAMEN_SLAB_PAGE = 30;
const KAMEN_SLAB_MAX = 120;

export default async function KamenPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, ParamValue>>;
}) {
  const { id } = await params; // Next 16: params — Promise.
  const sp = await searchParams;
  const locale = await getLocale();
  const m = kamen[locale];
  const c = common[locale];
  const ps = poisk[locale];
  // Результат фотозапроса (redirect'дан қайтган байроқлар, как в /poisk).
  const photoOk = firstParam(sp.photo) === "ok";
  // BUG-04: запрос создан, но НИ ОДИН складчик не получил (нет привязанного
  // Telegram или отправка не удалась) — предупреждаем менеджера, не молчим.
  const photoNoDelivery = firstParam(sp.photo) === "nodelivery";
  const photoErr = firstParam(sp.photoErr);
  // SK-1: результат правки локации (redirect'дан қайтган байроқлар, §5.7).
  const locOk = firstParam(sp.locOk) === "1";
  const locErr = firstParam(sp.locErr);
  // SK-2: результат ручной пометки «проверить» (пересорт, STATUS_CHANGE).
  const checkOk = firstParam(sp.checkOk) === "1";
  const checkErr = firstParam(sp.checkErr);
  // A1 (§6.8): результат запроса объёма партнёром (лид создан / ошибка поля).
  const leadOk = firstParam(sp.lead) === "ok";
  const leadErr = firstParam(sp.leadErr);
  // OWN-02: результат правки карточки камня владельцем.
  const cardOk = firstParam(sp.cardOk) === "1";
  const cardErr = firstParam(sp.cardErr);
  // ТЗ №20 C: результат сохранения минимального остатка.
  const minOk = firstParam(sp.minOk) === "1";
  const minErr = firstParam(sp.minErr);
  // ТЗ №20 H: результат сохранения ориентира цены.
  const hintOk = firstParam(sp.hintOk) === "1";
  // ТЗ №20 J — удаление фото «В интерьере».
  const intDel = firstParam(sp.intDel) === "1";
  const intErr = firstParam(sp.intErr);
  const hintErr = firstParam(sp.hintErr);
  // Фото партии на карточке: добавлено / убрано / ошибка (batch-photo-actions).
  const bph = firstParam(sp.bph);
  const bphN = Number(firstParam(sp.n) ?? "0") || 0;
  const bphErr = firstParam(sp.bphErr);
  const bphTarget = firstParam(sp.b);
  // ТЗ №20 I: результат переключения «Показывать в каталоге».
  const catOk = firstParam(sp.catOk) === "1";
  const catErr = firstParam(sp.catErr);
  // §6.7 «B»: результат генерации AI-интерьеров.
  const aiOk = firstParam(sp.aiOk);
  const aiErr = firstParam(sp.aiErr);
  // Тендер ТЗ T-03: характеристики / теги / архив вида.
  const archOk = firstParam(sp.archOk);
  const archErr = firstParam(sp.archErr);

  // R2 — rol gate: наличие/фото/локации видит и склад, а вот цену (canSeePrices)
  // и «Запросить фото» (§7, canRequestPhoto) — только соответствующие роли.
  // getCapabilities() — в общий Promise.all, чтобы не добавлять лишний
  // последовательный round-trip на самой горячей странице.
  // Сколько плит в наличии показать (шаг KAMEN_SLAB_PAGE, потолок KAMEN_SLAB_MAX).
  const slabsAsked = Number(firstParam(sp.sl));
  const slabLimit =
    Number.isInteger(slabsAsked) && slabsAsked > 0
      ? Math.min(KAMEN_SLAB_MAX, slabsAsked)
      : KAMEN_SLAB_PAGE;
  const availableSlabWhere = { stoneTypeId: id, status: "AVAILABLE" as const };
  const [st, slabRows, slabTotals, photoCfg, caps, me, interiors, ownInteriors, textures, traitRows] = await Promise.all([
    // BATCH-B (perf): весь склад не тянем. Для формулы §3 — счётчики партий +
    // агрегаты (getBatchRemainders ниже); для показа — только AVAILABLE плиты/куски
    // и последние 12 фото. Наличие и «свежесть» фото (TG-C) считаются так же.
    db.stoneType.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        rockType: true,
        color: true,
        // §6.7 — публичная QR-ссылка шоу-рума (/q/[slug]).
        qrSlug: true,
        // ТЗ №20 G — постоянный код ONX-… (вид, партии, узоры, плиты, бой).
        code: true,
        // Правка 9 — «Применение» (правят менеджер и зав. складом).
        applications: true,
        // ТЗ №20 C — порог «Минимальный остаток».
        minStockQty: true,
        minStockUnit: true,
        // ТЗ №20 H — «Ориентир цены» (видят сотрудники, задаёт владелец).
        priceHintUzsM2: true,
        priceHintUsdM2: true,
        // ТЗ №20 I — флаг «Показывать в каталоге».
        showInCatalog: true,
        leadTimeDays: true,
        basePrice: true,
        // §5.8: закупочная цена — видна только canSeePurchasePrice (OWNER;
        // менеджер — по явному разрешению). Тянем всегда, показываем по caps ниже.
        purchasePrice: true,
        // A1 (§6.8): файл-текстура вида — партнёр/дизайнер её скачивает.
        textureFileUrl: true,
        description: true,
        properties: true,
        // Тендер ТЗ T-03 — архив вида (плашка «В архиве»).
        isArchived: true,
        batches: {
          orderBy: { arrivedAt: "asc" },
          select: {
            id: true,
            code: true,
            arrivedAt: true,
            needsCheck: true,
            // T-17 — партия ведётся поштучно (бейдж + ссылка на список плит).
            trackSlabs: true,
            // T-17 — сколько плит в наличии всего (список ниже ограничен).
            _count: { select: { slabs: { where: { status: "AVAILABLE" } }, documents: true } },
            slabsTotal: true,
            areaTotalM2: true,
            lengthMm: true,
            widthMm: true,
            thicknessMm: true,
            slabsAdjusted: true,
            areaAdjustedM2: true,
            slabsSoldDirect: true,
            areaSoldDirectM2: true,
            // Тендер ТЗ T-21 — поставщик и документы поставки (только склад видит блок).
            supplierNote: true,
            supplier: { select: { name: true } },
            locations: { orderBy: { createdAt: "asc" } },
            // ТЗ №16 B — общее фото партии (как пришла). Отдельно от фото узора:
            // для однородной партии без узоров это единственное фото камня.
            photos: {
              where: { kind: "BATCH" },
              select: { id: true, takenAt: true },
              orderBy: { createdAt: "desc" },
              take: MAX_BATCH_PHOTOS_TOTAL,
            },
            // ТЗ №3 — узор-подгруппы партии + их фото (образец узора, kind SAMPLE).
            // Для B2C: менеджер показывает клиенту конкретный узор с готовым фото.
            patterns: {
              orderBy: { createdAt: "asc" },
              select: {
                id: true,
                code: true,
                description: true,
                thicknessMm: true,
                lengthMm: true,
                widthMm: true,
                // W11-A — размеры плит узора, если разные.
                slabSizes: true,
                slabsCount: true,
                areaM2: true,
                slabsSold: true,
                areaSoldM2: true,
                photos: {
                  select: { id: true, takenAt: true },
                  orderBy: { createdAt: "desc" },
                  take: 4,
                },
              },
            },
          },
        },
        pieces: {
          where: { status: "AVAILABLE" },
          select: {
            id: true,
            code: true,
            kind: true,
            boundingLengthMm: true,
            boundingWidthMm: true,
            thicknessMm: true,
            areaM2: true,
            block: true,
            landmark: true,
            needsCheck: true,
            // AI-чертёж (§5.5): data:image/svg+xml URI, показываем как <img>.
            drawingUrl: true,
          },
        },
        // «Показать все» — задел на следующий батч (пагинация фото).
        photos: { orderBy: { createdAt: "desc" }, take: 12 },
      },
    }),
    // Показываем только плиты «в наличии» (SOLD/RESERVED не рендерим): первая
    // страница, «проверить» — в конце, дальше по партиям в порядке приёмки.
    db.slab.findMany({
      where: availableSlabWhere,
      orderBy: [
        { needsCheck: "asc" },
        { batch: { arrivedAt: "asc" } },
        { batchId: "asc" },
        { createdAt: "asc" },
        { id: "asc" },
      ],
      take: slabLimit,
    select: {
        batchId: true,
      id: true,
      code: true,
      label: true,
      // T-17 — бейдж «Дефект» в списке плит.
      _count: { select: { defects: true } },
      lengthMm: true,
      widthMm: true,
      thicknessMm: true,
      areaM2: true,
      isAreaEstimated: true,
      block: true,
      landmark: true,
      needsCheck: true,
      // G3 — заметка о цене отдельной плиты (видят только canSeePrices).
      priceNote: true,
      // On-demand separation (§6.1): у выделенной плиты — своё фото
      // (Photo.slabId). Показываем миниатюры под ярлыком, чтобы менеджер/
      // клиент видел «Плита №N + её фото». take:4 — не тянем весь хвост.
      photos: {
        select: { id: true },
        orderBy: { createdAt: "desc" },
        take: 4,
      },
    },
    }),
    // Сводка «N плит · X м²» — по всем плитам в наличии, а не по показанным.
    db.slab.aggregate({
      where: availableSlabWhere,
      _count: { _all: true, areaM2: true },
      _sum: { areaM2: true },
    }),
    db.appConfig.findUnique({
      where: { key: PHOTO_STALE_MONTHS_KEY },
      select: { value: true },
    }),
    getCapabilities(),
    // OWN-02: реальная сессия — правку карточки показываем только OWNER.
    getRealSessionUser(),
    // §6.7 «B»: AI-интерьеры вида (отдельный блок + галерея на /q).
    db.photo.findMany({
      where: { stoneTypeId: id, kind: "INTERIOR_AI" },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    }),
    // ТЗ №20 J (§11.1) — фото «В интерьере» (готовые работы, до 10).
    db.photo.findMany({
      where: { stoneTypeId: id, kind: "INTERIOR" },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    }),
    // ТЗ №20 J (§11.2) — текстуры для 3D по узорам / однородным партиям.
    db.stoneTexture.findMany({
      where: { stoneTypeId: id },
      select: {
        batchId: true,
        batchPatternId: true,
        widthPx: true,
        heightPx: true,
        aspectMismatch: true,
        updatedAt: true,
      },
    }),
    // ТЗ №20 K (§12.1) — признаки узоров / однородных партий.
    db.stoneTraits.findMany({
      where: { stoneTypeId: id },
      select: {
        batchId: true,
        batchPatternId: true,
        color: true,
        tone: true,
        pattern: true,
        veinColor: true,
        source: true,
      },
    }),
  ]);
  // ТЗ №20 L (§13.2) — партнёр смотрит камень в своей карточке /k (текстура,
  // 3D, «Заявка на объём»), складская карточка ему не нужна.
  if (caps.requestsRouteToManager && st) redirect(`/k/${st.code}`);
  const isOwner = me?.role === "OWNER";
  // ТЗ №20 C (§15): порог задают владелец и зав. складом (реальная сессия,
  // как и сервер-гейт setMinStock); менеджер видит, но не меняет.
  const canSetMin =
    !!me && capabilitiesForUser(me).canSetMinStock;
  // ТЗ №20 H (§15): ориентир задаёт только владелец — по реальной сессии.
  // ТЗ №20 I (§15): флаг «Показывать в каталоге» — только владелец.
  const canToggleCat =
    !!me && capabilitiesForUser(me).canToggleCatalog;
  const canSetHint =
    !!me && capabilitiesForUser(me).canSetPriceHint;
  // §6.7 «B»: интерьеры генерируют OWNER/MANAGER (стоит денег — B2C-маркетинг).
  // T-14 — то же право, что у серверного generateInteriors.
  const canGenAI = !!me && capabilitiesForUser(me).canUploadInterior;
  // TZ §5.3: фото старше N месяцев → пометка «возможно, переснять» (default 6).
  const photoStaleMonths = parsePhotoStaleMonthsConfig(photoCfg?.value);

  // W8-A / §6.8.5 — passive interest: identified PARTNER opened this stone card.
  // One call per navigation (not per list tile). No anonymous / non-PARTNER.
  // Failures must not break the card (manager queue is secondary to browsing).
  if (st && me && capabilitiesForUser(me).requestsRouteToManager) {
    try {
      await recordPassiveView(db, {
        createdById: me.id,
        stoneTypeId: st.id,
      });
    } catch (err) {
      console.error("[kamen] recordPassiveView:", err);
    }
  }

  if (!st) {
    return (
      <main className="mx-auto w-full max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <PageHeader title={m.notFound} subtitle={m.notFoundBody} />
        <Link href="/poisk" className={buttonClass("secondary", "md")}>
          {m.backToSearch}
        </Link>
      </main>
    );
  }

  // Наличие: тот же расчёт, что в /poisk — §3 формула по каждой партии, затем
  // суммирование (null'ы — честно вне суммы, показываем «+»). Числа те же, но
  // входы — SQL-агрегат (плиты любого статуса + куски originSlabId IS NULL),
  // а не row-fetch (par.: src/tests/batch-remainders.test.ts).
  // BUG-03: как и в /poisk, §3 остаток вычитает только РАЗДЕЛЁННЫЕ плиты/бой —
  // объёмная бронь (BATCH_VOLUME) статуса единиц не трогает, поэтому вычитается
  // ОТДЕЛЬНО (getBatchReservationHolds). Иначе карточка показывала бы «свободно 10»
  // там, где /poisk (на клик раньше) уже показал «свободно 8».
  // Единый `now` — и для бронь-фильтра, и для «свежести» фото (TZ §5.3).
  const now = new Date();
  const batchIds = st.batches.map((b) => b.id);
  const [remainders, holds, patternStock] = await Promise.all([
    getBatchRemainders(db, batchIds),
    getBatchReservationHolds(db, batchIds, now),
    // ТЗ №19 §D — остаток узора из единого расчёта (то же число, что в
    // продаже, брони, разбитии и шоу-руме).
    loadPatternStock(db, batchIds, now),
  ]);
  const batches = st.batches.map((b) => {
    const free = freeRemainderFromAggregate(
      {
        slabsTotal: b.slabsTotal,
        areaTotalM2: toNum(b.areaTotalM2),
        slabsAdjusted: b.slabsAdjusted,
        areaAdjustedM2: Number(b.areaAdjustedM2),
        slabsSoldDirect: b.slabsSoldDirect,
        areaSoldDirectM2: Number(b.areaSoldDirectM2),
      },
      remainders.get(b.id) ?? EMPTY_AGGREGATE,
    );
    return { batch: b, free };
  });
  // Плиты в наличии: показанная страница и итог по виду.
  const availableSlabs = slabRows;
  const availableSlabCount = slabTotals._count._all;
  const shownByBatch = new Map<string, number>();
  for (const s of slabRows) shownByBatch.set(s.batchId, (shownByBatch.get(s.batchId) ?? 0) + 1);
  // Аудит ТЗ №7 #20 — узор-остаток на дисплее clamp'ится по свободному остатку
  // партии; здесь готовим карту batchId → free, чтобы использовать в render'е.
  const batchFreeMap = new Map(batches.map((x) => [x.batch.id, x.free]));

  // Отдельные бой/остатки в наличии (st.pieces уже AVAILABLE в запросе).
  const availablePieces = sortNeedsCheckLast(st.pieces);

  // BUG-03: slabsTotalSum/areaTotalSum = сумма §3 остатков (до вычета брони);
  // reserved* = сумма активных BATCH_VOLUME-бронь; свободно = max(0, всего − бронь)
  // (АЙНАН как в /poisk, чтобы обе страницы показывали одно и то же число).
  let slabsTotalSum = 0;
  let reservedSlabsSum = 0;
  let slabsKnown = false;
  let slabsUnknown = false;
  let areaTotalSum = 0;
  let reservedAreaSum = 0;
  let areaKnown = false;
  let areaUnknown = false;
  for (const { batch, free } of batches) {
    const hold = holds.get(batch.id) ?? EMPTY_HOLD;
    if (free.slabsFree === null) slabsUnknown = true;
    else {
      slabsKnown = true;
      slabsTotalSum += free.slabsFree;
      reservedSlabsSum += hold.reservedSlabs;
    }
    if (free.areaFreeM2 === null) areaUnknown = true;
    else {
      areaKnown = true;
      areaTotalSum += free.areaFreeM2;
      reservedAreaSum += hold.reservedAreaM2;
    }
  }

  // Свободно = max(0, всего − бронь). Manfiy unclamped → «требует проверки».
  const unclampedSlabsFree = slabsTotalSum - reservedSlabsSum;
  const unclampedAreaFree = areaTotalSum - reservedAreaSum;
  let remainderNegative =
    (slabsKnown && slabsTotalSum < 0) || (areaKnown && areaTotalSum < 0);
  if (slabsKnown && unclampedSlabsFree < 0) remainderNegative = true;
  if (areaKnown && unclampedAreaFree < 0) remainderNegative = true;
  // Also flag per-batch §3 free that was already negative before sum.
  for (const { free } of batches) {
    if (free.slabsFree !== null && free.slabsFree < 0) remainderNegative = true;
    if (free.areaFreeM2 !== null && free.areaFreeM2 < 0) remainderNegative = true;
  }
  const slabsFreeSum = Math.max(0, unclampedSlabsFree);
  const areaFreeSum = Math.max(0, unclampedAreaFree);

  // BUG-03: есть бронь — показываем всего/свободно/в брони (как в /poisk);
  // брони нет — прежний единственный показатель (свободно = всего).
  const totalParts: string[] = [];
  if (slabsKnown)
    totalParts.push(
      reservedSlabsSum > 0
        ? ps.slabsTotalHeld(slabsTotalSum, slabsUnknown ? "+" : "", slabsFreeSum, reservedSlabsSum)
        : ps.slabsFree(slabsFreeSum, slabsUnknown ? "+" : ""),
    );
  if (areaKnown)
    totalParts.push(
      reservedAreaSum > 0
        ? ps.areaTotalHeld(
            m2Fmt.format(areaTotalSum),
            areaUnknown ? "+" : "",
            m2Fmt.format(areaFreeSum),
            m2Fmt.format(reservedAreaSum),
          )
        : ps.areaFree(m2Fmt.format(areaFreeSum), areaUnknown ? "+" : ""),
    );

  // §6.7: клиент/партнёр (без canSeeExactRemainder) НЕ видит точных остатков,
  // ярлыков плит и локаций — только нейтральный признак «в наличии / нет».
  // Наличие есть, если СВОБОДНЫЙ §3-объём > 0 ЛИБО остались отдельные плиты/бой
  // (партия может быть полностью разобрана — объём 0, но отдельные единицы есть).
  // Опираемся на СВОБОДНЫЙ остаток (не на «известность» тотала), чтобы полностью
  // проданный камень показывался как «нет в наличии» — паритет с /poisk.
  const hasStock =
    slabsFreeSum > 0 ||
    areaFreeSum > 0 ||
    availableSlabCount > 0 ||
    availablePieces.length > 0;

  // ТЗ №20 C — порог и свободный остаток вида тем же расчётом, что сигнал
  // (min-stock.ts). Грузим, только если порог задан и остатки видны роли.
  const minThreshold = thresholdOf(st.minStockQty, st.minStockUnit);
  const minLevel =
    minThreshold && caps.canSeeExactRemainder
      ? ((await loadStockLevels(db, [st.id], now)).get(st.id) ?? { slabs: 0, areaM2: 0 })
      : null;
  const minLow = minThreshold && minLevel ? isBelowThreshold(minThreshold, minLevel) : false;

  const basePrice = toNum(st.basePrice);
  // Цены вида (продажная / закупочная) ведутся в валюте каталога (настройка
  // AppConfig, по умолчанию $) — показываем единым видом денег: «$205 за м²».
  const priceCur = await loadCostCurrency(db);
  const pricePerM2 = (n: number) => `${formatMoney(n, priceCur, locale)} ${m.perM2}`;
  // §5.8: закупочная цена + маржа — только для canSeePurchasePrice (OWNER;
  // менеджер — лишь если явно разрешено User.canSeePurchasePrice). Маржа =
  // продажная − закупочная, считается только когда известны ОБЕ цены.
  const purchasePrice = toNum(st.purchasePrice);
  const margin =
    basePrice !== null && purchasePrice !== null
      ? basePrice - purchasePrice
      : null;
  const propRows = propertyRows(st.properties);
  // `now` определён выше (общий для бронь-фильтра и «свежести» фото, TZ §5.3).
  // Фото → сериализуемые пропсы для клиентского лайтбокса (id/caption/stale).
  // «Свежесть» (TG-C, §5.3) считается на сервере — как и раньше.
  // Видео зав. склада (2026-12): «Фото пока нет», хотя партию сняли —
  // галерея брала только фото вида. Теперь и общие фото партий (новые сверху),
  // подпись с кодом партии. /kamen — только персонал (партнёр уходит на /k).
  const photoItems: LightboxPhoto[] = [
    ...st.photos.map((p) => ({ p, code: null as string | null })),
    ...st.batches.flatMap((b) => b.photos.map((p) => ({ p, code: b.code }))),
  ]
    .sort((x, y) => y.p.takenAt.getTime() - x.p.takenAt.getTime())
    .map(({ p, code }) => ({
      id: p.id,
      caption: m.photoTaken(formatTashkentDate(p.takenAt)) + (code ? ` · ${code}` : ""),
      stale: isPhotoStale(p.takenAt, now, photoStaleMonths),
    }));

  // F2-A — главное действие внизу (как /k): «Продать» / «Бронь» по правам и
  // только когда есть что продать. Ссылки — те же, что у карточки /k
  // (public-card.ts: каталог продажи/брони, отфильтрованный по названию).
  const byName = encodeURIComponent(st.name);
  // Архивного вида нет в списках продажи и брони — кнопки вели бы в пустой поиск.
  const sellable = hasStock && !st.isArchived;
  const sellHref = caps.canSell && sellable ? `/prodazha?catalogQ=${byName}` : null;
  const reserveHref = caps.canReserve && sellable ? `/bron?catalogQ=${byName}` : null;
  const hintText = caps.canSeePriceHint
    ? formatPriceHint(st.priceHintUzsM2, st.priceHintUsdM2, locale)
    : null;
  const noColon = (s: string) => s.replace(/:\s*$/, "");
  const back = "/kamen/" + id;

  // Правка 38 — вкладки «Плиты · Продажи · Настройки». Вкладка без разделов
  // для роли не показывается. Какая открыта: ?tab= → вкладка формы, откуда
  // вернулся redirect (флаг результата) → первая (склад — «Плиты»).
  const tabVisible: Record<StoneTabKey, boolean> = {
    plity: caps.canSeeExactRemainder || (caps.canRequestPhoto && st.batches.length > 0),
    prodazhi: true,
    nastroiki: caps.canSeePriceHint || st.batches.length > 0 || isOwner,
  };
  const tabList = STONE_TAB_KEYS.filter((k) => tabVisible[k]).map((k) => ({ key: k, label: m.tabs[k] }));
  const initialTab = pickStoneTab(
    firstParam(sp.tab),
    Object.keys(sp).filter((k) => firstParam(sp[k]) !== ""),
    tabList.map((t) => t.key),
  );
  // Правка 8 — «Скачать для 3D»: ZIP из фото камня (D + глянец G + размеры).
  const can3d = caps.canDownloadTexture && (photoItems.length > 0 || textures.length > 0);
  // Правка 38 — «Подборка» рядом с «Продать»/«Забронировать» (как на /k).
  const collectionHref = caps.canManageCollections
    ? `/podborki/dobavit?code=${encodeURIComponent(st.code)}`
    : null;

  return (
    <main className="mx-auto w-full max-w-[1200px] px-4 pb-12 pt-0 md:p-6 xl:p-8">
      {/* 1. Галерея + заголовок + главное (цена, свободно). На десктопе —
          две колонки: фото слева, сведения справа. */}
      <div className="xl:grid xl:grid-cols-2 xl:items-start xl:gap-8">
        <div className="xl:sticky xl:top-6">
          <PhotoLightbox variant="hero" photos={photoItems} code={st.code} />
        </div>
        <div className="min-w-0">
          <PageHeader
            className="mb-2 mt-3 xl:mt-0"
            title={st.name}
            subtitle={[st.rockType, st.color].filter(Boolean).join(" · ")}
          />
          <div className="mb-5 flex flex-wrap items-center gap-x-1 gap-y-1">
            <CodeTag code={st.code} />
            {caps.canPrintQr && <QrLink codes={[st.code]} />}
            {/* Правка 47 — букматч (раскладки из фото). */}
            <Link href={`/k/${st.code}/bookmatch`} className={QR_LINK_CLASS}>
              Букматч
            </Link>
            {can3d && (
              <a href={`/api/3d/${encodeURIComponent(st.code)}`} download className={QR_LINK_CLASS}>
                {m.download3d}
              </a>
            )}
            {/* A1 (§6.8): файл-текстура вида — скачивание доступно всем. */}
            {st.textureFileUrl && (
              <a
                href={st.textureFileUrl}
                target="_blank"
                rel="noreferrer"
                download
                className={buttonClass("ghost", "md", "text-[15px]")}
              >
                {m.downloadTextureFile}
              </a>
            )}
          </div>

          <div className="flex flex-col gap-3 empty:hidden [&:not(:empty)]:mb-5">
            {st.isArchived && <Alert variant="warning">{specsDict[locale].archive.note}</Alert>}
            {photoOk && <Alert variant="success">{m.photoSent}</Alert>}
            {photoNoDelivery && <Alert variant="warning">{m.photoNoDelivery}</Alert>}
            {photoErr && <Alert variant="danger">{photoErrorText(photoErr, locale)}</Alert>}
            {/* SK-1: результат правки локации (§5.7). */}
            {locOk && <Alert variant="success">{m.locOk}</Alert>}
            {locErr && <Alert variant="danger">{locErr}</Alert>}
            {/* SK-2: результат ручной пометки «проверить» (пересорт). */}
            {checkOk && <Alert variant="success">{m.checkOk}</Alert>}
            {checkErr && <Alert variant="danger">{checkErr}</Alert>}
            {/* A1 (§6.8): результат запроса объёма партнёром. */}
            {leadOk && <Alert variant="success">{m.leadOk}</Alert>}
            {leadErr && <Alert variant="danger">{leadErrorText(leadErr, locale)}</Alert>}
            {/* OWN-02: результат правки карточки. */}
            {cardOk && <Alert variant="success">{m.cardOk}</Alert>}
            {cardErr && (
              <Alert variant="danger">
                {m.cardErr[cardErr as keyof typeof m.cardErr] ?? m.cardErr.failed}
              </Alert>
            )}
          </div>

          {/* Главное: цена и свободный остаток. R2: продажную цену видят
              canSeePrices (OWNER/MANAGER); §5.8: закупочную и маржу — только
              canSeePurchasePrice (маржа — под ОБОИМИ флагами). §6.7: точные
              остатки — canSeeExactRemainder, остальным — наличие словом. */}
          <ListSection className="mb-2">
            {caps.canSeePrices && basePrice !== null && (
              <ListRow
                title={m.priceTitle}
                after={
                  <span className="font-semibold text-ink">
                    {pricePerM2(basePrice)}
                  </span>
                }
              />
            )}
            {caps.canSeePurchasePrice && purchasePrice !== null && (
              <ListRow
                title={noColon(m.pricePurchase)}
                after={pricePerM2(purchasePrice)}
              />
            )}
            {caps.canSeePrices && caps.canSeePurchasePrice && margin !== null && (
              <ListRow title={noColon(m.priceMargin)} after={pricePerM2(margin)} />
            )}
            {hintText && <ListRow title={m.hintTitle} after={hintText} />}
            {!caps.canSeeExactRemainder ? (
              <ListRow
                title={m.avTitle}
                after={
                  hasStock ? (
                    <span className="text-malachite">{m.inStock}</span>
                  ) : (
                    <span className="text-ink-2">{m.outOfStock}</span>
                  )
                }
              />
            ) : totalParts.length > 0 ? (
              <ListRow
                title={noColon(m.freeLabel)}
                subtitle={
                  <span className="text-malachite">{totalParts.join(" · ")}</span>
                }
                after={
                  (slabsUnknown && !slabsKnown) || (areaUnknown && !areaKnown) || remainderNegative ? (
                    <NeedsCheckBadge m={m} />
                  ) : undefined
                }
              />
            ) : (
              <ListRow title={m.avTitle} subtitle={m.outOfStockByVolume} />
            )}
            {!hasStock && leadTimeAbout(st.leadTimeDays, locale) && (
              <ListRow title={toOrderLabel(locale)} after={leadTimeAbout(st.leadTimeDays, locale)} />
            )}
            {collectionHref && <ListRow href={collectionHref} title={m.byCode.toCollection} tone="honey" />}
          </ListSection>
          {caps.canSeeExactRemainder && (remainderNegative || (slabsUnknown && !slabsKnown)) && (
            <div className="mb-2 px-4 text-[13px] text-ink-2">
              {remainderNegative && <p>{m.negative}</p>}
              {slabsUnknown && !slabsKnown && <p>{m.slabsUnknown}</p>}
            </div>
          )}

          {(sellHref || reserveHref) && (
            <BottomActionBar className="xl:static xl:mx-0 xl:bg-transparent xl:px-0 xl:backdrop-blur-none">
              {reserveHref && (
                <Link href={reserveHref} className={buttonClass("secondary", "lg", "flex-1")}>
                  <BookmarkIcon width={20} height={20} />
                  {m.byCode.reserve}
                </Link>
              )}
              {sellHref && (
                <Link href={sellHref} className={buttonClass("primary", "lg", "flex-1")}>
                  {m.byCode.sell}
                </Link>
              )}
            </BottomActionBar>
          )}
        </div>
      </div>

      {/* Правка 38 — остальное во вкладках «Плиты · Продажи · Настройки»
          (StoneTabs). Разделы, формы и права — прежние, только разложены по
          вкладкам; якоря (#locations, #photo-request, …) открывают свою. На
          десктопе во вкладке — две колонки (без разрыва раздела). */}
      <StoneTabs
        label={m.tabs.label}
        tabs={tabList}
        initial={initialTab}
        panels={{
          plity: (
          <div className="xl:columns-2 xl:gap-8 [&>*]:break-inside-avoid">
            {/* 2. Наличие: отдельные плиты и бой — как в /poisk (иначе полностью
                разобранная партия читается как «нет в наличии»). */}
            {caps.canSeeExactRemainder &&
              (availableSlabCount > 0 || availablePieces.length > 0) && (
                <Section title={m.avTitle} id="slabs" flush>
                  {availableSlabCount > 0 &&
                    (() => {
                      const all = availableSlabs;
                      const hidden = availableSlabCount - all.length;
                      return (
                        <div className="px-4 py-3">
                          <h3 className="text-[15px] font-semibold text-ink-2">{m.separateSlabs}</h3>
                          {/* W1-B — список плит (с фото и правкой места) — по клику. */}
                          <CollapsibleList
                            className="text-[17px]"
                            count={availableSlabCount}
                            defaultOpen={firstParam(sp.sl) !== undefined}
                            summary={[
                              m.slabsCount(availableSlabCount),
                              slabTotals._count.areaM2 > 0
                                ? formatQtyParts(null, Number(slabTotals._sum.areaM2 ?? 0), locale)
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          >
                            <ul className={ROWS + " -mx-4 border-t border-line"}>
                              {all.map((s) => (
                                <li key={s.id} className="px-4 py-3">
                                  <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
                                    <span className="text-[17px] font-semibold text-ink">{s.label}</span>
                                    <CodeTag code={s.code} />
                                    {s.needsCheck && <NeedsCheckBadge m={m} />}
                                    {s._count.defects > 0 && (
                                      <Link href={`/k/${s.code}#defects`}>
                                        <Badge variant="danger">{slabsDict[locale].defectBadge(s._count.defects)}</Badge>
                                      </Link>
                                    )}
                                    {caps.canPrintQr && <QrLink codes={[s.code]} />}
                                  </div>
                                  <p className="tnum mt-0.5 text-[15px] text-ink-2">
                                    {[
                                      s.lengthMm !== null && s.widthMm !== null
                                        ? `${s.lengthMm}×${s.widthMm}${
                                            s.thicknessMm !== null
                                              ? `×${formatThickness(thicknessToNumber(s.thicknessMm))}`
                                              : ""
                                          } ${c.cm}`
                                        : null,
                                      s.areaM2 !== null
                                        ? `${s.isAreaEstimated ? "≈" : ""}${m2Fmt.format(Number(s.areaM2))} ${c.m2}`
                                        : null,
                                      formatLocation(s.block, s.landmark, locale),
                                    ]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </p>
                                  {caps.canSeePrices && s.priceNote && (
                                    <p className="mt-0.5 text-[15px] font-medium text-honey-ink">
                                      {m.slabPriceNote(s.priceNote)}
                                    </p>
                                  )}
                                  {/* §6.1: фото выделенной плиты (Photo.slabId); клик —
                                      полный размер. §6.1 шаг 7: canSell — «Клиенту». */}
                                  {s.photos.length > 0 ? (
                                    <div className="mt-2 flex flex-wrap gap-2">
                                      {s.photos.map((ph) => (
                                        <div key={ph.id} className="flex w-20 flex-col gap-1">
                                          <a
                                            href={"/api/photo/" + ph.id}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="block size-20 overflow-hidden rounded-xl bg-stone-100"
                                          >
                                            <PhotoImg
                                              src={"/api/photo/" + ph.id}
                                              alt={m.photoOf(s.label)}
                                              code={s.code}
                                              small
                                            />
                                          </a>
                                          {caps.canSell && (
                                            <SharePhotoButton photoId={ph.id} title={`${st.name} — ${s.label}`} />
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  ) : (
                                    <p className="mt-0.5 text-[13px] text-ink-3">{m.noPhoto}</p>
                                  )}
                                  <div className="mt-2 flex flex-wrap items-center gap-2 empty:hidden">
                                    {/* §6.1 шаг 8: плита №N → продажа с preselect. ?slab= —
                                        /prodazha проверяет на сервере. Только canSell + !needsCheck. */}
                                    {caps.canSell && !s.needsCheck && (
                                      <Link
                                        href={"/prodazha?slab=" + encodeURIComponent(s.id)}
                                        className={buttonClass("secondary", "md")}
                                      >
                                        {m.buy(s.label)}
                                      </Link>
                                    )}
                                    {/* SK-2: пометку «проверить» переключает только склад. */}
                                    {caps.canManageWarehouse && (
                                      <NeedsCheckToggle
                                        entityType="Slab"
                                        entityId={s.id}
                                        needsCheck={s.needsCheck}
                                        backTo={back}
                                        m={m}
                                      />
                                    )}
                                  </div>
                                  {/* SK-1b (3): локацию плиты (block/landmark) правит склад. */}
                                  {caps.canManageWarehouse && (
                                    <SlabLocationForm
                                      slabId={s.id}
                                      block={s.block}
                                      landmark={s.landmark}
                                      backTo={back}
                                      m={m}
                                      c={c}
                                    />
                                  )}
                                </li>
                              ))}
                            </ul>
                          </CollapsibleList>
                          {/* T-17 — список ограничен: показываем, сколько скрыто, и ведём к полному. */}
                          {hidden > 0 && all.length < KAMEN_SLAB_MAX && (
                            <Link
                              href={`/kamen/${id}?sl=${Math.min(KAMEN_SLAB_MAX, all.length + KAMEN_SLAB_PAGE)}#slabs`}
                              scroll={false}
                              className={buttonClass("secondary", "md", "mt-3 w-full")}
                            >
                              {c.showMore} · {all.length} / {availableSlabCount}
                            </Link>
                          )}
                          {batches
                            .filter((x) => (x.batch._count?.slabs ?? 0) > (shownByBatch.get(x.batch.id) ?? 0))
                            .map((x) => (
                              <Link
                                key={x.batch.id}
                                href={`/priemka/plity/${x.batch.id}?st=AVAILABLE`}
                                className="tnum mt-2 flex min-h-11 items-center text-[15px] text-honey-ink desk:min-h-8"
                              >
                                {x.batch.code} ·{" "}
                                {slabsDict[locale].openListN(x.batch._count?.slabs ?? 0)}
                              </Link>
                            ))}
                        </div>
                      );
                    })()}

                  {/* Бой и остатки в наличии — как в /poisk. */}
                  {availablePieces.length > 0 && (
                    <div className="px-4 py-3 [&:not(:first-child)]:border-t [&:not(:first-child)]:border-line">
                      <h3 className="text-[15px] font-semibold text-ink-2">{m.piecesTitle}</h3>
                      {/* W1-B — список кусков (с чертежами) — по клику. */}
                      <CollapsibleList
                        className="text-[17px]"
                        count={availablePieces.length}
                        summary={[
                          m.pcs(availablePieces.length),
                          availablePieces.some((p) => p.areaM2 !== null)
                            ? formatQtyParts(
                                null,
                                availablePieces.reduce(
                                  (acc, p) => acc + (p.areaM2 === null ? 0 : Number(p.areaM2)),
                                  0,
                                ),
                                locale,
                              )
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      >
                        <ul className={ROWS + " -mx-4 border-t border-line"}>
                          {availablePieces.map((p) => (
                            <li key={p.id} className="px-4 py-3">
                              <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
                                <span className="text-[17px] font-semibold text-ink">
                                  {m.pieceKind[p.kind] ?? p.kind}
                                </span>
                                <CodeTag code={p.code} />
                                {p.needsCheck && <NeedsCheckBadge m={m} />}
                                {caps.canPrintQr && <QrLink codes={[p.code]} />}
                              </div>
                              <p className="tnum mt-0.5 text-[15px] text-ink-2">
                                {[
                                  `${m.gabarit} ${p.boundingLengthMm}×${p.boundingWidthMm} ${c.cm}`,
                                  p.thicknessMm !== null
                                    ? `${m.thicknessWord} ${formatThickness(thicknessToNumber(p.thicknessMm))} ${c.cm}`
                                    : null,
                                  p.areaM2 !== null ? `≈${m2Fmt.format(Number(p.areaM2))} ${c.m2}` : null,
                                  formatLocation(p.block, p.landmark, locale),
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                              {/* SK-2: пометку «проверить» переключает только склад. */}
                              {caps.canManageWarehouse && (
                                <div className="mt-2">
                                  <NeedsCheckToggle
                                    entityType="Piece"
                                    entityId={p.id}
                                    needsCheck={p.needsCheck}
                                    backTo={back}
                                    m={m}
                                  />
                                </div>
                              )}
                              {/* AI-чертёж (§5.5): data:image/svg+xml URI. */}
                              {p.drawingUrl && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={p.drawingUrl}
                                  alt={m.drawingAlt}
                                  className="mt-2 max-h-40 rounded-xl bg-stone-100 p-1"
                                />
                              )}
                            </li>
                          ))}
                        </ul>
                      </CollapsibleList>
                    </div>
                  )}
                </Section>
              )}

            {/* 5. Партии и места. §6.7: физические локации (блок/ориентир) —
                складская информация; скрыта от партнёра/клиента. */}
            {caps.canSeeExactRemainder && (
              <Section title={m.locTitle} id="locations" flush>
                {st.batches.length === 0 ? (
                  <p className="px-4 py-3 text-[15px] text-ink-2">{m.noBatches}</p>
                ) : (
                  <ul className={ROWS}>
                    {st.batches.map((b) => (
                      <li key={b.id} id={`batch-${b.id}`} className="scroll-mt-24 px-4 py-3 text-[15px]">
                        <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
                          <span className="text-[17px] font-semibold text-ink">
                            {m.batchFromCap(formatTashkentDate(b.arrivedAt))}
                          </span>
                          <CodeTag code={b.code} />
                          {b.needsCheck && <NeedsCheckBadge m={m} />}
                          {caps.canPrintQr && <QrLink codes={[b.code]} />}
                          {b.trackSlabs && <Badge variant="info">{slabsDict[locale].trackedBadge}</Badge>}
                        </div>
                        {/* T-17 — плиты партии (массовая правка) / перевод в поштучный учёт. */}
                        {(b.trackSlabs ? caps.canManageWarehouse || caps.canEditBatchQuantity : caps.canEditBatchQuantity) && (
                          <Link
                            href={`/priemka/plity/${b.id}`}
                            className="mt-1 inline-flex min-h-11 items-center text-[15px] text-honey-ink desk:min-h-8"
                          >
                            {b.trackSlabs ? slabsDict[locale].openList : slabsDict[locale].convertButton}
                          </Link>
                        )}
                        {(b.supplier || b.supplierNote) && (
                          <p className="mt-0.5 text-ink-2">
                            {specsDict[locale].picker.label}: {[b.supplier?.name, b.supplierNote].filter(Boolean).join(" · ")}
                          </p>
                        )}
                        {b._count.documents > 0 && (
                          <p className="mt-0.5">
                            {caps.canManageWarehouse ? (
                              <Link href={`/priemka/edit/${b.id}#docs`} className="font-medium text-honey-ink">
                                {specsDict[locale].docs.count(b._count.documents)}
                              </Link>
                            ) : (
                              <span className="text-ink-2">{specsDict[locale].docs.count(b._count.documents)}</span>
                            )}
                          </p>
                        )}
                        {b.lengthMm != null && b.widthMm != null && (
                          <p className="tnum mt-0.5 text-ink-2">
                            {m.slabColon} {b.lengthMm}×{b.widthMm}
                            {b.thicknessMm != null ? `×${formatThickness(thicknessToNumber(b.thicknessMm))}` : ""}{" "}
                            {c.cm}
                          </p>
                        )}
                        {/* SK-2: пометку «проверить» переключает только склад. */}
                        {caps.canManageWarehouse && (
                          <div className="mt-2">
                            <NeedsCheckToggle
                              entityType="Batch"
                              entityId={b.id}
                              needsCheck={b.needsCheck}
                              backTo={back}
                              m={m}
                            />
                          </div>
                        )}
                        {/* ТЗ №19 A3 — толщина — ключевой параметр продажи и цены. */}
                        {(b.patterns.length === 0
                          ? b.thicknessMm == null
                          : b.patterns.some((p) => p.thicknessMm == null)) && (
                          <p className="mt-1 font-medium text-amber">{m.thicknessMissingFix}</p>
                        )}
                        {b.locations.length === 0 ? (
                          // ТЗ №19 E3 — партия без места: складчик не найдёт её по карте.
                          <p className="mt-1 font-medium text-amber">{m.locMissing}</p>
                        ) : (
                          // W1-B — несколько мест: строка-сводка, список — по клику.
                          <CollapsibleList
                            className="mt-1 text-ink-2"
                            count={b.locations.length}
                            summary={locationsSummaryLine(
                              b.locations.map((l) => ({
                                block: l.block,
                                slabs: l.slabsHere,
                                areaM2: toNum(l.areaHereM2),
                              })),
                              locale,
                            )}
                          >
                            <ul className="space-y-3 text-ink-2">
                              {b.locations.map((loc) => (
                                <li key={loc.id}>
                                  {/* R2/SK-1: склад правит локацию инлайн-формой;
                                      менеджер/партнёр видят read-only. */}
                                  {caps.canManageWarehouse ? (
                                    <form data-offline-kind="loc" data-keep-scroll="" data-offline-label={st.name} action={updateLocation} className="flex flex-wrap items-center gap-2">
                                      <input type="hidden" name="locationId" value={loc.id} />
                                      <input type="hidden" name="next" value={back} />
                                      <label className="flex items-center gap-1.5 text-ink-2">
                                        {c.locBlock}
                                        <input name="block" defaultValue={loc.block} className={inlineInput + " w-16"} />
                                      </label>
                                      <label className="flex items-center gap-1.5 text-ink-2">
                                        {c.locLandmark}
                                        <input
                                          name="landmark"
                                          defaultValue={loc.landmark}
                                          className={inlineInput + " w-20"}
                                        />
                                      </label>
                                      <input
                                        name="note"
                                        defaultValue={loc.note ?? ""}
                                        placeholder={m.notePh}
                                        aria-label={m.notePh}
                                        className={inlineInput + " w-36"}
                                      />
                                      {loc.slabsHere !== null && (
                                        <span className="tnum text-ink-2">~{m.slabsCount(loc.slabsHere)}</span>
                                      )}
                                      {loc.areaHereM2 !== null && (
                                        <span className="tnum text-ink-2">
                                          ≈{m2Fmt.format(Number(loc.areaHereM2))} {c.m2}
                                        </span>
                                      )}
                                      <SubmitButton variant="secondary" size="md">
                                        {c.save}
                                      </SubmitButton>
                                    </form>
                                  ) : (
                                    <span className="tnum">
                                      {formatLocation(loc.block, loc.landmark, locale)}
                                      {loc.slabsHere !== null && <> · ~{m.slabsCount(loc.slabsHere)}</>}
                                      {loc.areaHereM2 !== null && (
                                        <> · ≈{m2Fmt.format(Number(loc.areaHereM2))} {c.m2}</>
                                      )}
                                      {loc.note && <span className="text-ink-2"> ({loc.note})</span>}
                                    </span>
                                  )}
                                  {/* SK-1b (2): перенос A→B — только когда есть куда (≥2 мест). */}
                                  {caps.canManageWarehouse && b.locations.length >= 2 && (
                                    <MoveQtyForm
                                      sourceId={loc.id}
                                      others={b.locations
                                        .filter((o) => o.id !== loc.id)
                                        .map((o) => ({ id: o.id, block: o.block, landmark: o.landmark }))}
                                      backTo={back}
                                      m={m}
                                      c={c}
                                      locale={locale}
                                    />
                                  )}
                                </li>
                              ))}
                            </ul>
                          </CollapsibleList>
                        )}
                        {/* SK-1b (1): добавить новую локацию к партии — только склад. */}
                        {caps.canManageWarehouse && <AddLocationForm batchId={b.id} backTo={back} m={m} c={c} />}

                        {/* ТЗ №16 B — общее фото партии (как пришла). Снаружи узоров:
                            однородная партия без узоров иначе «слепая». Персонал
                            (canEditBatchPhotos) добавляет и убирает фото прямо здесь. */}
                        {(b.photos.length > 0 || caps.canEditBatchPhotos) && (
                          <div className="mt-3">
                            <p className="mb-2 text-[13px] font-semibold text-ink-2">{m.batchPhotos}</p>
                            {bphTarget === b.id && bph === "ok" && (
                              <Alert variant="success" className="mb-2">{m.batchPhotoAdded(bphN)}</Alert>
                            )}
                            {bphTarget === b.id && bph === "del" && (
                              <Alert variant="success" className="mb-2">{m.batchPhotoDeleted}</Alert>
                            )}
                            {bphTarget === b.id && bphErr && (
                              <Alert variant="danger" className="mb-2">
                                {bphErr === "limit"
                                  ? m.batchPhotoErr.limit(MAX_BATCH_PHOTOS, MAX_BATCH_PHOTOS_TOTAL)
                                  : (m.batchPhotoErr[bphErr as Exclude<keyof typeof m.batchPhotoErr, "limit">] ??
                                    m.batchPhotoErr.failed)}
                              </Alert>
                            )}
                            {b.photos.length > 0 ? (
                              <ul className="grid grid-cols-3 gap-2 md:grid-cols-6 xl:grid-cols-4">
                                {b.photos.map((ph) => (
                                  <li key={ph.id} className="relative">
                                    <a
                                      href={"/api/photo/" + ph.id}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="block aspect-square overflow-hidden rounded-xl bg-stone-100"
                                    >
                                      <PhotoImg src={"/api/photo/" + ph.id} alt={m.batchPhotos} code={b.code} small />
                                    </a>
                                    <p className="tnum mt-1 text-[11px] text-ink-2">{formatTashkentDate(ph.takenAt)}</p>
                                    {caps.canEditBatchPhotos && (
                                      <form data-offline-kind="batchPhotoDel" data-offline-label={st.name} action={deleteBatchPhoto} className="absolute right-1 top-1">
                                        <input type="hidden" name="stoneTypeId" value={st.id} />
                                        <input type="hidden" name="batchId" value={b.id} />
                                        <input type="hidden" name="photoId" value={ph.id} />
                                        <input type="hidden" name="confirm" value="yes" />
                                        <ConfirmSubmitButton
                                          message={m.batchPhotoDeleteConfirm(b.code)}
                                          size="md"
                                          className="h-11 w-11 min-w-0 bg-marble p-0"
                                          title={m.batchPhotoDelete}
                                        >
                                          <span aria-hidden="true">✕</span>
                                          <span className="sr-only">{m.batchPhotoDelete}</span>
                                        </ConfirmSubmitButton>
                                      </form>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-[15px] text-ink-2">{m.batchNoPhotos}</p>
                            )}
                            {caps.canEditBatchPhotos && (
                              <BatchPhotoForm
                                stoneTypeId={st.id}
                                batchId={b.id}
                                remaining={MAX_BATCH_PHOTOS_TOTAL - b.photos.length}
                                action={uploadBatchPhotos}
                              />
                            )}
                          </div>
                        )}

                        {/* ТЗ №3 — узоры партии с фото (B2C: предложить клиенту узор). */}
                        {b.patterns.length > 0 &&
                          (() => {
                            // Аудит ТЗ №7 #20 — clamp узор-остатка по свободному остатку партии.
                            const batchFree = batchFreeMap.get(b.id) ?? { slabsFree: null, areaFreeM2: null };
                            // ТЗ №19 §D — партия = Σ узоров. Расхождение показываем честно.
                            const pats = patternsOfBatch(patternStock, b.id);
                            const sumFree = pats.reduce((acc, p) => acc + p.slabsFree, 0);
                            const unassigned = batchFree.slabsFree === null ? 0 : batchFree.slabsFree - sumFree;
                            // ТЗ №19 §D — «свободно» узора; один расчёт для сводки и строки.
                            const clampedById = new Map(
                              b.patterns.map((pat) => {
                                const ps = patternStock.get(pat.id);
                                return [
                                  pat.id,
                                  clampPatternRemainder(
                                    {
                                      slabsCount: pat.slabsCount,
                                      slabsSold: ps ? pat.slabsCount - ps.availableSlabs : pat.slabsSold,
                                      areaM2: Number(pat.areaM2),
                                      areaSoldM2: ps ? Number(pat.areaM2) - ps.availableAreaM2 : Number(pat.areaSoldM2),
                                    },
                                    batchFree,
                                  ),
                                ] as const;
                              }),
                            );
                            const patternsSummary = patternSummaryLine(
                              b.patterns.map((pat) => ({
                                thicknessCm: thicknessToNumber(pat.thicknessMm),
                                slabs: clampedById.get(pat.id)?.slabsRemaining ?? null,
                                areaM2: clampedById.get(pat.id)?.areaRemainingM2 ?? null,
                              })),
                              { qtyPrefix: m.freeLower },
                              locale,
                            );
                            return (
                              <div className="mt-3">
                                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                                  <p className="text-[13px] font-semibold text-ink-2">{m.patternsInBatch}</p>
                                  {/* ТЗ №20 G — пакетная печать: этикетка на каждый узор. */}
                                  {caps.canPrintQr && (
                                    <Link
                                      href={qrPrintHref(b.patterns.map((x) => x.code), "a4")}
                                      target="_blank"
                                      className={buttonClass("ghost", "md", "-me-2")}
                                    >
                                      {m.qrAllPatterns}
                                    </Link>
                                  )}
                                </div>
                                {unassigned !== 0 && (
                                  <p className="mb-2 text-amber">{m.patternsMismatch(Math.abs(unassigned))}</p>
                                )}
                                {/* W1-B — узоры свёрнуты в строку-сводку; список — по клику. */}
                                <CollapsibleList summary={patternsSummary} count={b.patterns.length} className="text-ink">
                                  <ul className="-mx-4 divide-y divide-line border-y border-line">
                                    {b.patterns.map((pat) => {
                                      // ТЗ №19 — статус по ЕДИНОМУ остатку узора.
                                      const ps = patternStock.get(pat.id);
                                      const status = patternStatus({
                                        slabsCount: pat.slabsCount,
                                        slabsSold: ps ? pat.slabsCount - ps.slabsFree : pat.slabsSold,
                                        areaM2: Number(pat.areaM2),
                                        areaSoldM2: ps ? Number(pat.areaM2) - ps.areaFreeM2 : Number(pat.areaSoldM2),
                                      });
                                      const variant =
                                        status === "AVAILABLE" ? "success" : status === "PARTIAL" ? "warning" : "neutral";
                                      const clamped = clampedById.get(pat.id)!;
                                      const photo = pat.photos[0] ?? null;
                                      return (
                                        <li key={pat.id} className="flex gap-3 px-4 py-3">
                                          {photo ? (
                                            <a
                                              href={"/api/photo/" + photo.id}
                                              target="_blank"
                                              rel="noreferrer"
                                              className="block size-16 shrink-0 overflow-hidden rounded-xl bg-stone-100"
                                            >
                                              <PhotoImg
                                                src={"/api/photo/" + photo.id}
                                                alt={m.patternAlt(pat.description)}
                                                code={pat.code}
                                                small
                                              />
                                            </a>
                                          ) : (
                                            <span
                                              className="block size-16 shrink-0 overflow-hidden rounded-xl"
                                              title={m.photoExpected}
                                            >
                                              <PhotoPlaceholder small label={m.photoExpected} />
                                            </span>
                                          )}
                                          <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
                                              <span className="text-[17px] font-semibold text-ink">{pat.description}</span>
                                              <CodeTag code={pat.code} />
                                              {caps.canPrintQr && <QrLink codes={[pat.code]} />}
                                              {/* ТЗ №3 §2 — статус подгруппы (из остатка). */}
                                              <Badge variant={variant}>{m.patternStatus[status]}</Badge>
                                            </div>
                                            {pat.lengthMm != null && pat.widthMm != null && (
                                              <p className="tnum text-[15px] text-ink-2">
                                                {/* W11-A — плиты разных размеров. */}
                                                {formatPatternGabarit(
                                                  pat.lengthMm,
                                                  pat.widthMm,
                                                  thicknessToNumber(pat.thicknessMm),
                                                  slabSizesFromJson(pat.slabSizes),
                                                  locale,
                                                )}
                                                {/* ТЗ №22 B4 — узор приняли без толщины. */}
                                                {pat.thicknessMm == null ? ` · ${m.thicknessNotSet}` : ""}
                                              </p>
                                            )}
                                            <p className="tnum text-[15px] text-ink">
                                              {pat.thicknessMm !== null ? (
                                                <>
                                                  {formatThickness(thicknessToNumber(pat.thicknessMm))} {c.cm} ·{" "}
                                                </>
                                              ) : (
                                                <>{m.thicknessNotSet} · </>
                                              )}
                                              {m.freeSlabs(clamped.slabsRemaining)} · {m2Fmt.format(clamped.areaRemainingM2)}{" "}
                                              {c.m2}
                                            </p>
                                            {ps && (
                                              <p className="text-[15px] text-ink-2">
                                                {formatLocationsShort(ps.locations, locale)}
                                              </p>
                                            )}
                                            {pat.slabsSold > 0 && (
                                              <p className="tnum text-[13px] text-ink-2">
                                                {m.soldOf(pat.slabsSold, pat.slabsCount)}
                                              </p>
                                            )}
                                            {/* TZ §5.3 — дата съёмки узора + «свежесть». */}
                                            {photo && (
                                              <p className="text-[13px] text-ink-2">
                                                {m.photoTaken(formatTashkentDate(photo.takenAt))}
                                                {isPhotoStale(photo.takenAt, now, photoStaleMonths) && (
                                                  <span className="font-medium text-honey-ink"> · {m.maybeRetake}</span>
                                                )}
                                              </p>
                                            )}
                                          </div>
                                        </li>
                                      );
                                    })}
                                  </ul>
                                </CollapsibleList>
                              </div>
                            );
                          })()}

                        {/* «Списать» — уменьшить остаток партии/узора с причиной. Поштучная
                            партия списывается плитой на её карточке; «проверить» — после выяснения. */}
                        {caps.canWriteOffStock && !b.trackSlabs && !b.needsCheck && (
                          <BatchWriteOffForm
                            stoneTypeId={st.id}
                            batchId={b.id}
                            patterns={b.patterns.map((pat) => ({
                              id: pat.id,
                              label: pat.description || pat.code,
                              freeSlabs: patternStock.get(pat.id)?.availableSlabs ?? 0,
                            }))}
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}

            {/* 7. Запросить фото — по каждой локации, либо по партии целиком.
                R2: только роли с canRequestPhoto (OWNER/MANAGER). */}
            {caps.canRequestPhoto && st.batches.length > 0 && (
              <Section title={m.requestPhoto} id="photo-request" flush>
                <ul className={ROWS}>
                  {st.batches.map((b) => (
                    <li key={b.id} className="px-4 py-3">
                      <div className="text-[15px] text-ink-2">{m.batchFromCap(formatTashkentDate(b.arrivedAt))}</div>
                      {b.locations.length === 0 ? (
                        <form data-offline-kind="photoRequest" data-offline-label={st.name} action={requestPhoto} className="mt-2">
                          <input type="hidden" name="batchId" value={b.id} />
                          <input type="hidden" name="next" value={back} />
                          <SubmitButton variant="secondary" size="md">
                            <CameraIcon width={18} height={18} />
                            {m.requestPhoto}
                          </SubmitButton>
                        </form>
                      ) : (
                        <ul className="mt-1 space-y-1">
                          {b.locations.map((loc) => (
                            <li key={loc.id}>
                              <form data-offline-kind="photoRequest" data-offline-label={st.name} action={requestPhoto} className="flex flex-wrap items-center justify-between gap-2">
                                <input type="hidden" name="batchId" value={b.id} />
                                <input type="hidden" name="batchLocationId" value={loc.id} />
                                <input type="hidden" name="next" value={back} />
                                <span className="text-[17px] text-ink">
                                  {formatLocation(loc.block, loc.landmark, locale)}
                                </span>
                                <SubmitButton variant="secondary" size="md">
                                  <CameraIcon width={18} height={18} />
                                  {m.requestPhoto}
                                </SubmitButton>
                              </form>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              </Section>
            )}

            {/* ТЗ №20 C — «Минимальный остаток»: видят сотрудники с точными
                остатками; менять — владелец и зав. складом. */}
            {caps.canSeeExactRemainder && (
              <Section
                title={m.minTitle}
                titleAfter={minLow ? <Badge variant="warning">{m.runningLow}</Badge> : undefined}
                flush
              >
                <div className={"px-4 py-3 text-[17px] text-ink" + (!minThreshold && canSetMin ? " hidden" : "")}>
                  {minThreshold ? (
                    <>
                      {m.thresholdColon}{" "}
                      <span className="tnum font-semibold">
                        {formatThreshold(minThreshold, locale)}
                        {minThreshold.unit === "SLABS" ? m.slabsAbbr : ""}
                      </span>
                      {minLevel && (
                        <>
                          {" "}
                          · {m.freeLower}{" "}
                          <span className={"tnum font-semibold " + (minLow ? "text-amber" : "text-ink")}>
                            {formatStockQty(freeInUnit(minLevel, minThreshold.unit), minThreshold.unit, locale)}
                          </span>
                        </>
                      )}
                    </>
                  ) : (
                    <span className="text-ink-2">{m.notSet}</span>
                  )}
                </div>
                {(minOk || minErr) && (
                  <div className="px-4 pb-3">
                    {minOk && <Alert variant="success">{m.minOk}</Alert>}
                    {minErr && (
                      <Alert variant="danger">{m.minErr[minErr as keyof typeof m.minErr] ?? m.minErr.failed}</Alert>
                    )}
                  </div>
                )}
                {canSetMin && (
                  <form data-offline-kind="minStock" data-keep-scroll="" data-offline-label={st.name} action={setMinStock} className={minThreshold ? "border-t border-line" : ""}>
                    <input type="hidden" name="stoneTypeId" value={st.id} />
                    <input type="hidden" name="next" value={back} />
                    <div className={ROWS}>
                      <label htmlFor="minStockQty" className={FORM_ROW}>
                        <span>{m.threshold}</span>
                        <input
                          id="minStockQty"
                          name="minStockQty"
                          inputMode="decimal"
                          defaultValue={minThreshold ? String(minThreshold.qty) : ""}
                          placeholder={m.notSetPh}
                          className={ROW_INPUT + " tnum"}
                        />
                      </label>
                      <label htmlFor="minStockUnit" className={FORM_ROW}>
                        <span>{m.unit}</span>
                        <select
                          id="minStockUnit"
                          name="minStockUnit"
                          defaultValue={minThreshold?.unit ?? "SLABS"}
                          className={ROW_SELECT}
                        >
                          <option value="SLABS">{m.unitSlabs}</option>
                          <option value="AREA_M2">{c.m2}</option>
                        </select>
                      </label>
                    </div>
                    <div className="border-t border-line p-4">
                      <SubmitButton variant="secondary" className="w-full sm:w-auto">
                        {m.saveThreshold}
                      </SubmitButton>
                    </div>
                  </form>
                )}
              </Section>
            )}
          </div>
          ),
          prodazhi: (
          <div className="xl:columns-2 xl:gap-8 [&>*]:break-inside-avoid">
            {/* 4. Свойства + описание */}
            {(propRows.length > 0 || st.description) && (
              <Section title={m.propsTitle} flush>
                {propRows.length > 0 && (
                  <dl className={ROWS}>
                    {propRows.map(([k, v]) => (
                      <div key={k} className="flex min-h-11 items-start justify-between gap-3 px-4 py-3">
                        <dt className="text-[17px] text-ink">{k}</dt>
                        <dd className="min-w-0 text-right text-[17px] text-ink-2 [overflow-wrap:anywhere]">{v}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {st.description && (
                  <p
                    className={
                      "whitespace-pre-line px-4 py-3 text-[17px] leading-snug text-ink" +
                      (propRows.length > 0 ? " border-t border-line" : "")
                    }
                  >
                    {st.description}
                  </p>
                )}
              </Section>
            )}

            {/* Тендер ТЗ T-03 — характеристики, применение, теги. */}
            <StoneSpecsSection stoneTypeId={st.id} locale={locale} />

            {/* 6. Фото — вечное хранение + дата съёмки и «свежесть» (TZ §5.3).
                Клик по миниатюре — фото во весь экран. */}
            <Section title={m.photosTitle} id="photos">
              {photoItems.length === 0 ? (
                <p className="text-[15px] text-ink-2">{m.noPhotos}</p>
              ) : (
                <PhotoLightbox photos={photoItems} code={st.code} />
              )}
            </Section>

            {/* 8. Запросить объём (A1, TZ §6.8) — партнёрский флоу (PARTNER,
                requestsRouteToManager). Каждый запрос → Lead(NEW) для менеджера. */}
            {caps.requestsRouteToManager && (
              <Section title={m.reqVolTitle} flush>
                <form data-offline-kind="leadRequest" data-offline-label={st.name} action={requestLead}>
                  <input type="hidden" name="stoneTypeId" value={st.id} />
                  <input type="hidden" name="next" value={back} />
                  <div className={ROWS}>
                    <label className={FORM_ROW}>
                      <span>{m.slabsLabel}</span>
                      <input name="requestedSlabs" inputMode="numeric" placeholder={m.egSlabs} className={ROW_INPUT + " tnum"} />
                    </label>
                    <label className={FORM_ROW}>
                      <span>{c.m2}</span>
                      <input
                        name="requestedAreaM2"
                        inputMode="decimal"
                        placeholder={m.egArea}
                        className={ROW_INPUT + " tnum"}
                      />
                    </label>
                    <input name="contact" placeholder={m.contactPh} aria-label={m.contactPh} className={BLOCK_INPUT} />
                    <textarea name="note" placeholder={m.reqNotePh} aria-label={m.reqNotePh} rows={2} className={BLOCK_INPUT} />
                  </div>
                  <div className="border-t border-line p-4">
                    <SubmitButton size="lg" className="w-full">
                      {m.sendRequest}
                    </SubmitButton>
                  </div>
                </form>
              </Section>
            )}

            {/* §6.7 — публичная QR-ссылка для шоу-рума (страница за login-gate —
                видят все сотрудники). */}
            <Section title={m.qrTitle} flush>
              <Link
                href={`/q/${st.qrSlug}`}
                target="_blank"
                className="flex min-h-11 items-center justify-between gap-3 px-4 py-3 text-[17px] text-honey-ink active:bg-ink/[0.06] focus-visible:outline-none focus-visible:bg-ink/[0.06]"
              >
                <span className="break-all">/q/{st.qrSlug}</span>
                <RowChevronIcon className="text-ink-3" />
              </Link>
            </Section>

            {/* §6.7 «B» — AI-интерьеры камня (генерирует OWNER/MANAGER по фото). */}
            <Section title={m.aiTitle}>
              {aiOk && <Alert variant="success" className="mb-3">{m.aiCreated(aiOk)}</Alert>}
              {aiErr && (
                <Alert variant="danger" className="mb-3">
                  {aiErr === "nophoto"
                    ? m.aiErrNoPhoto
                    : aiErr === "denied"
                      ? m.aiErrDenied
                      : aiErr.startsWith("failed:")
                        ? m.aiErrFailedWith(aiErr.slice(7))
                        : aiErr === "failed"
                          ? m.aiErrFailed
                          : m.aiErrOther}
                </Alert>
              )}
              {interiors.length > 0 ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {interiors.map((p) => (
                    <a
                      key={p.id}
                      href={`/api/photo/${p.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="block aspect-square overflow-hidden rounded-2xl bg-stone-100"
                    >
                      <PhotoImg src={`/api/photo/${p.id}`} alt={m.interiorAlt} code={st.code} />
                    </a>
                  ))}
                </div>
              ) : (
                <p className="text-[15px] text-ink-2">{m.noInteriors}</p>
              )}
              {canGenAI && <div className="mt-3"><AiJobButton kind="interiors" target={st.id} hasResult={interiors.length > 0} disabled={textures.length === 0} /></div>}
            </Section>

            {/* ТЗ №20 J (§11.1) — «В интерьере»: фото/рендеры готовых работ. */}
            <Section title={m.inInterior} id="interior">
              {intDel && <Alert variant="success" className="mb-3">{m.photoDeleted}</Alert>}
              {intErr && (
                <Alert variant="danger" className="mb-3">
                  {intErr === "denied" ? m.intErrDenied : m.intErrFailed}
                </Alert>
              )}
              {ownInteriors.length > 0 ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {ownInteriors.map((p) => (
                    <div key={p.id} className="relative">
                      <a
                        href={`/api/photo/${p.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="block aspect-square overflow-hidden rounded-2xl bg-stone-100"
                      >
                        <PhotoImg src={`/api/photo/${p.id}`} alt={m.inInterior} code={st.code} />
                      </a>
                      {caps.canUploadInterior && (
                        <form action={deleteInteriorPhoto} className="absolute right-1 top-1">
                          <input type="hidden" name="stoneTypeId" value={st.id} />
                          <input type="hidden" name="photoId" value={p.id} />
                          <SubmitButton size="md" variant="danger" aria-label={m.deletePhoto} className="bg-marble">
                            ✕
                          </SubmitButton>
                        </form>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[15px] text-ink-2">{m.noOwnInteriors}</p>
              )}
              {caps.canUploadInterior && (
                <InteriorUploader stoneTypeId={st.id} remaining={INTERIOR_MAX - ownInteriors.length} />
              )}
            </Section>

            {/* ТЗ №20 J (§11.2–11.3) — «Текстура для 3D» по узорам / партиям. */}
            {(() => {
              const byPattern = new Map(textures.filter((t) => t.batchPatternId).map((t) => [t.batchPatternId!, t]));
              const byBatch = new Map(textures.filter((t) => t.batchId).map((t) => [t.batchId!, t]));
              const rows = st.batches.flatMap((b) =>
                b.patterns.length > 0
                  ? b.patterns.map((p) => ({
                      key: p.id,
                      code: p.code,
                      label: m.patternLabel(p.description),
                      sub: m.batchFrom(formatTashkentDate(b.arrivedAt)),
                      lengthCm: p.lengthMm ?? b.lengthMm,
                      widthCm: p.widthMm ?? b.widthMm,
                      tex: byPattern.get(p.id) ?? null,
                    }))
                  : [
                      {
                        key: b.id,
                        code: b.code,
                        label: m.batchFromCap(formatTashkentDate(b.arrivedAt)),
                        sub: null as string | null,
                        lengthCm: b.lengthMm,
                        widthCm: b.widthMm,
                        tex: byBatch.get(b.id) ?? null,
                      },
                    ],
              );
              const any = rows.some((r) => r.tex);
              const mode = resolveDriver() === "vercel-blob" ? "direct" : "form";
              return (
                <Section
                  title={m.texTitle}
                  id="texture"
                  titleAfter={
                    any ? (
                      <Link href={`/k/${st.code}/3d`} target="_blank" className={buttonClass("ghost", "md", "-me-2")}>
                        {m.showInInterior}
                      </Link>
                    ) : undefined
                  }
                  flush
                >
                  {rows.length === 0 ? (
                    <p className="px-4 py-3 text-[15px] text-ink-2">{m.texNoBatches}</p>
                  ) : (
                    <ul className={ROWS}>
                      {rows.map((r) => (
                        <li key={r.key} className="px-4 py-3">
                          <p className="text-[17px] text-ink">{r.label}</p>
                          <p className="tnum text-[15px] text-ink-2">
                            {[
                              r.sub,
                              r.lengthCm && r.widthCm ? m.texSlabSize(r.lengthCm, r.widthCm) : m.texSlabSizeUnknown,
                              r.code,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                          {r.tex ? (
                            <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
                              <span className="tnum">
                                {r.tex.widthPx} × {r.tex.heightPx} px · {formatTashkentDate(r.tex.updatedAt)}
                              </span>
                              {r.tex.aspectMismatch && <Badge variant="warning">{m.texAspect}</Badge>}
                            </p>
                          ) : (
                            <p className="mt-0.5 text-[13px] text-ink-2">{m.texNone}</p>
                          )}
                          <div className="mt-2 flex flex-wrap items-start gap-2 empty:hidden">
                            {r.tex && caps.canDownloadTexture && (
                              <a href={`/api/texture/${r.code}`} className={buttonClass("ghost", "md", "-ms-2")}>
                                {m.downloadZip}
                              </a>
                            )}
                            {caps.canUploadTexture && <AiJobButton kind="texture" target={r.code} hasResult={!!r.tex} />}
                            {caps.canUploadTexture && <TextureUploader code={r.code} mode={mode} hasTexture={!!r.tex} />}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </Section>
              );
            })()}
          </div>
          ),
          nastroiki: (
          <div className="xl:columns-2 xl:gap-8 [&>*]:break-inside-avoid">
            {/* ТЗ №20 H — «Ориентир цены»: подсказка для продажи, не цена. Значение —
                в блоке сверху; здесь — правка (только владелец). */}
            {caps.canSeePriceHint && (canSetHint || hintOk || hintErr) && (
              <Section title={m.hintTitle} flush>
                {(hintOk || hintErr) && (
                  <div className="p-4 pb-0">
                    {hintOk && <Alert variant="success">{m.hintOk}</Alert>}
                    {hintErr && (
                      <Alert variant="danger">{m.hintErr[hintErr as keyof typeof m.hintErr] ?? m.hintErr.failed}</Alert>
                    )}
                  </div>
                )}
                {!hintText && !canSetHint && <p className="px-4 py-3 text-[15px] text-ink-2">{m.notSet}</p>}
                {canSetHint && (
                  <form data-offline-kind="priceHint" data-keep-scroll="" data-offline-label={st.name} action={setPriceHint}>
                    <input type="hidden" name="stoneTypeId" value={st.id} />
                    <input type="hidden" name="next" value={back} />
                    <div className={ROWS}>
                      <label htmlFor="priceHintUzsM2" className={FORM_ROW}>
                        <span>{m.uzsPerM2}</span>
                        <input
                          id="priceHintUzsM2"
                          name="priceHintUzsM2"
                          inputMode="decimal"
                          defaultValue={moneyInputValue(st.priceHintUzsM2)}
                          placeholder={m.notSetPh}
                          className={ROW_INPUT + " tnum"}
                        />
                      </label>
                      <label htmlFor="priceHintUsdM2" className={FORM_ROW}>
                        <span>{m.usdPerM2}</span>
                        <input
                          id="priceHintUsdM2"
                          name="priceHintUsdM2"
                          inputMode="decimal"
                          defaultValue={moneyInputValue(st.priceHintUsdM2)}
                          placeholder={m.notSetPh}
                          className={ROW_INPUT + " tnum"}
                        />
                      </label>
                    </div>
                    <div className="border-t border-line p-4">
                      <SubmitButton variant="secondary" className="w-full sm:w-auto">
                        {m.saveHint}
                      </SubmitButton>
                    </div>
                  </form>
                )}
              </Section>
            )}

            {/* ТЗ №20 I (§10.1) — «Показывать в каталоге». Видят сотрудники,
                переключает только владелец. Без фото вид в каталог не попадёт. */}
            {caps.canSeePriceHint && (
              <Section
                title={m.catTitle}
                titleAfter={
                  <Badge variant={st.showInCatalog ? "success" : "neutral"}>
                    {st.showInCatalog ? m.catShown : m.catHidden}
                  </Badge>
                }
                className={canToggleCat || catOk || catErr ? "" : "[&>div:nth-child(2)]:hidden"}
              >
                {catOk && <Alert variant="success" className="mb-3">{m.catOk}</Alert>}
                {catErr && (
                  <Alert variant="danger" className="mb-3">
                    {catErr === "denied" ? m.catDenied : m.catFailed}
                  </Alert>
                )}
                {canToggleCat && (
                  <form action={setShowInCatalog}>
                    <input type="hidden" name="stoneTypeId" value={st.id} />
                    <input type="hidden" name="next" value={back} />
                    <input type="hidden" name="show" value={st.showInCatalog ? "0" : "1"} />
                    <SubmitButton variant="secondary" className="w-full sm:w-auto">
                      {st.showInCatalog ? m.catHide : m.catShow}
                    </SubmitButton>
                  </form>
                )}
              </Section>
            )}

            {/* ТЗ №20 K (§12.1) — признаки для ИИ-поиска: ИИ ставит по фото узора,
                сотрудник может поправить (ручную правку ИИ не перезаписывает). */}
            {(() => {
              const trByPattern = new Map(traitRows.filter((r) => r.batchPatternId).map((r) => [r.batchPatternId!, r]));
              const trByBatch = new Map(traitRows.filter((r) => r.batchId).map((r) => [r.batchId!, r]));
              const rows = st.batches.flatMap((b) =>
                b.patterns.length > 0
                  ? b.patterns.map((p) => ({
                      key: p.id,
                      label: m.patternLabel(p.description),
                      batchId: "",
                      batchPatternId: p.id,
                      tr: trByPattern.get(p.id) ?? null,
                    }))
                  : [
                      {
                        key: b.id,
                        label: m.batchFromCap(formatTashkentDate(b.arrivedAt)),
                        batchId: b.id,
                        batchPatternId: "",
                        tr: trByBatch.get(b.id) ?? null,
                      },
                    ],
              );
              if (rows.length === 0) return null;
              const trOk = firstParam(sp.trOk) === "1";
              const trErr = firstParam(sp.trErr);
              return (
                <Section title={m.trTitle} id="traits" flush>
                  {(trOk || trErr) && (
                    <div className="p-4 pb-1">
                      {trOk && <Alert variant="success">{m.trOk}</Alert>}
                      {trErr && <Alert variant="danger">{trErr === "denied" ? m.trDenied : m.trFailed}</Alert>}
                    </div>
                  )}
                  <ul className={ROWS}>
                    {rows.map((r) => (
                      <li key={r.key}>
                        <p className="flex flex-wrap items-center justify-between gap-2 px-4 pb-1 pt-3 text-[17px] font-semibold text-ink">
                          {r.label}
                          {r.tr ? (
                            <Badge variant={r.tr.source === "MANUAL" ? "success" : "neutral"}>
                              {r.tr.source === "MANUAL" ? m.trManual : m.trAi}
                            </Badge>
                          ) : (
                            <Badge variant="warning">{m.trPending}</Badge>
                          )}
                        </p>
                        {caps.canUploadTexture ? (
                          <form data-offline-kind="traits" data-offline-label={st.name} action={saveTraitsAction} className="pb-3">
                            <input type="hidden" name="stoneTypeId" value={st.id} />
                            <input type="hidden" name="batchId" value={r.batchId} />
                            <input type="hidden" name="batchPatternId" value={r.batchPatternId} />
                            <div className="grid grid-cols-1 sm:grid-cols-2">
                              <label className={FORM_ROW}>
                                <span className="text-ink-2">{m.trColor}</span>
                                <select name="color" defaultValue={r.tr?.color ?? ""} className={ROW_SELECT}>
                                  <option value="">—</option>
                                  {TRAIT_COLORS.map((col) => (
                                    <option key={col} value={col}>
                                      {traitColorLabel(col, locale)}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className={FORM_ROW}>
                                <span className="text-ink-2">{m.trTone}</span>
                                <select name="tone" defaultValue={r.tr?.tone ?? ""} className={ROW_SELECT}>
                                  <option value="">—</option>
                                  {STONE_TONES.map((x) => (
                                    <option key={x} value={x}>
                                      {toneLabel(x, locale)}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className={FORM_ROW}>
                                <span className="text-ink-2">{m.trPattern}</span>
                                <select name="pattern" defaultValue={r.tr?.pattern ?? ""} className={ROW_SELECT}>
                                  <option value="">—</option>
                                  {STONE_PATTERNS.map((x) => (
                                    <option key={x} value={x}>
                                      {patternLabel(x, locale)}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className={FORM_ROW}>
                                <span className="text-ink-2">{m.trVeins}</span>
                                <select name="veinColor" defaultValue={r.tr?.veinColor ?? ""} className={ROW_SELECT}>
                                  <option value="">—</option>
                                  {TRAIT_COLORS.map((col) => (
                                    <option key={col} value={col}>
                                      {traitColorLabel(col, locale)}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </div>
                            <div className="px-4 pt-1">
                              <SubmitButton variant="secondary" size="md" className="w-full sm:w-auto">
                                {c.save}
                              </SubmitButton>
                            </div>
                          </form>
                        ) : (
                          <p className="px-4 pb-3 text-[15px] text-ink-2">
                            {r.tr
                              ? [
                                  r.tr.color ? traitColorLabel(r.tr.color, locale) : null,
                                  r.tr.tone ? toneLabel(r.tr.tone, locale) : null,
                                  r.tr.pattern ? patternLabel(r.tr.pattern, locale) : null,
                                  r.tr.veinColor ? m.trVeinsWith(traitColorLabel(r.tr.veinColor, locale)) : null,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")
                              : null}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </Section>
              );
            })()}

            {/* Правка 9 — «Применение» правят менеджер и зав. складом (владелец —
                в «Характеристиках и тегах» ниже). */}
            {!isOwner && !!me && capabilitiesForUser(me).canEditStoneApplications && (
              <StoneApplicationsForm stoneTypeId={st.id} initial={[...st.applications]} />
            )}

            {/* Тендер ТЗ T-03 — характеристики, теги и архив: ТОЛЬКО владелец. */}
            {isOwner && (
              <OwnerStoneSpecsPanel
                stoneTypeId={st.id}
                back={back}
                locale={locale}
                archOk={archOk}
                archErr={archErr}
              />
            )}

            {/* OWN-02 (ТЗ №2) — редактирование карточки: ТОЛЬКО владелец.
                Свёрнуто, чтобы не мешать обычному просмотру. */}
            {isOwner && (
              <section className="mb-6">
                <details className="rounded-card bg-marble" open={Boolean(cardErr) || undefined}>
                  <summary className={`${summaryClass} min-h-11 justify-between px-4 py-3 text-[17px] text-honey-ink`}>
                    {m.editCard}
                    <DisclosureChevron />
                  </summary>
                  <form action={editStoneType} className="border-t border-line">
                    <input type="hidden" name="stoneTypeId" value={st.id} />
                    <input type="hidden" name="next" value={back} />
                    <div className={ROWS}>
                      <label className={FORM_ROW}>
                        <span className="shrink-0">{m.fName}</span>
                        <input name="name" defaultValue={st.name} required className={ROW_INPUT} />
                      </label>
                      <label className={FORM_ROW}>
                        <span className="shrink-0">{m.fRockType}</span>
                        <input name="rockType" defaultValue={st.rockType} required className={ROW_INPUT} />
                      </label>
                      <label className={FORM_ROW}>
                        <span className="shrink-0">{m.fColor}</span>
                        <input name="color" defaultValue={st.color ?? ""} className={ROW_INPUT} />
                      </label>
                      <label className={FORM_ROW}>
                        <span>{m.fBasePrice}</span>
                        <input
                          name="basePrice"
                          inputMode="decimal"
                          defaultValue={moneyInputValue(basePrice)}
                          placeholder="95"
                          className={ROW_INPUT + " tnum"}
                        />
                      </label>
                      <label className={FORM_ROW}>
                        <span>{m.fPurchasePrice}</span>
                        <input
                          name="purchasePrice"
                          inputMode="decimal"
                          defaultValue={moneyInputValue(purchasePrice)}
                          placeholder="60"
                          className={ROW_INPUT + " tnum"}
                        />
                      </label>
                      <label className="block">
                        <span className="block px-4 pt-3 text-[15px] text-ink-2">{m.fDescription}</span>
                        <textarea
                          name="description"
                          defaultValue={st.description ?? ""}
                          rows={2}
                          className={BLOCK_INPUT + " pt-1"}
                        />
                      </label>
                      <label className="block">
                        <span className="block px-4 pt-3 text-[15px] text-ink-2">{m.fProperties}</span>
                        <textarea
                          name="properties"
                          defaultValue={propRows.map(([k, v]) => `${k}: ${v}`).join("\n")}
                          rows={3}
                          placeholder={m.propertiesPh}
                          className={BLOCK_INPUT + " pt-1"}
                        />
                      </label>
                    </div>
                    <div className="border-t border-line p-4">
                      <SubmitButton className="w-full sm:w-auto">{m.saveCard}</SubmitButton>
                    </div>
                  </form>
                </details>
              </section>
            )}
          </div>
          ),
        }}
      />
    </main>
  );
}
