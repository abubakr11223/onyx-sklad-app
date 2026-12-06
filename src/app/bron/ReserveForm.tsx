"use client";

// Форма новой брони (TZ §6.6): вид камня → конкретная плита / остаток /
// объём из партии → клиент и срок. Крупные touch-поля — менеджер с телефона.
// C-pilot: разметка переведена на бренд-дизайн-систему (Button/Field/Alert).
// Поведение, имена полей и контракт валидации НЕ менялись.
// F2-B: сгруппированный список iOS (FormRow) + липкая BottomActionBar.

import { startTransition, useActionState, useState, type FormEvent } from "react";
import {
  createReservation,
  type ReserveFormState,
} from "./actions";
import {
  reserveErrorItems,
  reserveRenderedKeys,
} from "./reserve-form-errors";
import {
  emptyReserveValues,
  missingReserveFields,
  nextReserveValues,
  type ReserveMissing,
  type ReserveValues,
} from "./reserve-form-values";
import { leftoverErrorMessages } from "@/lib/form-errors";
import type { ReservationAlternative } from "@/lib/reservations";
import Button from "@/components/ui/Button";
import BottomActionBar from "@/components/ui/BottomActionBar";
import { ListRow, ListSection } from "@/components/ui/List";
import { merge } from "@/components/ui/ios";
import { FormRow, RowSelect, rowInputClass, rowSelectClass } from "@/app/prodazha/_ui/rows";
import salesUi from "@/i18n/sales-ui";
import Alert from "@/components/ui/Alert";
import ClientPicker from "@/app/prodazha/ClientPicker";
import { useLocale } from "@/lib/i18n/client";
import bronDict from "@/i18n/bron";
import common from "@/i18n/common";
import salesLabels from "@/i18n/sales-labels";
import type { ClientHit } from "@/app/prodazha/client-actions";

export interface UnitOption {
  /** "SLAB:<id>" | "PIECE:<id>" | "BATCH:<id>" | "PATTERN:<id>" (ТЗ №19) */
  value: string;
  label: string;
}

export interface BatchVolumeOption extends UnitOption {
  /** null = нет данных по этому измерению (учёт отключён, §3). */
  freeSlabs: number | null;
  freeAreaM2: number | null;
  /** ТЗ №19 E4 — партия «проверить»: видна, но бронь закрыта. */
  disabled?: boolean;
}

export interface StoneGroup {
  id: string;
  name: string;
  rockType: string;
  slabs: UnitOption[];
  pieces: UnitOption[];
  batches: BatchVolumeOption[];
}

const initialState: ReserveFormState = { errors: {}, alternatives: [] };

function alternativeLine(a: ReservationAlternative): string {
  const parts = [a.stoneTypeName, a.kindRu];
  if (a.detail) parts.push(a.detail);
  if (a.place) parts.push(a.place);
  if (a.freeText) parts.push(a.freeText);
  if (a.inStockLabel) parts.push(a.inStockLabel);
  return parts.join(" · ");
}

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

