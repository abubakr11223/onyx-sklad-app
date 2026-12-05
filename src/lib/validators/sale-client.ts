// TZ №10+11 Этап 2 — блок «Клиент / Объект» на шаге оформления продажи.
// Чистая валидация (без БД): server action + unit-тесты.
// Клиент обязателен (clientId существующей карточки). Объект — нет.

import {
  isClientType,
  isSiteType,
  type ClientType,
  type SiteType,
} from "@/lib/clients";
import type { Locale } from "@/lib/i18n/locale";
import salesLabels from "@/i18n/sales-labels";

export interface SaleClientFormInput {
  /** id выбранного/только что созданного клиента. Пусто = ошибка. */
  clientId: string;
  /** id объекта или пусто («без объекта»). */
  siteId: string;
  /**
   * Явный режим объекта: "none" | "existing" | "".
   * "existing" требует siteId; "none"/пусто + пустой siteId = без объекта.
   */
  siteMode: string;
}

export interface ValidSaleClientLink {
  clientId: string;
  /** null = частная продажа без объекта. */
  siteId: string | null;
}

export type SaleClientErrors = Record<string, string>;

export type SaleClientResult =
  | { ok: true; data: ValidSaleClientLink }
  | { ok: false; errors: SaleClientErrors };

/**
 * Валидирует привязку продажи к справочнику (TZ §6).
 * clientId обязателен — прямой POST без UI обязан отсекаться.
 * siteId необязателен.
 */
export function validateSaleClientLink(
  input: SaleClientFormInput,
  locale: Locale = "ru",
): SaleClientResult {
  const t = salesLabels[locale].v;
  const errors: SaleClientErrors = {};

  const clientId = (input.clientId ?? "").trim();
  if (!clientId) {
    errors.clientId = t.clientRequired;
  }

  const siteMode = (input.siteMode ?? "").trim();
  const siteIdRaw = (input.siteId ?? "").trim();
  let siteId: string | null = null;

  if (siteMode === "existing") {
    if (!siteIdRaw) {
      errors.siteId = t.siteRequired;
    } else {
      siteId = siteIdRaw;
    }
  } else if (siteIdRaw && siteMode !== "none") {
    // Hidden field alone is enough (form may omit siteMode).
    siteId = siteIdRaw;
  }
  // siteMode "none" or empty + no siteId → null (частная продажа).

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, data: { clientId, siteId } };
}

/** Поля быстрого создания клиента (до привязки к продаже). */
export interface NewClientInput {
  name: string;
  type: string;
  phone: string;
}

export interface ValidNewClient {
  name: string;
  type: ClientType;
  phone: string;
}

export function validateNewClient(
  input: NewClientInput,
  locale: Locale = "ru",
): { ok: true; data: ValidNewClient } | { ok: false; errors: SaleClientErrors } {
  const t = salesLabels[locale].v;
  const errors: SaleClientErrors = {};
  const name = (input.name ?? "").trim();
  if (!name) errors.newClientName = t.nameRequired;

  const typeRaw = (input.type ?? "").trim();
  let type: ClientType | null = null;
  if (!typeRaw) {
    errors.newClientType = t.typeRequired;
  } else if (!isClientType(typeRaw)) {
    errors.newClientType = t.typeUnknown;
  } else {
    type = typeRaw;
  }

  const phone = (input.phone ?? "").trim();
  if (!phone) {
    errors.newClientPhone = t.phoneRequired;
  } else if (phone.replace(/\D+/g, "").length < 7) {
    errors.newClientPhone = t.phoneShort;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, data: { name, type: type!, phone } };
}

/** Поля быстрого создания объекта. */
export interface NewSiteInput {
  name: string;
  type: string;
  address: string;
  contactPerson: string;
  clientId: string;
}

export interface ValidNewSite {
  name: string;
  type: SiteType;
  address: string | null;
  contactPerson: string | null;
  clientId: string;
}

export function validateNewSite(
  input: NewSiteInput,
  locale: Locale = "ru",
): { ok: true; data: ValidNewSite } | { ok: false; errors: SaleClientErrors } {
  const t = salesLabels[locale].v;
  const errors: SaleClientErrors = {};
  const clientId = (input.clientId ?? "").trim();
  if (!clientId) errors.clientId = t.clientFirst;

  const name = (input.name ?? "").trim();
  if (!name) errors.newSiteName = t.siteNameRequired;

  const typeRaw = (input.type ?? "").trim();
  let type: SiteType | null = null;
  if (!typeRaw) {
    errors.newSiteType = t.siteTypeRequired;
  } else if (!isSiteType(typeRaw)) {
    errors.newSiteType = t.siteTypeUnknown;
  } else {
    type = typeRaw;
  }

  const address = (input.address ?? "").trim() || null;
  const contactPerson = (input.contactPerson ?? "").trim() || null;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: { name, type: type!, address, contactPerson, clientId },
  };
}
