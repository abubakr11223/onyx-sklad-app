// TZ №15 Slice 3 — «Шоу-рум»: list + send + return / sell / sample.
import {
  formatLocationsShort,
  formatSourceLine,
  loadPatternStock,
  patternsOfBatch,
} from "@/lib/pattern-stock";
import type { Metadata } from "next";
import Link from "next/link";
import EmptyState from "@/components/ui/EmptyState";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { formatTashkentDateTime } from "@/lib/datetime";
import { listShowroom, MAX_SHOWROOM_PAGE } from "@/lib/showroom";
import { computeFreeRemainder } from "@/lib/inventory";
import { formatGabarit } from "@/lib/dimensions";
import { formatLocation } from "@/lib/locations";
import { qrPrintHref } from "@/lib/qr";
import { parseShowroomSellParam, pickShowroomSellItem } from "@/lib/showroom-sell-link";
import NoAccess from "@/components/NoAccess";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import Button, { buttonClass } from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import Field, { inputClass } from "@/components/ui/Field";
import {
  sendToShowroomAction,
  returnFromShowroomAction,
  sampleFromShowroomAction,
} from "./actions";
import ShowroomSellDialog from "./ShowroomSellDialog";
import SendSourceSwitch from "./SendSourceSwitch";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import shourum, { shourumMessage } from "@/i18n/shourum";
import common from "@/i18n/common";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: shourum[await getLocale()].metaTitle };
}

/** Габарит «120×60×2 см» → «… sm» на узбекском. */
function gabaritLoc(g: string, locale: Locale): string {
  return locale === "uz" ? g.replace(/ см$/, " sm") : g;
}

/** Места узора коротко (как formatLocationsShort) — на языке интерфейса. */
function locationsShortLoc(
  locations: readonly { block: string; landmark: string; slabsHere: number | null }[],
  locale: Locale,
): string {
  if (locale === "ru") return formatLocationsShort(locations);
  const t = shourum[locale];
  const live = locations.filter((l) => l.slabsHere === null || l.slabsHere > 0);
  if (live.length === 0) return t.noLocation;
  if (live.length === 1) return t.location(live[0].block, live[0].landmark);
  return t.blocks(live.map((l) => (l.landmark ? `${l.block}·${l.landmark}` : l.block)).join(", "));
}

type SP = Record<string, string | string[] | undefined>;
function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

