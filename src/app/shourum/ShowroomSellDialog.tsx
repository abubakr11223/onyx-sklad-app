"use client";

// W1-T3 — «Продать из шоу-рума»: диалог вместо продажи одним кликом.
// Собирает те же поля, что основная форма продажи (prodazha/SaleForm):
// клиент из справочника (поиск + создание — те же server actions, та же
// нормализация телефона), цена (строгий money-парсер), валюта, способ оплаты,
// для «В долг» — срок/комментарий. Подтверждение — явный submit диалога.
// На ошибке валидации значения НЕ теряются: контролируемые поля + action
// возвращает состояние (useActionState), а не redirect.

import {
  startTransition,
  useActionState,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  sellFromShowroomAction,
  type ShowroomSellState,
} from "./actions";
import {
  createClientForSale,
  searchClientsForSale,
  type ClientHit,
} from "@/app/prodazha/client-actions";
import { applyMoneyInputChange } from "@/app/prodazha/money-input";
import {
  type PaymentMethod,
  type SaleCurrency,
} from "@/lib/validators/sale-payment";
import { type ClientType } from "@/lib/clients";
import { useLocale } from "@/lib/i18n/client";
import shourum, { shourumMessage } from "@/i18n/shourum";
import common from "@/i18n/common";
import { leftoverErrorMessages } from "@/lib/form-errors";
import Modal from "@/components/ui/Modal";
import SearchResults, { Highlight } from "@/components/ui/SearchResults";
import Button from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import Field, { inputClass } from "@/components/ui/Field";

const initialState: ShowroomSellState = { errors: {}, conflict: null };

/** Поля, которые диалог рисует у самих инпутов — остальное уходит в баннер. */
const RENDERED_KEYS = [
  "clientId",
  "price",
  "currency",
  "paymentMethod",
  "customerContact",
  "debtDueDate",
  "debtComment",
  "newClientName",
  "newClientPhone",
] as const;

function FieldError({ msg }: { msg?: string }) {
  if (!msg) return null;
  return <p className="mt-1 text-sm font-medium text-carnelian">{msg}</p>;
}

