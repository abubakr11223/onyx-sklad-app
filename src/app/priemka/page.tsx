// Страница приёмки партии (TZ §5.1, §6.3) — server component:
// загружает виды камня из каталога и показывает уведомление об успехе.
// ТЗ №14 §3: «Принятые партии» (список + Редактировать). U2 — не под формой:
// ссылка «Принятые партии» вверху открывает ту же страницу с ?list=1.

import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { todayTashkentISO } from "@/lib/datetime";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import IntakeForm from "./IntakeForm";
import BatchList, { type BatchListItem } from "./BatchList";
import Link from "next/link";
import { buttonClass } from "@/components/ui/Button";
import PageHeader from "@/components/ui/PageHeader";
import { formatArea2, thicknessToNumber } from "@/lib/dimensions";
import { slabSizesFromJson } from "@/lib/slab-sizes";
import { qrPrintHref } from "@/lib/qr";
import { getLocale } from "@/lib/i18n/server";
import priemka from "@/i18n/priemka";
import common from "@/i18n/common";
import { sortBlockOptions, sortLandmarks } from "@/lib/warehouse-grid";
import { loadPlaceHints } from "@/lib/location-suggest";
import { rockTypeOptions } from "@/lib/stone-applications";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return { title: priemka[await getLocale()].metaTitle };
}

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function PriemkaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // R2 — rol gate: приёмку делает склад (canManageWarehouse: OWNER/WAREHOUSE).
  // TZ §3: MANAGER складом не управляет — теперь тоже видит <NoAccess/>.
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const m = priemka[locale];
  const c = common[locale];
  if (!caps.canManageWarehouse) {
    return (
      <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const sp = await searchParams;
  const q = (first(sp.q) ?? "").trim();
  // U2 — список партий отдельно от формы приёмки (форма короче на телефоне).
  const listView = first(sp.list) === "1";
  // Партий сотни — список порциями: «Показать ещё» увеличивает ?n=.
  const LIST_STEP = 80;
  const listTake = Math.min(2000, Math.max(LIST_STEP, Number(first(sp.show)) || LIST_STEP));

  const [gridBlocks, batchRows, suppliers, placeHints, rockRows] = await Promise.all([
    // ТЗ №6 §5.4 — единый справочник: блоки/ориентиры из сетки склада
    db.warehouseBlock.findMany({
      orderBy: { sortOrder: "asc" },
      select: { letter: true, landmarks: { select: { number: true } } },
    }),
    // Список грузим только для его вида — форме он не нужен.
    !listView ? Promise.resolve([]) : db.batch.findMany({
      orderBy: [{ arrivedAt: "desc" }, { id: "desc" }],
      take: listTake + 1,
      where: q
        ? {
            OR: [
              { stoneType: { name: { contains: q, mode: "insensitive" } } },
              { supplierNote: { contains: q, mode: "insensitive" } },
              { supplier: { name: { contains: q, mode: "insensitive" } } },
            ],
          }
        : undefined,
      select: {
        id: true,
        arrivedAt: true,
        supplierNote: true,
        supplier: { select: { name: true } },
        slabsTotal: true,
        areaTotalM2: true,
        lengthMm: true,
        widthMm: true,
        thicknessMm: true,
        trackSlabs: true,
        stoneType: { select: { name: true } },
        // W1-B — узоры для строки-сводки и раскрывающегося списка в «Ранее
        // принятых партиях» (только отображение, без расчёта остатка).
        patterns: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            description: true,
            thicknessMm: true,
            lengthMm: true,
            widthMm: true,
            // W11-A — размеры плит узора, если разные.
            slabSizes: true,
            slabsCount: true,
            areaM2: true,
          },
        },
      },
    }),
    // Тендер ТЗ T-21 — справочник поставщиков и подсказки места (только форме).
    listView
      ? Promise.resolve([])
      : db.supplier.findMany({
          where: { isArchived: false },
          orderBy: { name: "asc" },
          take: 2000,
          select: { id: true, name: true },
        }),
    listView ? Promise.resolve(undefined) : loadPlaceHints(db),
    // Правка 37 — порода из справочника: + породы, уже записанные в базе.
    listView
      ? Promise.resolve([])
      : db.stoneType.findMany({
          distinct: ["rockType"],
          select: { rockType: true },
          take: 200,
        }),
  ]);

  // ТЗ №17 §6 — ориентиры в селекте по возрастанию номера: строковая сортировка
  // поставила бы «10» между «1» и «2», и складчик искал бы нужный флажок глазами.
  // ТЗ №18 §6 — блоки в списке по коду (естественная сортировка: A2 < A10).
  const blocks = sortBlockOptions(
    gridBlocks.map((b) => ({
      letter: b.letter,
      landmarks: sortLandmarks(b.landmarks.map((l) => l.number)),
    })),
  );

  const ok = first(sp.ok) === "1";
  const edited = first(sp.edited) === "1";
  const stone = first(sp.stone);
  const slabs = first(sp.slabs);
  const area = first(sp.area);
  const slabsN = slabs !== undefined ? Number.parseInt(slabs, 10) : NaN;
  // W7-A B10 — площадь в баннере с запятой (как в форме): 179.2 → «179,20».
  const areaN = area !== undefined ? Number(area) : NaN;
  const qty = [
    Number.isFinite(slabsN) && c.slabs(slabsN),
    Number.isFinite(areaN) && areaN > 0 && `${formatArea2(areaN)} ${c.m2}`,
  ]
    .filter(Boolean)
    .join(" / ");
  const changeN = first(sp.n);
  // G3 — сколько плит заведено отдельно (в баннере успеха).
  const sepN = Number.parseInt(first(sp.sep) ?? "", 10);
  // Правка 43 — принят бой: сколько кусков и вид (для «Открыть камень»).
  const piecesN = Number.parseInt(first(sp.pieces) ?? "", 10);
  const piecesStone = first(sp.st);

  // W7-A — после приёмки: «Открыть камень» (/kamen/[вид]) и «Печать QR»
  // (/qr/print — этикетка партии, а у партии с узорами — по этикетке на узор).
  const acceptedBatchId = ok ? first(sp.batch) : undefined;
  const accepted = acceptedBatchId
    ? await db.batch.findUnique({
        where: { id: acceptedBatchId },
        select: {
          code: true,
          stoneTypeId: true,
          patterns: {
            orderBy: { createdAt: "asc" },
            // G3 — узор отдельной плиты целиком выделен в плиту: печатаем код
            // плиты (её QR ведёт к продаже плитой), а не узора.
            select: { code: true, slabsCount: true, slabs: { select: { code: true } } },
          },
        },
      })
    : null;
  const acceptedQrCodes = accepted
    ? accepted.patterns.length > 0
      ? accepted.patterns.flatMap((p) =>
          p.slabs.length > 0 && p.slabs.length >= p.slabsCount
            ? p.slabs.map((x) => x.code)
            : [p.code],
        )
      : [accepted.code]
    : [];

  const today = todayTashkentISO();

  const listHasMore = batchRows.length > listTake;
  const listItems: BatchListItem[] = batchRows.slice(0, listTake).map((b) => ({
    id: b.id,
    tracked: b.trackSlabs,
    stoneName: b.stoneType.name,
    arrivedAt: b.arrivedAt,
    slabsTotal: b.slabsTotal,
    areaTotalM2:
      b.areaTotalM2 === null ? null : Number(b.areaTotalM2),
    lengthMm: b.lengthMm,
    widthMm: b.widthMm,
    thicknessMm: thicknessToNumber(b.thicknessMm),
    supplierNote: b.supplierNote,
    supplierName: b.supplier?.name ?? null,
    patterns: b.patterns.map((p) => ({
      id: p.id,
      description: p.description,
      thicknessMm: thicknessToNumber(p.thicknessMm),
      lengthMm: p.lengthMm,
      widthMm: p.widthMm,
      slabSizes: slabSizesFromJson(p.slabSizes),
      slabsCount: p.slabsCount,
      areaM2: Number(p.areaM2),
    })),
  }));

  // F2-C — второе действие страницы — кнопка-ссылка у большого заголовка.
  const linkClass = buttonClass("ghost", "md", "-mx-3 px-3");

  if (listView) {
    return (
      <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:max-w-[1084px] xl:p-8">
        <PageHeader
          title={m.listTitle}
          actions={
            <Link href="/priemka" className={linkClass}>
              {m.newIntake}
            </Link>
          }
        />
        {edited && (
          <Alert variant="success" title={m.updated} className="mb-6">
            {changeN ? m.changedFields(changeN) : null}
          </Alert>
        )}
        <BatchList
          batches={listItems}
          q={q}
          locale={locale}
          moreHref={
            listHasMore
              ? `/priemka?list=1${q ? `&q=${encodeURIComponent(q)}` : ""}&show=${listTake + LIST_STEP}`
              : null
          }
        />
      </main>
    );
  }

  return (
    <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:max-w-[1084px] xl:p-8">
      <PageHeader
        title={m.title}
        actions={
          <Link href="/priemka?list=1" className={linkClass}>
            {m.listTitle}
          </Link>
        }
      />

      {ok && stone && Number.isFinite(piecesN) && (
        <Alert variant="success" title={m.chk.acceptedPieces} className="mb-6">
          <span className="font-medium text-ink">{stone}</span>
          <Badge variant="neutral" className="ml-2 align-middle">
            {m.chk.piecesShort(piecesN)}
          </Badge>
          {piecesStone && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Link href={`/kamen/${piecesStone}`} className={buttonClass("secondary", "sm")}>
                {m.openStone}
              </Link>
            </div>
          )}
        </Alert>
      )}

      {ok && stone && !Number.isFinite(piecesN) && (
        <Alert variant="success" title={m.accepted} className="mb-6">
          <span className="font-medium text-ink">{stone}</span>
          {qty && (
            <Badge variant="neutral" className="ml-2 align-middle">
              {qty}
              {Number.isFinite(sepN) && sepN > 0 ? ` · ${m.acceptedSep(sepN)}` : ""}
            </Badge>
          )}
          {accepted && (
            <div className="mt-3 flex flex-wrap gap-2">
              <Link
                href={`/kamen/${accepted.stoneTypeId}`}
                className={buttonClass("secondary", "sm")}
              >
                {m.openStone}
              </Link>
              {caps.canPrintQr && (
                <Link
                  href={qrPrintHref(
                    acceptedQrCodes,
                    acceptedQrCodes.length > 1 ? "a4" : "label",
                  )}
                  target="_blank"
                  className={buttonClass("secondary", "sm")}
                >
                  {m.printQr}
                </Link>
              )}
            </div>
          )}
        </Alert>
      )}

      {edited && (
        <Alert variant="success" title={m.updated} className="mb-6">
          {changeN ? m.changedFields(changeN) : null}
        </Alert>
      )}

      <IntakeForm
        defaultDate={today}
        blocks={blocks}
        canSeePrices={caps.canSeePrices}
        suppliers={suppliers}
        placeHints={placeHints}
        rockTypes={rockTypeOptions(rockRows.map((r) => r.rockType))}
      />
    </main>
  );
}
