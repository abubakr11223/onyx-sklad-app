"use client";

// U2-C — ОДИН выбор клиента для продажи, брони и выдачи образца (раньше в
// SaleForm и в bron/ClientPicker было два разных). Клиент — из справочника
// (ТЗ №11 / №19 B2), не свободный текст. Поиск по мере ввода (debounce),
// Enter — сразу; отдельной кнопки «Найти» нет — результаты и так появляются.
// Создание нового: «мягкий» запрет дубля по телефону (reason=duplicate) и
// тёзки (reason=same_name, E1) — как было в обеих формах.
// В списке рядом с именем всегда телефон: два «Тимур» различимы.
//
// F2-B — вид iOS (p3 «Клиент»): секция inset-списка — поле поиска в ячейке,
// найденные клиенты строками с инициалами, «Недавние» (последние выбранные
// на этом устройстве, localStorage), «+ Новый клиент» строкой-действием.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  createClientForSale,
  searchClientsForSale,
  type ClientHit,
  listClientDirectoryForSale,
} from "./client-actions";
import { clientTypeLabel, type ClientType } from "@/lib/clients";
import { useLocale } from "@/lib/i18n/client";
import common from "@/i18n/common";
import salesLabels from "@/i18n/sales-labels";
import salesUi from "@/i18n/sales-ui";
import { Highlight } from "@/components/ui/SearchResults";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Button from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import { ListRow, ListSection } from "@/components/ui/List";
import { requiredMark } from "@/components/ui/Field";
import {
  BlockRow,
  FormRow,
  Monogram,
  SearchIconSlot,
  rowInputClass,
  rowInputLeftClass,
  searchInputClass,
} from "./_ui/rows";
import { cacheGet, cachePut, isOffline } from "@/lib/offline/client";
import { isNetworkError } from "@/lib/offline/outbox";
import {
  CLIENT_DIR_KEY,
  CLIENT_DIR_REFRESH_MS,
  filterClientsOffline,
  mergeClients,
  type ClientDirCopy,
} from "@/lib/offline/client-directory";

type SearchResult = { ok: true; clients: ClientHit[] } | { ok: false; error: string };

async function searchLocalCopy(q: string): Promise<SearchResult> {
  const copy = await cacheGet<ClientDirCopy>(CLIENT_DIR_KEY);
  return { ok: true, clients: filterClientsOffline(copy?.clients ?? [], q) };
}

/**
 * Поиск формы продажи, работающий без интернета: сеть есть — сервер (и
 * найденные дописываются в копию на телефоне), сети нет — поиск по копии.
 */
async function saleSearchWithOfflineCopy(q: string): Promise<SearchResult> {
  if (isOffline()) return searchLocalCopy(q);
  try {
    const res = await searchClientsForSale(q);
    if (res.ok && res.clients.length > 0) {
      const copy = await cacheGet<ClientDirCopy>(CLIENT_DIR_KEY);
      void cachePut<ClientDirCopy>(CLIENT_DIR_KEY, {
        at: copy?.at ?? 0,
        clients: mergeClients(copy?.clients ?? [], res.clients),
      });
    }
    return res;
  } catch (e) {
    if (isNetworkError(e)) return searchLocalCopy(q);
    throw e;
  }
}

/** Копия справочника клиентов на телефоне — обновляется раз в 30 минут при сети. */
async function warmClientDirectory(): Promise<void> {
  if (isOffline()) return;
  const copy = await cacheGet<ClientDirCopy>(CLIENT_DIR_KEY);
  if (copy && Date.now() - copy.at < CLIENT_DIR_REFRESH_MS) return;
  const res = await listClientDirectoryForSale().catch(() => null);
  if (!res?.ok) return;
  await cachePut<ClientDirCopy>(CLIENT_DIR_KEY, { at: Date.now(), clients: res.clients });
}

const TYPES: ClientType[] = ["B2C", "B2B"];

