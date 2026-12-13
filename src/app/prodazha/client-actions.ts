"use server";

// TZ №10+11 Этап 2 — server actions для справочника в форме продажи.
// Поиск / создание клиента и объекта. Сами разделы UI — этап 3.

import { db } from "@/lib/db";
import {
  classifyNewClientDuplicate,
  siteListScope,
  type ClientType,
  type SiteType,
} from "@/lib/clients";
import {
  CLIENT_SEARCH_SALE_TAKE,
  SITE_PICKER_TAKE,
  clientSearchWhere,
  searchClients,
  type ClientSearchHit,
} from "@/lib/client-search";
import {
  validateNewClient,
  validateNewSite,
} from "@/lib/validators/sale-client";
import { getCapabilities, currentActorId } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import prodazhaDict from "@/i18n/prodazha";
import salesLabels from "@/i18n/sales-labels";

export type ClientHit = ClientSearchHit;

export type SiteHit = {
  id: string;
  name: string;
  type: SiteType;
  status: "ACTIVE" | "COMPLETED";
  address: string | null;
};

async function requireSeller(): Promise<
  | { ok: true; managerId: string; canSeeAllClients: boolean }
  | { ok: false; error: string }
> {
  const t = prodazhaDict[await getLocale()].act;
  const caps = await getCapabilities();
  if (!caps.canSell) {
    return { ok: false, error: t.noAccess };
  }
  const managerId = await currentActorId();
  if (!managerId) {
    return { ok: false, error: t.noManager };
  }
  return {
    ok: true,
    managerId,
    canSeeAllClients: caps.canSeeAllClients,
  };
}

/**
 * Поиск клиентов для формы продажи.
 * TZ №14 BUG-02: тот же механизм, что /klienty (client-search.ts) —
 * имя + телефон, partial, без регистра. attachAnyExisting: менеджер
 * находит карточку владельца и по имени (раньше global path был только
 * у телефона ≥7 цифр).
 */
export async function searchClientsForSale(
  query: string,
): Promise<{ ok: true; clients: ClientHit[] } | { ok: false; error: string }> {
  const auth = await requireSeller();
  if (!auth.ok) return auth;

  const clients = await searchClients(db, {
    q: query,
    canSeeAllClients: auth.canSeeAllClients,
    actorId: auth.managerId,
    take: CLIENT_SEARCH_SALE_TAKE,
    attachAnyExisting: true,
  });

  return { ok: true, clients };
}

/**
 * Создать клиента в справочнике (ТЗ №11 §9.1, ТЗ №19 E1).
 * - Телефон совпал (нормализованно) → НЕ плодит дубль: reason=duplicate +
 *   existing — форма предлагает выбрать существующего.
 * - Имя совпало, телефон другой → reason=same_name + similar (с телефонами,
 *   чтобы два «Тимура» различались). Создать можно повторным вызовом с
 *   `allowSameName: true` («Всё равно создать»).
 */
export async function createClientForSale(input: {
  name: string;
  type: string;
  phone: string;
  /** Подтверждение «это другой человек» после предупреждения same_name. */
  allowSameName?: boolean;
}): Promise<
  | { ok: true; client: ClientHit }
  | {
      ok: false;
      reason: "duplicate";
      existing: ClientHit;
      error: string;
    }
  | {
      ok: false;
      reason: "same_name";
      similar: ClientHit[];
      error: string;
    }
  | { ok: false; reason: "validation" | "auth"; error: string; errors?: Record<string, string> }
> {
  const auth = await requireSeller();
  if (!auth.ok) return { ok: false, reason: "auth", error: auth.error };
  const locale = await getLocale();
  const t = prodazhaDict[locale].act;

  const v = validateNewClient(input, locale);
  if (!v.ok) {
    const first = Object.values(v.errors)[0] ?? t.checkClientFields;
    return { ok: false, reason: "validation", error: first, errors: v.errors };
  }

  // Soft dedup: scan recent/all phones (normalized). Index is raw string —
  // we load candidates and match in process (phones stored with various masks).
  // Тот же список проверяем и на совпадение имени (ТЗ №19 E1).
  const candidates = await db.client.findMany({
    select: { id: true, name: true, phone: true, type: true },
    orderBy: { createdAt: "desc" },
    take: 2000,
  });
  const toHit = (c: (typeof candidates)[number]): ClientHit => ({
    id: c.id,
    name: c.name,
    phone: c.phone,
    type: c.type as ClientType,
  });
  const dup = classifyNewClientDuplicate(candidates, v.data);
  if (dup.kind === "phone") {
    return {
      ok: false,
      reason: "duplicate",
      existing: toHit(dup.existing),
      error: t.phoneDup(dup.existing.name),
    };
  }
  if (dup.kind === "name" && !input.allowSameName) {
    return {
      ok: false,
      reason: "same_name",
      similar: dup.similar.map(toHit),
      error: t.sameName,
    };
  }

  const created = await db.client.create({
    data: {
      name: v.data.name,
      type: v.data.type,
      phone: v.data.phone,
      managerId: auth.managerId,
    },
    select: { id: true, name: true, phone: true, type: true },
  });

  return {
    ok: true,
    client: {
      id: created.id,
      name: created.name,
      phone: created.phone,
      type: created.type as ClientType,
    },
  };
}

