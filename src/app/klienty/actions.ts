"use server";

// Язык документов клиента (накладная /otgruzki/[id] печатается на нём).
// Право — то же, что видеть карточку: canSeeClients + область видимости
// (владелец — любой клиент, менеджер — только свой; updateClientLocale).
// Action отдаёт код в URL, текст баннера выбирает страница по языку.
// Правки карточек справочника (completeSiteRecord, создание клиента) в
// Историю не пишутся — здесь так же.

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { updateClientLocale } from "@/lib/clients-directory";

const CARD_TABS = new Set(["obekty", "dolgi", "broni", "obraztsy", "podborki"]);

/** Ссылка на карточку с той же вкладкой и кодом результата. */
function cardHref(clientId: string, tab: string, key: "ok" | "err", code: string): string {
  const p = new URLSearchParams();
  if (CARD_TABS.has(tab)) p.set("tab", tab);
  p.set(key, code);
  return `/klienty/${encodeURIComponent(clientId)}?${p.toString()}`;
}

export async function setClientLocaleAction(formData: FormData): Promise<void> {
  const caps = await getCapabilities();
  const clientId = String(formData.get("clientId") ?? "").trim();
  const tab = String(formData.get("tab") ?? "").trim();
  if (!caps.canSeeClients) {
    redirect("/klienty?err=denied");
  }
  if (!clientId) {
    redirect("/klienty?err=notfound");
  }

  const result = await updateClientLocale(db, {
    clientId,
    locale: formData.get("locale"),
    canSeeAllClients: caps.canSeeAllClients,
    actorId: await currentActorId(),
  });

  if (!result.ok) {
    // Чужая / несуществующая карточка для этого сотрудника — 404, поэтому
    // такие ошибки показывает список; неверный язык — сама карточка.
    if (result.code === "INVALID") redirect(cardHref(clientId, tab, "err", "locale"));
    redirect(`/klienty?err=${result.code === "FORBIDDEN" ? "denied" : "notfound"}`);
  }

  revalidatePath(`/klienty/${clientId}`);
  redirect(cardHref(clientId, tab, "ok", "locale"));
}
