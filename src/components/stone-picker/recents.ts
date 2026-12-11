"use client";

// «Недавние» камни — последние выбранные виды на этом устройстве
// (localStorage, как «Недавние» клиенты в ClientPicker). Только то, что нужно
// для строки списка; актуальные данные вида подтягиваются при выборе.
import { useSyncExternalStore } from "react";

export interface RecentStone {
  id: string;
  name: string;
  rockType: string;
  photoId: string | null;
}

const KEY = "onyx-recent-stones";
export const RECENT_STONES_MAX = 5;
const listeners = new Set<() => void>();
let cache: { raw: string | null; list: RecentStone[] } = { raw: null, list: [] };
const EMPTY: RecentStone[] = [];

/** Разбор сохранённого списка: мусор и чужие поля отбрасываются. */
export function parseRecentStones(raw: string | null): RecentStone[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: RecentStone[] = [];
    for (const x of parsed) {
      if (!x || typeof x !== "object") continue;
      const r = x as Record<string, unknown>;
      if (typeof r.id !== "string" || typeof r.name !== "string") continue;
      out.push({
        id: r.id,
        name: r.name,
        rockType: typeof r.rockType === "string" ? r.rockType : "",
        photoId: typeof r.photoId === "string" ? r.photoId : null,
      });
    }
    return out.slice(0, RECENT_STONES_MAX);
  } catch {
    return [];
  }
}

/** Новый выбор — наверх, без повторов, не длиннее лимита. */
export function withRecentStone(list: readonly RecentStone[], s: RecentStone): RecentStone[] {
  return [s, ...list.filter((x) => x.id !== s.id)].slice(0, RECENT_STONES_MAX);
}

function read(): RecentStone[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    raw = null;
  }
  if (raw === cache.raw) return cache.list;
  cache = { raw, list: parseRecentStones(raw) };
  return cache.list;
}

export function pushRecentStone(s: RecentStone) {
  try {
    window.localStorage.setItem(
      KEY,
      JSON.stringify(withRecentStone(read(), { id: s.id, name: s.name, rockType: s.rockType, photoId: s.photoId })),
    );
  } catch {
    /* приватный режим — без «недавних» */
  }
  listeners.forEach((fn) => fn());
}

export function dropRecentStone(id: string) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(read().filter((x) => x.id !== id)));
  } catch {
    /* нет хранилища */
  }
  listeners.forEach((fn) => fn());
}

export function useRecentStones(): RecentStone[] {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    read,
    () => EMPTY,
  );
}
