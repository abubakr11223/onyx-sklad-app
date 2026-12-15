"use server";

// Уведомления: «открыть» (отметить прочитанным + перейти) и «прочитать все».
// Только свои строки (userId из сессии) — чужое уведомление не отмечается и
// никуда не ведёт.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { markAllNotificationsRead, openNotification } from "@/lib/notifications";

export async function openNotificationAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const id = String(formData.get("id") ?? "").trim().slice(0, 64);
  const to = await openNotification(db, user.id, id);
  revalidatePath("/uvedomleniya");
  redirect(to);
}

export async function markAllReadAction(): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  await markAllNotificationsRead(db, user.id);
  revalidatePath("/uvedomleniya");
  redirect("/uvedomleniya");
}
