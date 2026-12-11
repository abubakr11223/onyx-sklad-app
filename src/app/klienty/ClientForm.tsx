"use client";

// Тендер ТЗ T-02 — форма «Новый клиент» / «Изменить клиента».
// Контракт onyx-ui §4: значения — одно controlled-состояние (React 19 не
// сбрасывает ввод после отказа сервера), отправка — preventDefault +
// startTransition (паттерн SellSampleForm), ошибки — у своих полей, общая —
// в Alert. Двойной тап: кнопка заблокирована на время запроса, а сервер
// держит квитанцию mutationId (lib/mutation-once.ts).

import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import BottomActionBar from "@/components/ui/BottomActionBar";
import { ListSection } from "@/components/ui/List";
import {
  FormRow,
  RowSelect,
  rowInputClass,
  rowInputLeftClass,
  rowSelectClass,
} from "@/app/prodazha/_ui/rows";
import {
  CLIENT_KINDS,
  CLIENT_SOURCES,
  MESSENGER_KEYS,
  REQUISITE_KEYS,
  defaultKindForType,
  isClientKind,
  isLegalKind,
} from "@/lib/client-profile";
import type { ClientType } from "@/lib/clients";
import { useLocale } from "@/lib/i18n/client";
import clientProfile from "@/i18n/client-profile";
import klienty from "@/i18n/klienty";
import { saveClientAction } from "./actions";
import { emptyClientFormState } from "./client-form-state";

export type ClientFormValues = Record<string, string>;

function newMutationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export default function ClientForm({
  clientId,
  initial,
}: {
  /** Пусто — создание. */
  clientId?: string;
  initial: ClientFormValues;
}) {
  const locale = useLocale();
  const t = clientProfile[locale];
  const k = klienty[locale];
  const [state, formAction, pending] = useActionState(saveClientAction, emptyClientFormState());
  const [values, setValues] = useState<ClientFormValues>(initial);
  const [mutationId] = useState(newMutationId);
  const e = state.errors;

  const set = (name: string) => (ev: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [name]: ev.target.value }));
  // Вид задаёт тип: физлицо → «Частный», остальные виды → «Компания»
  // (не будет «Юрлицо · Частный»). Тип можно поправить вручную после.
  const setKind = (ev: { target: { value: string } }) =>
    setValues((v) => {
      const kind = ev.target.value;
      if (!kind) return { ...v, kind };
      return { ...v, kind, type: kind === "INDIVIDUAL" ? "B2C" : "B2B" };
    });
  const val = (name: string) => values[name] ?? "";

  const type: ClientType = val("type") === "B2B" ? "B2B" : "B2C";
  const effKind = isClientKind(val("kind")) ? val("kind") : defaultKindForType(type);
  const legal = isClientKind(effKind) && isLegalKind(effKind);

  const handleSubmit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (pending) return;
    const fd = new FormData(ev.currentTarget);
    startTransition(() => formAction(fd));
  };

  const text = (
    name: string,
    label: string,
    opts: {
      required?: boolean;
      inputMode?: "text" | "tel" | "email" | "numeric";
      type?: string;
      placeholder?: string;
      autoComplete?: string;
      left?: boolean;
    } = {},
  ) => (
    <FormRow
      key={name}
      label={label}
      htmlFor={`cf-${name}`}
      required={opts.required}
      error={e[name]}
      errorId={`cf-${name}-error`}
      stacked={opts.left}
    >
      <input
        id={`cf-${name}`}
        name={name}
        type={opts.type ?? "text"}
        inputMode={opts.inputMode}
        autoComplete={opts.autoComplete ?? "off"}
        placeholder={opts.placeholder}
        value={val(name)}
        onChange={set(name)}
        aria-invalid={e[name] ? true : undefined}
        aria-describedby={e[name] ? `cf-${name}-error` : undefined}
        className={opts.left ? rowInputLeftClass : rowInputClass}
      />
    </FormRow>
  );

  return (
    <form onSubmit={handleSubmit} noValidate>
      {clientId && <input type="hidden" name="clientId" value={clientId} />}
      <input type="hidden" name="mutationId" value={mutationId} />
      {state.sameName && <input type="hidden" name="allowSameName" value="1" />}

      {(e.form || state.duplicate) && (
        <Alert variant={state.sameName ? "warning" : "danger"} title={t.notSaved} className="mb-4">
          {e.form ?? e.phone}
          {state.duplicate && (
            <>
              {" "}
              <Link
                href={`/klienty/${state.duplicate.id}`}
                className="font-medium text-honey-ink underline underline-offset-4"
              >
                {t.openExisting}
              </Link>
            </>
          )}
        </Alert>
      )}

      <ListSection as="div" title={t.groupMain}>
        {text("name", t.name, { required: true, left: true, autoComplete: "name" })}
        <FormRow label={t.type} htmlFor="cf-type" required error={e.type} errorId="cf-type-error">
          <RowSelect>
            <select id="cf-type" name="type" value={val("type")} onChange={set("type")} className={rowSelectClass}>
              <option value="B2C">{k.clientType.B2C}</option>
              <option value="B2B">{k.clientType.B2B}</option>
            </select>
          </RowSelect>
        </FormRow>
        <FormRow label={t.kind} htmlFor="cf-kind" error={e.kind} errorId="cf-kind-error">
          <RowSelect>
            <select id="cf-kind" name="kind" value={val("kind")} onChange={setKind} className={rowSelectClass}>
              <option value="">{t.kindAuto(t.kinds[defaultKindForType(type)])}</option>
              {CLIENT_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t.kinds[kind]}
                </option>
              ))}
            </select>
          </RowSelect>
        </FormRow>
      </ListSection>

      <ListSection as="div" title={t.groupContacts}>
        {text("phone", t.phone, { required: true, type: "tel", inputMode: "tel", autoComplete: "tel" })}
        {text("email", t.email, { type: "email", inputMode: "email", autoComplete: "email", placeholder: "name@mail.uz" })}
        {MESSENGER_KEYS.map((m) =>
          text(`messenger_${m}`, t.messengers[m], { placeholder: m === "whatsapp" ? "+998 …" : "@…" }),
        )}
        {text("extraContacts", t.extraContacts, { left: true })}
      </ListSection>

      <ListSection as="div" title={t.groupSource}>
        <FormRow label={t.source} htmlFor="cf-source" error={e.source} errorId="cf-source-error">
          <RowSelect>
            <select id="cf-source" name="source" value={val("source")} onChange={set("source")} className={rowSelectClass}>
              <option value="">{t.sourceNone}</option>
              {CLIENT_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {t.sources[s]}
                </option>
              ))}
            </select>
          </RowSelect>
        </FormRow>
        {val("source") && text("sourceNote", t.sourceNote, { left: true, placeholder: t.sourceNotePlaceholder })}
      </ListSection>

      {legal && (
        <ListSection as="div" title={t.groupRequisites}>
          {REQUISITE_KEYS.map((r) =>
            text(`req_${r}`, t.requisites[r], {
              inputMode: r === "inn" || r === "mfo" || r === "account" ? "numeric" : "text",
              left: r === "bank" || r === "legalAddress" || r === "director",
            }),
          )}
        </ListSection>
      )}

      <ListSection as="div">
        <FormRow label={t.comment} htmlFor="cf-comment" stacked error={e.comment}>
          <textarea
            id="cf-comment"
            name="comment"
            rows={3}
            value={val("comment")}
            onChange={set("comment")}
            className={`${rowInputLeftClass} py-2`}
          />
        </FormRow>
      </ListSection>

      <BottomActionBar>
        <Button type="submit" size="lg" pending={pending} className="flex-1">
          {pending ? t.saving : clientId ? t.save : t.create}
        </Button>
      </BottomActionBar>
    </form>
  );
}
