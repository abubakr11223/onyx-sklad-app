// Тендер ТЗ T-02 (§4.7.1) — расширенная карточка клиента.
//
// Поверх обязательного B2C/B2B (`type`, на нём держатся продажа, накладная и
// сводка) — подробный вид `kind`, e-mail, мессенджеры, источник привлечения и
// реквизиты юрлица. Модуль чистый (без БД и next): валидатор формы, разбор
// Json-полей, «вид по умолчанию» из типа и разница для AuditLog CLIENT_EDIT.
//
// Правила:
//   • kind не выбран → показываем вид по типу (B2C → физлицо, B2B → юрлицо);
//     в базе остаётся null, пока его не выберут явно.
//   • Реквизиты есть только у юридических видов (всё, кроме физлица). Если вид
//     сменили на физлицо — реквизиты не сохраняются (null).
//   • Пустые мессенджеры/реквизиты → null, а не `{}`.

import type { ClientType } from "@/lib/clients";
import type { Locale } from "@/lib/i18n/locale";
import clientProfile from "@/i18n/client-profile";

export type ClientKind =
  | "INDIVIDUAL"
  | "COMPANY"
  | "DESIGN_STUDIO"
  | "CONTRACTOR"
  | "DEVELOPER";

export type ClientSource =
  | "SHOWROOM"
  | "REFERRAL"
  | "INSTAGRAM"
  | "TELEGRAM"
  | "WEBSITE"
  | "PARTNER"
  | "REPEAT"
  | "OTHER";

export const CLIENT_KINDS: readonly ClientKind[] = [
  "INDIVIDUAL",
  "COMPANY",
  "DESIGN_STUDIO",
  "CONTRACTOR",
  "DEVELOPER",
] as const;

export const CLIENT_SOURCES: readonly ClientSource[] = [
  "SHOWROOM",
  "REFERRAL",
  "INSTAGRAM",
  "TELEGRAM",
  "WEBSITE",
  "PARTNER",
  "REPEAT",
  "OTHER",
] as const;

/** Юридические виды — у них есть реквизиты. */
export const LEGAL_CLIENT_KINDS: readonly ClientKind[] = [
  "COMPANY",
  "DESIGN_STUDIO",
  "CONTRACTOR",
  "DEVELOPER",
] as const;

export const MESSENGER_KEYS = ["telegram", "whatsapp", "instagram"] as const;
export type MessengerKey = (typeof MESSENGER_KEYS)[number];
export type ClientMessengers = Partial<Record<MessengerKey, string>>;

export const REQUISITE_KEYS = [
  "inn",
  "mfo",
  "account",
  "bank",
  "legalAddress",
  "director",
] as const;
export type RequisiteKey = (typeof REQUISITE_KEYS)[number];
export type ClientRequisites = Partial<Record<RequisiteKey, string>>;

export function isClientKind(v: unknown): v is ClientKind {
  return typeof v === "string" && (CLIENT_KINDS as readonly string[]).includes(v);
}

export function isClientSource(v: unknown): v is ClientSource {
  return typeof v === "string" && (CLIENT_SOURCES as readonly string[]).includes(v);
}

export function isLegalKind(kind: ClientKind): boolean {
  return (LEGAL_CLIENT_KINDS as readonly string[]).includes(kind);
}

/** Вид по типу, когда он не выбран: B2C → физлицо, B2B → юрлицо. */
export function defaultKindForType(type: ClientType): ClientKind {
  return type === "B2B" ? "COMPANY" : "INDIVIDUAL";
}

/** Вид для показа и фильтра: выбранный, иначе — по типу. */
export function effectiveClientKind(c: { kind: string | null | undefined; type: ClientType }): ClientKind {
  return isClientKind(c.kind) ? c.kind : defaultKindForType(c.type);
}

/**
 * Prisma-условие фильтра «вид»: явный kind ИЛИ (kind пуст и тип даёт этот вид
 * по умолчанию). Без @prisma/client — простой объект, кладётся в AND.
 */
export function clientKindWhere(kind: ClientKind): {
  OR: Array<{ kind: ClientKind } | { kind: null; type: ClientType }>;
} {
  const or: Array<{ kind: ClientKind } | { kind: null; type: ClientType }> = [{ kind }];
  if (kind === "INDIVIDUAL") or.push({ kind: null, type: "B2C" });
  if (kind === "COMPANY") or.push({ kind: null, type: "B2B" });
  return { OR: or };
}

const MAX_SHORT = 120;
const MAX_LONG = 500;