export default function ReserveForm({
  stones,
  defaultDays,
}: {
  stones: StoneGroup[];
  defaultDays: number;
}) {
  const locale = useLocale();
  const t = bronDict[locale];
  const c = common[locale];
  const sl = salesLabels[locale];
  const ui = salesUi[locale];
  const [state, formAction, pending] = useActionState(
    createReservation,
    initialState,
  );
  const [stoneId, setStoneId] = useState("");
  const [target, setTarget] = useState("");
  // ТЗ №19 B2 — клиент из справочника (ТЗ №11), не свободный текст.
  const [client, setClient] = useState<ClientHit | null>(null);
  // W3-T1: управляемые поля — переживают отказ сервера (React 19 сбрасывает
  // только неуправляемые). Сброс делаем сами и только на успехе.
  const [values, setValues] = useState<ReserveValues>(emptyReserveValues);
  const [seenState, setSeenState] = useState(state);
  if (seenState !== state) {
    // Правка состояния во время рендера (штатный приём React), а не эффект:
    // ответ сервера уже пришёл, лишнего кадра со «старыми» полями не будет.
    setSeenState(state);
    setValues((prev) => nextReserveValues(prev, state));
  }
  const setValue = (key: keyof ReserveValues) => (v: string) =>
    setValues((prev) => ({ ...prev, [key]: v }));
  const stone = stones.find((s) => s.id === stoneId) ?? null;
  const isBatch = target.startsWith("BATCH:") || target.startsWith("PATTERN:");

  // U1-C — «Забронировать» не бывает молча серой (как «Далее» в продаже):
  // тап без данных → экшен не зовём, фокус на первом пустом поле.
  // Q1 — сообщения сразу у ВСЕХ пустых полей (раньше — по одному за тап);
  // каждое держится, пока его поле не заполнено.
  const [missingKeys, setMissingKeys] = useState<ReadonlySet<ReserveMissing["key"]>>(
    () => new Set(),
  );
  const liveMissing = missingReserveFields(
    {
      stoneId,
      target,
      isBatch,
      qtySlabs: values.qtySlabs,
      hasClient: Boolean(client),
    },
    {
      stone: t.errStone,
      target: t.errTarget,
      qtySlabs: sl.res.slabsHowMany,
      customerName: t.errClient,
    },
  );
  const shownMissing = liveMissing.filter((x) => missingKeys.has(x.key));
  const e: Record<string, string | undefined> =
    shownMissing.length > 0
      ? Object.fromEntries(shownMissing.map((x) => [x.key, x.message]))
      : state.errors;

  // U1-C — не `action={formAction}`: после любого вызова экшена (и отказа)
  // React 19 сбрасывает форму в DOM, и управляемый <select> показывал первый
  // пункт («Плита №1»), хотя в состоянии — выбранная партия. Отправляем сами
  // (паттерн BreakForm): preventDefault + startTransition(formAction(fd)).
  const handleSubmit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (pending) return;
    const miss = liveMissing[0];
    if (miss) {
      setMissingKeys(new Set(liveMissing.map((x) => x.key)));
      // Field не пробрасывает ref — фокус по стабильному id (как в IntakeForm).
      requestAnimationFrame(() => {
        const el = document.getElementById(miss.fieldId);
        if (!el) return;
        el.scrollIntoView?.({ block: "center" });
        el.focus({ preventScroll: true });
      });
      return;
    }
    setMissingKeys(new Set());
    const fd = new FormData(ev.currentTarget);
    startTransition(() => formAction(fd));
  };
  const batchOption = isBatch
    ? (stone?.batches.find((b) => b.value === target) ?? null)
    : null;

  const freeParts: string[] = [];
  if (batchOption?.freeSlabs != null)
    freeParts.push(t.approxSlabs(batchOption.freeSlabs));
  if (batchOption?.freeAreaM2 != null)
    freeParts.push(`≈${m2Fmt.format(batchOption.freeAreaM2)} ${sl.m2}`);

  if (stones.length === 0) {
    return (
      <ListSection as="div">
        <ListRow title={<span className="text-ink-2">{t.noStock}</span>} />
      </ListSection>
    );
  }

  const alternatives = state.alternatives ?? [];

  // Structural leftover: unmounted target/qty + unknown keys never silent.
  // Preferred list always includes target/qty*; mount-aware leftovers add
  // anything not on a live Field (e.g. target when stone not chosen).
  // Баннер — только ответ сервера; подсказка «не заполнено» живёт у поля.
  const serverErrors = shownMissing.length > 0 ? {} : state.errors;
  const bannerItems = reserveErrorItems(serverErrors);
  const mountLeftovers = leftoverErrorMessages(
    serverErrors,
    reserveRenderedKeys({
      stoneSelected: Boolean(stone),
      isBatch,
    }),
  );
  // Merge: full preferred order, plus any mount-only gap already covered by
  // preferred keys (target/qty are in RESERVE_FORM_ERROR_KEYS).
  const errorBanner = [
    ...new Set([...bannerItems, ...mountLeftovers]),
  ];

  return (
    <form onSubmit={handleSubmit} noValidate>
      {errorBanner.length > 0 && (
        <Alert variant="danger" title={t.errTitle} className="mb-4">
          {errorBanner.length === 1 ? (
            <p className="text-base font-semibold">{errorBanner[0]}</p>
          ) : (
            <ul className="list-disc space-y-1 pl-4 text-sm">
              {errorBanner.map((msg) => (
                <li key={msg}>{msg}</li>
              ))}
            </ul>
          )}
        </Alert>
      )}

      {/* TZ §7: отказ брони не «глухой» — похожие AVAILABLE (не авто-бронь). */}
      {alternatives.length > 0 && (
        <Alert variant="info" title={t.altTitle} className="mb-4">
          <p className="mb-2 text-sm text-ink-2">
            {t.altBody}
          </p>
          <ul className="flex flex-col gap-1.5">
            {alternatives.map((a) => (
              <li key={a.target}>
                <button
                  type="button"
                  className="min-h-11 w-full rounded-field bg-marble px-3 py-2 text-left text-[15px] font-medium text-ink active:bg-honey-soft focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40"
                  onClick={() => {
                    // target = "SLAB:id" | "PIECE:id" | "BATCH:id"
                    const stone = stones.find(
                      (s) =>
                        s.slabs.some((o) => o.value === a.target) ||
                        s.pieces.some((o) => o.value === a.target) ||
                        s.batches.some((o) => o.value === a.target),
                    );
                    if (stone) setStoneId(stone.id);
                    setTarget(a.target);
                  }}
                >
                  {alternativeLine(a)}
                </button>
              </li>
            ))}
          </ul>
        </Alert>
      )}

      {/* F2-B — форма брони как сгруппированный список iOS (подпись слева,
          значение справа); id/name/подписи полей прежние. */}
      {/* ── Вид камня (клиентский фильтр — без name, не уходит на сервер) ── */}
      <ListSection title={ui.newReservation} as="div">
        <FormRow label={c.stoneType} htmlFor="bron-stone" required error={e.stone} errorId="bron-stone-error">
          <RowSelect>
            <select
              id="bron-stone"
              className={rowSelectClass}
              value={stoneId}
              aria-invalid={e.stone ? true : undefined}
              aria-describedby={e.stone ? "bron-stone-error" : undefined}
              onChange={(ev) => {
                setStoneId(ev.target.value);
                setTarget("");
              }}
            >
              <option value="" disabled>
                {t.pickType}
              </option>
              {stones.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.rockType})
                </option>
              ))}
            </select>
          </RowSelect>
        </FormRow>

        {stone && (
          <FormRow
            label={t.whatLabel}
            htmlFor="bron-target"
            required
            stacked
            error={e.target}
            errorId="bron-target-error"
          >
            <RowSelect>
              <select
                id="bron-target"
                name="target"
                className={merge(rowSelectClass, "text-left text-ink [text-align-last:left]")}
                value={target}
                onChange={(ev) => setTarget(ev.target.value)}
                aria-invalid={e.target ? true : undefined}
                aria-describedby={e.target ? "bron-target-error" : undefined}
              >
                <option value="" disabled>
                  {t.pickTarget}
                </option>
                {stone.slabs.length > 0 && (
                  <optgroup label={t.groupSlabs}>
                    {stone.slabs.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                {stone.pieces.length > 0 && (
                  <optgroup label={t.groupPieces}>
                    {stone.pieces.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                {stone.batches.length > 0 && (
                  <optgroup label={t.groupBatches}>
                    {stone.batches.map((o) => (
                      <option key={o.value} value={o.value} disabled={o.disabled}>
                        {o.label}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </RowSelect>
          </FormRow>
        )}
      </ListSection>

      {/* Объём из партии — количество; свободный остаток — подписью секции. */}
      {isBatch && (
        <ListSection
          as="div"
          footer={
            <span className="text-amber">
              {t.freeForReserve} {freeParts.length > 0 ? freeParts.join(" · ") : t.noData}
            </span>
          }
        >
          <FormRow
            label={t.slabsHowMany}
            htmlFor="bron-qty-slabs"
            required
            error={e.qtySlabs}
            errorId="bron-qty-slabs-error"
          >
            <input
              id="bron-qty-slabs"
              name="qtySlabs"
              inputMode="numeric"
              placeholder={sl.eg("10")}
              value={values.qtySlabs}
              onChange={(ev) => setValue("qtySlabs")(ev.target.value)}
              aria-invalid={e.qtySlabs ? true : undefined}
              aria-describedby={e.qtySlabs ? "bron-qty-slabs-error" : undefined}
              className={rowInputClass}
            />
          </FormRow>
          <FormRow label={sl.m2} htmlFor="bron-qty-area" error={e.qtyAreaM2} errorId="bron-qty-area-error">
            <input
              id="bron-qty-area"
              name="qtyAreaM2"
              inputMode="decimal"
              placeholder={sl.eg("12,5")}
              value={values.qtyAreaM2}
              onChange={(ev) => setValue("qtyAreaM2")(ev.target.value)}
              aria-invalid={e.qtyAreaM2 ? true : undefined}
              aria-describedby={e.qtyAreaM2 ? "bron-qty-area-error" : undefined}
              className={rowInputClass}
            />
          </FormRow>
        </ListSection>
      )}

      <ClientPicker
        value={client}
        onChange={setClient}
        error={e.customerName}
        inputId="bron-client-search"
      />

      <ListSection as="div">
        <FormRow label={t.daysLabel} htmlFor="bron-days" error={e.days} errorId="bron-days-error">
          <input
            id="bron-days"
            name="days"
            inputMode="numeric"
            placeholder={t.daysPlaceholder(defaultDays)}
            value={values.days}
            onChange={(ev) => setValue("days")(ev.target.value)}
            aria-invalid={e.days ? true : undefined}
            aria-describedby={e.days ? "bron-days-error" : undefined}
            className={rowInputClass}
          />
        </FormRow>
      </ListSection>

      {/* Главное действие — липкая панель (kit BottomActionBar): на телефоне над
          нижним меню. Липкость ограничена самой формой. */}
      <BottomActionBar className="mt-0 xl:mx-0 xl:px-0">
        <Button type="submit" size="lg" pending={pending} className="flex-1">
          {pending ? t.reserving : t.reserve}
        </Button>
      </BottomActionBar>
    </form>
  );
}
