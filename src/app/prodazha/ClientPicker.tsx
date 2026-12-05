"use client";

// U2-C — ОДИН выбор клиента для продажи, брони и выдачи образца (раньше в
// SaleForm и в bron/ClientPicker было два разных). Клиент — из справочника
// (ТЗ №11 / №19 B2), не свободный текст. Поиск по мере ввода (debounce),
// Enter — сразу; отдельной кнопки «Найти» нет — результаты и так появляются.
// Создание нового: «мягкий» запрет дубля по телефону (reason=duplicate) и
// тёзки (reason=same_name, E1) — как было в обеих формах.
// В списке рядом с именем всегда телефон: два «Тимур» различимы.

import { useEffect, useRef, useState } from "react";
import {
  createClientForSale,
  searchClientsForSale,
  type ClientHit,
} from "./client-actions";
import { clientTypeLabel, type ClientType } from "@/lib/clients";
import { useLocale } from "@/lib/i18n/client";
import common from "@/i18n/common";
import salesLabels from "@/i18n/sales-labels";
import SearchResults, { Highlight } from "@/components/ui/SearchResults";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Button from "@/components/ui/Button";
import Field, { inputClass } from "@/components/ui/Field";
import Alert from "@/components/ui/Alert";

const TYPES: ClientType[] = ["B2C", "B2B"];

