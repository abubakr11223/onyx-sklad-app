"use server";

// Правка 36 — ответ дизайнеру одним нажатием в карточке заявки:
// «Есть — забронировать» / «Нет — предложить похожий» / «Срок…».
// Действия возвращают состояние (без redirect): список заявок обновляется на
// месте (router.refresh), фильтр и прокрутка не слетают. Логика и проверки —
// src/lib/leads.ts (answerLead), уведомление дизайнеру — partners.ts.

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { capabilitiesForUser } from "@/lib/permissions";
import { LeadAnswerError, answerLead, parseLeadAnswer } from "@/lib/leads";
import { loadSimilarStones } from "@/lib/catalog";
import { notifyLeadAnswerSafe } from "@/lib/partners";
import { sendMessage } from "@/lib/telegram";
import { getLocale } from "@/lib/i18n/server";
import leadsDict from "@/i18n/leads";

export interface LeadAnswerState {
  status: "idle" | "ok" | "error";
  error: string | null;
  /** «Есть — забронировать»: куда перейти ставить бронь (null — не нужно). */
  reserveHref: string | null;
  /** Номер отправки — клиент реагирует на каждый ответ сервера один раз. */
  seq: number;
}

/** Гейт «Заявок» (OWNER/MANAGER) — повторно на сервере, не доверяем странице. */
async function requireLeadsUser() {
  const me = await getCurrentUser();
  if (!me) return null;
  const caps = capabilitiesForUser(me);
  return caps.canSeeLeads ? { me, caps } : null;
}

export async function answerLeadAction(prev: LeadAnswerState, formData: FormData): Promise<LeadAnswerState> {
  const locale = await getLocale();
  const t = leadsDict[locale].ans.err;
  const seq = (prev?.seq ?? 0) + 1;
  const fail = (code: string): LeadAnswerState => ({
    status: "error",
    error: t[code] ?? t.failed,
    reserveHref: null,
    seq,
  });

  const who = await requireLeadsUser();
  if (!who) return fail("denied");
  const id = String(formData.get("id") ?? "").trim();
  if (!id) return fail("notfound");
  const parsed = parseLeadAnswer({
    answer: formData.get("answer"),
    days: formData.get("days"),
    stoneTypeId: formData.get("stoneTypeId"),
  });
  if (!parsed.ok) return fail(parsed.error);

  let changed = false;
  try {
    changed = (await answerLead(db, { id, managerId: who.me.id, input: parsed.value })).changed;
  } catch (e) {
    if (e instanceof LeadAnswerError) return fail(e.code);
    console.error("[zayavki] answerLead:", e);
    return fail("failed");
  }
  // После коммита: дизайнеру — в приложение, push и Telegram (не бросает).
  if (changed) await notifyLeadAnswerSafe(db, (chat, text, opts) => sendMessage(chat, text, opts), id);
  revalidatePath("/zayavki");
  revalidatePath("/moi-zayavki");

  // «Есть — забронировать»: заявка на объём / запрос брони → форма брони.
  let reserveHref: string | null = null;
  if (parsed.value.answer === "AVAILABLE" && who.caps.canReserve && formData.get("reserve") === "1") {
    const lead = await db.lead.findUnique({
      where: { id },
      select: { kind: true, stoneTypeId: true, reservationId: true, status: true },
    });
    if (
      lead &&
      (lead.kind === "REQUEST" || lead.kind === "RESERVE") &&
      lead.stoneTypeId &&
      !lead.reservationId &&
      lead.status !== "CLOSED"
    ) {
      reserveHref = `/zayavki/bron/${encodeURIComponent(id)}`;
    }
  }
  return { status: "ok", error: null, reserveHref, seq };
}

export interface SimilarStoneOption {
  id: string;
  name: string;
  code: string;
  rockType: string;
}

/**
 * «Нет — предложить похожий»: до 6 похожих В НАЛИЧИИ, которые дизайнер может
 * открыть в каталоге (тот же расчёт, что «Похожие» на карточке, глазами
 * партнёра — без количеств).
 */
export async function similarForLeadAction(leadId: string): Promise<SimilarStoneOption[] | null> {
  const who = await requireLeadsUser();
  if (!who) return null;
  const id = String(leadId ?? "").trim();
  if (!id) return [];
  try {
    const lead = await db.lead.findUnique({ where: { id }, select: { stoneTypeId: true } });
    if (!lead?.stoneTypeId) return [];
    const items = await loadSimilarStones(db, lead.stoneTypeId, { viewer: "partner" });
    if (items.length === 0) return [];
    const rows = await db.stoneType.findMany({
      where: { code: { in: items.map((i) => i.code) }, isArchived: false },
      select: { id: true, code: true },
    });
    const idByCode = new Map(rows.map((r) => [r.code, r.id]));
    return items.flatMap((i) => {
      const sid = idByCode.get(i.code);
      return sid ? [{ id: sid, name: i.name, code: i.code, rockType: i.rockType }] : [];
    });
  } catch (e) {
    console.error("[zayavki] similarForLead:", e);
    return null;
  }
}