// ── Недавние клиенты (на устройстве) ──
const RECENT_KEY = "onyx-recent-clients";
const RECENT_MAX = 5;
const recentListeners = new Set<() => void>();
let recentCache: { raw: string | null; list: ClientHit[] } = { raw: null, list: [] };

function readRecent(): ClientHit[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(RECENT_KEY);
  } catch {
    raw = null;
  }
  if (raw === recentCache.raw) return recentCache.list;
  let list: ClientHit[] = [];
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      list = parsed.filter(
        (c): c is ClientHit =>
          !!c && typeof c === "object" && typeof (c as ClientHit).id === "string" &&
          typeof (c as ClientHit).name === "string",
      );
    }
  } catch {
    list = [];
  }
  recentCache = { raw, list };
  return list;
}

function pushRecent(c: ClientHit) {
  try {
    const next = [c, ...readRecent().filter((x) => x.id !== c.id)].slice(0, RECENT_MAX);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* приватный режим — без «недавних» */
  }
  recentListeners.forEach((fn) => fn());
}

const EMPTY: ClientHit[] = [];
function useRecentClients(): ClientHit[] {
  return useSyncExternalStore(
    (fn) => {
      recentListeners.add(fn);
      return () => recentListeners.delete(fn);
    },
    readRecent,
    () => EMPTY,
  );
}