export default function ClientPicker({
  value,
  onChange,
  error,
  inputId,
  boxId,
}: {
  value: ClientHit | null;
  onChange: (c: ClientHit | null) => void;
  /** Сообщение у поля (не выбран клиент / нет телефона для долга / ответ сервера). */
  error?: string;
  /** id поля поиска — на него ставится фокус при «не заполнено». */
  inputId: string;
  /** id плашки выбранного клиента (фокус, когда не хватает телефона). */
  boxId?: string;
}) {
  const locale = useLocale();
  const t = salesLabels[locale].picker;
  const cm = common[locale];
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ClientHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newType, setNewType] = useState<ClientType>("B2C");
  const [saving, setSaving] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [dup, setDup] = useState<ClientHit | null>(null);
  // E1 — тёзки: «есть клиент с таким именем», создать можно подтверждением.
  const [similar, setSimilar] = useState<ClientHit[] | null>(null);
  // Ответ устаревшего запроса не должен перетирать свежий.
  const seq = useRef(0);

  const runSearch = async (raw: string) => {
    const q = raw.trim();
    const my = ++seq.current;
    if (q.length < 1) {
      setHits([]);
      setMsg(null);
      return;
    }
    setBusy(true);
    try {
      const res = await searchClientsForSale(q);
      if (my !== seq.current) return;
      if (!res.ok) {
        setMsg(res.error);
        setHits([]);
      } else {
        setHits(res.clients);
        setMsg(res.clients.length === 0 ? t.none : null);
      }
    } finally {
      if (my === seq.current) setBusy(false);
    }
  };

  // Поиск по мере ввода (debounce) — синхронизация с внешней системой.
  useEffect(() => {
    if (value) return;
    const q = query.trim();
    if (q.length < 1) {
      /* eslint-disable react-hooks/set-state-in-effect -- сброс результатов внешнего поиска */
      seq.current++;
      setHits([]);
      setMsg(null);
      setBusy(false);
      /* eslint-enable react-hooks/set-state-in-effect */
      return;
    }
    const timer = window.setTimeout(() => {
      void runSearch(q);
    }, 280);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- только по запросу
  }, [query, value]);

  const pick = (c: ClientHit) => {
    onChange(c);
    setHits([]);
    setQuery("");
    setMsg(null);
    setCreating(false);
    setDup(null);
    setSimilar(null);
    setCreateError(null);
  };

  const submitNew = async () => {
    setSaving(true);
    setCreateError(null);
    setDup(null);
    const allowSameName = similar !== null;
    try {
      const res = await createClientForSale({
        name: newName,
        phone: newPhone,
        type: newType,
        allowSameName,
      });
      if (res.ok) {
        setNewName("");
        setNewPhone("");
        setNewType("B2C");
        pick(res.client);
        return;
      }
      if (res.reason === "duplicate") {
        setDup(res.existing);
        setCreateError(res.error);
        return;
      }
      if (res.reason === "same_name") {
        setSimilar(res.similar);
        return;
      }
      setCreateError(res.error);
    } finally {
      setSaving(false);
    }
  };

  if (value) {
    return (
      <div>
        <div
          id={boxId}
          tabIndex={boxId ? -1 : undefined}
          className="rounded-field border border-honey bg-honey-soft p-3 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-honey-soft"
        >
          <input type="hidden" name="clientId" value={value.id} />
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold text-ink">{value.name}</p>
              <p className="tnum text-sm text-ink-2">
                {clientTypeLabel(value.type, locale)} · {value.phone}
              </p>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
              {t.change}
            </Button>
          </div>
        </div>
        {error && <p className="mt-1 text-sm font-medium text-carnelian">{error}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        id={inputId}
        type="search"
        enterKeyHint="search"
        className={inputClass}
        placeholder={t.searchPh}
        value={query}
        onChange={(ev) => setQuery(ev.target.value)}
        onKeyDown={(ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            void runSearch(query);
          }
        }}
        autoComplete="off"
        aria-invalid={error ? true : undefined}
      />
      {error && <p className="text-sm font-medium text-carnelian">{error}</p>}
      {busy && <p className="text-xs text-ink-2">{t.searching}</p>}
      {hits.length > 0 && (
        <SearchResults
          items={hits.map((c) => ({
            key: c.id,
            onSelect: () => pick(c),
            content: (
              <span className="min-w-0 truncate">
                <Highlight text={c.name} query={query} />
                <span className="tnum text-ink-2">
                  {" · "}
                  {clientTypeLabel(c.type, locale)} · <Highlight text={c.phone} query={query} />
                </span>
              </span>
            ),
          }))}
        />
      )}
      {msg && <p className="text-sm text-ink-2">{msg}</p>}

      <button
        type="button"
        className="inline-flex min-h-11 items-center self-start text-sm font-semibold text-honey-ink hover:underline"
        aria-expanded={creating}
        onClick={() => {
          setCreating((v) => !v);
          setDup(null);
          setSimilar(null);
          setCreateError(null);
        }}
      >
        {creating ? t.hideForm : t.newClient}
      </button>

      {creating && (
        <div className="flex flex-col gap-3 rounded-card border border-line bg-marble p-3">
          <p className="text-base font-semibold text-ink">{t.newTitle}</p>
          <Field
            id={`${inputId}-new-name`}
            label={t.nameLabel}
            placeholder={t.namePh}
            value={newName}
            onChange={(ev) => {
              setNewName(ev.target.value);
              setSimilar(null);
            }}
          />
          <SegmentedControl
            label={t.typeLabel}
            options={TYPES.map((tp) => ({ value: tp, label: clientTypeLabel(tp, locale) }))}
            value={newType}
            onChange={setNewType}
          />
          <Field
            id={`${inputId}-new-phone`}
            label={cm.phone}
            inputMode="tel"
            placeholder="+998 90 …"
            autoComplete="tel"
            value={newPhone}
            onChange={(ev) => setNewPhone(ev.target.value)}
          />
          {dup && (
            <Alert variant="warning" title={t.phoneDupTitle}>
              <p className="text-sm">
                {dup.name} · {dup.phone}
              </p>
              <Button type="button" size="sm" className="mt-2" onClick={() => pick(dup)}>
                {t.pick}
              </Button>
            </Alert>
          )}
          {similar && similar.length > 0 && (
            <Alert variant="warning" title={t.sameNameTitle}>
              <p className="text-sm">{t.sameNameHint}</p>
              <ul className="mt-2 flex flex-col gap-2">
                {similar.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm">
                      <span className="font-semibold text-ink">{c.name}</span> · {c.phone}
                    </span>
                    <Button type="button" size="sm" variant="secondary" onClick={() => pick(c)}>
                      {t.pick}
                    </Button>
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          {createError && <p className="text-sm font-medium text-carnelian">{createError}</p>}
          <Button type="button" pending={saving} onClick={() => void submitNew()}>
            {saving ? t.saving : similar ? t.createAnyway : t.save}
          </Button>
        </div>
      )}
    </div>
  );
}
