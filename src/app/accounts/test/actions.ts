"use server";

// «Тестовые роли» — создать/обновить набор тестовых учёток, перевыпустить
// ссылки входа (старые перестают работать) и отключить набор. ТОЛЬКО OWNER
// по реальной сессии. Трогаются ТОЛЬКО учётки из TEST_ROLES (логин *@onyx.test).
// Каждое действие — в «Историю» (STATUS_CHANGE / User, payload.kind).

import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireOwner } from "@/lib/session";
import { hashUserPassword } from "@/lib/password";
import { headers } from "next/headers";
import { TEST_EMAILS, TEST_ROLES } from "@/lib/test-roles";
import { seedTestStones } from "@/lib/test-stones";
import type { Role } from "@/lib/permissions";

const BACK = "/accounts/test";

type TestUserFields = {
  name: string;
  role: Role;
  isActive: boolean;
  twoFactorEnabled: boolean;
  roleDefinitionId: null;
  canSeePurchasePrice: boolean;
  partnerType: "DESIGNER" | null;
  partnerManagerId: string | null;
};

async function audit(
  tx: Prisma.TransactionClient,
  actorId: string,
  targetId: string,
  kind: string,
): Promise<void> {
  await tx.auditLog.create({
    data: { userId: actorId, action: "STATUS_CHANGE", entityType: "User", entityId: targetId, payload: { kind } },
  });
}

/** Создаёт недостающие тестовые учётки и включает отключённые. */
export async function ensureTestRoles(): Promise<void> {
  const actorId = await requireOwner(`${BACK}?error=denied`);
  // Пароль никому не сообщается — вход только по ссылке со страницы владельца.
  const passwordHash = await hashUserPassword(randomBytes(24).toString("base64url"));
  try {
    await db.$transaction(async (tx) => {
      let managerId: string | null = null;
      for (const spec of TEST_ROLES) {
        const base: TestUserFields = {
          name: spec.name.ru,
          role: spec.role,
          isActive: true,
          twoFactorEnabled: false,
          roleDefinitionId: null,
          canSeePurchasePrice: false,
          ...(spec.role === "PARTNER"
            ? { partnerType: "DESIGNER" as const, partnerManagerId: managerId }
            : { partnerType: null, partnerManagerId: null }),
        };
        const user: { id: string } = await tx.user.upsert({
          where: { email: spec.email },
          create: { ...base, email: spec.email, passwordHash },
          update: base,
          select: { id: true },
        });
        if (spec.key === "manager") managerId = user.id;
        await audit(tx, actorId, user.id, "test_role.ensure");
      }
    });
  } catch (e) {
    console.error("[accounts/test] ensure failed:", e);
    redirect(`${BACK}?error=failed`);
  }
  revalidatePath(BACK);
  revalidatePath("/accounts");
  redirect(`${BACK}?ok=created`);
}

/** Новые ссылки: tokenVersion++ — все выданные ссылки и сессии тестовых учёток гаснут. */
export async function renewTestLinks(): Promise<void> {
  const actorId = await requireOwner(`${BACK}?error=denied`);
  await db.$transaction(async (tx) => {
    const users = await tx.user.findMany({ where: { email: { in: [...TEST_EMAILS] } }, select: { id: true } });
    for (const u of users) {
      await tx.user.update({ where: { id: u.id }, data: { tokenVersion: { increment: 1 } } });
      await audit(tx, actorId, u.id, "test_role.renew_links");
    }
  });
  revalidatePath(BACK);
  redirect(`${BACK}?ok=renewed`);
}

/** Отключить набор: вход по ссылкам и открытые сессии закрываются. */
export async function disableTestRoles(): Promise<void> {
  const actorId = await requireOwner(`${BACK}?error=denied`);
  await db.$transaction(async (tx) => {
    const users = await tx.user.findMany({
      where: { email: { in: [...TEST_EMAILS] }, isActive: true },
      select: { id: true },
    });
    for (const u of users) {
      await tx.user.update({
        where: { id: u.id },
        data: { isActive: false, tokenVersion: { increment: 1 } },
      });
      await audit(tx, actorId, u.id, "test_role.disable");
    }
  });
  revalidatePath(BACK);
  revalidatePath("/accounts");
  redirect(`${BACK}?ok=disabled`);
}

/** Тестовые камни (партии, плиты, фото) и клиенты — одной кнопкой. */
export async function addTestStones(): Promise<void> {
  const actorId = await requireOwner(`${BACK}?error=denied`);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  let result;
  try {
    result = await seedTestStones(actorId, `${proto}://${host}`);
  } catch (e) {
    console.error("[accounts/test] test stones failed:", e);
    redirect(`${BACK}?error=stones`);
  }
  revalidatePath("/", "layout");
  redirect(`${BACK}?ok=stones&n=${result.stones}&c=${result.clients}`);
}
