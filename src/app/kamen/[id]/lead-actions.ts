"use server";

// A1 (TZ §6.8) — «Запросить объём»: server action партнёрского запроса. Логика
// создания лида — в src/lib/leads.ts (переиспользуема ботом/менеджером); здесь
// только разбор формы, авторизация (только PARTNER-флоу) и маршрут ошибки в UI.
//
// Каждый запрос → Lead(NEW) для менеджера, поэтому «ни один интерес не теряется»
// (§6.8.5). Живём в отдельном файле рядом с page.tsx: страница — Server Component
// (не "use server"-модуль), а server action должен быть в "use server"-файле.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentUser, requireCapabilityOrRedirect } from "@/lib/session";
import { capabilitiesForUser } from "@/lib/permissions";
import { loadStockLevels } from "@/lib/min-stock";
import {
  createVolumeRequest,
  notifyPartnerLeadSafe,
  parseVolumeRequest,
  type FreeStock,
  type VolumeAvailability,
  type VolumeRequestError,
} from "@/lib/partners";
import { normalizeStoneCode } from "@/lib/stone-code";
import { sendMessage } from "@/lib/telegram";
import { safeLocalPath } from "@/lib/safe-path";

/**
 * Куда вернуться. По умолчанию /poisk. Защита от open-redirect — общий
 * `safeLocalPath` (та же проверка, что в poisk/actions.ts и /login).
 */
function safeNext(raw: unknown): string {
  return safeLocalPath(raw, "/poisk");
}

export async function requestLead(formData: FormData): Promise<void> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const next = safeNext(formData.get("next"));

  // Авторизация: «Запросить объём» — партнёрский флоу (requestsRouteToManager =
  // только PARTNER). OWNER/MANAGER продают напрямую и лидов не создают. Прямой
  // POST от другой роли блокируется на сервере, не только скрытием формы.
  await requireCapabilityOrRedirect(
    "requestsRouteToManager",
    `${next}?leadErr=denied#zayavka`,
  );

  const me = await getCurrentUser();
  if (!me) {
    redirect(
      `${next}?leadErr=denied#zayavka`,
    );
  }

  const stoneTypeId = String(formData.get("stoneTypeId") ?? "").trim() || null;

  // N1: stoneTypeId опционален (интерес может быть без конкретного камня), но
  // если задан — камень должен существовать. Иначе createLead упрётся в FK
  // (P2003) и упадёт 500 на подделанном POST. Проверяем заранее — как
  // validateNewAccount: нет камня → ошибка поля, не краш.
  if (stoneTypeId) {
    const exists = await db.stoneType.findUnique({
      where: { id: stoneTypeId },
      select: { id: true },
    });
    if (!exists) {
      redirect(`${next}?leadErr=stone#zayavka`);
    }
  }

  // ТЗ №20 L (§13.2) — «Заявка на объём»: объём обязателен (плиты или м²),
  // объект текстом, срок, комментарий.
  const parsed = parseVolumeRequest({
    requestedSlabs: String(formData.get("requestedSlabs") ?? ""),
    requestedAreaM2: String(formData.get("requestedAreaM2") ?? ""),
    siteText: String(formData.get("siteText") ?? ""),
    dueDate: String(formData.get("dueDate") ?? ""),
    note: String(formData.get("note") ?? ""),
  });
  if (!parsed.ok) {
    redirect(`${next}?leadErr=${parsed.error}#zayavka`);
  }
  const v = parsed.value;
  const contact = String(formData.get("contact") ?? "").trim().slice(0, 200) || null;
  // Код с карточки (/k/ONX-…) — только формат кода, иначе не сохраняем.
  const stoneCode = normalizeStoneCode(String(formData.get("stoneCode") ?? "")) ?? null;

  const lead = await db.$transaction((tx) =>
    createVolumeRequest(tx, { partnerId: me.id, stoneTypeId, stoneCode, contact, value: v }),
  );

  // Закреплённому менеджеру (или всем) — после коммита; сбой не роняет заявку.
  if (lead.created) await notifyPartnerLeadSafe(db, sendMessage, lead.id);

  redirect(`${next}?lead=ok#zayavka`);
}