export default function ShowroomSellDialog({
  targetType,
  unitId,
  stoneLabel,
  photoId = null,
  code = null,
  standNote = null,
  defaultOpen = false,
  triggerClassName = "",
}: {
  /** F2-A — классы кнопки-триггера (на телефоне — на всю ширину). */
  triggerClassName?: string;
  targetType: "SLAB" | "PIECE";
  unitId: string;
  stoneLabel: string;
  /** ТЗ №20 §7.5 — миниатюра камня в шапке диалога (если есть фото). */
  photoId?: string | null;
  /** W1-C — код ONX-… с этикетки: менеджер сверяет, что продаёт тот камень. */
  code?: string | null;
  /** W1-C — стенд на витрине (ShowroomPlacement.standNote). */
  standNote?: string | null;
  /** W1-C — открыт сразу: пришли по QR («Продать» → /shourum?sell=…). */
  defaultOpen?: boolean;
}) {
  const locale = useLocale();
  const t = shourum[locale];
  const c = common[locale];
  const CLIENT_TYPE_LABELS = t.clientType;
  const [open, setOpen] = useState(defaultOpen);
  const close = () => {
    setOpen(false);
    // Пришли по ссылке ?sell= — убираем её, чтобы обновление страницы не
    // открывало диалог снова.
    if (defaultOpen && window.location.search.includes("sell=")) {
      window.history.replaceState(null, "", "/shourum");
    }
  };
  const [state, formAction, pending] = useActionState(
    sellFromShowroomAction,
    initialState,
  );
  const e = state.errors;

  // ── Клиент из справочника (как SaleForm, TZ №10+11 §6) ──
  const [clientQuery, setClientQuery] = useState("");
  const [clientHits, setClientHits] = useState<ClientHit[]>([]);
  const [clientSearchBusy, setClientSearchBusy] = useState(false);
  const [clientSearchError, setClientSearchError] = useState<string | null>(null);
  const [selectedClient, setSelectedClient] = useState<ClientHit | null>(null);
  const [showNewClient, setShowNewClient] = useState(false);
  const [newClientName, setNewClientName] = useState("");
  const [newClientType, setNewClientType] = useState<ClientType>("B2C");
  const [newClientPhone, setNewClientPhone] = useState("");
  const [newClientBusy, setNewClientBusy] = useState(false);
  const [newClientError, setNewClientError] = useState<string | null>(null);
  const [dupHint, setDupHint] = useState<ClientHit | null>(null);
  // ТЗ №19 E1 — «есть клиент с таким именем» (телефон другой): создать можно,
  // но сначала показываем тёзок с телефонами.
  const [nameHint, setNameHint] = useState<ClientHit[] | null>(null);

  // ── Оплата (TZ №9) ──
  /** Display only — с группировкой пробелами («200 000»). */
  const [priceDisplay, setPriceDisplay] = useState("");
  /** Digits for validator / hidden name="price" — never grouped. */
  const [priceSubmit, setPriceSubmit] = useState("");
  const priceInputRef = useRef<HTMLInputElement>(null);
  const priceCaretRef = useRef<number | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | "">("");
  const [currency, setCurrency] = useState<SaleCurrency>("UZS");
  const [debtDueDate, setDebtDueDate] = useState("");
  const [debtComment, setDebtComment] = useState("");
  const isCredit = paymentMethod === "CREDIT";

  // Ошибки, которые ни одно поле не отрисовало (второй страховочный слой —
  // silent-form guard, см. src/lib/form-errors.ts). errors.form часто зеркалит
  // первую полевую ошибку (ensureFormError) — такие не дублируем в баннере.
  const renderedMsgs = new Set(
    RENDERED_KEYS.map((k) => e[k]).filter(Boolean),
  );
  const bannerMessages = leftoverErrorMessages(e, RENDERED_KEYS).filter(
    (msg) => !renderedMsgs.has(msg),
  );

  // Restore caret after re-grouping (как SaleForm — до отрисовки).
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

  const selectClient = (c: ClientHit) => {
    setSelectedClient(c);
    setShowNewClient(false);
    setDupHint(null);
    setNameHint(null);
    setClientHits([]);
    setClientQuery("");
    setClientSearchError(null);
    setNewClientError(null);
  };

  const runClientSearch = async (raw?: string) => {
    const q = (raw ?? clientQuery).trim();
    if (q.length < 1) {
      setClientHits([]);
      setClientSearchError(null);
      return;
    }
    setClientSearchBusy(true);
    setClientSearchError(null);
    setDupHint(null);
    setNameHint(null);
    try {
      const res = await searchClientsForSale(q);
      if (!res.ok) {
        setClientSearchError(shourumMessage(res.error, locale));
        setClientHits([]);
      } else {
        setClientHits(res.clients);
        if (res.clients.length === 0) {
          setClientSearchError(t.noneFound);
        }
      }
    } finally {
      setClientSearchBusy(false);
    }
  };

  // Поиск по мере ввода (debounce), как в SaleForm (TZ №14 BUG-02).
  useEffect(() => {
    if (!open || selectedClient) return;
    const q = clientQuery.trim();
    if (q.length < 1) {
      /* eslint-disable react-hooks/set-state-in-effect -- сброс результатов внешнего поиска */
      setClientHits([]);
      setClientSearchError(null);
      /* eslint-enable react-hooks/set-state-in-effect */
      return;
    }
    const t = window.setTimeout(() => {
      void runClientSearch(q);
    }, 280);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run on query
  }, [clientQuery, selectedClient, open]);

  const submitNewClient = async (allowSameName = false) => {
    setNewClientBusy(true);
    setNewClientError(null);
    setDupHint(null);
    setNameHint(null);
    try {
      // Та же нормализация телефона и защита от дублей, что в основной продаже.
      const res = await createClientForSale({
        name: newClientName,
        type: newClientType,
        phone: newClientPhone,
        allowSameName,
      });
      if (res.ok) {
        selectClient(res.client);
        setNewClientName("");
        setNewClientPhone("");
        setNewClientType("B2C");
        return;
      }
      if (res.reason === "duplicate") {
        setDupHint(res.existing);
        setNewClientError(shourumMessage(res.error, locale));
        return;
      }
      if (res.reason === "same_name") {
        setNameHint(res.similar);
        return;
      }
      setNewClientError(shourumMessage(res.error, locale));
    } finally {
      setNewClientBusy(false);
    }
  };

  // Не `action={formAction}`: после любого ответа экшена (и отказа) React 19
  // сбрасывает форму, и радио «Способ оплаты» / «Валюта» на экране гасли или
  // возвращались к «сум», хотя в продажу уходил прежний выбор (паттерн ReserveForm).
  const handleSubmit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (pending) return;
    const fd = new FormData(ev.currentTarget);
    startTransition(() => formAction(fd));
  };

  return (
    <>
      <Button type="button" size="md" className={triggerClassName} onClick={() => setOpen(true)}>
        {t.sellBtn}
      </Button>

      <Modal
        open={open}
        onClose={close}
        title={t.sellTitle(stoneLabel)}
        labelledById={`showroom-sell-${unitId}`}
        size="lg"
      >
        {(photoId || code || standNote) && (
          <div className="mb-3 flex items-center gap-3">
            {photoId && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={"/api/photo/" + photoId}
                alt={stoneLabel}
                className="h-[72px] w-[72px] shrink-0 rounded-field object-cover"
              />
            )}
            <div className="min-w-0 text-sm">
              {code && <p className="font-mono text-ink">{code}</p>}
              {standNote && <p className="text-ink-2">{t.stand(standNote)}</p>}
            </div>
          </div>
        )}
        <form data-offline-kind="showroomSell" onSubmit={handleSubmit} noValidate className="flex flex-col gap-3">
          <input type="hidden" name="targetType" value={targetType} />
          <input type="hidden" name="unitId" value={unitId} />
          <input type="hidden" name="clientId" value={selectedClient?.id ?? ""} />
          <input
            type="hidden"
            name="customerContact"
            value={selectedClient?.phone ?? ""}
          />
          <input type="hidden" name="price" value={priceSubmit} />
          <input type="hidden" name="paymentMethod" value={paymentMethod} />
          <input type="hidden" name="currency" value={currency} />
          <input type="hidden" name="debtDueDate" value={isCredit ? debtDueDate : ""} />
          <input type="hidden" name="debtComment" value={isCredit ? debtComment : ""} />

          {state.conflict && (
            <Alert variant="danger" title={t.conflictTitle}>
              {state.conflict}
            </Alert>
          )}
          {bannerMessages.length > 0 && (
            <Alert variant="danger" title={t.failTitle}>
              {bannerMessages.map((msg) => (
                <p key={msg} className="text-sm">
                  {msg}
                </p>
              ))}
            </Alert>
          )}

          {/* ── Клиент ── */}
          <div>
            <p className="mb-1.5 text-sm font-semibold text-ink">
              {c.client} <span className="text-carnelian">*</span>
            </p>
            {selectedClient ? (
              <div className="rounded-field border border-honey bg-honey-soft p-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-ink">{selectedClient.name}</p>
                    <p className="text-sm text-ink-2">
                      {CLIENT_TYPE_LABELS[selectedClient.type]} ·{" "}
                      {selectedClient.phone}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSelectedClient(null);
                      setDupHint(null);
                      setNameHint(null);
                    }}
                  >
                    {t.change}
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex gap-2">
                  <input
                    id={`sell-client-search-${unitId}`}
                    className={inputClass}
                    placeholder={t.searchPh}
                    value={clientQuery}
                    onChange={(ev) => setClientQuery(ev.target.value)}
                    onKeyDown={(ev) => {
                      if (ev.key === "Enter") {
                        ev.preventDefault();
                        void runClientSearch();
                      }
                    }}
                    autoComplete="off"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={clientSearchBusy || !clientQuery.trim()}
                    onClick={() => void runClientSearch()}
                    className="shrink-0"
                  >
                    {clientSearchBusy ? "…" : t.find}
                  </Button>
                </div>
                <FieldError msg={e.clientId ?? clientSearchError ?? undefined} />
                {clientHits.length > 0 && (
                  <SearchResults
                    className="mt-2"
                    items={clientHits.map((c) => ({
                      key: c.id,
                      onSelect: () => selectClient(c),
                      content: (
                        <span className="min-w-0 truncate">
                          <span className="font-normal"><Highlight text={c.name} query={clientQuery} /></span>
                          <span className="tnum text-ink-2">
                            {" · "}{CLIENT_TYPE_LABELS[c.type]} · <Highlight text={c.phone} query={clientQuery} />
                          </span>
                        </span>
                      ),
                    }))}
                  />
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="mt-2"
                  onClick={() => {
                    setShowNewClient((v) => !v);
                    setDupHint(null);
                    setNameHint(null);
                    setNewClientError(null);
                  }}
                >
                  {showNewClient ? t.hideForm : t.newClientBtn}
                </Button>
              </>
            )}
          </div>

          {showNewClient && !selectedClient && (
            <div className="rounded-card bg-travertine p-3">
              <p className="mb-2 text-base font-semibold text-ink">
                {t.newClient}
              </p>
              <div className="flex flex-col gap-2">
                <Field
                  id={`sell-new-name-${unitId}`}
                  label={t.nameLabel}
                  placeholder={t.namePh}
                  value={newClientName}
                  onChange={(ev) => {
                    setNewClientName(ev.target.value);
                    setNameHint(null);
                  }}
                  error={e.newClientName}
                />
                <div>
                  <p className="mb-1.5 text-sm font-semibold text-ink">{t.type}</p>
                  <div className="grid grid-cols-2 gap-2">
                    {(["B2C", "B2B"] as const).map((tp) => (
                      <label
                        key={tp}
                        className={
                          "flex min-h-11 cursor-pointer items-center justify-center rounded-field border text-sm font-semibold " +
                          (newClientType === tp
                            ? "border-honey bg-honey-soft"
                            : "border-line bg-marble")
                        }
                      >
                        <input
                          type="radio"
                          className="sr-only"
                          checked={newClientType === tp}
                          onChange={() => setNewClientType(tp)}
                        />
                        {CLIENT_TYPE_LABELS[tp]}
                      </label>
                    ))}
                  </div>
                </div>
                <Field
                  id={`sell-new-phone-${unitId}`}
                  inputMode="tel"
                  label={c.phone}
                  placeholder="+998 90 …"
                  value={newClientPhone}
                  onChange={(ev) => setNewClientPhone(ev.target.value)}
                  error={e.newClientPhone}
                  autoComplete="tel"
                />
                {dupHint && (
                  <Alert variant="warning" title={t.dupTitle} className="mt-1">
                    <p className="text-sm">
                      {dupHint.name} · {dupHint.phone}
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      className="mt-2"
                      onClick={() => selectClient(dupHint)}
                    >
                      {t.pickThis}
                    </Button>
                  </Alert>
                )}
                {nameHint && nameHint.length > 0 && (
                  <Alert variant="warning" title={t.sameNameTitle} className="mt-1">
                    <p className="text-sm">
                      {t.sameNameHint}
                    </p>
                    <ul className="mt-2 flex flex-col gap-2">
                      {nameHint.map((h) => (
                        <li key={h.id} className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm">
                            <span className="font-semibold text-ink">{h.name}</span> · {h.phone}
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => selectClient(h)}
                          >
                            {t.pickOne}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </Alert>
                )}
                <FieldError msg={newClientError ?? undefined} />
                <Button
                  type="button"
                  disabled={newClientBusy}
                  onClick={() => void submitNewClient(nameHint !== null)}
                  className="mt-1"
                >
                  {newClientBusy
                    ? t.savingClient
                    : nameHint
                      ? t.createAnyway
                      : t.saveClient}
                </Button>
              </div>
            </div>
          )}

          {/* ── Оплата (TZ №9) ── */}
          <fieldset className="rounded-card bg-travertine p-3">
            <legend className="float-left mb-2 w-full text-[17px] font-semibold text-ink">
              {t.payment}
            </legend>

            <div className="clear-both">
              <p className="mb-2 text-sm font-semibold text-ink">
                {t.payMethod} <span className="text-carnelian">*</span>
              </p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ["CASH", t.method.CASH],
                    ["CARD", t.method.CARD],
                    ["CREDIT", t.method.CREDIT],
                  ] as const
                ).map(([value, label]) => {
                  const selected = paymentMethod === value;
                  return (
                    <label
                      key={value}
                      className={
                        "flex min-h-11 cursor-pointer items-center justify-center rounded-field border px-1 text-center text-sm font-semibold transition-colors duration-150 " +
                        (selected
                          ? "border-honey bg-honey-soft text-ink"
                          : "border-line bg-marble text-ink active:bg-honey-soft")
                      }
                    >
                      <input
                        type="radio"
                        name="paymentMethodUi"
                        value={value}
                        checked={selected}
                        onChange={() => setPaymentMethod(value)}
                        className="sr-only"
                      />
                      {label}
                    </label>
                  );
                })}
              </div>
              <FieldError msg={e.paymentMethod} />
            </div>

            <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
              <Field
                id={`sell-price-${unitId}`}
                label={
                  <>
                    {t.price} <span className="text-carnelian">*</span>
                  </>
                }
                error={e.price}
              >
                <input
                  ref={priceInputRef}
                  id={`sell-price-${unitId}`}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="200 000"
                  value={priceDisplay}
                  onChange={onPriceChange}
                  aria-invalid={e.price ? true : undefined}
                  className={`${inputClass} tnum`}
                />
              </Field>
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-semibold text-ink">
                  {t.currency} <span className="text-carnelian">*</span>
                </span>
                <div className="flex min-h-11 gap-1">
                  {(
                    [
                      ["UZS", t.currencyLabel.UZS],
                      ["USD", t.currencyLabel.USD],
                    ] as const
                  ).map(([value, label]) => {
                    const selected = currency === value;
                    return (
                      <label
                        key={value}
                        className={
                          "flex min-h-11 min-w-12 cursor-pointer items-center justify-center rounded-field border px-2 text-sm font-semibold transition-colors duration-150 " +
                          (selected
                            ? "border-honey bg-honey-soft text-ink"
                            : "border-line bg-marble text-ink-2")
                        }
                      >
                        <input
                          type="radio"
                          name="currencyUi"
                          value={value}
                          checked={selected}
                          onChange={() => setCurrency(value)}
                          className="sr-only"
                        />
                        {label}
                      </label>
                    );
                  })}
                </div>
                <FieldError msg={e.currency} />
              </div>
            </div>

            {isCredit && (
              <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3">
                <Field
                  id={`sell-debtDue-${unitId}`}
                  type="date"
                  label={t.debtDue}
                  value={debtDueDate}
                  onChange={(ev) => setDebtDueDate(ev.target.value)}
                  error={e.debtDueDate}
                  hint={t.optional}
                />
                <Field
                  id={`sell-debtComment-${unitId}`}
                  label={t.debtComment}
                  placeholder={t.debtCommentPh}
                  value={debtComment}
                  onChange={(ev) => setDebtComment(ev.target.value)}
                  error={e.debtComment}
                />
                <FieldError msg={e.customerContact} />
              </div>
            )}
          </fieldset>

          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={close}
            >
              {c.cancel}
            </Button>
            <Button type="submit" pending={pending}>
              {pending ? t.processing : t.confirmSale}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
