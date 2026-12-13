// Офлайн-запись — браузерная часть: IndexedDB + fetch + событие для UI.
// Логика очереди — в outbox.ts (чистая, с тестами); здесь только связка.

import { isEffectivelyOffline } from "./reachability";
import { idbAll, idbAvailable, idbClear, idbDelete, idbGet, idbPut } from "./idb";
import {
  flushQueue,
  interpretReplay,
  isNetworkError,
  labelOf,
  newOutboxItem,
  replayFormData,
  resetForRetry,
  serializeFormData,
  type FlushReport,
  type KvStore,
  type OutboxItem,
  type OutboxKind,
} from "./outbox";

/** Событие «очередь изменилась» — его слушает индикатор и формы. */
export const OUTBOX_EVENT = "onyx-outbox";

/** id текущего пользователя: layout ставит <body data-onyx-uid>. */
export function currentUid(): string {
  if (typeof document === "undefined") return "";
  return document.body?.dataset.onyxUid ?? "";
}

/** Нет интернета: браузер так говорит или сервер не отвечает (reachability.ts). */
export function isOffline(): boolean {
  return isEffectivelyOffline();
}

function emit(detail?: { sent?: OutboxItem[]; rejected?: OutboxItem[] }) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OUTBOX_EVENT, { detail }));
}

const idbStore: KvStore = {
  all: () => idbAll<OutboxItem>("outbox"),
  put: (item) => idbPut("outbox", item),
  delete: (id) => idbDelete("outbox", id),
};

export async function listOutbox(): Promise<OutboxItem[]> {
  const uid = currentUid();
  const all = await idbAll<OutboxItem>("outbox").catch(() => [] as OutboxItem[]);
  return all.filter((i) => i.uid === uid).sort((a, b) => a.createdAt - b.createdAt);
}

/**
 * Положить форму в очередь. true — записано на телефоне (уйдёт само), false —
 * хранить негде (нет IndexedDB / нет mutationId / не вошёл).
 */
export async function enqueueForm(kind: OutboxKind, fd: FormData, label: string): Promise<boolean> {
  if (!idbAvailable()) return false;
  const uid = currentUid();
  if (!uid) return false;
  const item = newOutboxItem({ kind, uid, label, fields: serializeFormData(fd) });
  if (!item) return false;
  try {
    // Тот же mutationId (двойное касание) — та же строка, не вторая запись.
    const prev = await idbGet<OutboxItem>("outbox", item.id);
    await idbPut("outbox", prev ? { ...item, createdAt: prev.createdAt } : item);
  } catch {
    return false;
  }
  emit();
  return true;
}

export async function removeOutboxItem(id: string): Promise<void> {
  await idbDelete("outbox", id).catch(() => undefined);
  emit();
}

export async function retryOutboxItem(id: string): Promise<void> {
  const item = await idbGet<OutboxItem>("outbox", id).catch(() => null);
  if (item) await idbPut("outbox", resetForRetry(item)).catch(() => undefined);
  emit();
  void flushOutbox();
}

async function sendOne(item: OutboxItem) {
  const res = await fetch("/api/offline/replay", {
    method: "POST",
    body: replayFormData(item),
    credentials: "same-origin",
    cache: "no-store",
    // Сессия истекла — proxy отвечает редиректом на /login; не идём за ним,
    // а считаем «нужен вход» (очередь ждёт, ничего не теряется).
    redirect: "manual",
  });
  if (res.type === "opaqueredirect" || (res.status >= 300 && res.status < 400)) return { result: "auth" as const };
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return interpretReplay(res.status, body);
}

let flushing: Promise<FlushReport | null> | null = null;

/** Отправить очередь (один проход за раз). */
export function flushOutbox(): Promise<FlushReport | null> {
  if (flushing) return flushing;
  if (!idbAvailable() || isOffline()) return Promise.resolve(null);
  const uid = currentUid();
  if (!uid) return Promise.resolve(null);
  flushing = flushQueue(idbStore, sendOne, uid)
    .then((r) => {
      if (r.sent.length > 0 || r.rejected.length > 0) emit({ sent: r.sent, rejected: r.rejected });
      else emit();
      return r;
    })
    .catch(() => null)
    .finally(() => {
      flushing = null;
    });
  return flushing;
}

