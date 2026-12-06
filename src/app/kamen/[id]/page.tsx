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
} from "@/lib/photos";
import { getCapabilities, getRealSessionUser } from "@/lib/session";
import { formatTashkentDate } from "@/lib/datetime";
import { formatPriceHint } from "@/lib/price-hint";
import { recordPassiveView } from "@/lib/leads";
import { requestPhoto } from "@/app/poisk/actions";
import { requestLead } from "./lead-actions";
import {
  addLocation,
  editStoneType,
  generateInteriors,
  setMinStock,
  setPriceHint,
  setShowInCatalog,
  moveQty,
  setNeedsCheck,
  updateLocation,
  updateSlabLocation,
} from "@/app/kamen/actions";
import Card from "@/components/ui/Card";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import {
  clampPatternRemainder,
  patternStatus,
} from "@/lib/pattern-status";
import { sortNeedsCheckLast } from "@/lib/checks";
import { buttonClass } from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import { inputClass } from "@/components/ui/Field";
import { CameraIcon, DisclosureChevron, summaryClass } from "@/components/ui/Icons";
import SharePhotoButton from "@/components/SharePhotoButton";
import CollapsibleList from "@/components/ui/CollapsibleList";
import {
  formatQtyParts,
  locationsSummaryLine,
  patternSummaryLine,
} from "@/lib/list-summary";
import PhotoLightbox, { type LightboxPhoto } from "./PhotoLightbox";
import TextureUploader from "./TextureUploader";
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
import { deleteInteriorPhoto } from "../texture-actions";
import { resolveDriver } from "@/lib/storage/photo-storage";
import { INTERIOR_MAX } from "@/lib/textures";
import { formatThickness, thicknessToNumber } from "@/lib/dimensions";
import { formatPatternGabarit, slabSizesFromJson } from "@/lib/slab-sizes";
import { formatLocation } from "@/lib/locations";
import { qrPrintHref } from "@/lib/qr";
import { capabilitiesFor } from "@/lib/permissions";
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

