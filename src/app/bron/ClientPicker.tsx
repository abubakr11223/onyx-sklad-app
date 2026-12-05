"use client";

// ТЗ №19 B2 / ТЗ №11 — клиент брони из справочника, а не свободный текст:
// иначе бронь не попадает в карточку клиента. Тот же поиск, что в продаже
// (searchClientsForSale — имя + телефон), и тот же «мягкий» запрет дубля по
// телефону при создании (createClientForSale → reason=duplicate).
// В списке рядом с именем всегда телефон (E1): два «Тимур» различимы.

import { useEffect, useState } from "react";
import {
  createClientForSale,
  searchClientsForSale,
  type ClientHit,
} from "@/app/prodazha/client-actions";
import { CLIENT_TYPE_LABELS, clientTypeLabel, type ClientType } from "@/lib/clients";
import { useLocale } from "@/lib/i18n/client";
import bronDict from "@/i18n/bron";
import common from "@/i18n/common";
import SearchResults, { Highlight } from "@/components/ui/SearchResults";
import Button from "@/components/ui/Button";
import Field, { inputClass } from "@/components/ui/Field";

const TYPES = Object.keys(CLIENT_TYPE_LABELS) as ClientType[];

export default function ClientPicker({
  value,
  onChange,
  error,
}: {
  value: ClientHit | null;
  onChange: (c: ClientHit | null) => void;
  error?: string;
}) {
  const locale = useLocale();
  const tb = bronDict[locale];
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ClientHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newType, setNewType] = useState<ClientType>(TYPES[0]);
  const [dup, setDup] = useState<ClientHit | null>(null);
  // E1 — тёзки: «есть клиент с таким именем», создать можно подтверждением.
  const [similar, setSimilar] = useState<ClientHit[]>([]);

  // Поиск по мере ввода (debounce), как в форме продажи.
  useEffect(() => {
    if (value) return;
    const q = query.trim();
    if (q.length < 1) {
      /* eslint-disable react-hooks/set-state-in-effect -- сброс результатов внешнего поиска */
      setHits([]);
      setMsg(null);
      /* eslint-enable react-hooks/set-state-in-effect */
      return;
    }
    const t = window.setTimeout(async () => {
      setBusy(true);
      try {
        const res = await searchClientsForSale(q);
        if (!res.ok) {
          setMsg(res.error);
          setHits([]);
        } else {
          setHits(res.clients);
          setMsg(res.clients.length === 0 ? tb.clientNoneCreate : null);
        }
      } finally {
        setBusy(false);
      }
    }, 280);
    return () => window.clearTimeout(t);
  }, [query, value, tb.clientNoneCreate]);

  const pick = (c: ClientHit) => {
    onChange(c);
    setHits([]);
    setQuery("");
    setCreating(false);
    setDup(null);
    setMsg(null);
  };

  const submitNew = async () => {
    setBusy(true);
    setMsg(null);
    setDup(null);
    const allowSameName = similar.length > 0;
    setSimilar([]);
    try {
      const res = await createClientForSale({
        name: newName,
        phone: newPhone,
        type: newType,
        allowSameName,
      });
      if (res.ok) pick(res.client);
      else if (res.reason === "duplicate") {
        setDup(res.existing);
        setMsg(res.error);
      } else if (res.reason === "same_name") {
        setSimilar(res.similar);
        setMsg(res.error);
      } else setMsg(res.error);
    } finally {
      setBusy(false);
    }
  };

  if (value) {
    return (
      <div className="rounded-field border border-honey bg-honey-soft p-3">
        <input type="hidden" name="clientId" value={value.id} />
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-semibold text-ink">{value.name}</p>
            <p className="text-sm text-ink-2">
              {clientTypeLabel(value.type, locale)} · {value.phone}
            </p>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
            {tb.clientChange}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        id="bron-client-search"
        className={inputClass}
        placeholder={tb.clientSearchPlaceholder}
        value={query}
        onChange={(ev) => setQuery(ev.target.value)}
        aria-invalid={error ? true : undefined}
      />
      {error && <p className="text-sm text-carnelian">{error}</p>}
      {busy && <p className="text-xs text-ink-2">{tb.clientSearching}</p>}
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
                  <Highlight text={c.phone} query={query} />
                </span>
              </span>
            ),
          }))}
        />
      )}
      {msg && <p className="text-sm text-ink-2">{msg}</p>}
      {similar.map((c) => (
        <Button key={c.id} type="button" variant="secondary" size="sm" onClick={() => pick(c)}>
          {tb.clientPick(c.name, c.phone)}
        </Button>
      ))}
      {dup && (
        <Button type="button" variant="secondary" size="sm" onClick={() => pick(dup)}>
          {tb.clientPick(dup.name, dup.phone)}
        </Button>
      )}
      {!creating ? (
        <button
          type="button"
          className="inline-flex min-h-11 items-center self-start text-sm text-honey-ink hover:underline"
          onClick={() => setCreating(true)}
        >
          {tb.clientNew}
        </button>
      ) : (
        <div className="grid gap-2 rounded-field border border-line p-3">
          <Field
            id="bron-new-client-name"
            label={tb.clientNameLabel}
            value={newName}
            onChange={(ev) => {
              setNewName(ev.target.value);
              setSimilar([]);
            }}
          />
          <Field
            id="bron-new-client-phone"
            label={common[locale].phone}
            inputMode="tel"
            placeholder="+998 …"
            value={newPhone}
            onChange={(ev) => setNewPhone(ev.target.value)}
          />
          <select
            className={inputClass}
            value={newType}
            onChange={(ev) => setNewType(ev.target.value as ClientType)}
          >
            {TYPES.map((ct) => (
              <option key={ct} value={ct}>
                {clientTypeLabel(ct, locale)}
              </option>
            ))}
          </select>
          <Button type="button" size="sm" disabled={busy} onClick={submitNew}>
            {similar.length > 0 ? tb.clientCreateAnyway : tb.clientCreate}
          </Button>
        </div>
      )}
    </div>
  );
}