export interface OfflineQueueOpts {
  kind: OutboxKind;
  /** Подпись строки очереди; по умолчанию — скрытое поле OFFLINE_LABEL_FIELD. */
  label?: (fd: FormData) => string;
  /** Записано на телефоне — показать «Сохранено, уйдёт само». */
  onQueued: () => void;
  /** Сохранить негде (старый браузер / не вошёл) — прежний тост «не отправлено». */
  onUnsaved?: () => void;
}

/**
 * Обёртка server action формы (useActionState): нет сети или запрос упал на
 * сети → форма уходит в очередь, onQueued() показывает «Сохранено». Ответ
 * сервера (ошибки полей, конфликт, redirect) проходит как раньше.
 */
export function withOfflineQueue<S>(
  action: (prev: S, fd: FormData) => Promise<S>,
  opts: OfflineQueueOpts,
): (prev: S, fd: FormData) => Promise<S> {
  return async (prev, fd) => {
    if (isOffline()) {
      if (await enqueueForm(opts.kind, fd, (opts.label ? opts.label(fd) : labelOf(fd)))) opts.onQueued();
      else opts.onUnsaved?.();
      return prev;
    }
    try {
      return await action(prev, fd);
    } catch (e) {
      if (isNetworkError(e) && (await enqueueForm(opts.kind, fd, (opts.label ? opts.label(fd) : labelOf(fd))))) {
        opts.onQueued();
        return prev;
      }
      throw e;
    }
  };
}

/** То же для простой формы `action={serverAction}` (без состояния). */
export function withOfflineQueueVoid(
  action: (fd: FormData) => Promise<void>,
  opts: OfflineQueueOpts,
): (fd: FormData) => Promise<void> {
  const wrapped = withOfflineQueue<null>(
    async (_p, fd) => {
      await action(fd);
      return null;
    },
    opts,
  );
  return async (fd) => {
    await wrapped(null, fd);
  };
}

// ───────────────────── кэш справочников для офлайна ─────────────────────

interface CacheRow<T> {
  key: string;
  uid: string;
  at: number;
  value: T;
}

const cacheKey = (uid: string, key: string) => `${uid}|${key}`;

export async function cacheGet<T>(key: string): Promise<T | null> {
  const uid = currentUid();
  if (!uid) return null;
  const row = await idbGet<CacheRow<T>>("cache", cacheKey(uid, key)).catch(() => null);
  return row && row.uid === uid ? row.value : null;
}

export async function cachePut<T>(key: string, value: T): Promise<void> {
  const uid = currentUid();
  if (!uid) return;
  await idbPut<CacheRow<T>>("cache", { key: cacheKey(uid, key), uid, at: Date.now(), value }).catch(
    () => undefined,
  );
}

/** Все записи кэша текущего пользователя с ключом, начинающимся на prefix. */
export async function cacheScan<T>(prefix: string): Promise<T[]> {
  const uid = currentUid();
  if (!uid) return [];
  const rows = await idbAll<CacheRow<T>>("cache").catch(() => [] as CacheRow<T>[]);
  const p = cacheKey(uid, prefix);
  return rows.filter((r) => r.uid === uid && r.key.startsWith(p)).map((r) => r.value);
}

/** Сменился пользователь / выход — чужие справочники с телефона долой. */
export async function clearReadCacheExcept(uid: string): Promise<void> {
  const rows = await idbAll<CacheRow<unknown>>("cache").catch(() => [] as CacheRow<unknown>[]);
  if (rows.length === 0) return;
  if (!uid) {
    await idbClear("cache").catch(() => undefined);
    return;
  }
  for (const r of rows) if (r.uid !== uid) await idbDelete("cache", r.key).catch(() => undefined);
}

/**
 * Чтение с сервера с запасной копией: есть сеть — свежий ответ (и копия на
 * телефон), нет сети или запрос упал на сети — последняя копия. Нет копии —
 * исходная ошибка.
 */
export async function cachedRead<T>(
  key: string,
  fetcher: () => Promise<T>,
  opts: { keep?: (v: T) => boolean } = {},
): Promise<T> {
  if (isOffline()) {
    const hit = await cacheGet<T>(key);
    if (hit !== null) return hit;
  }
  try {
    const v = await fetcher();
    if (opts.keep ? opts.keep(v) : v !== null && v !== undefined) void cachePut(key, v);
    return v;
  } catch (e) {
    if (isNetworkError(e)) {
      const hit = await cacheGet<T>(key);
      if (hit !== null) return hit;
    }
    throw e;
  }
}
