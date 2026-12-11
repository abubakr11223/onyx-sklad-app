"use server";

// T-16 — код из Telegram при входе: действия владельца в «Сотрудниках».
// Отдельный модуль (а не accounts/actions.ts): тот же OWNER-гейт по реальной
// сессии, но правки T-16 не пересекаются с параллельной работой над карточкой.

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireOwner } from "@/lib/session";
import { isTwoFactorPolicy, setTwoFactorEnabled, setTwoFactorPolicy } from "@/lib/two-factor";

/** Куда вернуться: только карточка того же userId (как backTo в actions.ts). */
function backTo(formData: FormData): string {
  const userId = String(formData.get("userId") ?? "");
  const back = String(formData.get("back") ?? "");
  return userId && back === `/accounts/${encodeURIComponent(userId)}` ? back : "/accounts";
}

/**
 * Владелец включает/выключает код сотруднику. Без Telegram включить нельзя;
 * обязательный по политике — выключить нельзя. Чужого владельца не трогаем.
 */
export async function setEmployeeTwoFactor(formData: FormData): Promise<void> {
  const back = backTo(formData);
  const actorId = await requireOwner("/accounts?error=denied");
  const userId = String(formData.get("userId") ?? "");
  if (!userId) redirect(`${back}?error=notfound`);
  const raws = formData.getAll("value").map((v) => String(v).toLowerCase());
  if (raws.length === 0 || raws.some((r) => r !== "true" && r !== "false")) {
    redirect(`${back}?error=flag`);
  }
  const enable = raws.includes("true");

  const target = await db.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
  if (!target) redirect(`${back}?error=notfound`);
  if (target.role === "OWNER" && target.id !== actorId) redirect(`${back}?error=owner_protected`);

  const res = await setTwoFactorEnabled({ actorId, userId, enable });
  if (!res.ok) {
    redirect(`${back}?error=${res.error === "notfound" ? "notfound" : `twofa_${res.error}`}`);
  }
  revalidatePath("/accounts");
  redirect(`${back}?ok=twofa`);
}

/** Общая настройка владельца: код по желанию / обязателен владельцу / всем. */
export async function setTwoFactorPolicyAction(formData: FormData): Promise<void> {
  const actorId = await requireOwner("/accounts?error=denied");
  const policy = String(formData.get("policy") ?? "");
  if (!isTwoFactorPolicy(policy)) redirect("/accounts?error=flag");
  await setTwoFactorPolicy({ actorId, policy });
  revalidatePath("/accounts");
  redirect("/accounts?ok=twofa_policy");
}
