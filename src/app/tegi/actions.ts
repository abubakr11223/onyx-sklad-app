"use server";

// Тендер ТЗ §4.1 (T-03) — справочник тегов: создать, переименовать, удалить.
// «Без участия разработчика» — владелец (canManageTags) по РЕАЛЬНОЙ сессии.
// Каждое действие — в «Историю» (STONE_EDIT, entityType "Tag").

import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { capabilitiesFor } from "@/lib/permissions";
import { normalizeTagName } from "@/lib/stone-specs";
import { formError, formOk, type ActionFormState } from "@/lib/action-form-state";

const BACK = "/tegi";

function fail(code: string): never {
  redirect(`${BACK}?error=${code}`);
}

/** id владельца по реальной сессии или null (нет права). */
async function tagManagerId(): Promise<string | null> {
  const me = await getRealSessionUser();
  if (!me || !capabilitiesFor(me.role, { canSeePurchasePrice: false }).canManageTags) return null;
  return me.id;
}

async function requireTagManager(): Promise<string> {
  const id = await tagManagerId();
  if (!id) fail("denied");
  return id;
}

/** Есть ли другой тег с тем же именем без учёта регистра. */
async function nameTaken(name: string, exceptId?: string): Promise<boolean> {
  const hit = await db.tag.findFirst({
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

function refresh(): void {
  revalidatePath(BACK);
  revalidatePath("/katalog");
}

/** Форма «Новый тег» (useActionState): ошибка — у поля, введённое не теряется. */
export async function createTag(_prev: ActionFormState, formData: FormData): Promise<ActionFormState> {
  const actorId = await tagManagerId();
  if (!actorId) return formError("denied");
  const name = normalizeTagName(String(formData.get("name") ?? ""));
  if (!name) return formError("name");
  if (await nameTaken(name)) return formError("taken");
  try {
    await db.$transaction(async (tx) => {
      const tag = await tx.tag.create({ data: { name }, select: { id: true } });
      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: "STONE_EDIT",
          entityType: "Tag",
          entityId: tag.id,
          payload: { kind: "tag.create", name },
        },
      });
    });
  } catch (e) {
    if (isUniqueViolation(e)) return formError("taken");
    console.error("[tegi] create:", e);
    return formError("failed");
  }
  refresh();
  return formOk("created");
}

/** Переименование (useActionState). */
export async function renameTag(_prev: ActionFormState, formData: FormData): Promise<ActionFormState> {
  const actorId = await tagManagerId();
  if (!actorId) return formError("denied");
  const id = String(formData.get("id") ?? "").trim();
  const name = normalizeTagName(String(formData.get("name") ?? ""));
  if (!name) return formError("name");
  const found = id ? await db.tag.findUnique({ where: { id }, select: { id: true, name: true } }) : null;
  if (!found) return formError("notfound");
  if (found.name === name) return formOk("renamed");
  if (await nameTaken(name, id)) return formError("taken");
  try {
    await db.$transaction(async (tx) => {
      await tx.tag.update({ where: { id }, data: { name } });
      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: "STONE_EDIT",
          entityType: "Tag",
          entityId: id,
          payload: { kind: "tag.rename", name, from: found.name, to: name },
        },
      });
    });
  } catch (e) {
    if (isUniqueViolation(e)) return formError("taken");
    console.error("[tegi] rename:", e);
    return formError("failed");
  }
  refresh();
  return formOk("renamed");
}

/** Удаление: связи с видами снимаются каскадом (StoneTypeTag onDelete: Cascade). */
export async function deleteTag(formData: FormData): Promise<void> {
  const actorId = await requireTagManager();
  const id = String(formData.get("id") ?? "").trim();
  const found = id
    ? await db.tag.findUnique({
        where: { id },
        select: { id: true, name: true, _count: { select: { stoneTypes: true } } },
      })
    : null;
  if (!found) fail("notfound");
  await db.$transaction(async (tx) => {
    await tx.tag.delete({ where: { id } });
    await tx.auditLog.create({
      data: {
        userId: actorId,
        action: "STONE_EDIT",
        entityType: "Tag",
        entityId: id,
        payload: { kind: "tag.delete", name: found.name, stones: found._count.stoneTypes },
      },
    });
  });
  refresh();
  redirect(`${BACK}?ok=deleted`);
}
