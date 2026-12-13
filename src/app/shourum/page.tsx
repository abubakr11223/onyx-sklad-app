// TZ №15 Slice 3 — «Шоу-рум»: list + send + return / sell / sample.
import type { Metadata } from "next";
import Link from "next/link";
import EmptyState from "@/components/ui/EmptyState";
import { db } from "@/lib/db";
import { clientVisibleWhere } from "@/lib/clients";
import { getCapabilities, currentActorId } from "@/lib/session";
import { formatTashkentDateTime } from "@/lib/datetime";
import { listShowroom, MAX_SHOWROOM_PAGE } from "@/lib/showroom";
import { qrPrintHref } from "@/lib/qr";
import { parseShowroomSellParam, pickShowroomSellItem } from "@/lib/showroom-sell-link";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import { RowChevronIcon, sectionTitleClass } from "@/components/ui/List";
import { DisclosureChevron, summaryClass } from "@/components/ui/Icons";
import { PhotoImg } from "@/components/ui/PhotoGrid";
import { FORM_ROW, ROW_INPUT, ROW_SELECT, ROWS, Section } from "@/app/kamen/_ui/ios-blocks";
import Badge from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import Alert from "@/components/ui/Alert";
import Field, { inputClass } from "@/components/ui/Field";
import {
  sendToShowroomAction,
  returnFromShowroomAction,
  sampleFromShowroomAction,
} from "./actions";
import PendingSubmit from "@/app/_components/PendingSubmit";
import ShowroomSellDialog from "./ShowroomSellDialog";
import SendSourceSwitch from "./SendSourceSwitch";
import StonePickerField, { type StonePick } from "@/components/stone-picker/StonePickerField";
import { resolvePickerUnit, type PickerUnit } from "@/lib/stone-picker";
import { getLocale } from "@/lib/i18n/server";
import shourum, { shourumMessage } from "@/i18n/shourum";
import common from "@/i18n/common";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: shourum[await getLocale()].metaTitle };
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
      <main className="mx-auto w-full max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const locale = await getLocale();
  const t = shourum[locale];
  const c = common[locale];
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

  const clients = caps.canSell
    ? await db.client.findMany({
        // Q1 — то же правило видимости, что у «Клиентов».
        where: clientVisibleWhere({ canSeeAllClients: caps.canSeeAllClients, actorId }),
        orderBy: { name: "asc" },
        take: 100,
        select: { id: true, name: true },
      })
    : [];

  // ТЗ №20 H — «В шоу-рум» с карточки по QR: ?batch=<партия>[:<узор>] или
  // ?unit=SLAB:<id> / PIECE:<id> выбирает камень в форме. Значение берём,
  // только если камень сейчас можно отправить (иначе форма открывается как
  // обычно); партия с узорами — первый её узор со свободными плитами.
  const preBatchRaw = first(sp.batch);
  const preUnitRaw = first(sp.unit);
  const preUnitContext = preUnitRaw.startsWith("PIECE:") ? "showroomPiece" : "showroomSlab";
  const [preBatchUnit, preUnitUnit] = caps.canSendToShowroom
    ? await Promise.all([
        preBatchRaw
          ? resolvePickerUnit(db, { context: "showroomBatch", value: preBatchRaw, locale })
          : null,
        preUnitRaw ? resolvePickerUnit(db, { context: preUnitContext, value: preUnitRaw, locale }) : null,
      ])
    : [null, null];
  const asPick = (u: PickerUnit | null): StonePick | null =>
    u ? { type: { id: u.stoneTypeId, name: u.stoneName, rockType: "", photoId: null }, unit: u } : null;
  const preBatch = asPick(preBatchUnit);
  const preUnit = preUnitUnit?.value ?? "";
  const preUnitPick = asPick(preUnitUnit);

  return (
    <main className="mx-auto w-full max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
      <PageHeader
        title={t.title}
        actions={
          /* ТЗ №20 J (§11.3) — 3D-режим для планшета в зале (без входа). */
          <Link href="/showroom-3d" target="_blank" className={buttonClass("ghost", "md")}>
            {t.mode3d}
          </Link>
        }
      />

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

      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_400px] xl:items-start xl:gap-8">
        {/* ── Сейчас в шоу-руме ── */}
        <section aria-labelledby="now-title" className="mb-6 min-w-0">
          <div className={sectionTitleClass + " flex-wrap"}>
            <h2 id="now-title">
              {t.nowTitle}
              {items.length > 0 && (
                <span className="tnum ms-2 font-normal">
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
                className="inline-flex min-h-11 items-center text-[15px] font-normal text-honey-ink"
              >
                {t.printAllQr}
              </Link>
            )}
          </div>

          {items.length === 0 ? (
            <EmptyState title={t.empty} />
          ) : (
            <ul className="flex flex-col gap-4">
              {items.map((it) => (
                <li key={it.placementId} className="overflow-hidden rounded-card bg-marble">
                  <div className="flex min-w-0 gap-3 p-4">
                    {/* ТЗ №20 §7.5 — фото 72×72; нет фото — плашка с кодом. */}
                    <div className="h-[72px] w-[72px] shrink-0 overflow-hidden rounded-field bg-stone-100">
                      <PhotoImg
                        src={it.photoId ? "/api/photo/" + it.photoId : null}
                        alt={it.stoneLabel}
                        code={codeOf(it) ?? t.noPhoto}
                        small
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[17px] font-semibold text-ink [overflow-wrap:anywhere]">{it.stoneLabel}</p>
                      {codeOf(it) && <p className="font-mono text-[13px] text-ink-2">{codeOf(it)}</p>}
                      <Badge variant="info" className="mt-1">
                        {t.inShowroom}
                      </Badge>
                      {it.standNote && <p className="mt-1 text-[15px] text-ink">{t.stand(it.standNote)}</p>}
                      <p className="font-mono text-[15px] text-ink">{it.location}</p>
                      <p className="mt-1 text-[13px] text-ink-2">
                        {it.sentByName} · {formatTashkentDateTime(it.sentAt)}
                      </p>
                    </div>
                  </div>

                  {/* Действия: «Продать» (диалог) — главное; «Вернуть» и
                      табличка QR — строками ниже. */}
                  {caps.canSell && (
                    <div className="px-4 pb-4">
                      {/* W1-T3 — продажа через диалог: цена + валюта + способ
                          оплаты + клиент из справочника; подтверждение — submit
                          диалога. Один клик больше не создаёт SaleRecord без
                          цены (та же валидация, что в /prodazha). */}
                      <ShowroomSellDialog
                        targetType={it.targetType}
                        unitId={it.unitId}
                        stoneLabel={it.stoneLabel}
                        photoId={it.photoId ?? null}
                        code={codeOf(it)}
                        standNote={it.standNote}
                        defaultOpen={it.placementId === sellOpenId}
                        triggerClassName="w-full md:w-auto md:px-8"
                      />
                    </div>
                  )}
                  <div className={"border-t border-line " + ROWS}>
                    <form data-offline-kind="showroomReturn" action={returnFromShowroomAction}>
                      <input type="hidden" name="targetType" value={it.targetType} />
                      <input type="hidden" name="unitId" value={it.unitId} />
                      <PendingSubmit className="flex min-h-11 w-full items-center px-4 py-3 text-start text-[17px] text-honey-ink active:bg-ink/[0.06] disabled:opacity-50">
                        {t.returnToStock}
                      </PendingSubmit>
                    </form>
                    {caps.canPrintQr && codeOf(it) && (
                      <Link
                        href={qrPrintHref([codeOf(it)!], "stand")}
                        target="_blank"
                        className="flex min-h-11 items-center justify-between gap-3 px-4 py-3 text-[17px] text-honey-ink active:bg-ink/[0.06]"
                      >
                        {t.qrPlate}
                        <RowChevronIcon className="text-ink-3" />
                      </Link>
                    )}
                    {caps.canSell && (
                      <details className="group">
                        <summary
                          className={summaryClass + " min-h-11 justify-between px-4 py-3 text-[17px] text-honey-ink"}
                        >
                          {t.sampleTitle}
                          <DisclosureChevron />
                        </summary>
                        <form data-offline-kind="showroomSample" action={sampleFromShowroomAction} className="border-t border-line">
                          <input type="hidden" name="targetType" value={it.targetType} />
                          <input type="hidden" name="unitId" value={it.unitId} />
                          <div className={ROWS}>
                            <label className={FORM_ROW}>
                              <span className="shrink-0">{c.client}</span>
                              <select name="clientId" required className={ROW_SELECT} defaultValue="">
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
                            <label className={FORM_ROW}>
                              <span className="shrink-0">{t.returnUntil}</span>
                              <input type="date" name="returnDueDate" required className={ROW_INPUT} />
                            </label>
                          </div>
                          <div className="p-4 pt-3">
                            <SubmitButton variant="secondary" className="w-full md:w-auto">
                              {t.issueSample}
                            </SubmitButton>
                          </div>
                        </form>
                      </details>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* ── Отправить в шоу-рум ── */}
        {caps.canSendToShowroom && (
          <div className="min-w-0 xl:sticky xl:top-6">
            <Section title={t.sendTitle}>
              {/* ТЗ №16 §4 — «Из партии»: основной путь. На складе поимённых плит
                  почти нет (ADR-004), поэтому раньше в списке была одна плита и
                  отправлять было нечего. Здесь плита выделяется из партии и уходит
                  на витрину одной транзакцией.
                  «Готовая плита» и «Бой / остаток» — уже выделенные единицы;
                  значение unitPick разбирает сервер. */}
              <SendSourceSwitch
                initial={preUnit.startsWith("PIECE:") ? "piece" : preUnit ? "slab" : "batch"}
                batchForm={
                  <form data-offline-kind="showroomSend" action={sendToShowroomAction} className="flex flex-col gap-3">
                    <input type="hidden" name="source" value="BATCH" />
                    <Field id="batchId" label={t.srcBatch}>
                      <StonePickerField
                        context="showroomBatch"
                        level="unit"
                        name="batchId"
                        id="batchId"
                        required
                        placeholder={t.pickBatch}
                        defaultValue={preBatch}
                      />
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
                    <SubmitButton size="lg" className="w-full">
                      {t.allocateSend}
                    </SubmitButton>
                  </form>
                }
                slabForm={
                  <form data-offline-kind="showroomSend" action={sendToShowroomAction} className="flex flex-col gap-3">
                    <input type="hidden" name="source" value="UNIT" />
                    <Field id="unitPickSlab" label={t.srcSlab}>
                      <StonePickerField
                        context="showroomSlab"
                        level="unit"
                        name="unitPick"
                        id="unitPickSlab"
                        required
                        placeholder={t.pick}
                        defaultValue={preUnit.startsWith("SLAB:") ? preUnitPick : null}
                      />
                    </Field>
                    <Field
                      id="standNoteSlab"
                      name="standNote"
                      label={t.standLabel}
                      placeholder={t.standPh}
                      className={inputClass}
                    />
                    <SubmitButton size="lg" className="w-full">
                      {t.sendTitle}
                    </SubmitButton>
                  </form>
                }
                pieceForm={
                  <form data-offline-kind="showroomSend" action={sendToShowroomAction} className="flex flex-col gap-3">
                    <input type="hidden" name="source" value="UNIT" />
                    <Field id="unitPickPiece" label={t.pieceLabel}>
                      <StonePickerField
                        context="showroomPiece"
                        level="unit"
                        name="unitPick"
                        id="unitPickPiece"
                        required
                        placeholder={t.pick}
                        defaultValue={preUnit.startsWith("PIECE:") ? preUnitPick : null}
                      />
                    </Field>
                    <Field
                      id="standNotePiece"
                      name="standNote"
                      label={t.standLabel}
                      placeholder={t.standPh}
                      className={inputClass}
                    />
                    <SubmitButton size="lg" className="w-full">
                      {t.sendTitle}
                    </SubmitButton>
                  </form>
                }
              />
            </Section>
          </div>
        )}
      </div>
    </main>
  );
}
