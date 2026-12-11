"use server";

// Тендер ТЗ §4.3.1 (T-21) — справочник «Поставщики»: завести, править,
// в архив / из архива. Владелец и зав. складом (canManageSuppliers) — по
// РЕАЛЬНОЙ сессии. Каждое действие — в «Историю» (SUPPLIER_EDIT).

import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { capabilitiesFor } from "@/lib/permissions";
import { validateSupplier } from "@/lib/suppliers";
import { formError, formOk, type ActionFormState } from "@/lib/action-form-state";

const BACK = "/postavshchiki";

function fail(code: string, anchor = ""): never {
  redirect(`${BACK}?error=${code}${anchor}`);
}

/** id по реальной сессии или null (нет права). */
async function supplierManagerId(): Promise<string | null> {
  const me = await getRealSessionUser();
  if (!me || !capabilitiesFor(me.role, { canSeePurchasePrice: false }).canManageSuppliers) return null;
  return me.id;
}

async function requireSupplierManager(): Promise<string> {
  const id = await supplierManagerId();
  if (!id) fail("denied");
  return id;
}

function readSupplier(formData: FormData) {
  const s = (k: string) => String(formData.get(k) ?? "");
  return validateSupplier({
    name: s("name"),
    country: s("country"),
    phone: s("phone"),
    contact: s("contact"),
    comment: s("comment"),
  });
}

async function nameTaken(name: string, exceptId?: string): Promise<boolean> {
  const hit = await db.supplier.findFirst({
    where: {
      name: { equals: name, mode: "insensitive" },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  return hit !== null;
}

function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

/** Форма «Новый поставщик» (useActionState): ошибка — у поля, ввод не теряется. */
export async function createSupplier(_prev: ActionFormState, formData: FormData): Promise<ActionFormState> {
  const actorId = await supplierManagerId();
  if (!actorId) return formError("denied");
  const parsed = readSupplier(formData);
  if (!parsed.ok) return formError(parsed.error);
  const v = parsed.value;
  if (await nameTaken(v.name)) return formError("taken");
  try {
    await db.$transaction(async (tx) => {
      const s = await tx.supplier.create({ data: v, select: { id: true } });
      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: "SUPPLIER_EDIT",
          entityType: "Supplier",
          entityId: s.id,
          payload: { kind: "supplier.create", ...v },
        },
      });
    });
  } catch (e) {
    if (isUniqueViolation(e)) return formError("taken");
    console.error("[postavshchiki] create:", e);
    return formError("failed");
  }
  revalidatePath(BACK);
  revalidatePath("/priemka");
  return formOk("created");
}

/** Правка карточки (useActionState). */
export async function updateSupplier(_prev: ActionFormState, formData: FormData): Promise<ActionFormState> {
  const actorId = await supplierManagerId();
  if (!actorId) return formError("denied");
  const id = String(formData.get("id") ?? "").trim();
  const parsed = readSupplier(formData);
  if (!parsed.ok) return formError(parsed.error);
  const v = parsed.value;
  const found = id
    ? await db.supplier.findUnique({
        where: { id },
        select: { id: true, name: true, country: true, phone: true, contact: true, comment: true },
      })
    : null;
  if (!found) return formError("notfound");
  if (await nameTaken(v.name, id)) return formError("taken");
  try {
    await db.$transaction(async (tx) => {
      await tx.supplier.update({ where: { id }, data: v });
      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: "SUPPLIER_EDIT",
          entityType: "Supplier",
          entityId: id,
          payload: { kind: "supplier.edit", ...v, from: { ...found, id: undefined } },
        },
      });
    });
  } catch (e) {
    if (isUniqueViolation(e)) return formError("taken");
    console.error("[postavshchiki] update:", e);
    return formError("failed");
  }
  revalidatePath(BACK);
  revalidatePath("/priemka");
  return formOk("saved");
}

/** archived = "1" — в архив, "0" — вернуть. Партии поставщика не трогаются. */
export async function setSupplierArchived(formData: FormData): Promise<void> {
  const actorId = await requireSupplierManager();
  const id = String(formData.get("id") ?? "").trim();
  const archived = String(formData.get("archived") ?? "") === "1";
  const found = id
    ? await db.supplier.findUnique({ where: { id }, select: { id: true, name: true, isArchived: true } })
    : null;
  if (!found) fail("notfound");
  if (found.isArchived !== archived) {
    await db.$transaction(async (tx) => {
      await tx.supplier.update({ where: { id }, data: { isArchived: archived } });
      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: "SUPPLIER_EDIT",
          entityType: "Supplier",
          entityId: id,
          payload: {
            kind: archived ? "supplier.archive" : "supplier.unarchive",
            name: found.name,
          },
        },
      });
    });
  }
  revalidatePath(BACK);
  redirect(`${BACK}?ok=${archived ? "archived" : "restored"}${archived ? "&archived=1" : ""}#s-${id}`);
}