/**
 * Объекты выбранного клиента (для select в форме).
 *
 * ⚠️ ОБЛАСТЬ ВИДИМОСТИ (аудит 2026-08-10). Поиск клиента в форме продажи
 * намеренно ГЛОБАЛЬНЫЙ (`attachAnyExisting`, ТЗ №14 BUG-02) — менеджер должен
 * находить существующую карточку, а не плодить дубль. Раньше отсюда следовало,
 * что по чужому clientId возвращался ПОЛНЫЙ список объектов (имя, адрес,
 * контактное лицо) — тех самых, которые `/obekty/[id]` этому же менеджеру
 * отдаёт как 404 (`canAccessDirectoryRecord`). Две части системы противоречили
 * друг другу, и более слабая выигрывала.
 *
 * Теперь список объектов подчиняется ТОМУ ЖЕ правилу, что справочник:
 * `siteListScope` — владелец видит все, менеджер только свои (`managerId`).
 * Продажа не ломается: объект опционален («Без объекта»), а нужный менеджер
 * создаёт через `createSiteForSale` — запись сразу становится его.
 */
export async function listSitesForClient(
  clientId: string,
): Promise<{ ok: true; sites: SiteHit[] } | { ok: false; error: string }> {
  const auth = await requireSeller();
  if (!auth.ok) return auth;

  const id = clientId.trim();
  if (!id) return { ok: true, sites: [] };
  const clientNotFound = salesLabels[await getLocale()].res.clientNotFound;

  const client = await db.client.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!client) return { ok: false, error: clientNotFound };

  const sites = await db.site.findMany({
    where: {
      clientId: id,
      ...siteListScope({
        canSeeAllClients: auth.canSeeAllClients,
        actorId: auth.managerId,
      }),
    },
    orderBy: [{ status: "asc" }, { name: "asc" }],
    take: SITE_PICKER_TAKE,
    select: {
      id: true,
      name: true,
      type: true,
      status: true,
      address: true,
    },
  });

  return {
    ok: true,
    sites: sites.map((s) => ({
      id: s.id,
      name: s.name,
      type: s.type as SiteType,
      status: s.status as "ACTIVE" | "COMPLETED",
      address: s.address,
    })),
  };
}

/**
 * Создать объект у клиента. Сразу в справочник, затем выбирается для продажи.
 */
export async function createSiteForSale(input: {
  clientId: string;
  name: string;
  type: string;
  address?: string;
  contactPerson?: string;
}): Promise<
  | { ok: true; site: SiteHit }
  | { ok: false; error: string; errors?: Record<string, string> }
> {
  const auth = await requireSeller();
  if (!auth.ok) return auth;
  const locale = await getLocale();

  const v = validateNewSite({
    clientId: input.clientId,
    name: input.name,
    type: input.type,
    address: input.address ?? "",
    contactPerson: input.contactPerson ?? "",
  }, locale);
  if (!v.ok) {
    const first = Object.values(v.errors)[0] ?? prodazhaDict[locale].act.checkSiteFields;
    return { ok: false, error: first, errors: v.errors };
  }

  const client = await db.client.findUnique({
    where: { id: v.data.clientId },
    select: { id: true },
  });
  if (!client) return { ok: false, error: salesLabels[locale].res.clientNotFound };

  const created = await db.site.create({
    data: {
      name: v.data.name,
      type: v.data.type,
      address: v.data.address,
      contactPerson: v.data.contactPerson,
      clientId: v.data.clientId,
      managerId: auth.managerId,
      status: "ACTIVE",
    },
    select: {
      id: true,
      name: true,
      type: true,
      status: true,
      address: true,
    },
  });

  return {
    ok: true,
    site: {
      id: created.id,
      name: created.name,
      type: created.type as SiteType,
      status: created.status as "ACTIVE" | "COMPLETED",
      address: created.address,
    },
  };
}

/** Сколько клиентов держать на телефоне для поиска без интернета. */
const OFFLINE_CLIENT_DIRECTORY_TAKE = 3000;

/**
 * Офлайн-продажа: клиенты в области видимости продавца — копия на телефоне,
 * чтобы без интернета выбрать клиента (поиск по копии — offline-client-search).
 * Только id, имя, телефон, тип — как в обычном поиске.
 */
export async function listClientDirectoryForSale(): Promise<
  { ok: true; clients: ClientHit[] } | { ok: false; error: string }
> {
  const auth = await requireSeller();
  if (!auth.ok) return auth;
  const rows = await db.client.findMany({
    where: clientSearchWhere({
      q: "",
      canSeeAllClients: auth.canSeeAllClients,
      actorId: auth.managerId,
    }),
    orderBy: { updatedAt: "desc" },
    take: OFFLINE_CLIENT_DIRECTORY_TAKE,
    select: { id: true, name: true, phone: true, type: true },
  });
  return {
    ok: true,
    clients: rows.map((r) => ({ id: r.id, name: r.name, phone: r.phone, type: r.type as ClientType })),
  };
}