function cleanStr(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

/** Json из базы → только известные непустые строковые ключи (мусор отбрасываем). */
function pickStrings<K extends string>(raw: unknown, keys: readonly K[]): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const k of keys) {
    const v = cleanStr((raw as Record<string, unknown>)[k], MAX_LONG);
    if (v) out[k] = v;
  }
  return out;
}

export function parseMessengers(raw: unknown): ClientMessengers {
  return pickStrings(raw, MESSENGER_KEYS);
}

export function parseRequisites(raw: unknown): ClientRequisites {
  return pickStrings(raw, REQUISITE_KEYS);
}

/** Пустой объект → null (в базу не пишем `{}`). */
export function jsonOrNull<T extends Record<string, string | undefined>>(o: T): T | null {
  return Object.values(o).some((v) => typeof v === "string" && v.length > 0) ? o : null;
}

/** Простой и строгий e-mail: одна «@», домен с точкой, без пробелов. */
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

export function isValidEmail(v: string): boolean {
  return v.length <= 254 && EMAIL_RE.test(v);
}

// ───────────────────────── Валидатор формы ─────────────────────────

/** Сырые поля формы (FormData → строки). */
export type ClientProfileInput = {
  name?: string;
  type?: string;
  phone?: string;
  kind?: string;
  email?: string;
  extraContacts?: string;
  comment?: string;
  source?: string;
  sourceNote?: string;
} & Partial<Record<`messenger_${MessengerKey}`, string>> &
  Partial<Record<`req_${RequisiteKey}`, string>>;

export type ValidClientProfile = {
  name: string;
  type: ClientType;
  phone: string;
  kind: ClientKind | null;
  email: string | null;
  extraContacts: string | null;
  comment: string | null;
  source: ClientSource | null;
  sourceNote: string | null;
  messengers: ClientMessengers | null;
  requisites: ClientRequisites | null;
};

export type ClientProfileResult =
  | { ok: true; data: ValidClientProfile }
  | { ok: false; errors: Record<string, string> };

export function validateClientProfile(
  input: ClientProfileInput,
  locale: Locale = "ru",
): ClientProfileResult {
  const t = clientProfile[locale].v;
  const errors: Record<string, string> = {};

  const name = cleanStr(input.name, MAX_SHORT);
  if (!name) errors.name = t.nameRequired;

  const typeRaw = cleanStr(input.type, 10);
  let type: ClientType | null = null;
  if (typeRaw === "B2C" || typeRaw === "B2B") type = typeRaw;
  else errors.type = typeRaw ? t.typeUnknown : t.typeRequired;

  const phone = cleanStr(input.phone, 40);
  if (!phone) errors.phone = t.phoneRequired;
  else if (phone.replace(/\D+/g, "").length < 7) errors.phone = t.phoneShort;

  const kindRaw = cleanStr(input.kind, 20);
  let kind: ClientKind | null = null;
  if (kindRaw) {
    if (isClientKind(kindRaw)) kind = kindRaw;
    else errors.kind = t.kindUnknown;
  }

  const emailRaw = cleanStr(input.email, 300).toLowerCase();
  let email: string | null = null;
  if (emailRaw) {
    if (isValidEmail(emailRaw)) email = emailRaw;
    else errors.email = t.emailInvalid;
  }

  const sourceRaw = cleanStr(input.source, 20);
  let source: ClientSource | null = null;
  if (sourceRaw) {
    if (isClientSource(sourceRaw)) source = sourceRaw;
    else errors.source = t.sourceUnknown;
  }
  const sourceNote = cleanStr(input.sourceNote, MAX_LONG) || null;

  const messengers: ClientMessengers = {};
  for (const k of MESSENGER_KEYS) {
    const v = cleanStr(input[`messenger_${k}`], MAX_SHORT);
    if (v) messengers[k] = v;
  }

  // Реквизиты — только у юридического вида (выбранного или по типу).
  const effKind = kind ?? (type ? defaultKindForType(type) : "INDIVIDUAL");
  const requisites: ClientRequisites = {};
  if (isLegalKind(effKind)) {
    for (const k of REQUISITE_KEYS) {
      const v = cleanStr(input[`req_${k}`], MAX_LONG);
      if (v) requisites[k] = v;
    }
    const inn = requisites.inn;
    if (inn && !/^\d{9}$/.test(inn.replace(/\s+/g, ""))) errors.req_inn = t.innInvalid;
    else if (inn) requisites.inn = inn.replace(/\s+/g, "");
    const mfo = requisites.mfo;
    if (mfo && !/^\d{5}$/.test(mfo.replace(/\s+/g, ""))) errors.req_mfo = t.mfoInvalid;
    else if (mfo) requisites.mfo = mfo.replace(/\s+/g, "");
    const acc = requisites.account;
    if (acc && !/^\d{20}$/.test(acc.replace(/\s+/g, ""))) errors.req_account = t.accountInvalid;
    else if (acc) requisites.account = acc.replace(/\s+/g, "");
  }

  const extraContacts = (typeof input.extraContacts === "string" ? input.extraContacts.trim().slice(0, MAX_LONG) : "") || null;
  const comment = (typeof input.comment === "string" ? input.comment.trim().slice(0, 2000) : "") || null;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: {
      name,
      type: type!,
      phone,
      kind,
      email,
      extraContacts,
      comment,
      source,
      sourceNote: source ? sourceNote : null,
      messengers: jsonOrNull(messengers),
      requisites: jsonOrNull(requisites),
    },
  };
}