type CommonMessages = (typeof common)["ru"];

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: kamen[await getLocale()].metaTitle };
}

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const priceFmt = new Intl.NumberFormat("ru-RU", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// Стиль узкого инлайн-поля склада (SK-1) — бренд-токены, но фиксированная
// ширина под горизонтальную форму (Field даёт w-full/столбец). min-h-11 —
// зона касания 44px (складчик работает с телефона).
// ТЗ №21 А3 — компактное поле в строке «Локаций»: тот же вид, что общее поле
// ТЗ №20 §7.2 (marble, рамка line-strong, фокус honey), только по ширине.
// U2-B — размер по указателю (`desk:`), не по ширине: планшет пальцем
// получает те же 44px / 16px, что телефон (как inputClass в Field).
const inlineInput =
  "min-h-11 desk:min-h-9 rounded-field border border-line-strong bg-marble px-2 " +
  "text-base desk:text-sm text-ink placeholder:text-ink-3 " +
  "transition-[border-color,box-shadow] duration-150 " +
  "focus:border-honey focus:outline-none focus:ring-[3px] focus:ring-honey-soft";

// ТЗ №20 G (§8.1) — постоянный код ONX-… рядом с названием записи.
function CodeTag({ code }: { code: string }) {
  return (
    <span className="tnum ml-1.5 inline-block rounded-field border border-line px-1.5 align-middle text-xs font-semibold tracking-wide text-ink-2">
      {code}
    </span>
  );
}

// ТЗ №20 G (§8.3) — кнопка «QR»: открывает печать этикетки в новой вкладке.
function QrLink({ codes, label = "QR" }: { codes: string[]; label?: string }) {
  return (
    <Link
      href={qrPrintHref(codes)}
      target="_blank"
      className="ml-2 inline-flex min-h-11 items-center align-middle text-sm font-medium text-gold-deep hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
    >
      {label}
    </Link>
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
    <Badge variant="warning" className="ml-2 align-middle">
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
    <form action={setNeedsCheck} className="ml-2 inline">
      <input type="hidden" name="entityType" value={entityType} />
      <input type="hidden" name="entityId" value={entityId} />
      {/* value = ПРОТИВОПОЛОЖНОЕ текущему → toggle */}
      <input type="hidden" name="value" value={needsCheck ? "0" : "1"} />
      <input type="hidden" name="next" value={backTo} />
      <SubmitButton variant="secondary" size="sm" className="align-middle">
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
    <form
      action={updateSlabLocation}
      className="mt-1 flex flex-wrap items-center gap-1.5"
    >
      <input type="hidden" name="slabId" value={slabId} />
      <input type="hidden" name="next" value={backTo} />
      <label className="text-ink-2">{c.locBlock}</label>
      <input name="block" defaultValue={block} className={inlineInput + " w-16"} />
      <label className="text-ink-2">{c.locLandmark}</label>
      <input
        name="landmark"
        defaultValue={landmark}
        className={inlineInput + " w-20"}
      />
      <SubmitButton variant="secondary" size="sm">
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
    <form action={moveQty} className="mt-1 flex flex-wrap items-center gap-1.5">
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
        className={inlineInput + " w-16"}
      />
      <input
        name="qtyAreaM2"
        inputMode="decimal"
        placeholder={c.m2}
        className={inlineInput + " w-16"}
      />
      <SubmitButton variant="secondary" size="sm">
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
    <form action={addLocation} className="mt-2 flex flex-wrap items-center gap-1.5">
      <input type="hidden" name="batchId" value={batchId} />
      <input type="hidden" name="next" value={backTo} />
      <label className="text-ink-2">{c.locBlock}</label>
      <input name="block" placeholder="A1" className={inlineInput + " w-16"} />
      <label className="text-ink-2">{c.locLandmark}</label>
      <input name="landmark" placeholder="2" className={inlineInput + " w-20"} />
      <input
        name="slabsHere"
        inputMode="numeric"
        placeholder={m.slabsPh}
        className={inlineInput + " w-16"}
      />
      <input
        name="areaHereM2"
        inputMode="decimal"
        placeholder={c.m2}
        className={inlineInput + " w-16"}
      />
      <input
        name="note"
        placeholder={m.notePh}
        className={inlineInput + " w-32"}
      />
      <SubmitButton variant="secondary" size="sm">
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
  // ТЗ №20 I: результат переключения «Показывать в каталоге».
  const catOk = firstParam(sp.catOk) === "1";
  const catErr = firstParam(sp.catErr);
  // §6.7 «B»: результат генерации AI-интерьеров.
  const aiOk = firstParam(sp.aiOk);
  const aiErr = firstParam(sp.aiErr);

  // R2 — rol gate: наличие/фото/локации видит и склад, а вот цену (canSeePrices)
  // и «Запросить фото» (§7, canRequestPhoto) — только соответствующие роли.
  // getCapabilities() — в общий Promise.all, чтобы не добавлять лишний
  // последовательный round-trip на самой горячей странице.
  const [st, photoCfg, caps, me, interiors, ownInteriors, textures, traitRows] = await Promise.all([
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
        // ТЗ №20 C — порог «Минимальный остаток».
        minStockQty: true,
        minStockUnit: true,
        // ТЗ №20 H — «Ориентир цены» (видят сотрудники, задаёт владелец).
        priceHintUzsM2: true,
        priceHintUsdM2: true,
        // ТЗ №20 I — флаг «Показывать в каталоге».
        showInCatalog: true,
        basePrice: true,
        // §5.8: закупочная цена — видна только canSeePurchasePrice (OWNER;
        // менеджер — по явному разрешению). Тянем всегда, показываем по caps ниже.
        purchasePrice: true,
        // A1 (§6.8): файл-текстура вида — партнёр/дизайнер её скачивает.
        textureFileUrl: true,
        description: true,
        properties: true,
        batches: {
          orderBy: { arrivedAt: "asc" },
          select: {
            id: true,
            code: true,
            arrivedAt: true,
            needsCheck: true,
            slabsTotal: true,
            areaTotalM2: true,
            lengthMm: true,
            widthMm: true,
            thicknessMm: true,
            slabsAdjusted: true,
            areaAdjustedM2: true,
            slabsSoldDirect: true,
            areaSoldDirectM2: true,
            locations: { orderBy: { createdAt: "asc" } },
            // ТЗ №16 B — общее фото партии (как пришла). Отдельно от фото узора:
            // для однородной партии без узоров это единственное фото камня.
            photos: {
              where: { kind: "BATCH" },
              select: { id: true, takenAt: true },
              orderBy: { createdAt: "desc" },
              take: 4,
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
            // Показываем только плиты «в наличии» (SOLD/RESERVED не рендерим).
            slabs: {
              where: { status: "AVAILABLE" },
              select: {
                id: true,
                code: true,
                label: true,
                lengthMm: true,
                widthMm: true,
                areaM2: true,
                isAreaEstimated: true,
                block: true,
                landmark: true,
                needsCheck: true,
                // On-demand separation (§6.1): у выделенной плиты — своё фото
                // (Photo.slabId). Показываем миниатюры под ярлыком, чтобы менеджер/
                // клиент видел «Плита №N + её фото». take:4 — не тянем весь хвост.
                photos: {
                  select: { id: true },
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
    !!me && capabilitiesFor(me.role, { canSeePurchasePrice: false }).canSetMinStock;
  // ТЗ №20 H (§15): ориентир задаёт только владелец — по реальной сессии.
  // ТЗ №20 I (§15): флаг «Показывать в каталоге» — только владелец.
  const canToggleCat =
    !!me && capabilitiesFor(me.role, { canSeePurchasePrice: false }).canToggleCatalog;
  const canSetHint =
    !!me && capabilitiesFor(me.role, { canSeePurchasePrice: false }).canSetPriceHint;
  // §6.7 «B»: интерьеры генерируют OWNER/MANAGER (стоит денег — B2C-маркетинг).
  const canGenAI = me?.role === "OWNER" || me?.role === "MANAGER";
  // TZ §5.3: фото старше N месяцев → пометка «возможно, переснять» (default 6).
  const photoStaleMonths = parsePhotoStaleMonthsConfig(photoCfg?.value);

  // W8-A / §6.8.5 — passive interest: identified PARTNER opened this stone card.
  // One call per navigation (not per list tile). No anonymous / non-PARTNER.
  // Failures must not break the card (manager queue is secondary to browsing).
  if (st && me?.role === "PARTNER") {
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
      <main className="max-w-5xl p-4 pb-12 md:p-6 xl:p-8">
        <h1 className="text-display font-semibold text-ink">
          {m.notFound}
        </h1>
        <p className="mt-1 text-sm text-ink-2">
          {m.notFoundBody}
        </p>
        <Link
          href="/poisk"
          className="mt-4 inline-block text-sm font-medium text-gold-deep hover:underline"
        >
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
    // b.slabs уже отфильтрованы до AVAILABLE в запросе — как в /poisk.
    // needsCheck sink to end (nit backlog).
    const availableSlabs = sortNeedsCheckLast(b.slabs);
    return { batch: b, free, availableSlabs };
  });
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
    batches.some((x) => x.availableSlabs.length > 0) ||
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
  const photoItems: LightboxPhoto[] = st.photos.map((p) => ({
    id: p.id,
    caption: m.photoTaken(formatTashkentDate(p.takenAt)),
    stale: isPhotoStale(p.takenAt, now, photoStaleMonths),
  }));

  return (
    <main className="max-w-5xl p-4 pb-12 md:p-6 xl:p-8">
      <Link
        href="/poisk"
        className="text-sm font-medium text-gold-deep hover:underline"
      >
        {m.backToSearch}
      </Link>

      {/* 1. Заголовок */}
      <header className="mt-2">
        <div className="mt-2 flex items-center gap-4">
          {/* Монограмма по породе — тот же якорь, что в карточках поиска
              (визуально связывает список → деталь). */}
          <span
            aria-hidden="true"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-field bg-stone-100 font-mono text-lg font-medium text-ink-2"
          >
            {(st.rockType || st.name).trim().charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0">
            <h1 className="text-display font-semibold text-ink">
              {st.name}
            </h1>
            <p className="mt-1 text-sm text-ink-2">
              {st.rockType}
              {st.color && <> · {st.color}</>}
              <CodeTag code={st.code} />
              {caps.canPrintQr && <QrLink codes={[st.code]} />}
            </p>
          </div>
        </div>
        {/* A1 (§6.8): файл-текстура вида — скачивание доступно всем (партнёр
            подбирает камень по текстуре). Показываем только когда файл задан. */}
        {st.textureFileUrl && (
          <a
            href={st.textureFileUrl}
            target="_blank"
            rel="noreferrer"
            download
            className="mt-2 inline-block text-sm font-medium text-gold-deep hover:underline"
          >
            {m.downloadTextureFile}
          </a>
        )}
      </header>

      {photoOk && (
        <Alert variant="success" className="mt-4">
          {m.photoSent}
        </Alert>
      )}
      {photoNoDelivery && (
        <Alert variant="warning" className="mt-4">
          {m.photoNoDelivery}
        </Alert>
      )}
      {photoErr && (
        <Alert variant="danger" className="mt-4">
          {photoErrorText(photoErr, locale)}
        </Alert>
      )}

      {/* SK-1: результат правки локации (§5.7). */}
      {locOk && (
        <Alert variant="success" className="mt-4">
          {m.locOk}
        </Alert>
      )}
      {locErr && (
        <Alert variant="danger" className="mt-4">
          {locErr}
        </Alert>
      )}

      {/* SK-2: результат ручной пометки «проверить» (пересорт). */}
      {checkOk && (
        <Alert variant="success" className="mt-4">
          {m.checkOk}
        </Alert>
      )}
      {checkErr && (
        <Alert variant="danger" className="mt-4">
          {checkErr}
        </Alert>
      )}

      {/* A1 (§6.8): результат запроса объёма партнёром. */}
      {leadOk && (
        <Alert variant="success" className="mt-4">
          {m.leadOk}
        </Alert>
      )}
      {leadErr && (
        <Alert variant="danger" className="mt-4">
          {leadErrorText(leadErr, locale)}
        </Alert>
      )}
      {/* OWN-02: результат правки карточки. */}
      {cardOk && (
        <Alert variant="success" className="mt-4">
          {m.cardOk}
        </Alert>
      )}
      {cardErr && (
        <Alert variant="danger" className="mt-4">
          {m.cardErr[cardErr as keyof typeof m.cardErr] ?? m.cardErr.failed}
        </Alert>
      )}

      {/* OWN-02 (ТЗ №2) — редактирование карточки: ТОЛЬКО владелец. Свёрнуто,
          чтобы не мешать обычному просмотру. */}
      {isOwner && (
        <details className="mt-4 rounded-card border border-line bg-marble p-4">
          <summary className={`${summaryClass} font-semibold text-ink`}>
            {m.editCard}
            <DisclosureChevron />
          </summary>
          <form
            action={editStoneType}
            className="mt-4 flex flex-col gap-3"
          >
            <input type="hidden" name="stoneTypeId" value={st.id} />
            <input type="hidden" name="next" value={`/kamen/${st.id}`} />
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-xs font-medium text-ink-2">{m.fName}</span>
              <input
                name="name"
                defaultValue={st.name}
                required
                className={inputClass}
              />
            </label>
            <div className="flex flex-col gap-3 sm:flex-row">
              <label className="flex flex-1 flex-col gap-1 text-sm">
                <span className="text-xs font-medium text-ink-2">{m.fRockType}</span>
                <input
                  name="rockType"
                  defaultValue={st.rockType}
                  required
                  className={inputClass}
                />
              </label>
              <label className="flex flex-1 flex-col gap-1 text-sm">
                <span className="text-xs font-medium text-ink-2">{m.fColor}</span>
                <input
                  name="color"
                  defaultValue={st.color ?? ""}
                  className={inputClass}
                />
              </label>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <label className="flex flex-1 flex-col gap-1 text-sm">
                <span className="text-xs font-medium text-ink-2">{m.fBasePrice}</span>
                <input
                  name="basePrice"
                  inputMode="decimal"
                  defaultValue={basePrice ?? ""}
                  placeholder="95"
                  className={inputClass}
                />
              </label>
              <label className="flex flex-1 flex-col gap-1 text-sm">
                <span className="text-xs font-medium text-ink-2">{m.fPurchasePrice}</span>
                <input
                  name="purchasePrice"
                  inputMode="decimal"
                  defaultValue={purchasePrice ?? ""}
                  placeholder="60"
                  className={inputClass}
                />
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-xs font-medium text-ink-2">{m.fDescription}</span>
              <textarea
                name="description"
                defaultValue={st.description ?? ""}
                rows={2}
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-xs font-medium text-ink-2">
                {m.fProperties}
              </span>
              <textarea
                name="properties"
                defaultValue={propRows.map(([k, v]) => `${k}: ${v}`).join("\n")}
                rows={3}
                placeholder={m.propertiesPh}
                className={inputClass}
              />
            </label>
            <SubmitButton className="w-full sm:w-auto">
              {m.saveCard}
            </SubmitButton>
          </form>
        </details>
      )}

      {/* §6.7 — публичная QR-ссылка для шоу-рума. Все, кто открыл /kamen, —
          сотрудники (страница за login-gate), поэтому показываем всем им. */}
      <Card className="mt-6">
        <h2 className="text-base font-semibold text-ink">{m.qrTitle}</h2>
        <p className="mt-1 text-sm text-ink-2">
          {m.qrBody}
        </p>
        <Link
          href={`/q/${st.qrSlug}`}
          target="_blank"
          className="mt-2 inline-block break-all font-medium text-gold-deep underline"
        >
          /q/{st.qrSlug}
        </Link>
      </Card>

      {/* §6.7 «B» — AI-интерьеры камня (генерирует OWNER/MANAGER по фото). */}
      <Card className="mt-6">
        <h2 className="text-base font-semibold text-ink">{m.aiTitle}</h2>
        <p className="mt-1 text-sm text-ink-2">
          {m.aiBody}
        </p>
        {aiOk && (
          <Alert variant="success" className="mt-3">
            {m.aiCreated(aiOk)}
          </Alert>
        )}
        {aiErr && (
          <Alert variant="danger" className="mt-3">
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
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {interiors.map((p) => (
              <a
                key={p.id}
                href={`/api/photo/${p.id}`}
                target="_blank"
                rel="noreferrer"
                className="block"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/photo/${p.id}`}
                  alt={m.interiorAlt}
                  loading="lazy"
                  className="aspect-square w-full rounded-card object-cover"
                />
              </a>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-sm text-ink-2">{m.noInteriors}</p>
        )}
        {canGenAI && (
          <form action={generateInteriors} className="mt-3">
            <input type="hidden" name="stoneTypeId" value={st.id} />
            <SubmitButton variant="secondary" size="sm">
              {interiors.length > 0 ? m.regenerate : m.generate}
            </SubmitButton>
          </form>
        )}
      </Card>

      {/* ТЗ №20 J (§11.1) — «В интерьере»: фото/рендеры готовых работ. */}
      <Card className="mt-6" id="interior">
        <h2 className="text-base font-semibold text-ink">{m.inInterior}</h2>
        <p className="mt-1 text-sm text-ink-2">
          {m.inInteriorBody(INTERIOR_MAX)}
        </p>
        {intDel && (
          <Alert variant="success" className="mt-3">
            {m.photoDeleted}
          </Alert>
        )}
        {intErr && (
          <Alert variant="danger" className="mt-3">
            {intErr === "denied" ? m.intErrDenied : m.intErrFailed}
          </Alert>
        )}
        {ownInteriors.length > 0 ? (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ownInteriors.map((p) => (
              <div key={p.id} className="relative">
                <a href={`/api/photo/${p.id}`} target="_blank" rel="noreferrer" className="block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/photo/${p.id}`}
                    alt={m.inInterior}
                    loading="lazy"
                    className="aspect-square w-full rounded-card object-cover"
                  />
                </a>
                {caps.canUploadInterior && (
                  <form action={deleteInteriorPhoto} className="absolute right-1 top-1">
                    <input type="hidden" name="stoneTypeId" value={st.id} />
                    <input type="hidden" name="photoId" value={p.id} />
                    <SubmitButton size="sm" variant="danger" aria-label={m.deletePhoto}>
                      ✕
                    </SubmitButton>
                  </form>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-sm text-ink-2">{m.noOwnInteriors}</p>
        )}
        {caps.canUploadInterior && (
          <InteriorUploader stoneTypeId={st.id} remaining={INTERIOR_MAX - ownInteriors.length} />
        )}
      </Card>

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
          <Card className="mt-6" id="texture">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-ink">{m.texTitle}</h2>
              {any && (
                <Link href={`/k/${st.code}/3d`} target="_blank" className={buttonClass("secondary", "sm")}>
                  {m.showInInterior}
                </Link>
              )}
            </div>
            <p className="mt-1 text-sm text-ink-2">
              {m.texHint}
            </p>
            {rows.length === 0 ? (
              <p className="mt-3 text-sm text-ink-2">{m.texNoBatches}</p>
            ) : (
              <ul className="mt-3 divide-y divide-line rounded-card border border-line">
                {rows.map((r) => (
                  <li key={r.key} className="flex flex-wrap items-start justify-between gap-3 p-3">
                    <div className="min-w-0">
                      <p className="font-medium text-ink">{r.label}</p>
                      <p className="text-xs text-ink-2">
                        {[r.sub, r.lengthCm && r.widthCm ? m.texSlabSize(r.lengthCm, r.widthCm) : m.texSlabSizeUnknown, r.code]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      {r.tex ? (
                        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-2">
                          <span className="tnum">
                            {r.tex.widthPx} × {r.tex.heightPx} px · {formatTashkentDate(r.tex.updatedAt)}
                          </span>
                          {r.tex.aspectMismatch && (
                            <Badge variant="warning">{m.texAspect}</Badge>
                          )}
                        </p>
                      ) : (
                        <p className="mt-1 text-xs text-ink-2">{m.texNone}</p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-start gap-2">
                      {r.tex && caps.canDownloadTexture && (
                        <a href={`/api/texture/${r.code}`} className={buttonClass("ghost", "sm")}>
                          {m.downloadZip}
                        </a>
                      )}
                      {caps.canUploadTexture && (
                        <TextureUploader code={r.code} mode={mode} hasTexture={!!r.tex} />
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        );
      })()}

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
          <Card className="mt-6" id="traits">
            <h2 className="text-base font-semibold text-ink">{m.trTitle}</h2>
            <p className="mt-1 text-sm text-ink-2">
              {m.trBody}
            </p>
            {trOk && (
              <Alert variant="success" className="mt-3">
                {m.trOk}
              </Alert>
            )}
            {trErr && (
              <Alert variant="danger" className="mt-3">
                {trErr === "denied" ? m.trDenied : m.trFailed}
              </Alert>
            )}
            <ul className="mt-3 divide-y divide-line rounded-card border border-line">
              {rows.map((r) => (
                <li key={r.key} className="p-3">
                  <p className="flex flex-wrap items-center gap-2 font-medium text-ink">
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
                    <form action={saveTraitsAction} className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5 sm:items-end">
                      <input type="hidden" name="stoneTypeId" value={st.id} />
                      <input type="hidden" name="batchId" value={r.batchId} />
                      <input type="hidden" name="batchPatternId" value={r.batchPatternId} />
                      <label className="flex flex-col gap-1 text-xs text-ink-2">
                        {m.trColor}
                        <select name="color" defaultValue={r.tr?.color ?? ""} className={inputClass}>
                          <option value="">—</option>
                          {TRAIT_COLORS.map((col) => (
                            <option key={col} value={col}>
                              {traitColorLabel(col, locale)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-1 text-xs text-ink-2">
                        {m.trTone}
                        <select name="tone" defaultValue={r.tr?.tone ?? ""} className={inputClass}>
                          <option value="">—</option>
                          {STONE_TONES.map((x) => (
                            <option key={x} value={x}>
                              {toneLabel(x, locale)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-1 text-xs text-ink-2">
                        {m.trPattern}
                        <select name="pattern" defaultValue={r.tr?.pattern ?? ""} className={inputClass}>
                          <option value="">—</option>
                          {STONE_PATTERNS.map((x) => (
                            <option key={x} value={x}>
                              {patternLabel(x, locale)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex flex-col gap-1 text-xs text-ink-2">
                        {m.trVeins}
                        <select name="veinColor" defaultValue={r.tr?.veinColor ?? ""} className={inputClass}>
                          <option value="">—</option>
                          {TRAIT_COLORS.map((col) => (
                            <option key={col} value={col}>
                              {traitColorLabel(col, locale)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <SubmitButton variant="secondary" size="sm" className="col-span-2 sm:col-span-1">
                        {c.save}
                      </SubmitButton>
                    </form>
                  ) : (
                    r.tr && (
                      <p className="mt-1 text-sm text-ink-2">
                        {[r.tr.color ? traitColorLabel(r.tr.color, locale) : null,
                          r.tr.tone ? toneLabel(r.tr.tone, locale) : null,
                          r.tr.pattern ? patternLabel(r.tr.pattern, locale) : null,
                          r.tr.veinColor ? m.trVeinsWith(traitColorLabel(r.tr.veinColor, locale)) : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )
                  )}
                </li>
              ))}
            </ul>
          </Card>
        );
      })()}

      {/* 2. Наличие */}
      {/* §6.7: точные остатки/ярлыки плит/локации видят только роли с
          canSeeExactRemainder (OWNER/MANAGER/WAREHOUSE). Партнёр/клиент видит
          лишь нейтральный признак «в наличии», без чисел и без локаций. */}
      <Card className="mt-6">
        <h2 className="text-base font-semibold text-ink">{m.avTitle}</h2>
        {!caps.canSeeExactRemainder ? (
          <p className="mt-1 text-sm text-ink-2">
            {hasStock ? (
              <span className="font-semibold text-success">{m.inStock}</span>
            ) : (
              <span className="text-ink-2">{m.outOfStock}</span>
            )}
          </p>
        ) : (
        <>
        <p className="mt-1 text-sm text-ink-2">
          {totalParts.length > 0 ? (
            <>
              <span className="font-semibold text-success">{m.freeLabel}</span>{" "}
              {totalParts.join(" · ")}
              {(slabsUnknown && !slabsKnown) ||
              (areaUnknown && !areaKnown) ||
              remainderNegative ? (
                <NeedsCheckBadge m={m} />
              ) : null}
            </>
          ) : (
            <span className="text-ink-2">{m.outOfStockByVolume}</span>
          )}
        </p>
        {remainderNegative && (
          <p className="mt-1 text-xs text-ink-2">
            {m.negative}
          </p>
        )}
        {slabsUnknown && !slabsKnown && (
          <p className="mt-1 text-xs text-ink-2">
            {m.slabsUnknown}
          </p>
        )}

        {/* Отдельные плиты в наличии — как в /poisk (иначе полностью
            разобранная партия читается как «нет в наличии»). */}
        {batches.some((x) => x.availableSlabs.length > 0) && (
          <div className="mt-3 scroll-mt-4" id="slabs">
            <h3 className="text-sm font-semibold text-ink-2">
              {m.separateSlabs}
            </h3>
            {/* W1-B — список плит (с фото и правкой места) — по клику. */}
            {(() => {
              const all = batches.flatMap(({ availableSlabs }) => availableSlabs);
              const areas = all.filter((x) => x.areaM2 !== null);
              return (
            <CollapsibleList
              className="mt-1 text-sm"
              count={all.length}
              summary={[
                m.slabsCount(all.length),
                areas.length > 0
                  ? formatQtyParts(
                      null,
                      areas.reduce((acc, x) => acc + Number(x.areaM2), 0),
                      locale,
                    )
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            >
            <ul className="space-y-0.5 text-sm text-ink-2">
              {batches.flatMap(({ availableSlabs }) =>
                availableSlabs.map((s) => (
                  <li key={s.id}>
                    <span className="font-semibold text-ink">{s.label}</span>
                    <CodeTag code={s.code} />
                    {s.lengthMm !== null && s.widthMm !== null && (
                      <> · {s.lengthMm}×{s.widthMm} {c.cm}</>
                    )}
                    {s.areaM2 !== null && (
                      <>
                        {" "}
                        · {s.isAreaEstimated ? "≈" : ""}
                        {m2Fmt.format(Number(s.areaM2))} {c.m2}
                      </>
                    )}{" "}
                    · {formatLocation(s.block, s.landmark, locale)}
                    {s.needsCheck && <NeedsCheckBadge m={m} />}
                    {caps.canPrintQr && <QrLink codes={[s.code]} />}
                    {/* §6.1 шаг 8: клиент выбрал плиту №N → продажа с preselect.
                        ?slab=<id> — /prodazha server-side tekshiradi (SOLD/чужая
                        бронь/yo'q). Faqat canSell + !needsCheck (AVAILABLE filter). */}
                    {caps.canSell && !s.needsCheck && (
                      <Link
                        href={"/prodazha?slab=" + encodeURIComponent(s.id)}
                        className="ml-2 inline-block align-middle text-sm font-medium text-gold-deep hover:underline"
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
                        backTo={"/kamen/" + id}
                        m={m}
                      />
                    )}
                    {/* §6.1: фото выделенной плиты (Photo.slabId) — миниатюры под
                        ярлыком. Прокси /api/photo/[id] (тот же, что у галереи).
                        Клик открывает полный размер в новой вкладке. Нет фото —
                        subtle «без фото» (частая ситуация до первой съёмки).
                        §6.1 шаг 7: canSell — «Клиенту» (Web Share / копия ссылки);
                        URL открытый и отдаёт только байты картинки (см. api/photo). */}
                    {s.photos.length > 0 ? (
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {s.photos.map((ph) => (
                          <div key={ph.id} className="flex w-16 flex-col gap-0.5">
                            <a
                              href={"/api/photo/" + ph.id}
                              target="_blank"
                              rel="noreferrer"
                              className="block h-16 w-16 overflow-hidden rounded-field border border-line"
                            >
                              <img
                                src={"/api/photo/" + ph.id}
                                alt={m.photoOf(s.label)}
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            </a>
                            {caps.canSell && (
                              <SharePhotoButton
                                photoId={ph.id}
                                title={`${st.name} — ${s.label}`}
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <span className="ml-2 align-middle text-xs text-ink-2">
                        {m.noPhoto}
                      </span>
                    )}

                    {/* SK-1b (3): локацию плиты (block/landmark) правит склад. */}
                    {caps.canManageWarehouse && (
                      <SlabLocationForm
                        slabId={s.id}
                        block={s.block}
                        landmark={s.landmark}
                        backTo={"/kamen/" + id}
                        m={m}
                        c={c}
                      />
                    )}
                  </li>
                )),
              )}
            </ul>
            </CollapsibleList>
              );
            })()}
          </div>
        )}

        {/* Бой и остатки в наличии — как в /poisk. */}
        {availablePieces.length > 0 && (
          <div className="mt-3">
            <h3 className="text-sm font-semibold text-ink-2">{m.piecesTitle}</h3>
            {/* W1-B — список кусков (с чертежами) — по клику. */}
            <CollapsibleList
              className="mt-1 text-sm"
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
            <ul className="space-y-0.5 text-sm text-ink-2">
              {availablePieces.map((p) => (
                <li key={p.id}>
                  <span className="font-semibold text-ink">
                    {m.pieceKind[p.kind] ?? p.kind}
                  </span>
                  <CodeTag code={p.code} />{" "}
                  · {m.gabarit} {p.boundingLengthMm}×{p.boundingWidthMm} {c.cm}
                  {p.thicknessMm !== null && (
                    <> · {m.thicknessWord} {formatThickness(thicknessToNumber(p.thicknessMm))} {c.cm}</>
                  )}
                  {p.areaM2 !== null && (
                    <> · ≈{m2Fmt.format(Number(p.areaM2))} {c.m2}</>
                  )}{" "}
                  · {formatLocation(p.block, p.landmark, locale)}
                  {p.needsCheck && <NeedsCheckBadge m={m} />}
                  {caps.canPrintQr && <QrLink codes={[p.code]} />}
                  {/* SK-2: пометку «проверить» переключает только склад. */}
                  {caps.canManageWarehouse && (
                    <NeedsCheckToggle
                      entityType="Piece"
                      entityId={p.id}
                      needsCheck={p.needsCheck}
                      backTo={"/kamen/" + id}
                      m={m}
                    />
                  )}
                  {/* AI-чертёж (§5.5): data:image/svg+xml URI. Только <img> —
                      без dangerouslySetInnerHTML (SVG рендерится без скриптов).
                      Пусто/нет → ничего не рендерим (без битой картинки). */}
                  {p.drawingUrl && (
                    <img
                      src={p.drawingUrl}
                      alt={m.drawingAlt}
                      className="mt-1 block w-full max-w-xs rounded-field border border-line"
                    />
                  )}
                </li>
              ))}
            </ul>
            </CollapsibleList>
          </div>
        )}
        </>
        )}
      </Card>

      {/* ТЗ №20 C — «Минимальный остаток»: видят все сотрудники с точными
          остатками; менять — владелец и зав. складом. */}
      {caps.canSeeExactRemainder && (
        <Card className="mt-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-ink">{m.minTitle}</h2>
            {minLow && <Badge variant="warning">{m.runningLow}</Badge>}
          </div>
          {minThreshold ? (
            <p className="mt-1 text-sm text-ink-2">
              {m.thresholdColon}{" "}
              <span className="tnum font-semibold text-ink">
                {formatThreshold(minThreshold, locale)}
                {minThreshold.unit === "SLABS" ? m.slabsAbbr : ""}
              </span>
              {minLevel && (
                <>
                  {" "}
                  · {m.freeLower}{" "}
                  <span className={"tnum font-semibold " + (minLow ? "text-warning" : "text-ink")}>
                    {formatStockQty(freeInUnit(minLevel, minThreshold.unit), minThreshold.unit, locale)}
                  </span>
                </>
              )}
            </p>
          ) : (
            <p className="mt-1 text-sm text-ink-2">
              {m.minNotSet}
            </p>
          )}
          {minOk && (
            <Alert variant="success" className="mt-3">
              {m.minOk}
            </Alert>
          )}
          {minErr && (
            <Alert variant="danger" className="mt-3">
              {m.minErr[minErr as keyof typeof m.minErr] ?? m.minErr.failed}
            </Alert>
          )}
          {canSetMin && (
            <form
              action={setMinStock}
              className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <input type="hidden" name="stoneTypeId" value={st.id} />
              <input type="hidden" name="next" value={`/kamen/${st.id}`} />
              <label htmlFor="minStockQty" className="flex flex-col gap-1 text-sm sm:w-40">
                <span className="text-xs font-medium text-ink-2">{m.threshold}</span>
                <input
                  id="minStockQty"
                  name="minStockQty"
                  inputMode="decimal"
                  defaultValue={minThreshold ? String(minThreshold.qty) : ""}
                  placeholder={m.notSetPh}
                  className={inputClass + " tnum"}
                />
              </label>
              <label htmlFor="minStockUnit" className="flex flex-col gap-1 text-sm sm:w-40">
                <span className="text-xs font-medium text-ink-2">{m.unit}</span>
                <select
                  id="minStockUnit"
                  name="minStockUnit"
                  defaultValue={minThreshold?.unit ?? "SLABS"}
                  className={inputClass}
                >
                  <option value="SLABS">{m.unitSlabs}</option>
                  <option value="AREA_M2">{c.m2}</option>
                </select>
              </label>
              <SubmitButton variant="secondary">
                {m.saveThreshold}
              </SubmitButton>
            </form>
          )}
        </Card>
      )}

      {/* ТЗ №20 I (§10.1) — «Показывать в каталоге». Видят сотрудники,
          переключает только владелец. Без фото вид в публичный каталог не
          попадёт и с включённым флагом. Партнёру блок не нужен. */}
      {caps.canSeePriceHint && (
      <Card className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-ink">{m.catTitle}</h2>
          <Badge variant={st.showInCatalog ? "success" : "neutral"}>
            {st.showInCatalog ? m.catShown : m.catHidden}
          </Badge>
        </div>
        <p className="mt-1 text-sm text-ink-2">
          {m.catBodyPre}{" "}
          <Link href="/katalog" className="font-semibold text-gold-deep underline">
            {m.catBodyLink}
          </Link>{" "}
          {m.catBodyPost}
        </p>
        {catOk && (
          <Alert variant="success" className="mt-3">
            {m.catOk}
          </Alert>
        )}
        {catErr && (
          <Alert variant="danger" className="mt-3">
            {catErr === "denied" ? m.catDenied : m.catFailed}
          </Alert>
        )}
        {canToggleCat && (
          <form action={setShowInCatalog} className="mt-3">
            <input type="hidden" name="stoneTypeId" value={st.id} />
            <input type="hidden" name="next" value={`/kamen/${st.id}`} />
            <input type="hidden" name="show" value={st.showInCatalog ? "0" : "1"} />
            <SubmitButton variant="secondary">
              {st.showInCatalog ? m.catHide : m.catShow}
            </SubmitButton>
          </form>
        )}
      </Card>
      )}

      {/* ТЗ №20 H — «Ориентир цены»: подсказка для продажи, не цена. Видят все
          сотрудники (canSeePriceHint), меняет только владелец. */}
      {caps.canSeePriceHint && (
        <Card className="mt-4">
          <h2 className="text-base font-semibold text-ink">{m.hintTitle}</h2>
          <p className="mt-1 text-sm text-ink-2">
            {formatPriceHint(st.priceHintUzsM2, st.priceHintUsdM2, locale) ? (
              <span className="tnum font-semibold text-ink">
                {formatPriceHint(st.priceHintUzsM2, st.priceHintUsdM2, locale)}
              </span>
            ) : (
              <span className="text-ink-2">{m.notSet}</span>
            )}
          </p>
          <p className="mt-1 text-sm text-ink-2">
            {m.hintBody}
          </p>
          {hintOk && (
            <Alert variant="success" className="mt-3">
              {m.hintOk}
            </Alert>
          )}
          {hintErr && (
            <Alert variant="danger" className="mt-3">
              {m.hintErr[hintErr as keyof typeof m.hintErr] ?? m.hintErr.failed}
            </Alert>
          )}
          {canSetHint && (
            <form
              action={setPriceHint}
              className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <input type="hidden" name="stoneTypeId" value={st.id} />
              <input type="hidden" name="next" value={`/kamen/${st.id}`} />
              <label htmlFor="priceHintUzsM2" className="flex flex-col gap-1 text-sm sm:w-44">
                <span className="text-xs font-medium text-ink-2">{m.uzsPerM2}</span>
                <input
                  id="priceHintUzsM2"
                  name="priceHintUzsM2"
                  inputMode="decimal"
                  defaultValue={st.priceHintUzsM2 !== null ? String(st.priceHintUzsM2) : ""}
                  placeholder={m.notSetPh}
                  className={inputClass + " tnum"}
                />
              </label>
              <label htmlFor="priceHintUsdM2" className="flex flex-col gap-1 text-sm sm:w-36">
                <span className="text-xs font-medium text-ink-2">{m.usdPerM2}</span>
                <input
                  id="priceHintUsdM2"
                  name="priceHintUsdM2"
                  inputMode="decimal"
                  defaultValue={st.priceHintUsdM2 !== null ? String(st.priceHintUsdM2) : ""}
                  placeholder={m.notSetPh}
                  className={inputClass + " tnum"}
                />
              </label>
              <SubmitButton variant="secondary">
                {m.saveHint}
              </SubmitButton>
            </form>
          )}
        </Card>
      )}

      {/* 3. Цена */}
      {/* R2: продажную цену видят роли с canSeePrices (OWNER/MANAGER), не склад.
          §5.8: закупочную цену и маржу — только canSeePurchasePrice (OWNER;
          менеджер лишь по явному разрешению). Карточка показывается, если есть
          хотя бы одна доступная пользователю цена. */}
      {((caps.canSeePrices && basePrice !== null) ||
        (caps.canSeePurchasePrice && purchasePrice !== null)) && (
        <Card className="mt-4">
          <h2 className="text-base font-semibold text-ink">{m.priceTitle}</h2>
          {caps.canSeePrices && basePrice !== null && (
            <p className="mt-1 text-sm text-ink-2">
              <span className="text-ink-2">{m.priceSale}</span>{" "}
              {priceFmt.format(basePrice)} {m.perM2}
            </p>
          )}
          {/* §5.8: закупочная + маржа — строго под canSeePurchasePrice, поэтому
              менеджер без разрешения (canSeePurchasePrice=false) их НЕ видит. */}
          {caps.canSeePurchasePrice && purchasePrice !== null && (
            <p className="mt-1 text-sm text-ink-2">
              <span className="text-ink-2">{m.pricePurchase}</span>{" "}
              {priceFmt.format(purchasePrice)} {m.perM2}
            </p>
          )}
          {/* Маржа = продажная − закупочная → раскрывает продажную. Поэтому
              строго под ОБОИМИ флагами (defense-in-depth): без canSeePrices
              маржа не должна утечь базовую цену. */}
          {caps.canSeePrices && caps.canSeePurchasePrice && margin !== null && (
            <p className="mt-1 text-sm text-ink-2">
              <span className="text-ink-2">{m.priceMargin}</span>{" "}
              {priceFmt.format(margin)} {m.perM2}
            </p>
          )}
        </Card>
      )}

      {/* 4. Свойства + описание */}
      {(propRows.length > 0 || st.description) && (
        <Card className="mt-4">
          <h2 className="text-base font-semibold text-ink">{m.propsTitle}</h2>
          {propRows.length > 0 && (
            <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
              {propRows.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-2 text-sm">
                  <dt className="text-ink-2">{k}</dt>
                  <dd className="text-right font-semibold text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          {st.description && (
            <p className="mt-2 whitespace-pre-line text-sm text-ink-2">
              {st.description}
            </p>
          )}
        </Card>
      )}

      {/* 5. Локации */}
      {/* §6.7: физические локации (блок/ориентир) — складская информация;
          скрыта от партнёра/клиента (без canSeeExactRemainder). */}
      {caps.canSeeExactRemainder && (
      <Card className="mt-4 scroll-mt-4" id="locations">
        <h2 className="text-base font-semibold text-ink">{m.locTitle}</h2>
        {st.batches.length === 0 ? (
          <p className="mt-2 text-sm text-ink-2">{m.noBatches}</p>
        ) : (
          <ul className="mt-2 space-y-3">
            {st.batches.map((b) => (
              <li
                key={b.id}
                className="rounded-card border border-line bg-marble p-3 text-sm"
              >
                <div className="font-semibold text-ink">
                  {m.batchFromCap(formatTashkentDate(b.arrivedAt))}
                  <CodeTag code={b.code} />
                  {b.needsCheck && <NeedsCheckBadge m={m} />}
                  {caps.canPrintQr && <QrLink codes={[b.code]} />}
                  {/* SK-2: пометку «проверить» переключает только склад. */}
                  {caps.canManageWarehouse && (
                    <NeedsCheckToggle
                      entityType="Batch"
                      entityId={b.id}
                      needsCheck={b.needsCheck}
                      backTo={"/kamen/" + id}
                      m={m}
                    />
                  )}
                </div>
                {(b.lengthMm != null && b.widthMm != null) && (
                  <p className="mt-1 text-ink-2">
                    {m.slabColon} {b.lengthMm}×{b.widthMm}
                    {b.thicknessMm != null
                      ? `×${formatThickness(thicknessToNumber(b.thicknessMm))}`
                      : ""}{" "}
                    {c.cm}
                  </p>
                )}
                {/* ТЗ №19 A3 — толщина — ключевой параметр продажи и цены. */}
                {(b.patterns.length === 0
                  ? b.thicknessMm == null
                  : b.patterns.some((p) => p.thicknessMm == null)) && (
                  <p className="mt-1 text-sm font-medium text-warning">
                    {m.thicknessMissingFix}
                  </p>
                )}
                {b.locations.length === 0 ? (
                  // ТЗ №19 E3 — партия без места: складчик не найдёт её по карте.
                  <p className="mt-1 text-sm font-medium text-warning">{m.locMissing}</p>
                ) : (
                  // W1-B — несколько мест партии: строка-сводка, список (и
                  // правка/перенос для склада) — по клику на шеврон.
                  <CollapsibleList
                    className="mt-1"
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
                  <ul className="space-y-2 text-ink-2">
                    {b.locations.map((loc) => (
                      <li key={loc.id}>
                        {/* R2/SK-1: склад (canManageWarehouse) правит локацию
                            инлайн-формой; менеджер/партнёр видят read-only. */}
                        {caps.canManageWarehouse ? (
                          <form
                            action={updateLocation}
                            className="flex flex-wrap items-center gap-1.5"
                          >
                            <input type="hidden" name="locationId" value={loc.id} />
                            <input type="hidden" name="next" value={"/kamen/" + id} />
                            <label className="text-ink-2">{c.locBlock}</label>
                            <input
                              name="block"
                              defaultValue={loc.block}
                              className={inlineInput + " w-16"}
                            />
                            <label className="text-ink-2">{c.locLandmark}</label>
                            <input
                              name="landmark"
                              defaultValue={loc.landmark}
                              className={inlineInput + " w-20"}
                            />
                            <input
                              name="note"
                              defaultValue={loc.note ?? ""}
                              placeholder={m.notePh}
                              className={inlineInput + " w-32"}
                            />
                            {loc.slabsHere !== null && (
                              <span className="text-ink-2">~{m.slabsCount(loc.slabsHere)}</span>
                            )}
                            {loc.areaHereM2 !== null && (
                              <span className="text-ink-2">
                                ≈{m2Fmt.format(Number(loc.areaHereM2))} {c.m2}
                              </span>
                            )}
                            <SubmitButton variant="secondary" size="sm">
                              {c.save}
                            </SubmitButton>
                          </form>
                        ) : (
                          <>
                            {formatLocation(loc.block, loc.landmark, locale)}
                            {loc.slabsHere !== null && <> · ~{m.slabsCount(loc.slabsHere)}</>}
                            {loc.areaHereM2 !== null && (
                              <> · ≈{m2Fmt.format(Number(loc.areaHereM2))} {c.m2}</>
                            )}
                            {loc.note && (
                              <span className="text-ink-2"> ({loc.note})</span>
                            )}
                          </>
                        )}
                        {/* SK-1b (2): перенос количества A→B — только когда у
                            партии есть куда переносить (≥2 локаций). */}
                        {caps.canManageWarehouse && b.locations.length >= 2 && (
                          <MoveQtyForm
                            sourceId={loc.id}
                            others={b.locations
                              .filter((o) => o.id !== loc.id)
                              .map((o) => ({
                                id: o.id,
                                block: o.block,
                                landmark: o.landmark,
                              }))}
                            backTo={"/kamen/" + id}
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
                {caps.canManageWarehouse && (
                  <AddLocationForm batchId={b.id} backTo={"/kamen/" + id} m={m} c={c} />
                )}

                {/* ТЗ №16 B — общее фото партии. СНАРУЖИ блока узоров: именно
                    однородная партия (узоров нет) раньше была «слепой» — ни
                    одного фото. Узор — конкретный рисунок для B2C, партия —
                    как поставка пришла; одно другое не заменяет. */}
                {b.photos.length > 0 && (
                  <div className="mt-3 border-t border-line pt-3">
                    <p className="mb-2 text-xs font-semibold text-gold-deep">
                      {m.batchPhotos}
                    </p>
                    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                      {b.photos.map((ph) => (
                        <li key={ph.id}>
                          <a
                            href={"/api/photo/" + ph.id}
                            target="_blank"
                            rel="noreferrer"
                            className="block"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={"/api/photo/" + ph.id}
                              alt={m.batchPhotos}
                              loading="lazy"
                              className="aspect-square w-full rounded-lg object-cover"
                            />
                          </a>
                          <p className="mt-1 text-[11px] text-ink-2">
                            {formatTashkentDate(ph.takenAt)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* ТЗ №3 — узоры партии с фото (B2C: предложить клиенту узор). */}
                {b.patterns.length > 0 && (() => {
                  // Аудит ТЗ №7 #20 — clamp узор-остатка по свободному остатку партии.
                  const batchFree = batchFreeMap.get(b.id) ?? {
                    slabsFree: null,
                    areaFreeM2: null,
                  };
                  // ТЗ №19 §D — партия = Σ узоров. Расхождение = движения до
                  // учёта по узорам; показываем честно, не прячем.
                  const pats = patternsOfBatch(patternStock, b.id);
                  const sumFree = pats.reduce((acc, p) => acc + p.slabsFree, 0);
                  const unassigned =
                    batchFree.slabsFree === null ? 0 : batchFree.slabsFree - sumFree;
                  // ТЗ №19 §D — «свободно» узора: продажи, выделенные плиты, бой,
                  // брони и образцы узора. Аудит №7 #20 clamp остаётся страховкой
                  // для legacy-расхождения. Один расчёт — и для строки-сводки
                  // (W1-B), и для карточки узора.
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
                            areaSoldM2: ps
                              ? Number(pat.areaM2) - ps.availableAreaM2
                              : Number(pat.areaSoldM2),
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
                  <div className="mt-3 border-t border-line pt-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-gold-deep">
                        {m.patternsInBatch}
                      </p>
                      {/* ТЗ №20 G — пакетная печать: этикетка на каждый узор. */}
                      {caps.canPrintQr && (
                        <Link
                          href={qrPrintHref(b.patterns.map((x) => x.code), "a4")}
                          target="_blank"
                          className={buttonClass("secondary", "sm")}
                        >
                          {m.qrAllPatterns}
                        </Link>
                      )}
                    </div>
                    {unassigned !== 0 && (
                      <p className="mb-2 text-sm text-warning">
                        {m.patternsMismatch(Math.abs(unassigned))}
                      </p>
                    )}
                    {/* W1-B — узоры свёрнуты в строку-сводку; сетка с фото — по
                        клику на шеврон. Один узор — сразу виден, без шеврона. */}
                    <CollapsibleList summary={patternsSummary} count={b.patterns.length}>
                    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {b.patterns.map((pat) => (
                        <li
                          key={pat.id}
                          className="rounded-card border border-line bg-marble p-2"
                        >
                          {pat.photos.length > 0 ? (
                            <>
                              <a
                                href={"/api/photo/" + pat.photos[0].id}
                                target="_blank"
                                rel="noreferrer"
                                className="block"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={"/api/photo/" + pat.photos[0].id}
                                  alt={m.patternAlt(pat.description)}
                                  loading="lazy"
                                  className="mb-1 aspect-square w-full rounded-lg object-cover"
                                />
                              </a>
                              {/* TZ §5.3 — дата съёмки узора + «свежесть». */}
                              <p className="mb-1.5 text-[11px] text-ink-2">
                                {m.photoTaken(formatTashkentDate(pat.photos[0].takenAt))}
                              </p>
                              {isPhotoStale(
                                pat.photos[0].takenAt,
                                now,
                                photoStaleMonths,
                              ) && (
                                <p className="mb-1.5 text-[11px] font-medium text-gold-deep">
                                  {m.maybeRetake}
                                </p>
                              )}
                            </>
                          ) : (
                            <div className="mb-1.5 flex aspect-square w-full items-center justify-center rounded-lg bg-ink/[0.04] text-center text-xs text-ink-2">
                              {m.photoExpected}
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-semibold text-ink">
                              {pat.description}
                            </p>
                            <CodeTag code={pat.code} />
                            {caps.canPrintQr && <QrLink codes={[pat.code]} />}
                            {pat.lengthMm != null && pat.widthMm != null && (
                              <span className="tnum text-xs text-ink-2">
                                {/* W11-A — плиты разных размеров: «280×160, 278×158 см · толщина 2 см». */}
                                {formatPatternGabarit(
                                  pat.lengthMm,
                                  pat.widthMm,
                                  thicknessToNumber(pat.thicknessMm),
                                  slabSizesFromJson(pat.slabSizes),
                                  locale,
                                )}
                                {/* ТЗ №22 B4 — узор приняли без толщины. */}
                                {pat.thicknessMm == null ? ` · ${m.thicknessNotSet}` : ""}
                              </span>
                            )}
                            {/* ТЗ №3 §2 — статус подгруппы (из остатка): узор
                                может быть продан, пока в партии есть другие. */}
                            {(() => {
                              // ТЗ №19 — статус по ЕДИНОМУ остатку узора (продажи +
                              // выделенные плиты + бой), а не только по продажам.
                              const ps = patternStock.get(pat.id);
                              const st = patternStatus({
                                slabsCount: pat.slabsCount,
                                slabsSold: ps ? pat.slabsCount - ps.slabsFree : pat.slabsSold,
                                areaM2: Number(pat.areaM2),
                                areaSoldM2: ps
                                  ? Number(pat.areaM2) - ps.areaFreeM2
                                  : Number(pat.areaSoldM2),
                              });
                              const variant =
                                st === "AVAILABLE"
                                  ? "success"
                                  : st === "PARTIAL"
                                    ? "warning"
                                    : "neutral";
                              return (
                                <Badge variant={variant}>
                                  {m.patternStatus[st]}
                                </Badge>
                              );
                            })()}
                          </div>
                          {(() => {
                            // «Свободно» узора — посчитано выше (clampedById).
                            const ps = patternStock.get(pat.id);
                            const clamped = clampedById.get(pat.id)!;
                            return (
                              <>
                                <p className="tnum text-xs text-ink-2">
                                  {pat.thicknessMm !== null ? (
                                    <>{formatThickness(thicknessToNumber(pat.thicknessMm))} {c.cm} · </>
                                  ) : (
                                    <>{m.thicknessNotSet} · </>
                                  )}
                                  {m.freeSlabs(clamped.slabsRemaining)} ·{" "}
                                  {m2Fmt.format(clamped.areaRemainingM2)} {c.m2}
                                </p>
                                {ps && (
                                  <p className="text-xs text-ink-2">
                                    {formatLocationsShort(ps.locations, locale)}
                                  </p>
                                )}
                              </>
                            );
                          })()}
                          {pat.slabsSold > 0 && (
                            <p className="tnum text-xs text-ink-2">
                              {m.soldOf(pat.slabsSold, pat.slabsCount)}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                    </CollapsibleList>
                  </div>
                  );
                })()}
              </li>
            ))}
          </ul>
        )}
      </Card>
      )}

      {/* 6. Фото — вечное хранение + дата съёмки и «свежесть» (TZ §5.3) */}
      <Card className="mt-4">
        <h2 className="text-base font-semibold text-ink">{m.photosTitle}</h2>
        {photoItems.length === 0 ? (
          <p className="mt-2 text-sm text-ink-2">{m.noPhotos}</p>
        ) : (
          <>
            {/* Клиентский лайтбокс: клик по миниатюре → фото во весь экран.
                Миниатюры и прокси /api/photo/[id] — без изменений. */}
            <PhotoLightbox photos={photoItems} />
          </>
        )}
      </Card>

      {/* 7. Запросить фото — по каждой локации, либо по партии целиком */}
      {/* R2: запрос фото — только роли с canRequestPhoto (OWNER/MANAGER). */}
      {caps.canRequestPhoto && st.batches.length > 0 && (
        <Card className="mt-4 scroll-mt-4" id="photo-request">
          <h2 className="text-base font-semibold text-ink">{m.requestPhoto}</h2>
          <ul className="mt-2 space-y-2">
            {st.batches.map((b) => (
              <li key={b.id} className="text-sm">
                <div className="text-ink-2">
                  {m.batchFromCap(formatTashkentDate(b.arrivedAt))}
                </div>
                {b.locations.length === 0 ? (
                  <form action={requestPhoto} className="mt-1">
                    <input type="hidden" name="batchId" value={b.id} />
                    <input type="hidden" name="next" value={"/kamen/" + id} />
                    <SubmitButton variant="secondary" size="sm">
                      <CameraIcon width={16} height={16} />
                      {m.requestPhoto}
                    </SubmitButton>
                  </form>
                ) : (
                  <ul className="mt-1 space-y-1">
                    {b.locations.map((loc) => (
                      <li key={loc.id}>
                        <form
                          action={requestPhoto}
                          className="flex flex-wrap items-center gap-2"
                        >
                          <input type="hidden" name="batchId" value={b.id} />
                          <input
                            type="hidden"
                            name="batchLocationId"
                            value={loc.id}
                          />
                          <input type="hidden" name="next" value={"/kamen/" + id} />
                          <span className="text-ink-2">
                            {formatLocation(loc.block, loc.landmark, locale)}
                          </span>
                          <SubmitButton variant="secondary" size="sm">
                            <CameraIcon width={16} height={16} />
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
        </Card>
      )}

      {/* 8. Запросить объём (A1, TZ §6.8) — партнёрский флоу. Только PARTNER
          (requestsRouteToManager): OWNER/MANAGER продают напрямую. Каждый запрос
          → Lead(NEW) для менеджера, «ни один интерес не теряется» (§6.8.5). */}
      {caps.requestsRouteToManager && (
        <Card className="mt-4">
          <h2 className="text-base font-semibold text-ink">{m.reqVolTitle}</h2>
          <p className="mt-1 text-sm text-ink-2">
            {m.reqVolBody}
          </p>
          <form action={requestLead} className="mt-3 flex flex-col gap-3">
            <input type="hidden" name="stoneTypeId" value={st.id} />
            <input type="hidden" name="next" value={"/kamen/" + id} />
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-sm text-ink-2">{m.slabsLabel}</label>
              <input
                name="requestedSlabs"
                inputMode="numeric"
                placeholder={m.egSlabs}
                className={inlineInput + " w-24"}
              />
              <label className="text-sm text-ink-2">{c.m2}</label>
              <input
                name="requestedAreaM2"
                inputMode="decimal"
                placeholder={m.egArea}
                className={inlineInput + " w-24"}
              />
            </div>
            <input
              name="contact"
              placeholder={m.contactPh}
              className={inlineInput + " w-full sm:max-w-sm"}
            />
            <textarea
              name="note"
              placeholder={m.reqNotePh}
              rows={2}
              className={inlineInput + " w-full sm:max-w-sm"}
            />
            <SubmitButton variant="secondary" size="sm" className="w-full sm:w-auto">
              {m.sendRequest}
            </SubmitButton>
          </form>
        </Card>
      )}
    </main>
  );
}
