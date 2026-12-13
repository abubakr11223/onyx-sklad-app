// Офлайн-поиск клиента в форме продажи: копия справочника на телефоне
// (listClientDirectoryForSale + всё, что находил обычный поиск), поиск по
// имени (кириллица ⇄ латиница), телефону — как на сервере (client-search.ts).
import { nameVariantsOf } from "@/lib/global-search-query";
import type { ClientSearchHit } from "@/lib/client-search";

export const CLIENT_DIR_KEY = "sale:clients";
/** Как часто обновлять копию справочника при живой сети. */
export const CLIENT_DIR_REFRESH_MS = 30 * 60 * 1000;
const MAX_HITS = 20;

export interface ClientDirCopy {
  at: number;
  clients: ClientSearchHit[];
}

function digitsOf(s: string): string {
  return s.replace(/\D+/g, "");
}

/** Поиск по копии: подстрока имени (и его транслитерации) или цифр телефона. */
export function filterClientsOffline(list: ClientSearchHit[], raw: string): ClientSearchHit[] {
  const q = raw.trim().replace(/\s+/g, " ").toLowerCase();
  if (!q) return [];
  const names = [q, ...nameVariantsOf(q).map((v) => v.toLowerCase())];
  const digits = digitsOf(q);
  const out: ClientSearchHit[] = [];
  for (const c of list) {
    const name = c.name.toLowerCase();
    const phone = c.phone;
    const hit =
      names.some((n) => name.includes(n)) ||
      phone.includes(q) ||
      (digits.length >= 2 && digitsOf(phone).includes(digits));
    if (hit) out.push(c);
    if (out.length >= MAX_HITS) break;
  }
  return out;
}

/** Слить найденных онлайн в копию (новые — вперёд, без дублей). */
export function mergeClients(base: ClientSearchHit[], fresh: ClientSearchHit[]): ClientSearchHit[] {
  const seen = new Set(fresh.map((c) => c.id));
  return [...fresh, ...base.filter((c) => !seen.has(c.id))];
}