/** FormData → сырые поля валидатора (все известные ключи). */
export function clientProfileInputFromForm(fd: { get(name: string): unknown }): ClientProfileInput {
  const s = (k: string) => {
    const v = fd.get(k);
    return typeof v === "string" ? v : "";
  };
  const input: Record<string, string> = {
    name: s("name"),
    type: s("type"),
    phone: s("phone"),
    kind: s("kind"),
    email: s("email"),
    extraContacts: s("extraContacts"),
    comment: s("comment"),
    source: s("source"),
    sourceNote: s("sourceNote"),
  };
  for (const k of MESSENGER_KEYS) input[`messenger_${k}`] = s(`messenger_${k}`);
  for (const k of REQUISITE_KEYS) input[`req_${k}`] = s(`req_${k}`);
  return input as ClientProfileInput;
}

// ───────────────────────── Разница для AuditLog ─────────────────────────

/** Сохранённая карточка в форме, сравнимой с ValidClientProfile. */
export type StoredClientProfile = {
  name: string;
  type: ClientType;
  phone: string;
  kind: string | null;
  email: string | null;
  extraContacts: string | null;
  comment: string | null;
  source: string | null;
  sourceNote: string | null;
  messengers: unknown;
  requisites: unknown;
};

const PROFILE_FIELDS = [
  "name",
  "type",
  "phone",
  "kind",
  "email",
  "extraContacts",
  "comment",
  "source",
  "sourceNote",
  "messengers",
  "requisites",
] as const;

function norm(field: (typeof PROFILE_FIELDS)[number], v: unknown): unknown {
  if (field === "messengers") return jsonOrNull(parseMessengers(v));
  if (field === "requisites") return jsonOrNull(parseRequisites(v));
  return v ?? null;
}

function sameJson(a: unknown, b: unknown): boolean {
  const stable = (x: unknown) =>
    x && typeof x === "object" ? JSON.stringify(Object.fromEntries(Object.entries(x).sort())) : JSON.stringify(x ?? null);
  return stable(a) === stable(b);
}

/**
 * Что поменялось: { поле: { from, to } } — payload AuditLog CLIENT_EDIT.
 * Пусто — правки нет (запись в журнал не нужна).
 */
export function clientProfileDiff(
  before: StoredClientProfile,
  after: ValidClientProfile,
): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const f of PROFILE_FIELDS) {
    const a = norm(f, before[f]);
    const b = norm(f, after[f]);
    if (!sameJson(a, b)) out[f] = { from: a, to: b };
  }
  return out;
}

/** Значения формы из карточки (правка) или пустые (создание). */
export function clientFormValues(
  row: Partial<StoredClientProfile> | null,
): Record<string, string> {
  const out: Record<string, string> = {
    name: row?.name ?? "",
    type: row?.type ?? "B2C",
    phone: row?.phone ?? "",
    kind: isClientKind(row?.kind) ? row!.kind! : "",
    email: row?.email ?? "",
    extraContacts: row?.extraContacts ?? "",
    comment: row?.comment ?? "",
    source: isClientSource(row?.source) ? row!.source! : "",
    sourceNote: row?.sourceNote ?? "",
  };
  const m = parseMessengers(row?.messengers);
  for (const k of MESSENGER_KEYS) out[`messenger_${k}`] = m[k] ?? "";
  const r = parseRequisites(row?.requisites);
  for (const k of REQUISITE_KEYS) out[`req_${k}`] = r[k] ?? "";
  return out;
}
