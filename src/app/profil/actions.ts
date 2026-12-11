"use server";

// T-16 — сотрудник сам включает/выключает код из Telegram при входе.
// Только реальная сессия; цель — всегда сам вошедший (id из сессии, не из формы).

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getRealSessionUser } from "@/lib/session";
import { setTwoFactorEnabled } from "@/lib/two-factor";

/** Чекбокс + скрытое "false": отмечено → в getAll есть "true". */
function readFlag(formData: FormData): boolean | null {
  const raws = formData.getAll("value").map((v) => String(v).toLowerCase());
  if (raws.length === 0 || raws.some((r) => r !== "true" && r !== "false")) return null;
  return raws.includes("true");
}

export async function setOwnTwoFactor(formData: FormData): Promise<void> {
  const me = await getRealSessionUser();
  if (!me) redirect("/login?next=%2Fprofil");
  const enable = readFlag(formData);
  if (enable === null) redirect("/profil?error=flag");
  const res = await setTwoFactorEnabled({ actorId: me.id, userId: me.id, enable });
  if (!res.ok) redirect(`/profil?error=${res.error === "notfound" ? "denied" : res.error}`);
  revalidatePath("/profil");
  redirect("/profil?ok=saved");
}