export default async function ShourumPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const caps = await getCapabilities();
  if (!caps.canSeeShowroom) {
    return (
      <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const locale = await getLocale();
  const t = shourum[locale];
  const c = common[locale];
  const loc = (block: string, landmark: string | null) =>
    locale === "ru" ? formatLocation(block, landmark) : t.location(block, landmark ?? "");
  const sp = await searchParams;
  const ok = first(sp.ok);
  const err = first(sp.err);
  const actorId = await currentActorId();

  const items = await listShowroom(db, { take: MAX_SHOWROOM_PAGE, locale });

  // ТЗ №20 G — коды ONX-… единиц на витрине (для показа и печати QR).
  // Отдельным запросом по id, чтобы не трогать общий listShowroom.
  const slabIds = items.filter((it) => it.targetType === "SLAB").map((it) => it.unitId);
  const pieceIds = items.filter((it) => it.targetType === "PIECE").map((it) => it.unitId);
  const [slabCodes, pieceCodes] = await Promise.all([
    slabIds.length > 0
      ? db.slab.findMany({ where: { id: { in: slabIds } }, select: { id: true, code: true } })
      : Promise.resolve([]),
    pieceIds.length > 0
      ? db.piece.findMany({ where: { id: { in: pieceIds } }, select: { id: true, code: true } })
      : Promise.resolve([]),
  ]);
  const unitCode = new Map<string, string>([
    ...slabCodes.map((r) => [`SLAB:${r.id}`, r.code] as [string, string]),
    ...pieceCodes.map((r) => [`PIECE:${r.id}`, r.code] as [string, string]),
  ]);
  const codeOf = (it: { targetType: string; unitId: string }) =>
    unitCode.get(`${it.targetType}:${it.unitId}`) ?? null;
  const allShowroomCodes = items.map(codeOf).filter((c): c is string => c !== null);

  // W1-C — продажа по QR: карточка /k/<код> камня на витрине ведёт сюда с
  // ?sell=SLAB:<id> — диалог продажи этого камня открывается сразу. Открываем,
  // только если камень реально на витрине и роль продаёт (deny by default).
  const sellPick = pickShowroomSellItem(items, parseShowroomSellParam(sp.sell), caps.canSell);
  const sellOpenId = sellPick.state === "open" ? sellPick.item.placementId : null;

  // Bounded picker: AVAILABLE units for «Отправить в шоу-рум».
  // ТЗ №16 §4 — плюс партии: основной источник, поимённых плит на складе почти
  // нет (ADR-004), поэтому раньше витрине было нечего показывать.
  const [availSlabs, availPieces, clients, batchRows] = await Promise.all([
    caps.canSendToShowroom
      ? db.slab.findMany({
          where: { status: "AVAILABLE", needsCheck: false },
          orderBy: [{ stoneType: { name: "asc" } }, { label: "asc" }],
          take: 100,
          select: {
            id: true,
            label: true,
            block: true,
            landmark: true,
            stoneType: { select: { name: true } },
          },
        })
      : Promise.resolve([]),
    caps.canSendToShowroom
      ? db.piece.findMany({
          where: { status: "AVAILABLE", needsCheck: false },
          orderBy: [{ stoneType: { name: "asc" } }, { id: "asc" }],
          take: 100,
          select: {
            id: true,
            kind: true,
            block: true,
            landmark: true,
            stoneType: { select: { name: true } },
          },
        })
      : Promise.resolve([]),
    caps.canSell
      ? db.client.findMany({
          where: caps.canSeeAllClients
            ? {}
            : actorId
              ? { managerId: actorId }
              : { managerId: "__none__" },
          orderBy: { name: "asc" },
          take: 100,
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
    caps.canSendToShowroom
      ? db.batch.findMany({
          where: { needsCheck: false },
          orderBy: [
            { stoneType: { name: "asc" } },
            { arrivedAt: "desc" },
            { id: "desc" },
          ],
          take: 100,
          select: {
            id: true,
            slabsTotal: true,
            areaTotalM2: true,
            slabsSoldDirect: true,
            areaSoldDirectM2: true,
            slabsAdjusted: true,
            areaAdjustedM2: true,
            lengthMm: true,
            widthMm: true,
            stoneType: { select: { name: true } },
            slabs: { select: { areaM2: true } },
            pieces: { where: { originSlabId: null }, select: { areaM2: true } },
          },
        })
      : Promise.resolve([]),
  ]);

  // ТЗ №19 B4 — плита на витрину выделяется ИЗ УЗОРА: у неё сразу размер,
  // толщина и фото узора, остаток узора и его места −1.
  const patternStock = await loadPatternStock(
    db,
    batchRows.map((b) => b.id),
  );
  // Свободный остаток считаем той же формулой §3, что и домен (ADR-005) —
  // партия без свободных плит в списке не нужна: выделение всё равно откажет.
  const batches = batchRows
    .flatMap((b) => {
      const pats = patternsOfBatch(patternStock, b.id);
      if (pats.length > 0) {
        return pats.map((ps) => ({
          id: `${b.id}:${ps.id}`,
          stoneName: b.stoneType.name,
          slabsFree: ps.availableSlabs as number | null,
          label:
            locale === "ru"
              ? formatSourceLine({
                  stoneName: b.stoneType.name,
                  description: ps.description,
                  lengthMm: ps.lengthMm,
                  widthMm: ps.widthMm,
                  thicknessMm: ps.thicknessMm,
                  slabsFree: ps.availableSlabs,
                  areaFreeM2: null,
                  locationText: formatLocationsShort(ps.locations),
                })
              : [
                  b.stoneType.name,
                  ps.description,
                  ps.lengthMm != null && ps.widthMm != null
                    ? gabaritLoc(formatGabarit(ps.lengthMm, ps.widthMm, ps.thicknessMm), locale)
                    : null,
                  ps.description && ps.thicknessMm == null ? t.thicknessUnknown : null,
                  t.freeSlabs(Math.max(0, ps.availableSlabs)),
                  locationsShortLoc(ps.locations, locale),
                ]
                  .filter(Boolean)
                  .join(" · "),
        }));
      }
      const free = computeFreeRemainder(
        {
          slabsTotal: b.slabsTotal,
          areaTotalM2: b.areaTotalM2 == null ? null : Number(b.areaTotalM2),
          slabsAdjusted: b.slabsAdjusted,
          areaAdjustedM2: Number(b.areaAdjustedM2),
          slabsSoldDirect: b.slabsSoldDirect,
          areaSoldDirectM2: Number(b.areaSoldDirectM2),
        },
        b.slabs.map((s) => ({ areaM2: s.areaM2 == null ? null : Number(s.areaM2) })),
        b.pieces.map((p) => ({ areaM2: p.areaM2 == null ? null : Number(p.areaM2) })),
      );
      const gabarit = formatGabarit(b.lengthMm, b.widthMm);
      return [
        {
          id: b.id,
          stoneName: b.stoneType.name,
          slabsFree: free.slabsFree,
          label: `${b.stoneType.name}${gabarit !== "—" ? ` · ${gabaritLoc(gabarit, locale)}` : ""} · ${
            free.slabsFree === null ? t.freeUnknown : t.freeSlabs(free.slabsFree)
          }`,
        },
      ];
    })
    .filter((b) => b.slabsFree === null || b.slabsFree > 0);

  // ТЗ №20 H — «В шоу-рум» с карточки по QR: ?batch=<партия>[:<узор>] или
  // ?unit=SLAB:<id> / PIECE:<id> выбирает камень в форме. Значение берём,
  // только если оно есть в списке (иначе форма открывается как обычно);
  // партия с узорами — первый её узор со свободными плитами.
  const preBatchRaw = first(sp.batch);
  const preBatch =
    batches.find((b) => b.id === preBatchRaw)?.id ??
    batches.find((b) => preBatchRaw !== "" && b.id.startsWith(`${preBatchRaw}:`))?.id ??
    "";
  const preUnitRaw = first(sp.unit);
  const preUnit =
    availSlabs.some((x) => `SLAB:${x.id}` === preUnitRaw) ||
    availPieces.some((x) => `PIECE:${x.id}` === preUnitRaw)
      ? preUnitRaw
      : "";

  return (
    <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-display font-semibold text-ink">{t.title}</h1>
          </div>
          {/* ТЗ №20 J (§11.3) — 3D-режим для планшета в зале (без входа). */}
          <Link href="/showroom-3d" target="_blank" className={buttonClass("secondary", "sm")}>
            {t.mode3d}
          </Link>
        </div>
      </header>

      {ok === "sent" && (
        <Alert variant="success" title={t.done} className="mb-3">
          {t.okSent}
        </Alert>
      )}
      {ok === "returned" && (
        <Alert variant="success" title={t.done} className="mb-3">
          {t.okReturned}
        </Alert>
      )}
      {ok === "sold" && (
        <Alert variant="success" title={t.done} className="mb-3">
          {t.okSold}
        </Alert>
      )}
      {ok === "sampled" && (
        <Alert variant="success" title={t.done} className="mb-3">
          {t.okSampled}
        </Alert>
      )}
      {sellPick.state === "missing" && (
        <Alert variant="warning" title={t.sellNotOpened} className="mb-3">
          {caps.canSell ? t.sellGone : t.sellRole}
        </Alert>
      )}
      {err && (
        <Alert variant="danger" title={t.failed} className="mb-3">
          {shourumMessage(err, locale)}
        </Alert>
      )}

      {caps.canSendToShowroom && (
        <Card className="mb-6">
          <h2 className="mb-2 text-base font-semibold text-ink">
            {t.sendTitle}
          </h2>
          {/* ТЗ №16 §4 — «Из партии»: основной путь. На складе поимённых плит
              почти нет (ADR-004), поэтому раньше в списке была одна плита и
              отправлять было нечего. Здесь плита выделяется из партии и уходит
              на витрину одной транзакцией. */}

          {/* ТЗ №16 §4 — «Готовая плита» и «Бой / остаток»: уже выделенные
              единицы. Раньше здесь стоял select `unitPick`, а действие ждало
              targetType/unitId, которые никто не заполнял (в подсказке так и
              было написано: «если форма не разобрала выбор…»). Теперь значение
              разбирает сервер. */}
          <SendSourceSwitch
            initial={preUnit.startsWith("PIECE:") ? "piece" : preUnit ? "slab" : "batch"}
            batchForm={
            <form action={sendToShowroomAction} className="flex flex-col gap-3">
              <input type="hidden" name="source" value="BATCH" />
              <Field id="batchId" label={t.srcBatch}>
                <select
                  name="batchId"
                  required
                  className={inputClass}
                  defaultValue={preBatch}
                >
                  <option value="" disabled>
                    {t.pickBatch}
                  </option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                id="qty"
                name="qty"
                label={t.qtyLabel}
                inputMode="numeric"
                placeholder="1"
                defaultValue="1"
                className={inputClass}
              />
              <Field
                id="standNoteBatch"
                name="standNote"
                label={t.standLabel}
                placeholder={t.standPh}
                className={inputClass}
              />
              {batches.length === 0 && (
                <p className="text-xs text-ink-2">
                  {t.noBatches}
                </p>
              )}
              <Button
                type="submit"
                className="w-full sm:w-auto sm:self-start"
                disabled={batches.length === 0}
              >
                {t.allocateSend}
              </Button>
            </form>
            }
            slabForm={
            <form action={sendToShowroomAction} className="flex flex-col gap-3">
              <input type="hidden" name="source" value="UNIT" />
              <Field id="unitPickSlab" label={t.srcSlab}>
                <select
                  name="unitPick"
                  required
                  className={inputClass}
                  defaultValue={preUnit.startsWith("SLAB:") ? preUnit : ""}
                >
                  <option value="" disabled>
                    {t.pick}
                  </option>
                  {availSlabs.map((s) => (
                    <option key={s.id} value={`SLAB:${s.id}`}>
                      {s.stoneType.name} — {s.label} · {loc(s.block, s.landmark)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                id="standNoteSlab"
                name="standNote"
                label={t.standLabel}
                placeholder={t.standPh}
                className={inputClass}
              />
              {availSlabs.length === 0 && (
                <p className="text-xs text-ink-2">{t.noSlabs}</p>
              )}
              <Button
                type="submit"
                variant="secondary"
                className="w-full sm:w-auto sm:self-start"
                disabled={availSlabs.length === 0}
              >
                {t.sendTitle}
              </Button>
            </form>
            }
            pieceForm={
            <form action={sendToShowroomAction} className="flex flex-col gap-3">
              <input type="hidden" name="source" value="UNIT" />
              <Field id="unitPickPiece" label={t.pieceLabel}>
                <select
                  name="unitPick"
                  required
                  className={inputClass}
                  defaultValue={preUnit.startsWith("PIECE:") ? preUnit : ""}
                >
                  <option value="" disabled>
                    {t.pick}
                  </option>
                  {availPieces.map((p) => (
                    <option key={p.id} value={`PIECE:${p.id}`}>
                      {p.stoneType.name} — {p.kind === "BROKEN" ? t.broken : t.remainder} ·{" "}
                      {loc(p.block, p.landmark)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                id="standNotePiece"
                name="standNote"
                label={t.standLabel}
                placeholder={t.standPh}
                className={inputClass}
              />
              {availPieces.length === 0 && (
                <p className="text-xs text-ink-2">{t.noPieces}</p>
              )}
              <Button
                type="submit"
                variant="secondary"
                className="w-full sm:w-auto sm:self-start"
                disabled={availPieces.length === 0}
              >
                {t.sendTitle}
              </Button>
            </form>
            }
          />
          {/* Explicit per-unit send forms — reliable without client JS. */}
          <div className="mt-4 border-t border-line pt-3">
            <p className="mb-2 text-xs font-medium text-ink-2">
              {t.quickSend}
            </p>
            <ul className="flex flex-col gap-2">
              {availSlabs.slice(0, 20).map((s) => (
                <li
                  key={s.id}
                  className="flex flex-wrap items-end gap-2 rounded-field border border-line p-2 text-sm"
                >
                  <span className="flex-1 font-medium text-ink">
                    {s.stoneType.name} — {s.label}
                  </span>
                  <form
                    action={sendToShowroomAction}
                    className="flex flex-wrap items-end gap-2"
                  >
                    <input type="hidden" name="targetType" value="SLAB" />
                    <input type="hidden" name="unitId" value={s.id} />
                    <input
                      name="standNote"
                      placeholder={t.standShort}
                      className={inputClass + " min-w-[8rem]"}
                    />
                    <Button type="submit" size="sm">
                      {t.toShowroom}
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
          </div>
        </Card>
      )}

      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-ink">
          {t.nowTitle}
          {items.length > 0 && (
            <span className="ml-2 text-sm font-normal text-ink-2">
              {items.length}
              {items.length >= MAX_SHOWROOM_PAGE ? "+" : ""}
            </span>
          )}
        </h2>
        {/* ТЗ №20 G (§8.3) — пакетная печать этикеток для витрины. W1-C:
            лист A4 по 12 шт.; на странице печати — табличка и 60×40. */}
        {caps.canPrintQr && allShowroomCodes.length > 0 && (
          <Link
            href={qrPrintHref(allShowroomCodes, "a4")}
            target="_blank"
            className={buttonClass("secondary", "sm")}
          >
            {t.printAllQr}
          </Link>
        )}
      </div>

      {items.length === 0 ? (
        <EmptyState title={t.empty} />
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((it) => (
            <li key={it.placementId}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 gap-3">
                  {/* ТЗ №20 §7.5 — фото 72×72; нет фото — плашка с кодом. */}
                  {it.photoId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={"/api/photo/" + it.photoId}
                      alt={it.stoneLabel}
                      loading="lazy"
                      className="h-[72px] w-[72px] shrink-0 rounded-field object-cover"
                    />
                  ) : (
                    <div className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-field bg-stone-100 px-1 text-center font-mono text-xs text-ink-2">
                      {codeOf(it) ?? t.noPhoto}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{it.stoneLabel}</p>
                    {codeOf(it) && (
                      <p className="font-mono text-xs text-ink-2">
                        {codeOf(it)}
                      </p>
                    )}
                    <Badge variant="info" className="mt-1">{t.inShowroom}</Badge>
                    {it.standNote && (
                      <p className="mt-1 text-sm text-ink">
                        {t.stand(it.standNote)}
                      </p>
                    )}
                    <p className="font-mono text-sm text-ink">{it.location}</p>
                    <p className="mt-1 text-xs text-ink-2">
                      {it.sentByName} · {formatTashkentDateTime(it.sentAt)}
                    </p>
                  </div>
                  </div>
                  {caps.canPrintQr && codeOf(it) && (
                    <Link
                      href={qrPrintHref([codeOf(it)!], "stand")}
                      target="_blank"
                      className={buttonClass("secondary", "sm")}
                    >
                      {t.qrPlate}
                    </Link>
                  )}
                </div>

                <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3 md:flex-row md:flex-wrap md:items-start">
                  <form action={returnFromShowroomAction}>
                    <input
                      type="hidden"
                      name="targetType"
                      value={it.targetType}
                    />
                    <input type="hidden" name="unitId" value={it.unitId} />
                    <Button type="submit" variant="secondary" size="sm">
                      {t.returnToStock}
                    </Button>
                  </form>

                  {caps.canSell && (
                    <>
                      {/* W1-T3 — продажа через диалог: цена + валюта + способ
                          оплаты + клиент из справочника; подтверждение — submit
                          диалога. Один клик больше не создаёт SaleRecord без
                          цены (та же валидация, что в /prodazha). */}
                      <div>
                        <ShowroomSellDialog
                          targetType={it.targetType}
                          unitId={it.unitId}
                          stoneLabel={it.stoneLabel}
                          photoId={it.photoId ?? null}
                          code={codeOf(it)}
                          standNote={it.standNote}
                          defaultOpen={it.placementId === sellOpenId}
                        />
                      </div>

                      <form
                        action={sampleFromShowroomAction}
                        className="flex flex-col gap-2 rounded-field border border-line bg-marble p-3 md:w-72"
                      >
                        <input
                          type="hidden"
                          name="targetType"
                          value={it.targetType}
                        />
                        <input type="hidden" name="unitId" value={it.unitId} />
                        <p className="text-sm font-semibold text-ink">
                          {t.sampleTitle}
                        </p>
                        <label className="text-xs text-ink-2">
                          {c.client}
                          <select
                            name="clientId"
                            required
                            className={inputClass + " mt-0.5"}
                            defaultValue=""
                          >
                            <option value="" disabled>
                              {t.pick}
                            </option>
                            {clients.map((cl) => (
                              <option key={cl.id} value={cl.id}>
                                {cl.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="text-xs text-ink-2">
                          {t.returnUntil}
                          <input
                            type="date"
                            name="returnDueDate"
                            required
                            className={inputClass + " mt-0.5"}
                          />
                        </label>
                        <Button type="submit" size="sm" variant="ghost">
                          {t.issueSample}
                        </Button>
                      </form>
                    </>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

    </main>
  );
}
