// Тендер ТЗ §4.3.1 (T-21) — справочник поставщиков.
//
// Чистая валидация карточки поставщика + выбор поставщика в приёмке
// (существующий / «+ новый поставщик» по имени). Старое свободное поле
// Batch.supplierNote остаётся как «Документ / примечание» и показывается у
// старых партий — миграции текста в справочник нет (как и в T-03).

import type { Prisma } from "@prisma/client";

export const SUPPLIER_LIMITS = {
  nameMax: 120,
  countryMax: 80,
  phoneMax: 40,
  contactMax: 120,
  commentMax: 500,
} as const;

export interface SupplierInput {
  name: string;
  country: string;
  phone: string;
  contact: string;
  comment: string;
}

export interface ValidSupplier {
  name: string;
  country: string | null;
  phone: string | null;
  contact: string | null;
  comment: string | null;
}

export type SupplierError = "name" | "country" | "phone" | "contact" | "comment";

/** Имя поставщика: обрезка и схлопывание пробелов; пусто/слишком длинно → null. */
export function normalizeSupplierName(raw: string): string | null {
  const s = raw.trim().replace(/\s+/g, " ");
  if (!s || s.length > SUPPLIER_LIMITS.nameMax) return null;
  return s;
}

function optional(raw: string, max: number): { ok: true; value: string | null } | { ok: false } {
  const s = raw.trim();
  if (s.length > max) return { ok: false };
  return { ok: true, value: s || null };
}

/**
 * Телефон поставщика — любой страны, можно два номера через запятую: цифры,
 * «+», пробелы, скобки, дефис, точка, «,» «;» «/»; 5–30 цифр. Буквы и прочий
 * мусор — ошибка (иначе по номеру не позвонить).
 */
export function isSupplierPhone(s: string): boolean {
  if (!/^[\d\s+().,;/-]+$/.test(s)) return false;
  const digits = s.replace(/\D/g, "").length;
  return digits >= 5 && digits <= 30;
}

export function validateSupplier(
  input: SupplierInput,
): { ok: true; value: ValidSupplier } | { ok: false; error: SupplierError } {
  const name = normalizeSupplierName(input.name);
  if (!name) return { ok: false, error: "name" };
  const country = optional(input.country, SUPPLIER_LIMITS.countryMax);
  if (!country.ok) return { ok: false, error: "country" };
  const phone = optional(input.phone, SUPPLIER_LIMITS.phoneMax);
  if (!phone.ok || (phone.value !== null && !isSupplierPhone(phone.value))) return { ok: false, error: "phone" };
  const contact = optional(input.contact, SUPPLIER_LIMITS.contactMax);
  if (!contact.ok) return { ok: false, error: "contact" };
  const comment = optional(input.comment, SUPPLIER_LIMITS.commentMax);
  if (!comment.ok) return { ok: false, error: "comment" };
  return {
    ok: true,
    value: {
      name,
      country: country.value,
      phone: phone.value,
      contact: contact.value,
      comment: comment.value,
    },
  };
}

/** Значение селекта «Поставщик», означающее «+ новый поставщик». */
export const NEW_SUPPLIER_VALUE = "__new__";

export type SupplierChoice =
  | { kind: "none" }
  | { kind: "existing"; id: string }
  | { kind: "new"; name: string };

/**
 * Поля формы (supplierId, newSupplierName) → выбор. «Новый» без имени —
 * ошибка (форма требует имя); слишком длинное имя — тоже.
 */
export function parseSupplierChoice(
  supplierId: string,
  newSupplierName: string,
): { ok: true; value: SupplierChoice } | { ok: false } {
  const id = supplierId.trim();
  if (id === "") return { ok: true, value: { kind: "none" } };
  if (id === NEW_SUPPLIER_VALUE) {
    const name = normalizeSupplierName(newSupplierName);
    return name ? { ok: true, value: { kind: "new", name } } : { ok: false };
  }
  return { ok: true, value: { kind: "existing", id } };
}

export type SupplierTx = Pick<Prisma.TransactionClient, "supplier">;

/**
 * Выбор → id поставщика внутри транзакции приёмки.
 *  • existing: должен существовать и не быть в архиве (иначе null — партия
 *    без поставщика не теряется, но вызывающий покажет ошибку);
 *  • new: тот же поставщик без регистра уже есть → берём его (а если он в
 *    архиве — возвращаем из архива); иначе создаём.
 * Возвращает { id, created } или null (не найден / архив).
 */
export async function resolveSupplierChoice(
  tx: SupplierTx,
  choice: SupplierChoice,
): Promise<{ id: string; created: boolean } | null | undefined> {
  if (choice.kind === "none") return undefined;
  if (choice.kind === "existing") {
    const s = await tx.supplier.findUnique({
      where: { id: choice.id },
      select: { id: true, isArchived: true },
    });
    if (!s || s.isArchived) return null;
    return { id: s.id, created: false };
  }
  const same = await tx.supplier.findFirst({
    where: { name: { equals: choice.name, mode: "insensitive" } },
    select: { id: true, isArchived: true },
  });
  if (same) {
    if (same.isArchived) {
      await tx.supplier.update({
        where: { id: same.id },
        data: { isArchived: false },
        select: { id: true },
      });
    }
    return { id: same.id, created: false };
  }
  const created = await tx.supplier.create({
    data: { name: choice.name },
    select: { id: true },
  });
  return { id: created.id, created: true };
}

/** Список справочника: поиск по названию, стране, контакту и телефону (без регистра). */
export function supplierListWhere(q: string, showArchived: boolean): Prisma.SupplierWhereInput {
  const where: Prisma.SupplierWhereInput = showArchived ? {} : { isArchived: false };
  if (!q) return where;
  const like = { contains: q, mode: "insensitive" as const };
  return { ...where, OR: [{ name: like }, { country: like }, { contact: like }, { phone: like }] };
}
