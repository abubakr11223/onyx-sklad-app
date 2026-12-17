"use server";

// Язык документов клиента (накладная /otgruzki/[id] печатается на нём).
// Право — то же, что видеть карточку: canSeeClients + область видимости
// (владелец — любой клиент, менеджер — только свой; updateClientLocale).
// Action отдаёт код в URL, текст баннера выбирает страница по языку.
// Правки карточек справочника (completeSiteRecord, создание клиента) в
// Историю не пишутся. Исключение — T-02: правка карточки клиента пишет
// AuditLog CLIENT_EDIT (saveClientAction → lib/client-save.ts).

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { updateClientLocale } from "@/lib/clients-directory";
import { getLocale } from "@/lib/i18n/server";
import { clientProfileInputFromForm, validateClientProfile } from "@/lib/client-profile";
import { createClientProfile, updateClientProfile } from "@/lib/client-save";
import { cleanMutationId } from "@/lib/mutation-once";
import clientProfile from "@/i18n/client-profile";
import type { ClientFormState } from "./client-form-state";

// Фильтры ленты истории (правка №39) + прежние вкладки карточки (старые ссылки).
const CARD_TABS = new Set([
  "prodazhi",
  "oplaty",
  "broni",
  "otgruzki",
  "zayavki",
  "zadachi",
  "obekty",
  "dolgi",
  "obraztsy",
  "podborki",
]);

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

/**
 * Тендер ТЗ T-02 — «Новый клиент» (без clientId) и «Изменить клиента».
 * Гейт: canSeeClients; правка — автор карточки или владелец (client-save).
 * Успех → redirect на карточку (?ok=created|saved); ошибка → state формы,
 * введённые значения форма держит сама (controlled).
 */
export async function saveClientAction(
  _prev: ClientFormState,
  formData: FormData,
): Promise<ClientFormState> {
  const locale = await getLocale();
  const t = clientProfile[locale];
  const fail = (form: string, extra: Partial<ClientFormState> = {}): ClientFormState => ({
    errors: { form },
    duplicate: null,
    sameName: false,
    ...extra,
  });
  const caps = await getCapabilities();
  if (!caps.canSeeClients) return fail(t.errors.denied);
  const actorId = await currentActorId();
  if (!actorId) return fail(t.errors.noActor);

  const v = validateClientProfile(clientProfileInputFromForm(formData), locale);
  if (!v.ok) return { errors: v.errors, duplicate: null, sameName: false };

  const clientId = String(formData.get("clientId") ?? "").trim();
  let target: string;
  let ok: "created" | "saved";
  try {
    if (!clientId) {
      const res = await createClientProfile(db, {
        profile: v.data,
        managerId: actorId,
        allowSameName: formData.get("allowSameName") === "1",
        mutationId: cleanMutationId(formData.get("mutationId")),
      });
      if (!res.ok) {
        if (res.reason === "duplicate") {
          return {
            errors: { phone: t.phoneDup(res.existing.name) },
            duplicate: res.existing,
            sameName: false,
          };
        }
        return { errors: { form: t.sameName }, duplicate: null, sameName: true };
      }
      target = res.id;
      ok = "created";
    } else {
      const res = await updateClientProfile(db, {
        clientId,
        profile: v.data,
        canSeeAllClients: caps.canSeeAllClients,
        actorId,
      });
      if (!res.ok) {
        if (res.reason === "phone_taken") {
          return {
            errors: { phone: t.phoneTaken(res.existing.name) },
            duplicate: res.existing,
            sameName: false,
          };
        }
        return fail(res.reason === "forbidden" ? t.errors.forbidden : t.errors.notFound);
      }
      target = clientId;
      ok = "saved";
    }
  } catch (e) {
    console.error("[klienty] saveClientAction:", e);
    return fail(t.errors.failed);
  }

  revalidatePath("/klienty");
  revalidatePath(`/klienty/${target}`);
  redirect(`/klienty/${encodeURIComponent(target)}?ok=${ok}`);
}
