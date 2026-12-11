"use server";

// Менеджер ставит бронь по запросу партнёра или отклоняет его.
// Логика — src/lib/partner-reserve.ts (бронь создают доменные функции
// reservations.ts, запрос закрывается в той же транзакции). Здесь — разбор
// формы и повторная проверка прав: «Заявки» (canSeeLeads) И бронь (canReserve).

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { capabilitiesForUser } from "@/lib/permissions";
import { ReservationError, reserveBatchVolume, reserveUnit } from "@/lib/reservations";
import { LeadReserveError, declineReserveLead, reserveFromLead } from "@/lib/partner-reserve";
import { parsePositiveDecimal, parsePositiveInt } from "@/lib/validators/intake";
import { checkMinStockSafe } from "@/lib/min-stock-hook";
import { getLocale } from "@/lib/i18n/server";
import leadsDict from "@/i18n/leads";

export interface ReserveLeadState {
  /** Текст ошибки (уже на языке интерфейса) или null. */
  error: string | null;
  /** Камень занят / объёма не хватает — предложить «Отклонить: уже занят». */
  occupied: boolean;
}

async function requireManager() {
  const me = await getCurrentUser();
  if (!me) return null;
  const caps = capabilitiesForUser(me);
  return caps.canSeeLeads && caps.canReserve ? me : null;
}

export async function reserveLeadAction(
  _prev: ReserveLeadState,
  formData: FormData,
): Promise<ReserveLeadState> {
  const locale = await getLocale();
  const t = leadsDict[locale].rb;
  const fail = (error: string, occupied = false): ReserveLeadState => ({ error, occupied });

  const me = await requireManager();
  if (!me) return fail(leadsDict[locale].err.denied);

  const leadId = String(formData.get("leadId") ?? "").trim();
  const target = String(formData.get("target") ?? "").trim();
  if (!leadId) return fail(t.err.notfound);
  if (!target) return fail(t.err.target);
  const customerName = String(formData.get("customerName") ?? "").trim().slice(0, 200);
  if (!customerName) return fail(t.err.customer);
  const days = parsePositiveInt(String(formData.get("days") ?? ""));
  if (days === undefined) return fail(t.err.days);
  const isVolume = target.startsWith("BATCH:") || target.startsWith("PATTERN:");
  const qtySlabs = isVolume ? parsePositiveInt(String(formData.get("qtySlabs") ?? "")) : null;
  if (qtySlabs === undefined) return fail(t.err.slabs);
  const qtyAreaM2 = isVolume ? parsePositiveDecimal(String(formData.get("qtyAreaM2") ?? "")) : null;
  if (qtyAreaM2 === undefined) return fail(t.err.area);
  if (isVolume && qtySlabs == null && qtyAreaM2 == null) return fail(t.err.slabs);

  try {
    await reserveFromLead(
      db,
      {
        leadId,
        managerId: me.id,
        target,
        qtySlabs: qtySlabs ?? null,
        qtyAreaM2: qtyAreaM2 ?? null,
        days: days ?? null,
        customerName,
        locale,
      },
      { reserveUnit, reserveBatchVolume },
    );
  } catch (e) {
    if (e instanceof LeadReserveError) return fail(t.err[e.code] ?? t.err.failed);
    if (e instanceof ReservationError) {
      return fail(e.message, e.code === "UNIT_UNAVAILABLE" || e.code === "VOLUME_EXCEEDED");
    }
    console.error("[zayavki] reserveLead:", e);
    return fail(t.err.failed);
  }

  // Бронь уменьшила свободный остаток — проверить порог вида (как /bron).
  const [kind, id] = target.split(":", 2);
  await checkMinStockSafe(
    kind === "PATTERN"
      ? { batchPatternIds: [id!] }
      : kind === "BATCH"
        ? { batchIds: [id!] }
        : kind === "SLAB"
          ? { slabIds: [id!] }
          : { pieceIds: [id!] },
  );
  revalidatePath("/zayavki");
  redirect("/zayavki?ok=reserved");
}

/** Отклонить запрос: reason = «occupied» (уже занят) или короткий текст. */
export async function declineLeadAction(formData: FormData): Promise<void> {
  const leadId = String(formData.get("leadId") ?? "").trim();
  const back = `/zayavki/bron/${encodeURIComponent(leadId)}`;
  const me = await requireManager();
  if (!me) redirect("/zayavki?error=denied");
  let err: string | null = null;
  try {
    await declineReserveLead(db, {
      leadId,
      managerId: me.id,
      reason: String(formData.get("reason") ?? ""),
    });
  } catch (e) {
    if (e instanceof LeadReserveError) err = e.code;
    else throw e;
  }
  if (err === "reason") redirect(`${back}?err=reason#otkaz`);
  if (err) redirect(`/zayavki?error=${err === "handled" ? "transition" : "notfound"}`);
  revalidatePath("/zayavki");
  redirect("/zayavki?ok=declined");
}
