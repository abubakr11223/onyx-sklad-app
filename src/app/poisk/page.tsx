// S1-E — «Поиск камня» (TZ §5.2, §6.5). Server component; formalar — server action (pending holati bilan).
// BATCH-B (perf): butun ombor xotiraga tortilmaydi —
//   • partiya erkin qoldig'i SQL agregatlaridan hisoblanadi (batch-remainders.ts);
//   • gabarit-qidiruv AVAILABLE boy indeksi bo'yicha SQL'da filtrlanadi (JS emas);
//   • vidlar ro'yxati PAGE_SIZE + `?after=<name>` kursor bilan chegaralanadi.
// «В наличии» sonlari o'zgarmaydi — formula (inventory.ts §3) aynan o'sha, faqat
// kirishlari row-fetch o'rniga agregat (par.: src/tests/batch-remainders.test.ts).
//
// W2-A: vidlar sahifasining BUTUN olinishi (so'rov + agregatlar + «наличие»
// filtri + kursor) src/lib/poisk-query.ts ga ko'chirildi — sabab pastda,
// fetchPoiskTypesPage chaqirig'i ustidagi izohda.
//
// W5-A (§3 / §4.6 / §5.2): aniq qoldiq va lokatsiya — faqat
// canSeeExactRemainder (OWNER/MANAGER/WAREHOUSE). PARTNER ko'radi faqat
// neytral «В наличии / Нет в наличии» (kamen/[id] L868–876 va /q pattern).
// Xodimga vid kartochkasida BatchLocation[] ham chiqadi (multi-loc compact).
//
// CHEGARALAR (halol ro'yxat — yuqoridagi «xotiraga tortilmaydi» MUTLAQ emas):
//   • sahifadagi har bir vid uchun `batches` select'ida `where` ham, `take` ham
//     YO'Q — ya'ni butun sahifa vidlarining BARCHA partiya qatorlari o'qiladi,
//     har biriga korrelyatsiyalangan `_count.patterns` bilan. Ko'p partiyali
//     vidda bu chegarasiz o'sadi; to'g'ri yechim — alohida agregat (hali
//     qilinmagan).
//   • naliche filtri JS'da qolgani uchun bo'sh so'rovda modul sahifa to'lguncha
//     bo'laklab o'qiydi: odatdagi holatda AYNAN bitta so'rov (bugungidek), lekin
//     ko'p vid «нет в наличии» bo'lsa POISK_MAX_SCAN_ROWS (1000) xom qatorgacha.
//     Chegara urilsa natija to'liq emas va bu foydalanuvchiga aytiladi.
//   • boy/qoldiq (W6-A2): SQL ORDER BY boundingAreaMm2 (=L×W) + take MAX+1,
//     so'ng rankAndCapFittingPieces (id tie-break + cap). Unbounded fetch YO'Q.
import SpecFilterChips from "@/components/SpecFilterChips";
import { parseApplicationParam, parseTagParam } from "@/lib/stone-specs";
import { redirect } from "next/navigation";
import AiSearchBox from "@/components/public/AiSearchBox";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import qrPrint from "@/i18n/qr-print";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { CUTTING_MARGIN_MM } from "@/lib/inventory";
import { POISK_SIZE_MAX_ROWS } from "@/lib/poisk-size-fit";
import {
  piecesWhere,
  slabsWhere,
  batchesPlateWhere,
  showroomPiecesWhere,
  showroomSlabsWhere,
  sizeSearchHits,
  plateFitStoneTypeIds,
  formatSizeHitLine,
  formatHitQty,
  type SizeSearchFree,
} from "@/lib/poisk-search";
import {
  fetchPoiskTypesPage,
  rankAndCapFittingPieces,
  loadBatchAvailability,
  typeFormatSummary,
  formatTypeFormatsCompact,
  formatTypeFormatsLine,
  formatUnassignedLine,
  reconcileTypeWithPatterns,
} from "@/lib/poisk-query";
import { loadPatternStock } from "@/lib/pattern-stock";
import { formatLowStockShort, loadLowStock } from "@/lib/min-stock";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import { DisclosureChevron, SearchIcon, summaryClass } from "@/components/ui/Icons";
import PageHeader from "@/components/ui/PageHeader";
import InfoHint from "@/components/InfoHint";
import { ListRow, ListSection } from "@/components/ui/List";
import { ROWS, SEARCH_INPUT, SearchGlyph, Section } from "@/app/kamen/_ui/ios-blocks";
import { formatThickness, thicknessToNumber } from "@/lib/dimensions";
import { formatLocation } from "@/lib/locations";
import {
  findByCode,
  normalizeStoneCode,
  staffCardHref,
  stoneCodeKindLabel,
} from "@/lib/stone-code";
import { qrPrintHref } from "@/lib/qr";
import type { Locale } from "@/lib/i18n/locale";
import { getLocale } from "@/lib/i18n/server";
import poisk from "@/i18n/poisk";
import common from "@/i18n/common";
import { isDescribeMode } from "@/lib/poisk-describe";
import { poiskPhotoSearch, poiskSearch, poiskTextSearch } from "./actions";
import DescribeResults from "./DescribeResults";
import ShapeFitResults from "./ShapeFitResults";
import OrderShapeField from "./OrderShapeField";
import { parseOrderShapeParam, parseShownShapeFits } from "@/lib/poisk-shape";
import shapeDict from "@/i18n/shape";
import NeedsCheckList from "./NeedsCheckList";
import PhotoThumb from "./PhotoThumb";
import { pageSizeFor } from "@/lib/device";

export async function generateMetadata(): Promise<Metadata> {
  return { title: poisk[await getLocale()].metaTitle };
}

// Qidiruv har doim joriy DB holatini ko'rsatishi kerak.
export const dynamic = "force-dynamic";

/** Bitta sahifada ko'rsatiladigan vidlar soni (qolgani «Показать ещё» orqali). */
const PAGE_SIZE = 30;
/** §6.5 — max offcuts shown; SQL take = MAX + 1 (probe for cap notice). */
// ТЗ №20 I — тот же предел у каталога (poisk-size-fit.ts).
const MAX_POISK_PIECES = POISK_SIZE_MAX_ROWS;
/** Boy/qoldiq blokida BIR marta ko'rsatiladigan qator soni («Показать ещё» qadami).
 *  Vidlar (30) dan kichik: qoldiq kartochkasi 3 qatorli va bu blok «предложить
 *  первыми» — menejerga avval eng kichik bir nechtasi kerak, butun dumi emas. */
const PIECES_PAGE_SIZE = 20;

/** Vid kartochkasida bir qatorda ko'rsatiladigan unikal lokatsiyalar (keyin «и ещё N»). */
const TYPE_LOCATIONS_MAX = 3;

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

type ParamValue = string | string[] | undefined;