export default function ClientPicker({
  value,
  onChange,
  error,
  inputId,
  boxId,
  title,
  required = true,
  search = searchClientsForSale,
  allowCreate = true,
  recentList = true,
}: {
  value: ClientHit | null;
  onChange: (c: ClientHit | null) => void;
  /** Сообщение у поля (не выбран клиент / нет телефона для долга / ответ сервера). */
  error?: string;
  /** id поля поиска — на него ставится фокус при «не заполнено». */
  inputId: string;
  /** id плашки выбранного клиента (фокус, когда не хватает телефона). */
  boxId?: string;
  /** Заголовок секции (по умолчанию «Клиент»). */
  title?: string;
  required?: boolean;
  /**
   * T-11 — другой поиск (задачи: только видимые клиенты, без «чужих»
   * карточек продажи). По умолчанию — поиск формы продажи.
   */
  search?: (q: string) => Promise<SearchResult>;
  /** Строка «+ Новый клиент» (в задачах — нет). */
  allowCreate?: boolean;
  /** «Недавние» с этого устройства (в задачах — нет: там могут быть чужие). */
  recentList?: boolean;
}) {
  const locale = useLocale();
  const t = salesLabels[locale].picker;
  const cm = common[locale];
  const ui = salesUi[locale];
  const recent = useRecentClients();
  // Офлайн-продажа: держим копию справочника (только для поиска продажи).
  const usesSaleSearch = search === searchClientsForSale;
  useEffect(() => {
    if (usesSaleSearch) void warmClientDirectory().catch(() => undefined);
  }, [usesSaleSearch]);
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
      const res = await (search === searchClientsForSale ? saleSearchWithOfflineCopy(q) : search(q));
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
    pushRecent(c);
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

  const sectionTitle = (
    <span className={required ? requiredMark : undefined}>{title ?? cm.client}</span>
  );
  const sub = (c: ClientHit) => (
    <span className="tnum">
      {clientTypeLabel(c.type, locale)} · {c.phone}
    </span>
  );

  if (value) {
    return (
      <ListSection title={sectionTitle}>
        <li className="group/row">
          <div
            id={boxId}
            tabIndex={boxId ? -1 : undefined}
            className="flex min-h-11 items-center gap-3 ps-4 focus:outline-none focus-visible:bg-ink/[0.06]"
          >
            <input type="hidden" name="clientId" value={value.id} />
            <Monogram name={value.name} />
            <div className="min-w-0 flex-1 py-3">
              <p className="break-words text-[17px] font-semibold leading-snug text-ink">{value.name}</p>
              <p className="tnum text-[15px] text-ink-2">
                {clientTypeLabel(value.type, locale)} · {value.phone}
              </p>
            </div>
            <Button type="button" variant="ghost" size="sm" className="me-2" onClick={() => onChange(null)}>
              {t.change}
            </Button>
          </div>
        </li>
        {error && (
          <li className="px-4 pb-3 text-[13px] font-medium text-carnelian">{error}</li>
        )}
      </ListSection>
    );
  }

  const showRecent = recentList && !creating && query.trim() === "" && recent.length > 0;

  return (
    <>
      <ListSection title={sectionTitle}>
        <BlockRow className="py-2">
          <div className="relative">
            <SearchIconSlot />
            <input
              id={inputId}
              type="search"
              enterKeyHint="search"
              className={searchInputClass}
              placeholder={t.searchPh}
              aria-label={title ?? cm.client}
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
          </div>
          {error && <p className="pt-1.5 text-[13px] font-medium text-carnelian">{error}</p>}
          {busy && <p className="pt-1.5 text-[13px] text-ink-2">{t.searching}</p>}
          {msg && <p className="pt-1.5 text-[15px] text-ink-2">{msg}</p>}
        </BlockRow>
        {hits.map((c) => (
          <ListRow
            key={c.id}
            onClick={() => pick(c)}
            media={<Monogram name={c.name} />}
            title={<Highlight text={c.name} query={query} />}
            subtitle={
              <span className="tnum">
                {clientTypeLabel(c.type, locale)} · <Highlight text={c.phone} query={query} />
              </span>
            }
          />
        ))}
        {allowCreate && (
          <ListRow
            tone="honey"
            title={creating ? t.hideForm : t.newClient}
            onClick={() => {
              setCreating((v) => !v);
              setDup(null);
              setSimilar(null);
              setCreateError(null);
            }}
          />
        )}
      </ListSection>

      {showRecent && (
        <ListSection title={ui.recent}>
          {recent.map((c) => (
            <ListRow
              key={c.id}
              onClick={() => pick(c)}
              media={<Monogram name={c.name} />}
              title={c.name}
              subtitle={sub(c)}
            />
          ))}
        </ListSection>
      )}

      {creating && (
        <ListSection title={t.newTitle}>
          <FormRow label={t.nameLabel} htmlFor={`${inputId}-new-name`} stacked>
            <input
              id={`${inputId}-new-name`}
              className={rowInputLeftClass}
              placeholder={t.namePh}
              autoComplete="off"
              value={newName}
              onChange={(ev) => {
                setNewName(ev.target.value);
                setSimilar(null);
              }}
            />
          </FormRow>
          <FormRow label={cm.phone} htmlFor={`${inputId}-new-phone`}>
            <input
              id={`${inputId}-new-phone`}
              className={rowInputClass}
              inputMode="tel"
              placeholder="+998 90 …"
              autoComplete="tel"
              value={newPhone}
              onChange={(ev) => setNewPhone(ev.target.value)}
            />
          </FormRow>
          <BlockRow className="py-2.5">
            <SegmentedControl
              label={t.typeLabel}
              options={TYPES.map((tp) => ({ value: tp, label: clientTypeLabel(tp, locale) }))}
              value={newType}
              onChange={setNewType}
            />
          </BlockRow>
          {(dup || (similar && similar.length > 0) || createError) && (
            <BlockRow className="flex flex-col gap-2 py-3">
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
              {createError && <p className="text-[13px] font-medium text-carnelian">{createError}</p>}
            </BlockRow>
          )}
          <BlockRow className="py-2.5">
            <Button type="button" className="w-full" pending={saving} onClick={() => void submitNew()}>
              {saving ? t.saving : similar ? t.createAnyway : t.save}
            </Button>
          </BlockRow>
        </ListSection>
      )}
    </>
  );
}
