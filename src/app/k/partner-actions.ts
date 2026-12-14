"use server";

// Кабинет партнёра на карточке /k/<код>: «Забронировать» (запрос менеджеру —
// склад партнёр не блокирует) и «Узнать срок» (камня нет, срок не указан).
// Логика — src/lib/partner-reserve.ts; здесь — сессия (только PARTNER),
// проверка камня тем же расчётом, что рисует карточка, и ответ для формы.

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { DENY_ALL, capabilitiesForUser } from "@/lib/permissions";
import { findByCode, normalizeStoneCode } from "@/lib/stone-code";
import { availabilityOf, loadCardFacts } from "@/lib/public-card";
import {
  createLeadTimeRequest,
  createReserveRequest,
  parseReserveRequest,
  type ReserveRequestError,
} from "@/lib/partner-reserve";
import { notifyPartnerLeadSafe } from "@/lib/partners";
import { sendMessage } from "@/lib/telegram";

export interface ReserveRequestValues {
  requestedSlabs: string;
  requestedAreaM2: string;
  clientText: string;
  note: string;
}

export interface ReserveRequestState {
  status: "idle" | "ok" | "error";
  /** ok: запрос уже был отправлен раньше (повтор) — тот же, без дубля. */
  already: boolean;
  error: ReserveRequestError | "denied" | "stone" | "occupied" | "failed" | null;
  values: ReserveRequestValues;
}

const EMPTY: ReserveRequestValues = { requestedSlabs: "", requestedAreaM2: "", clientText: "", note: "" };

/** Партнёр и камень по коду — как видит карточка (архивный вид не находится). */
async function partnerAndStone(rawCode: unknown) {
  const me = await getCurrentUser();
  if (!me || !capabilitiesForUser(me).requestsRouteToManager) return { error: "denied" as const };
  const code = normalizeStoneCode(String(rawCode ?? ""));
  const hit = code ? await findByCode(db, code) : null;
  const facts = hit
    ? await loadCardFacts(db, hit, { viewer: "partner", caps: DENY_ALL, actorId: me.id })
    : null;
  if (!hit || !facts) return { error: "stone" as const };
  return { me, hit, facts };
}

export async function submitReserveRequest(
  _prev: ReserveRequestState,
  formData: FormData,
): Promise<ReserveRequestState> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const values: ReserveRequestValues = {
    requestedSlabs: String(formData.get("requestedSlabs") ?? "").slice(0, 20),
    requestedAreaM2: String(formData.get("requestedAreaM2") ?? "").slice(0, 20),
    clientText: String(formData.get("clientText") ?? "").slice(0, 300),
    note: String(formData.get("note") ?? "").slice(0, 2000),
  };
  const fail = (error: ReserveRequestState["error"]): ReserveRequestState => ({
    status: "error",
    already: false,
    error,
    values,
  });

  try {
    const ctx = await partnerAndStone(formData.get("stoneCode"));
    if ("error" in ctx) return fail(ctx.error ?? "failed");
    const { me, hit, facts } = ctx;
    const unit = hit.kind === "SLAB" || hit.kind === "PIECE";
    const parsed = parseReserveRequest(values, { unit });
    if (!parsed.ok) return fail(parsed.error);
    // Бронируют только то, что в наличии (то же слово, что в шапке карточки).
    if (availabilityOf(facts) !== "IN_STOCK") return fail("occupied");

    const lead = await createReserveRequest(db, {
      partnerId: me.id,
      stoneTypeId: hit.stoneTypeId,
      stoneCode: hit.code,
      stoneName: facts.name,
      value: parsed.value,
    });
    // Закреплённому менеджеру (или всем) — после коммита; повтор не уведомляет.
    if (lead.created) await notifyPartnerLeadSafe(db, sendMessage, lead.id);
    return { status: "ok", already: !lead.created, error: null, values: EMPTY };
  } catch (e) {
    console.error("[k] submitReserveRequest:", e);
    return fail("failed");
  }
}

export interface AskLeadTimeState {
  status: "idle" | "ok" | "error";
}

/** «Узнать срок» — один тап: вопрос уходит менеджеру партнёра. */
export async function askLeadTime(_prev: AskLeadTimeState, formData: FormData): Promise<AskLeadTimeState> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  try {
    const ctx = await partnerAndStone(formData.get("stoneCode"));
    if ("error" in ctx) return { status: "error" };
    const { me, hit, facts } = ctx;
    const lead = await createLeadTimeRequest(db, {
      partnerId: me.id,
      stoneTypeId: hit.stoneTypeId,
      stoneCode: hit.code,
      stoneName: facts.name,
    });
    if (lead.created) await notifyPartnerLeadSafe(db, sendMessage, lead.id);
    return { status: "ok" };
  } catch (e) {
    console.error("[k] askLeadTime:", e);
    return { status: "error" };
  }
}