function firstParam(v: ParamValue): string {
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

/** Bitta gabarit maydonining tahlili — foydalanuvchiga qaytarish uchun `raw` ham. */
type DimInput = {
  /** Foydalanuvchi kiritgani (trim qilingan). */
  raw: string;
  /** Qidiruvda ISHLATILGAN qiymat; null → yaroqsiz yoki bo'sh. */
  mm: number | null;
  /** `raw` sonli, lekin aynan `mm` emas: «120.5»→120, «12abc»→12, «012»→12. */
  coerced: boolean;
};

/** parseInt semantikasi ATAYIN saqlangan (xatti-harakat o'zgarmaydi) — yangisi
 *  faqat shu: nima bo'lganini chaqiruvchiga aytadi, jimgina yutmaydi. */
function parseDim(v: ParamValue): DimInput {
  const raw = firstParam(v);
  if (!raw) return { raw, mm: null, coerced: false };
  const n = Number.parseInt(raw, 10);
  const mm = Number.isFinite(n) && n > 0 ? n : null;
  return { raw, mm, coerced: mm !== null && String(mm) !== raw };
}

/** «Показать ещё» bilan ochilgan qoldiqlar soni (`?pn=`). Chegara — SQL cap. */
function parseShownPieces(v: ParamValue): number {
  const n = Number.parseInt(firstParam(v), 10);
  if (!Number.isFinite(n) || n <= 0) return PIECES_PAGE_SIZE;
  return Math.min(n, MAX_POISK_PIECES);
}

/** q/l/w + IKKALA «Показать ещё» holatini saqlab havola quradi.
 *  `after` — vidlar keyset kursori, `pn` — ochilgan qoldiqlar soni. Ikkalasi bir
 *  havolada ham yuriladi: bloklar mustaqil, biri ikkinchisini nolga qaytarmasin. */
function buildHref(base: {
  q: string;
  l: number | null;
  w: number | null;
  after?: string | null;
  pn?: number | null;
  /** Тендер T-20 — форма заказа (?fs=). */
  fs?: string;
  hash?: string;
  /** Тендер ТЗ T-03 — тег / применение. */
  tag?: string;
  app?: string;
}): string {
  const sp = new URLSearchParams();
  if (base.q) sp.set("q", base.q);
  if (base.l !== null) sp.set("l", String(base.l));
  if (base.w !== null) sp.set("w", String(base.w));
  if (base.tag) sp.set("tag", base.tag);
  if (base.app) sp.set("app", base.app);
  if (base.after) sp.set("after", base.after);
  if (base.pn) sp.set("pn", String(base.pn));
  if (base.fs) sp.set("fs", base.fs);
  return "/poisk?" + sp.toString() + (base.hash ?? "");
}

/**
 * W5-A — BatchLocation[] ni vid kartochkasiga yig'ish (kompakt).
 * • Unikal (block, landmark) juftliklari (bir joy bir nechta partiyada bo'lishi mumkin).
 * • Har bir joy: «Блок А, ор. 2» — kamen kartochkasi bilan bir xil leksika.
 * • 3 tadan ortiq bo'lsa: dastlabki 3 + «и ещё N» (kartochkani shishirmaslik).
 * Bo'sh ro'yxat → null (UI qatorni chizmaydi).
 *
 * Export — unit-test uchun (page.tsx Next module; test faqat sof funksiyani oladi).
 */
export function formatTypeLocations(
  locs: ReadonlyArray<{ block: string; landmark: string }>,
  maxPoints: number = TYPE_LOCATIONS_MAX,
  locale: Locale = "ru",
): string | null {
  const seen = new Set<string>();
  const unique: Array<{ block: string; landmark: string }> = [];
  for (const loc of locs) {
    const key = `${loc.block}\0${loc.landmark}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push({ block: loc.block, landmark: loc.landmark });
  }
  if (unique.length === 0) return null;

  const labels = unique.map((l) => formatLocation(l.block, l.landmark, locale));
  if (labels.length <= maxPoints) return labels.join(" · ");
  const rest = labels.length - maxPoints;
  return `${labels.slice(0, maxPoints).join(" · ")} · ${poisk[locale].andMore(rest)}`;
}

/**
 * W3-T4 — толщина в /poisk: Prisma отдаёт `thicknessMm` как Decimal
 * (NUMERIC(5,1)), а `formatThickness` ждёт number — без перевода любая
 * толщина рисовалась как «—». Единая точка перевода Decimal → число → текст,
 * чтобы баг не вернулся в новой строке разметки.
 *
 * Export — для unit-теста (page.tsx Next module; тест берёт чистую функцию).
 */
export function formatThicknessCm(
  v: { toString(): string } | number | null | undefined,
): string {
  return formatThickness(thicknessToNumber(v));
}

/** Обычный поиск: название / порода / цвет / код + размер. */
function SearchForm({
  m,
  q,
  lenDim,
  widDim,
  fs,
  tag = "",
  app = "",
}: {
  m: (typeof poisk)[Locale];
  q: string;
  lenDim: DimInput;
  widDim: DimInput;
  fs: string;
  tag?: string;
  app?: string;
}) {
  // F2-A (iOS): поиск — белая «пилюля», размер — строка из двух полей в
  // белом блоке, «Найти» — крупная кнопка. Имена полей прежние (q, l, w).
  return (
    <form action={poiskSearch} role="search" className="mb-6 flex max-w-[760px] flex-col gap-3">
      {/* Тендер ТЗ T-03 — выбранные чипы тега/применения переживают новый поиск. */}
      {tag && <input type="hidden" name="tag" value={tag} />}
      {app && <input type="hidden" name="app" value={app} />}
      <div className="relative">
        <SearchGlyph />
        <input
          id="q"
          name="q"
          type="search"
          inputMode="search"
          enterKeyHint="search"
          defaultValue={q}
          placeholder={m.qPlaceholder}
          aria-label={m.qLabel}
          autoComplete="off"
          className={SEARCH_INPUT}
        />
      </div>

      <fieldset className="min-w-0">
        <legend className="flex w-full items-center justify-between px-4 pb-1 text-[15px] font-semibold text-ink-2">
          {m.sizeLegend}
          <InfoHint text={m.marginHint(CUTTING_MARGIN_MM)} className="-my-2 -me-2.5 font-normal desk:-me-1" />
        </legend>
        <div className="flex items-center rounded-card bg-marble">
          <input
            name="l"
            type="text"
            inputMode="numeric"
            // Yaroqli bo'lsa — qidiruvda ISHLATILGAN son (maydon o'zini
            // tuzatadi), yaroqsiz bo'lsa — kiritilgani (tuzatib bo'lsin).
            defaultValue={lenDim.mm ?? lenDim.raw}
            placeholder={m.dimLength}
            aria-label={m.dimLength}
            autoComplete="off"
            className="tnum min-h-12 min-w-0 flex-1 bg-transparent px-4 text-[17px] text-ink placeholder:text-ink-3 focus:outline-none desk:min-h-11 desk:text-[15px]"
          />
          <span aria-hidden="true" className="text-[17px] text-ink-3">
            ×
          </span>
          <input
            name="w"
            type="text"
            inputMode="numeric"
            defaultValue={widDim.mm ?? widDim.raw}
            placeholder={m.dimWidth}
            aria-label={m.dimWidth}
            autoComplete="off"
            className="tnum min-h-12 min-w-0 flex-1 bg-transparent px-4 text-[17px] text-ink placeholder:text-ink-3 focus:outline-none desk:min-h-11 desk:text-[15px]"
          />
        </div>
      </fieldset>

      <OrderShapeField initial={fs} />

      <SubmitButton size="lg" className="w-full md:w-auto md:self-start md:px-10">
        <SearchIcon className="h-5 w-5" />
        {m.find}
      </SubmitButton>
    </form>
  );
}

/** F2-A — «Поиск по описанию / по фото» свёрнут в строку (как в каталоге). */
function AiDisclosure({
  m,
  open,
  children,
}: {
  m: (typeof poisk)[Locale];
  open: boolean;
  children: ReactNode;
}) {
  return (
    <details open={open || undefined} className="mb-6 max-w-[760px] rounded-card bg-marble">
      <summary className={`${summaryClass} min-h-11 justify-between px-4 py-3 text-[17px] text-ink`}>
        {m.aiOpen}
        <DisclosureChevron />
      </summary>
      {children}
    </details>
  );
}

export default async function PoiskPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, ParamValue>>;
}) {
  // §3 / §4.6 — aniq qoldiq va lokatsiya faqat canSeeExactRemainder.
  // /q: isStaff = caps.canSeeExactRemainder; /kamen: !caps.canSeeExactRemainder → «В наличии».
  const [params, caps, locale] = await Promise.all([searchParams, getCapabilities(), getLocale()]);
  const m = poisk[locale];
  const c = common[locale];
  // ТЗ №20 L (§13.2) — партнёр ищет в каталоге (requestsRouteToManager = PARTNER).
  if (caps.requestsRouteToManager) redirect("/katalog");
  const canSeeExact = caps.canSeeExactRemainder;

  const q = firstParam(params.q);
  const lenDim = parseDim(params.l);
  const widDim = parseDim(params.w);
  const lenMm = lenDim.mm;
  const widMm = widDim.mm;
  const hasDims = lenMm !== null && widMm !== null;
  const after = firstParam(params.after);
  const shownPieces = parseShownPieces(params.pn);
  // Тендер T-20 — форма заказа (?fs=): отдельный блок «Под форму заказа».
  const fs = firstParam(params.fs);
  const orderShape = fs ? parseOrderShapeParam(fs) : null;
  const shownFits = parseShownShapeFits(firstParam(params.fsn));
  // Тендер ТЗ T-03 — фильтр видов по тегу и применению.
  const specTag = parseTagParam(params.tag);
  const specApp = parseApplicationParam(params.app);

  // U1-B — два особых ответа на этой же странице (обычный поиск не считаем):
  //  • ?ai=… / ?aiPhoto=… — «Поиск по описанию» / «Найти по фото»;
  //  • ?check=1 — всё, что помечено «требует проверки» (плитка главной).
  const describeMode = isDescribeMode(params);
  const checkMode = !describeMode && firstParam(params.check) === "1" && canSeeExact;
  if (describeMode || checkMode) {
    return (
      <main className="mx-auto w-full max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
        <PageHeader title={m.title} />
        {/* Ответ — сразу под полем запроса (на телефоне без прокрутки);
            обычная форма — по «Сбросить» / «Весь поиск». */}
        {describeMode ? (
          <>
            <AiDisclosure m={m} open>
              <AiSearchBox
                labels={m.ai}
                defaultQuery={firstParam(params.ai)}
                textAction={poiskTextSearch}
                photoAction={poiskPhotoSearch}
              />
            </AiDisclosure>
            <DescribeResults sp={params} locale={locale} />
          </>
        ) : (
          <NeedsCheckList locale={locale} />
        )}
      </main>
    );
  }

  // Kiritilgan, lekin ishlatib bo'lmagan o'lcham JIMGINA yutilmasin: ilgari
  // faqat `l` (yoki «abc», «0») kiritilsa butun boy/qoldiq bloki hech qanday
  // izohsiz yo'qolardi — foydalanuvchi buni «omborda yo'q» deb o'qiydi.
  const dimNotes: string[] = [];
  for (const [label, d] of [
    [m.dimLength, lenDim],
    [m.dimWidth, widDim],
  ] as const) {
    if (d.raw && d.mm === null) {
      dimNotes.push(m.dimBad(label, d.raw));
    } else if (d.coerced && d.mm !== null) {
      dimNotes.push(m.dimCoerced(label, d.raw, d.mm));
    }
  }
  if (!hasDims && (lenMm !== null || widMm !== null)) {
    dimNotes.push(m.dimNeedBoth);
  }
  // TG-B1: fotozapros natijasi — redirect'dan qaytgan ?photo=ok/?photoErr
  // bayroqlarini FlashToaster (layout) toast qilib ko'rsatadi va URL'dan tozalaydi.

  // ── Vidlar: chegaralangan sahifa. W2-A — sahifalash, agregatlar va «наличие»
  // filtri endi BITTA joyda: fetchPoiskTypesPage (src/lib/poisk-query.ts).
  //
  // NEGA ko'chirildi (bu sahifadagi XATOning o'zi): ilgari SQL `take: PAGE_SIZE + 1`
  // filtrdan OLDIN ishlardi, «наличие» filtri esa (`types.filter(hasAvailability)`)
  // keyin — JS'da. Natijada bo'sh so'rov + o'lchamsiz holatda 30 ta o'rniga bir
  // nechta (yoki nol) qator chiqar, «Показать ещё» esa baribir turardi —
  // «Ничего не найдено.» + «Показать ещё» yolg'on juftligi. Modul sahifa
  // TO'LGUNCHA o'qiydi (qattiq chegara: POISK_MAX_SCAN_ROWS xom qator), kursorni
  // esa o'qilgan OXIRGI xom qatorda qoldiradi — shuning uchun qator na tushib
  // qoladi, na takrorlanadi.
  //
  // Modul invarianti: `nextCursor !== null` ⟺ «yana bor». Bu yerda «Показать ещё»
  // aynan `nextCursor`ga qarab chiziladi (pastda), demak havola hech qachon
  // «o'lik» bo'lmaydi. `q` yoki gabarit berilganda filtr QO'LLANMAYDI — xatti-
  // harakat bugungidek qoladi.
  // ТЗ №20 G (§8.1) — запрос похож на код ONX-… → точное совпадение по коду
  // (вид / партия / узор / плита / бой). Вид с этим кодом попадёт и в список
  // ниже (materialWhere → codeWhere); здесь — прямая карточка находки.
  const queryCode = !after ? normalizeStoneCode(q) : null;
  const [typesPage, codeHit, tagOptions] = await Promise.all([
    fetchPoiskTypesPage(db, {
      q,
      hasDims,
      after,
      // Телефон: карточка вида с фото высокая — первая страница короче.
      pageSize: await pageSizeFor(PAGE_SIZE, 12),
      spec: { tag: specTag, app: specApp },
    }),
    queryCode ? findByCode(db, queryCode) : Promise.resolve(null),
    db.tag
      .findMany({
        where: { stoneTypes: { some: { stoneType: { isArchived: false } } } },
        orderBy: { name: "asc" },
        select: { name: true },
        take: 200,
      })
      .catch(() => [] as { name: string }[]),
  ]);
  const codeHitName = codeHit
    ? ((
        await db.stoneType.findUnique({
          where: { id: codeHit.stoneTypeId },
          select: { name: true },
        })
      )?.name ?? null)
    : null;
  const visibleTypes = typesPage.types;
  const nextCursor = typesPage.nextCursor;
  // Skan chegarasi sahifa to'lmasdan tugadi VA kursordan keyin hali xom qatorlar
  // bor → ro'yxat TO'LIQ EMAS, buni foydalanuvchi bilishi shart (jimgina
  // yutilmaydi). Muhim nuance: `truncated && nextCursor === null` — bu aslida
  // TO'LIQ natija (skan jadval oxiriga aynan chegarada yetgan, keyin hech narsa
  // qolmagan), shuning uchun u ogohlantirish EMAS, oddiy «Ничего не найдено.».
  const typesIncomplete = typesPage.truncated && nextCursor !== null;

  // TZ §5.2 / §6.5: gabarit berilganda AVVAL boy va qoldiqlar.
  // Filtr SQL'da (status + bounding + material) — pieceFitsRequest OR.
  //
  // W6-A2 ranking: SQL `ORDER BY boundingAreaMm2 ASC, id ASC` + `take: MAX+1`
  // (generated = L×W — display kaliti bilan bir xil). So'ng
  // rankAndCapFittingPieces: xuddi shu kalit + id, cap probe.
  // OLD: areaM2 pre-cap (noto'g'ri kalit) yoki unbounded full match fetch.
  const needMax = hasDims ? Math.max(lenMm, widMm) + CUTTING_MARGIN_MM : 0;
  const needMin = hasDims ? Math.min(lenMm, widMm) + CUTTING_MARGIN_MM : 0;

  // Parallel: boy/qoldiq + (faqat xodim) sahifa vidlarining BatchLocation[].
  // poisk-query.ts GA TEGMAYMIZ — lokatsiya presentation-layer so'rovi.
  const batchIdsForLocs =
    canSeeExact && visibleTypes.length > 0
      ? visibleTypes.flatMap((t) => t.st.batches.map((b) => b.id))
      : [];
  const batchToStoneId = new Map<string, string>();
  if (canSeeExact) {
    for (const t of visibleTypes) {
      for (const b of t.st.batches) batchToStoneId.set(b.id, t.st.id);
    }
  }

  type FittingPieceRow = {
    id: string;
    kind: string;
    needsCheck: boolean;
    boundingLengthMm: number;
    boundingWidthMm: number;
    thicknessMm: { toString(): string } | number | null;
    areaM2: { toString(): string } | null;
    block: string;
    landmark: string;
    stoneType: { name: string };
  };

  type FittingSlabRow = {
    id: string;
    label: string;
    lengthMm: number | null;
    widthMm: number | null;
    thicknessMm: { toString(): string } | number | null;
    areaM2: { toString(): string } | null;
    block: string;
    landmark: string;
    stoneType: { id: string; name: string };
  };
  type FittingBatchRow = {
    id: string;
    lengthMm: number | null;
    widthMm: number | null;
    thicknessMm: { toString(): string } | number | null;
    arrivedAt: Date;
    slabsTotal: number | null;
    areaTotalM2: { toString(): string } | null;
    slabsAdjusted: number;
    areaAdjustedM2: { toString(): string };
    slabsSoldDirect: number;
    areaSoldDirectM2: { toString(): string };
    stoneType: { id: string; name: string };
    patterns: Array<{
      id: string;
      lengthMm: number | null;
      widthMm: number | null;
      thicknessMm: { toString(): string } | number | null;
      description: string;
    }>;
    locations: Array<{
      block: string;
      landmark: string;
      slabsHere: number | null;
      batchPatternId: string | null;
    }>;
  };

  const [
    fittingPiecesMatched,
    fittingSlabsMatched,
    fittingBatchesMatched,
    batchLocs,
    showroomPiecesMatched,
    showroomSlabsMatched,
  ] =
    await Promise.all([
      hasDims
        ? (db.piece.findMany({
            where: piecesWhere(q, needMax, needMin),
            select: {
              id: true,
              kind: true,
              needsCheck: true,
              boundingLengthMm: true,
              boundingWidthMm: true,
              thicknessMm: true,
              areaM2: true,
              block: true,
              landmark: true,
              stoneType: { select: { name: true } },
            },
            orderBy: [{ boundingAreaMm2: "asc" }, { id: "asc" }],
            take: MAX_POISK_PIECES + 1,
          }) as Promise<FittingPieceRow[]>)
        : Promise.resolve([] as FittingPieceRow[]),
      // ТЗ №12: целые плиты под размер (именованные Slab).
      hasDims
        ? (db.slab.findMany({
            where: slabsWhere(q, needMax, needMin),
            select: {
              id: true,
              label: true,
              lengthMm: true,
              widthMm: true,
              thicknessMm: true,
              areaM2: true,
              block: true,
              landmark: true,
              stoneType: { select: { id: true, name: true } },
            },
            orderBy: [{ lengthMm: "asc" }, { widthMm: "asc" }, { id: "asc" }],
            take: MAX_POISK_PIECES + 1,
          }) as Promise<FittingSlabRow[]>)
        : Promise.resolve([] as FittingSlabRow[]),
      // ТЗ №12: партии с форматом плиты L×W (Batch / Pattern).
      hasDims
        ? (db.batch.findMany({
            where: batchesPlateWhere(q, needMax, needMin),
            select: {
              id: true,
              lengthMm: true,
              widthMm: true,
              thicknessMm: true,
              arrivedAt: true,
              slabsTotal: true,
              areaTotalM2: true,
              // ТЗ №19 C2: свободно однородной партии — та же формула §3.
              slabsAdjusted: true,
              areaAdjustedM2: true,
              slabsSoldDirect: true,
              areaSoldDirectM2: true,
              stoneType: { select: { id: true, name: true } },
              patterns: {
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                select: {
                  id: true,
                  lengthMm: true,
                  widthMm: true,
                  thicknessMm: true,
                  description: true,
                },
              },
              // E3: «Блок A1» / «локация не указана» в строке выдачи.
              locations: {
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                select: {
                  block: true,
                  landmark: true,
                  slabsHere: true,
                  batchPatternId: true,
                },
              },
            },
            orderBy: [{ arrivedAt: "desc" }],
            take: MAX_POISK_PIECES + 1,
          }) as Promise<FittingBatchRow[]>)
        : Promise.resolve([] as FittingBatchRow[]),
      batchIdsForLocs.length > 0
        ? db.batchLocation.findMany({
            where: { batchId: { in: batchIdsForLocs } },
            select: { batchId: true, block: true, landmark: true },
            orderBy: [{ block: "asc" }, { landmark: "asc" }],
          })
        : Promise.resolve(
            [] as Array<{ batchId: string; block: string; landmark: string }>,
          ),
      // TZ №15: showroom matches — separate list, not ordinary free stock.
      hasDims
        ? db.piece.findMany({
            where: showroomPiecesWhere(q, needMax, needMin),
            select: {
              id: true,
              kind: true,
              boundingLengthMm: true,
              boundingWidthMm: true,
              block: true,
              landmark: true,
              stoneType: { select: { name: true } },
            },
            orderBy: [{ boundingAreaMm2: "asc" }, { id: "asc" }],
            take: 50,
          })
        : Promise.resolve([] as Array<{
            id: string;
            kind: string;
            boundingLengthMm: number;
            boundingWidthMm: number;
            block: string;
            landmark: string;
            stoneType: { name: string };
          }>),
      hasDims
        ? db.slab.findMany({
            where: showroomSlabsWhere(q, needMax, needMin),
            select: {
              id: true,
              label: true,
              lengthMm: true,
              widthMm: true,
              block: true,
              landmark: true,
              stoneType: { select: { name: true } },
            },
            orderBy: [{ lengthMm: "asc" }, { widthMm: "asc" }, { id: "asc" }],
            take: 50,
          })
        : Promise.resolve([] as Array<{
            id: string;
            label: string;
            lengthMm: number | null;
            widthMm: number | null;
            block: string;
            landmark: string;
            stoneType: { name: string };
          }>),
    ]);

  const slabsCapped = fittingSlabsMatched.length > MAX_POISK_PIECES;
  const fittingSlabs = slabsCapped
    ? fittingSlabsMatched.slice(0, MAX_POISK_PIECES)
    : fittingSlabsMatched;
  const batchesCapped = fittingBatchesMatched.length > MAX_POISK_PIECES;
  const fittingBatches = batchesCapped
    ? fittingBatchesMatched.slice(0, MAX_POISK_PIECES)
    : fittingBatchesMatched;

  // ── ТЗ №19 C2/C3 — остаток УЗОРА (pattern-stock.ts — единственный расчёт).
  // Один loadPatternStock на всю страницу: партии с узорами из видимых карточек
  // (строки по форматам) + подошедшие по размеру. Однородные подошедшие —
  // loadBatchAvailability (формула партии §3 − брони). Только canSeeExact:
  // PARTNER чисел не видит, подбор узора по размеру идёт по габариту из select'а.
  const formattedPatternBatch = (b: FittingBatchRow) =>
    b.patterns.some((p) => p.lengthMm !== null && p.widthMm !== null);
  const patternBatchIds = canSeeExact
    ? [
        ...new Set([
          ...visibleTypes.flatMap((t) =>
            t.st.batches.filter((b) => b._count.patterns > 0).map((b) => b.id),
          ),
          ...fittingBatches.filter((b) => b.patterns.length > 0).map((b) => b.id),
        ]),
      ]
    : [];
  const [patternStock, homogeneousFree, lowStockItems, coverPhotos] = await Promise.all([
    loadPatternStock(db, patternBatchIds),
    canSeeExact
      ? loadBatchAvailability(
          db,
          fittingBatches.filter((b) => !formattedPatternBatch(b)),
        )
      : Promise.resolve(null),
    // ТЗ №20 C — пометка «мало»: вид ниже «Минимального остатка» (тот же расчёт,
    // что сигнал владельцу). Партнёру — нет (остатки ему не показываем).
    canSeeExact
      ? loadLowStock(
          db,
          visibleTypes.map((t) => t.st.id),
        ).catch(() => [])
      : Promise.resolve([]),
    // ТЗ №20 §8 — миниатюра вида в результатах: последнее фото камня (вид /
    // плита / бой). Только чтение id — картинку отдаёт /api/photo/[id].
    visibleTypes.length > 0
      ? db.photo
          .findMany({
            where: {
              stoneTypeId: { in: visibleTypes.map((t) => t.st.id) },
              kind: { in: ["SAMPLE", "SLAB", "PIECE"] },
            },
            select: { id: true, stoneTypeId: true },
            orderBy: [{ stoneTypeId: "asc" }, { takenAt: "desc" }],
            distinct: ["stoneTypeId"],
          })
          .catch(() => [])
      : Promise.resolve([] as { id: string; stoneTypeId: string | null }[]),
  ]);
  const coverPhotoById = new Map(
    coverPhotos.flatMap((ph) => (ph.stoneTypeId ? [[ph.stoneTypeId, ph.id] as const] : [])),
  );
  const lowStockById = new Map(lowStockItems.map((x) => [x.stoneTypeId, x]));
  const patternFree = canSeeExact
    ? new Map<string, SizeSearchFree>(
        [...patternStock.values()].map((p) => [
          p.id,
          { slabs: p.availableSlabs, areaM2: p.availableAreaM2 },
        ]),
      )
    : null;

  // C2: строка на узор под размер (узоры не под размер не показываем),
  // однородная партия — строка на партию, как раньше.
  const batchHits =
    hasDims && lenMm !== null && widMm !== null
      ? sizeSearchHits(fittingBatches, lenMm, widMm, patternFree, homogeneousFree, locale)
      : [];

  // Камни, у которых есть целая плита/узор/партия под размер (фильтр списка видов).
  // ТЗ №20 I: тот же набор берёт каталог (poisk-size-fit.ts) — одна функция.
  const plateFitStoneIds = plateFitStoneTypeIds(fittingSlabs, batchHits);

  // stoneTypeId → unikal lokatsiyalar (partiyalar bo'ylab yig'ilgan).
  const locsByStoneId = new Map<
    string,
    Array<{ block: string; landmark: string }>
  >();
  // E3: партии, у которых есть хоть одна локация.
  const locatedBatchIds = new Set(batchLocs.map((l) => l.batchId));
  for (const loc of batchLocs) {
    const stoneId = batchToStoneId.get(loc.batchId);
    if (!stoneId) continue;
    const arr = locsByStoneId.get(stoneId) ?? [];
    arr.push({ block: loc.block, landmark: loc.landmark });
    locsByStoneId.set(stoneId, arr);
  }

  // §6.5: L×W + id (SQL bilan bir xil kalit); cap from take+1 probe.
  const ranked = rankAndCapFittingPieces(
    fittingPiecesMatched,
    MAX_POISK_PIECES,
  );
  const fittingPieces = ranked.ranked;
  const piecesCapped = ranked.capped;

  // ТЗ №12: при поиске по размеру в «Целые плиты и партии» — только виды,
  // у которых есть партия/плита под габарит (иначе список снова «все подряд»).
  const visibleTypesForDims = hasDims
    ? visibleTypes.filter((row) => plateFitStoneIds.has(row.st.id))
    : visibleTypes;

  // «Показать ещё» = ko'rsatilayotgan PREFIKSNI uzaytirish (offset-sahifa emas):
  // foydalanuvchi doim joriy tartibning [0, N) boshini ko'radi, shuning uchun
  // qator na tushib qoladi, na takrorlanadi — hatto ro'yxat so'rovlar orasida
  // o'zgarsa ham. Keyset: tartib kaliti endi DB'da (boundingAreaMm2); UI
  // prefiks kengayishi baribir pn orqali.
  const visiblePieces = fittingPieces.slice(0, shownPieces);
  const hasMorePieces = fittingPieces.length > visiblePieces.length;
  const showroomHits =
    showroomSlabsMatched.length + showroomPiecesMatched.length;

  return (
    <main className="mx-auto w-full max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
      <PageHeader title={m.title} />

      <SearchForm m={m} q={q} lenDim={lenDim} widDim={widDim} fs={fs} tag={specTag} app={specApp} />

      {/* Тендер ТЗ T-03 — фильтр видов по применению и тегу. */}
      <SpecFilterChips
        path="/poisk"
        sp={params}
        tags={tagOptions.map((x) => x.name)}
        activeTag={specTag}
        activeApp={specApp}
        locale={locale}
        className="-mt-2 mb-6 max-w-[760px]"
      />

      {/* «Поиск по описанию» / «Найти по фото» — ответ здесь же (?ai= / ?aiPhoto=). */}
      <AiDisclosure m={m} open={false}>
        <AiSearchBox labels={m.ai} textAction={poiskTextSearch} photoAction={poiskPhotoSearch} />
      </AiDisclosure>

      {/* Тендер T-20 — под форму заказа (с поворотом), меньше отхода — выше. */}
      {canSeeExact && fs && !orderShape && (
        <Alert variant="warning" className="mb-6">
          {shapeDict[locale].poisk.shapeBad}
        </Alert>
      )}
      {canSeeExact && orderShape && (
        <ShapeFitResults
          q={q}
          order={orderShape.points}
          locale={locale}
          shown={shownFits}
          canReserve={caps.canReserve}
          moreHref={(n) => {
            const sp = new URLSearchParams();
            if (q) sp.set("q", q);
            if (lenMm !== null) sp.set("l", String(lenMm));
            if (widMm !== null) sp.set("w", String(widMm));
            if (specTag) sp.set("tag", specTag);
            if (specApp) sp.set("app", specApp);
            sp.set("fs", fs);
            sp.set("fsn", String(n));
            return `/poisk?${sp.toString()}#forma`;
          }}
        />
      )}

      {/* ТЗ №20 G — находка по коду ONX-…. */}
      {codeHit && (
        <ListSection title={m.foundByCode}>
          <ListRow
            href={staffCardHref(codeHit)}
            title={<span className="font-semibold">{codeHitName ?? m.stoneFallback}</span>}
            subtitle={
              <>
                {stoneCodeKindLabel(codeHit.kind, locale)} ·{" "}
                <span className="font-mono">{codeHit.code}</span>
              </>
            }
            after={<span className="text-[15px] text-honey-ink">{m.openCard}</span>}
          />
          {caps.canPrintQr && (
            <li>
              <Link
                href={qrPrintHref([codeHit.code])}
                target="_blank"
                className="flex min-h-11 items-center px-4 text-[17px] text-honey-ink active:bg-ink/[0.06]"
              >
                QR
              </Link>
            </li>
          )}
        </ListSection>
      )}
      {queryCode && !codeHit && /^\s*onx/i.test(q) && (
        <Alert variant="warning" className="mb-6">
          {m.codeNotFound(queryCode)}
        </Alert>
      )}

      {/* O'lcham kiritilgan-u, ishlatib bo'lmagan bo'lsa — jimgina yutmaymiz.
          hasDims bo'lsa blok ishladi (faqat aniqlashtirish) → info; bo'lmasa
          butun boy/qoldiq bloki chiqmadi → warning. */}
      {dimNotes.length > 0 && (
        <Alert
          variant={hasDims ? "info" : "warning"}
          title={hasDims ? m.dimsRefined : m.dimsNotApplied}
          className="mb-6"
        >
          {dimNotes.length === 1 ? (
            <p className="text-sm">{dimNotes[0]}</p>
          ) : (
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {dimNotes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
        </Alert>
      )}

      {hasDims && showroomHits > 0 && (
        <Section id="shourum" title={m.inShowroomTitle} footer={m.showroomBody} flush>
          <ul className={ROWS}>
            {showroomSlabsMatched.map((s) => (
              <li key={s.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2 font-medium text-ink">
                  <span>
                    {s.stoneType.name} — {s.label}
                  </span>
                  <Badge variant="warning">{m.inShowroomBadge}</Badge>
                </div>
                <div className="text-sm text-ink-2">
                  <span className="font-mono text-base text-ink">{s.lengthMm}×{s.widthMm} {c.cm}</span>
                  {canSeeExact && (
                    <>
                      {" "}
                      · <span className="font-mono text-ink">{formatLocation(s.block, s.landmark, locale)}</span>
                    </>
                  )}
                </div>
                <Link href="/shourum" className={buttonClass("ghost", "sm", "-ms-2 mt-1")}>
                  {m.openShowroom}
                </Link>
              </li>
            ))}
            {showroomPiecesMatched.map((p) => (
              <li key={p.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2 font-medium text-ink">
                  <span>{p.stoneType.name}</span>
                  <Badge variant="warning">{m.inShowroomBadge}</Badge>
                </div>
                <div className="text-sm text-ink-2">
                  {m.gabarit} <span className="font-mono text-base text-ink">{p.boundingLengthMm}×{p.boundingWidthMm} {c.cm}</span>
                  {canSeeExact && (
                    <>
                      {" "}
                      · <span className="font-mono text-ink">{formatLocation(p.block, p.landmark, locale)}</span>
                    </>
                  )}
                </div>
                <Link href="/shourum" className={buttonClass("ghost", "sm", "-ms-2 mt-1")}>
                  {m.openShowroom}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {hasDims && (
        <section id="ostatki" className="mb-6 scroll-mt-20">
          <h2 className="px-4 pb-1 text-[17px] font-semibold text-ink-2 desk:text-[15px]">{m.piecesTitle}</h2>
          <p className="px-4 pb-2 text-[13px] text-ink-2">
            {m.withMargin(lenMm, widMm)}
            {/* Aniq «N из M» — qoldiq inventar soni; PARTNER ga yopiq. */}
            {canSeeExact && fittingPieces.length > 0 && (
              <>
                {" "}
                · {m.shownOf(visiblePieces.length, fittingPieces.length)}
                {piecesCapped && "+"}
              </>
            )}
          </p>
          {fittingPieces.length === 0 ? (
            <p className="rounded-card bg-marble px-4 py-3 text-[15px] text-ink-2">
              {m.noPieces}
            </p>
          ) : (
            <ul className={"overflow-hidden rounded-card bg-marble " + ROWS}>
              {visiblePieces.map((p) => (
                <li key={p.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium text-ink">
                    <span>{p.stoneType.name}</span>
                    <Badge variant="neutral">
                      {m.pieceKind[p.kind] ?? p.kind}
                    </Badge>
                    {canSeeExact && p.needsCheck && (
                      <Badge variant="warning">{m.needsCheck}</Badge>
                    )}
                  </div>
                  <div className="text-sm text-ink-2">
                    {m.gabarit} <span className="font-mono text-base text-ink">{p.boundingLengthMm}×{p.boundingWidthMm} {c.cm}</span>
                    {canSeeExact && p.thicknessMm !== null && (
                      <> · {m.thicknessWord} {formatThicknessCm(p.thicknessMm)} {c.cm}</>
                    )}
                    {canSeeExact && p.areaM2 !== null && (
                      <> · ≈{m2Fmt.format(Number(p.areaM2))} {c.m2}</>
                    )}
                  </div>
                  {/* §4.6 — lokatsiya faqat canSeeExactRemainder. */}
                  {canSeeExact && (
                    <div className="font-mono text-base text-ink">
                      {formatLocation(p.block, p.landmark, locale)}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          {canSeeExact && hasMorePieces && (
            <div className="mt-3 px-1">
              <Link
                href={buildHref({
                  q,
                  l: lenMm,
                  w: widMm,
                  after,
                  pn: visiblePieces.length + PIECES_PAGE_SIZE,
                  fs,
                  hash: "#ostatki",
                  tag: specTag,
                  app: specApp,
                })}
                className={buttonClass("secondary", "md")}
              >
                {m.morePieces}
              </Link>
            </div>
          )}

          {canSeeExact && piecesCapped && (
            <p className="mt-2 px-4 text-[13px] font-medium text-amber">
              {m.firstN(MAX_POISK_PIECES)}
            </p>
          )}
        </section>
      )}

      {/* ТЗ №12: именованные плиты под размер */}
      {hasDims && (
        <section className="mb-6">
          <h2 className="px-4 pb-1 text-[17px] font-semibold text-ink-2 desk:text-[15px]">{m.slabsTitle}</h2>
          <p className="px-4 pb-2 text-[13px] text-ink-2">
            {m.slabsSub(lenMm, widMm)}
            {canSeeExact && fittingSlabs.length > 0 && (
              <> · {m.shown(`${fittingSlabs.length}${slabsCapped ? "+" : ""}`)}</>
            )}
          </p>
          {fittingSlabs.length === 0 ? (
            <p className="rounded-card bg-marble px-4 py-3 text-[15px] text-ink-2">
              {m.noSlabs}
            </p>
          ) : (
            <ul className={"overflow-hidden rounded-card bg-marble " + ROWS}>
              {fittingSlabs.map((s) => (
                <li key={s.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center gap-x-2 font-medium text-ink">
                    <Link
                      href={"/kamen/" + s.stoneType.id}
                      className="inline-flex min-h-11 items-center text-honey-ink desk:min-h-0"
                    >
                      {s.stoneType.name}
                    </Link>
                    <Badge variant="neutral">{s.label}</Badge>
                  </div>
                  <div className="text-sm text-ink-2">
                    {m.gabarit} <span className="font-mono text-base text-ink">{s.lengthMm}×{s.widthMm} {c.cm}</span>
                    {canSeeExact && s.thicknessMm != null && (
                      <> · {m.thicknessWord} {formatThicknessCm(s.thicknessMm)} {c.cm}</>
                    )}
                    {canSeeExact && s.areaM2 != null && (
                      <> · ≈{m2Fmt.format(Number(s.areaM2))} {c.m2}</>
                    )}
                  </div>
                  {canSeeExact && (
                    <div className="font-mono text-base text-ink">
                      {formatLocation(s.block, s.landmark, locale)}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canSeeExact && slabsCapped && (
            <p className="mt-2 px-4 text-[13px] font-medium text-amber">
              {m.firstNSlabs(MAX_POISK_PIECES)}
            </p>
          )}
        </section>
      )}

      {/* ТЗ №12 / №19 C2: партии и узоры с форматом плиты под размер.
          Строка на УЗОР (не на партию): «… · 280×160×2 см · 3 плиты · Блок A1». */}
      {hasDims && batchHits.length > 0 && (
        <section className="mb-6">
          <h2 className="px-4 pb-1 text-[17px] font-semibold text-ink-2 desk:text-[15px]">{m.batchesTitle}</h2>
          <p className="px-4 pb-2 text-[13px] text-ink-2">
            {m.batchesSub}
            {canSeeExact && (
              <> · {m.shown(`${batchHits.length}${batchesCapped ? "+" : ""}`)}</>
            )}
          </p>
          <ul className={"overflow-hidden rounded-card bg-marble " + ROWS}>
            {batchHits.map((h) => {
              const qty = canSeeExact ? formatHitQty(h.free, locale) : null;
              return (
                <li key={h.key} className="px-4 py-3">
                  <Link
                    href={"/kamen/" + h.stoneTypeId}
                    className="inline-flex min-h-11 items-center font-medium text-honey-ink desk:min-h-0"
                  >
                    {h.stoneName}
                  </Link>
                  <div className="tnum text-sm text-ink-2">
                    {formatSizeHitLine(h, { includeStone: false, exact: false, locale })}
                    {qty && <> · {qty}</>}
                    {/* E3 — нет локации подсвечиваем, а не молчим. */}
                    {canSeeExact && (
                      <>
                        {" · "}
                        <span
                          className={
                            h.locationMissing
                              ? "font-medium text-amber"
                              : "font-mono text-ink"
                          }
                        >
                          {h.locationMissing ? m.locMissing : h.locationText}
                        </span>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {canSeeExact && batchesCapped && (
            <p className="mt-2 px-4 text-[13px] font-medium text-amber">
              {m.firstNBatches(MAX_POISK_PIECES)}
            </p>
          )}
        </section>
      )}

      <section className="mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-2">
          <h2 className="text-[17px] font-semibold text-ink-2 desk:text-[15px]">
            {hasDims ? m.plateAndBatches : m.inStockTitle}
          </h2>
          {/* ТЗ №20 G (§8.3) — «отметить несколько → Печать QR». Галочки у
              карточек привязаны к этой форме атрибутом form= (карточка — ссылка,
              вкладывать форму в неё нельзя). Без JS: GET /qr/print?code=…&code=… */}
          {caps.canPrintQr && visibleTypesForDims.length > 0 && (
            <form
              id="qr-print"
              action="/qr/print"
              method="get"
              target="_blank"
              className="flex flex-wrap items-center gap-2"
            >
              <label htmlFor="qr-format" className="sr-only">
                {m.labelFormat}
              </label>
              <select
                id="qr-format"
                name="format"
                defaultValue="a4"
                className="min-h-11 rounded-full bg-ink/[0.06] px-3 text-[15px] text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 desk:min-h-9"
              >
                <option value="a4">{m.fmtA4}</option>
                <option value="label">{m.fmtLabel}</option>
              </select>
              <SubmitButton variant="secondary" size="md">
                {m.printChecked}
              </SubmitButton>
            </form>
          )}
          {/* Перепечатать всё разом (например, после смены домена). */}
          {caps.canPrintQr && (
            <Link
              href="/qr/print?all=1&format=a4"
              target="_blank"
              className="inline-flex min-h-11 items-center rounded-full bg-ink/[0.06] px-4 text-[15px] font-semibold text-honey-ink active:bg-ink/[0.1] desk:min-h-9"
            >
              {qrPrint[locale].allButton}
            </Link>
          )}
        </div>
        {/* «Ничего не найдено.» va «Показать ещё» BIRGA chiqishi — aynan shu
            xatoning ko'rinadigan alomati edi. Endi bo'sh natijadagi xabar
            `nextCursor`ning YO'Qligiga bog'langan, «Показать ещё» esa (pastda)
            uning BORligiga — ikkovi bir-birini SINTAKTIK istisno qiladi, ya'ni
            juftlik modul nima qaytarishidan qat'i nazar imkonsiz.
            Kursor bor-u ro'yxat bo'sh (skan chegarasi urilgan holat) → «hech
            narsa yo'q» emas, «davom etadi» deb aytiladi. */}
        {visibleTypesForDims.length === 0 ? (
          nextCursor && !hasDims ? (
            <Alert
              variant="warning"
              title={m.searchContinues}
            >
              <p className="text-sm">
                {m.firstScanned(typesPage.scannedRows)}
              </p>
            </Alert>
          ) : (
            <p className="rounded-card bg-marble px-4 py-6 text-center text-[17px] text-ink-2">
              {hasDims ? m.noPlatesForSize : m.nothingFound}
            </p>
          )
        ) : (
          <ul className={"overflow-hidden rounded-card bg-marble " + ROWS}>
            {visibleTypesForDims.map((t0) => {
              // ТЗ №21 А1 + F1 — итог вида = узоры + не разнесено по узорам
              // (= итог каталога; выделенные плиты — строкой «отдельных плит»).
              const t = canSeeExact ? reconcileTypeWithPatterns(t0, patternStock) : t0;
              // BUG-03: bron bo'lsa — всего/свободно/бронь ajratib ko'rsatiladi;
              // bronsiz — oldingidek bitta son (свободно = всего).
              // Faqat canSeeExact — PARTNER ga aniq sonlar yopiq (§3 / §4.6).
              const totalParts: string[] = [];
              if (canSeeExact) {
                if (t.slabsKnown)
                  totalParts.push(
                    t.reservedSlabsSum > 0
                      ? m.slabsTotalHeld(
                          t.slabsTotalSum,
                          t.slabsUnknown ? "+" : "",
                          t.slabsFreeSum,
                          t.reservedSlabsSum,
                        )
                      : m.slabsFree(t.slabsFreeSum, t.slabsUnknown ? "+" : ""),
                  );
                if (t.areaKnown)
                  totalParts.push(
                    t.reservedAreaSum > 0
                      ? m.areaTotalHeld(
                          m2Fmt.format(t.areaTotalSum),
                          t.areaUnknown ? "+" : "",
                          m2Fmt.format(t.areaFreeSum),
                          m2Fmt.format(t.reservedAreaSum),
                        )
                      : m.areaFree(m2Fmt.format(t.areaFreeSum), t.areaUnknown ? "+" : ""),
                  );
              }
              // §6.7 / kamen L868–876: PARTNER — faqat neytral «В наличии».
              const stockLine = canSeeExact
                ? t.hasAvailability
                  ? totalParts.length > 0
                    ? totalParts.join(" · ")
                    : m.volumeUnknown
                  : m.outOfStock
                : t.hasAvailability
                  ? m.inStock
                  : m.outOfStock;

              const locLine =
                canSeeExact
                  ? formatTypeLocations(locsByStoneId.get(t.st.id) ?? [], TYPE_LOCATIONS_MAX, locale)
                  : null;

              // ТЗ №19 C3: «220×160×2 — 50 пл. · 280×160×2 — 3 пл.» — формат
              // виден без открытия карточки (узор — по pattern-stock).
              const formatEntries = canSeeExact
                ? typeFormatSummary(t.st.batches, t.batchStock, patternStock)
                : [];
              const formatsLine = canSeeExact
                ? formatTypeFormatsCompact(formatEntries, locale)
                : null;
              // Много форматов: в строке — сводка, полный список — по стрелке ▾.
              const formatsFull = formatsLine?.range
                ? formatTypeFormatsLine(
                    [...formatEntries].sort((a, b) => b.slabs - a.slabs),
                    locale,
                  )
                : null;
              // F1: плиты смешанных партий вне узоров — своей строкой (итог
              // выше их уже включает; продаются через «Выкупить целиком»).
              const unassignedLine = canSeeExact
                ? formatUnassignedLine(t.unassigned, locale)
                : null;

              // E3: партии с остатком, но без единой локации.
              const unlocatedBatches = canSeeExact
                ? t.batchStock.filter(
                    (s) =>
                      !locatedBatchIds.has(s.batchId) &&
                      ((s.slabs ?? 0) > 0 || (s.areaM2 ?? 0) > 0),
                  ).length
                : 0;

              // Монограмма по породе (мрамор→М, гранит→Г…) — визуальный якорь
              // без выдуманного цвета (в БД нет hex). Fallback — первая буква вида.
              const monogram = (t.st.rockType || t.st.name)
                .trim()
                .charAt(0)
                .toUpperCase();
              return (
                <li key={t.st.id} className="flex flex-wrap items-stretch">
                  {/* ТЗ №20 G — галочка для пакетной печати QR (вне ссылки). */}
                  {caps.canPrintQr && t.st.code && (
                    <label className="flex w-11 shrink-0 cursor-pointer items-center justify-end">
                      <span className="sr-only">{m.markForQr(t.st.name)}</span>
                      <input
                        type="checkbox"
                        name="code"
                        value={t.st.code}
                        form="qr-print"
                        className="size-[22px] accent-[var(--color-honey)]"
                      />
                    </label>
                  )}
                  {/* Вся карточка — ссылка на /kamen/[id] (крупная зона касания,
                      hover-lift). Внутри нет других интерактивных элементов. */}
                  <Link
                    href={"/kamen/" + t.st.id}
                    className="group flex min-w-0 flex-1 items-start gap-3 py-3 pe-3 ps-3 active:bg-ink/[0.06] focus-visible:bg-ink/[0.06] focus-visible:outline-none sm:gap-4 sm:px-4"
                  >
                    {/* Фото не загрузилось (404) — та же плашка, что без фото. */}
                    <PhotoThumb
                      photoId={coverPhotoById.get(t.st.id) ?? null}
                      fallbackText={t.st.code ?? monogram}
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <h3 className="text-[17px] font-semibold text-ink">
                          {t.st.name}
                        </h3>
                        <span className="text-[15px] text-ink-2">
                          {t.st.rockType}
                          {t.st.color && <> · {t.st.color}</>}
                        </span>
                        {t.st.code && (
                          <span className="font-mono text-[13px] text-ink-2">
                            {t.st.code}
                          </span>
                        )}
                        {lowStockById.has(t.st.id) && (
                          <Badge
                            variant="warning"
                            title={m.belowMin(formatLowStockShort(lowStockById.get(t.st.id)!, locale))}
                          >
                            {m.low}
                          </Badge>
                        )}
                      </div>
                      <p className="tnum mt-1 text-[15px] text-ink">
                        {stockLine}
                        {canSeeExact && t.hasAvailability && t.countedSlabs > 0 && (
                          <> · {m.separateSlabs(t.countedSlabs)}</>
                        )}
                        {canSeeExact && t.hasAvailability && t.countedPieces > 0 && (
                          <> · {m.piecesCount(t.countedPieces)}</>
                        )}
                        {canSeeExact && t.patternsCount > 0 && (
                          <> · {m.patternsCount(t.patternsCount)}</>
                        )}
                        {/* §3 manfiy qoldiq (clamp oldidan) — «требует проверки». */}
                        {canSeeExact && t.remainderNegative && (
                          <>
                            {" "}
                            <Badge variant="warning">{m.needsCheck}</Badge>
                          </>
                        )}
                      </p>
                      {/* W5-A / §5.2 — menejer joyini shu yerda ko'radi (kamen'ga
                          o'tmasdan). PARTNER ga chiqmaydi. */}
                      {formatsLine?.range && (
                        <p className="tnum mt-0.5 text-[15px] font-medium text-ink">
                          {formatsLine.range}
                        </p>
                      )}
                      {formatsLine?.top && (
                        <p className="tnum mt-0.5 text-[15px] text-ink-2">
                          {formatsLine.top}
                        </p>
                      )}
                      {unassignedLine && (
                        <p className="tnum mt-0.5 text-[15px] text-ink-2">
                          {unassignedLine}
                        </p>
                      )}
                      {(locLine || unlocatedBatches > 0) && (
                        <p className="mt-0.5 text-[15px] text-ink-2">
                          {locLine}
                          {unlocatedBatches > 0 && (
                            <span className="font-medium text-amber">
                              {locLine && " · "}
                              {m.locMissing}
                              {unlocatedBatches > 1 && m.unlocatedBatches(unlocatedBatches)}
                            </span>
                          )}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5 self-center">
                      <Badge
                        variant={t.hasAvailability ? "success" : "neutral"}
                        className="hidden sm:inline-flex"
                      >
                        {t.hasAvailability ? m.inStock : m.no}
                      </Badge>
                      <svg
                        viewBox="0 0 24 24"
                        width="18"
                        height="18"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        className="text-ink-3"
                      >
                        <path d="M9 6l6 6-6 6" />
                      </svg>
                    </div>
                  </Link>
                  {formatsFull && (
                    <details
                      className={
                        "group/sizes w-full pb-3 pe-4 " +
                        // Отступ = начало названия камня (галочка QR + фото).
                        (caps.canPrintQr && t.st.code
                          ? "ps-[7.625rem] sm:ps-[8.75rem]"
                          : "ps-[4.875rem] sm:ps-[6rem]")
                      }
                    >
                      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-[15px] font-medium text-honey-ink [&::-webkit-details-marker]:hidden">
                        {m.allSizes(formatEntries.length)}
                        <svg
                          viewBox="0 0 24 24"
                          width="18"
                          height="18"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                          className="transition-transform group-open/sizes:rotate-180"
                        >
                          <path d="M6 9l6 6 6-6" />
                        </svg>
                      </summary>
                      <ul className="tnum mt-1 grid gap-x-6 gap-y-1 text-[15px] text-ink sm:grid-cols-2 xl:grid-cols-3">
                        {formatsFull.split(" · ").map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {/* Sahifa TO'LMAGAN, chunki skan chegarasiga yetdi (fittingPieces cap
            ogohlantirishi bilan bir uslubda). Bo'sh natijada bu xabar
            takrorlanmaydi — u yerda yuqoridagi Alert allaqachon aytadi. */}
        {typesIncomplete && visibleTypesForDims.length > 0 && (
          <p className="mt-2 px-4 text-[13px] font-medium text-amber">
            {m.notAll}
          </p>
        )}

        {nextCursor && (
          <div className="mt-4 px-1">
            <Link
              href={buildHref({
                q,
                l: lenMm,
                w: widMm,
                after: nextCursor,
                // Vidlar sahifasi almashsa ham qoldiqlar bloki yopilib qolmasin.
                pn: shownPieces,
                fs,
                tag: specTag,
                app: specApp,
              })}
              className={buttonClass("secondary", "md", "w-full md:w-auto")}
            >
              {m.showMore}
            </Link>
          </div>
        )}
      </section>
    </main>
  );
}