// ───────────── «Заявка на объём» на карточке /k (форма без перезагрузки) ─────────────

export interface VolumeRequestValues {
  requestedSlabs: string;
  requestedAreaM2: string;
  siteText: string;
  dueDate: string;
  note: string;
}

export interface VolumeRequestState {
  status: "idle" | "ok" | "error";
  error: VolumeRequestError | "denied" | "stone" | "failed" | null;
  /** §6.8 шаг 4: есть столько в наличии или нет (null — камень не указан). */
  availability: VolumeAvailability | null;
  /** Введённое — при ошибке форма ничего не теряет; после успеха — пусто. */
  values: VolumeRequestValues;
}

const EMPTY_VALUES: VolumeRequestValues = {
  requestedSlabs: "",
  requestedAreaM2: "",
  siteText: "",
  dueDate: "",
  note: "",
};

/**
 * ТЗ §6.8 шаги 3–5 / ТЗ №20 L (§13.2): партнёр нажимает «Отправить заявку».
 * Заявка уходит менеджеру В ЛЮБОМ случае; в ответ — есть ли столько в
 * наличии. Ответ — состоянием (useActionState), а не redirect: ошибка не
 * стирает введённое, сообщение остаётся в карточке.
 */
export async function submitVolumeRequest(
  _prev: VolumeRequestState,
  formData: FormData,
): Promise<VolumeRequestState> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const values: VolumeRequestValues = {
    requestedSlabs: String(formData.get("requestedSlabs") ?? "").slice(0, 20),
    requestedAreaM2: String(formData.get("requestedAreaM2") ?? "").slice(0, 20),
    siteText: String(formData.get("siteText") ?? "").slice(0, 400),
    dueDate: String(formData.get("dueDate") ?? "").slice(0, 20),
    note: String(formData.get("note") ?? "").slice(0, 2000),
  };
  const fail = (error: VolumeRequestState["error"]): VolumeRequestState => ({
    status: "error",
    error,
    availability: null,
    values,
  });

  // Сервер-гейт (не только скрытие формы): только PARTNER.
  const me = await getCurrentUser();
  if (!me || !capabilitiesForUser(me).requestsRouteToManager) {
    return fail("denied");
  }

  const stoneTypeId = String(formData.get("stoneTypeId") ?? "").trim() || null;
  if (stoneTypeId) {
    const exists = await db.stoneType.findUnique({ where: { id: stoneTypeId }, select: { id: true } });
    if (!exists) return fail("stone");
  }

  const now = new Date();
  const parsed = parseVolumeRequest(values, now);
  if (!parsed.ok) return fail(parsed.error);
  const stoneCode = normalizeStoneCode(String(formData.get("stoneCode") ?? "")) ?? null;

  let lead: { id: string; created: boolean };
  let free: FreeStock | null = null;
  try {
    lead = await db.$transaction((tx) =>
      createVolumeRequest(
        tx,
        { partnerId: me.id, stoneTypeId, stoneCode, contact: null, value: parsed.value },
        now,
      ),
    );
    // §6.8 шаг 3: «Система проверяет наличие» — тот же остаток, что в карточке.
    if (stoneTypeId) {
      free = (await loadStockLevels(db, [stoneTypeId], now)).get(stoneTypeId) ?? null;
    }
  } catch (e) {
    console.error("[lead] submitVolumeRequest:", e);
    return fail("failed");
  }

  // Закреплённому менеджеру (или всем) — после коммита; сбой не роняет заявку.
  if (lead.created) await notifyPartnerLeadSafe(db, sendMessage, lead.id, { free });

  return {
    status: "ok",
    error: null,
    // Правка 48: партнёру не говорим, хватает ли камня, — только «заявка принята».
    availability: null,
    values: EMPTY_VALUES,
  };
}
