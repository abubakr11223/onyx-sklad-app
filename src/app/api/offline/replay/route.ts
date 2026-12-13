// Офлайн-очередь — повтор записи, сделанной без интернета.
//
// POST multipart: служебные поля __offlineKind (sale | ship | break | cut) и
// __offlineUid + поля формы как есть (с mutationId). Зовёт ТОТ ЖЕ server
// action, что и форма: права, остаток, брони, цены — всё проверяется заново,
// ничего «доверенного» с телефона не принимается. Двойной записи нет:
// каждая форма шлёт mutationId, action держит квитанцию MutationReceipt.
//
// Ответ JSON:
//   200 { result: "ok", url }          — записано (или было записано раньше)
//   200 { result: "rejected", message } — отказ (уже продан, нет остатка…)
//   202 { result: "retry" }            — та же запись ещё пишется: позже
//   401 — нет сессии (очередь ждёт входа)
//   409 — запись другого пользователя (общий телефон) — не трогаем
//   400 — непонятный запрос
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { parseMutationId } from "@/lib/intake-receipt";
import { PENDING_ENTITY_ID, receiptSuccessUrl } from "@/lib/mutation-claim";
import { isOutboxKind, REPLAY_KIND_FIELD, REPLAY_UID_FIELD, type OutboxKind } from "@/lib/offline/outbox";
import {
  isNextHttpFallback,
  outcomeFromRedirect,
  outcomeFromState,
  redirectUrlOf,
  type ReplayOutcome,
} from "@/lib/offline/replay-outcome";
import { submitSale } from "@/app/prodazha/actions";
import { confirmShipmentAction } from "@/app/otgruzki/actions";
import { submitBreak } from "@/app/razbit/actions";
import { cutAction } from "@/app/razbit/shape-actions";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

/** Свой экран успеха у каждого вида (для квитанции, записанной раньше). */
const OWN_PREFIXES: Record<OutboxKind, readonly string[]> = {
  sale: ["/prodazha?"],
  ship: ["/otgruzki?"],
  break: ["/razbit?"],
  cut: ["/razbit/rez?", "/razbit?"],
};

async function runAction(kind: OutboxKind, fd: FormData): Promise<unknown> {
  switch (kind) {
    case "sale":
      return submitSale({ errors: {}, conflict: null }, fd);
    case "ship":
      return confirmShipmentAction(fd);
    case "break":
      return submitBreak({ errors: {} }, fd);
    case "cut":
      return cutAction({ errors: {} }, fd);
  }
}

/**
 * Запись меняет склад — принимаем только со своей страницы (как server
 * actions Next): чужой сайт не может отправить форму от имени сотрудника.
 */
function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // старые WebView не шлют Origin на same-origin fetch
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ result: "bad" }, 403);
  const user = await getCurrentUser();
  if (!user) return json({ result: "auth" }, 401);

  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return json({ result: "bad" }, 400);
  }
  const kind = fd.get(REPLAY_KIND_FIELD);
  const uid = fd.get(REPLAY_UID_FIELD);
  if (!isOutboxKind(kind)) return json({ result: "bad" }, 400);
  if (typeof uid !== "string" || uid !== user.id) return json({ result: "other-user" }, 409);
  const mutationId = parseMutationId(fd.get("mutationId"));
  if (!mutationId) return json({ result: "bad" }, 400);
  fd.delete(REPLAY_KIND_FIELD);
  fd.delete(REPLAY_UID_FIELD);

  let outcome: ReplayOutcome;
  try {
    outcome = outcomeFromState(await runAction(kind, fd));
  } catch (e) {
    const url = redirectUrlOf(e);
    if (url) outcome = outcomeFromRedirect(url);
    else if (isNextHttpFallback(e)) outcome = { result: "rejected", message: "—" };
    else {
      console.error("[offline/replay] action упал:", e);
      return json({ result: "retry" }, 503);
    }
  }

  if (outcome.result === "rejected") {
    // Отказ мог быть «эта запись уже пишется» (параллельный повтор) — тогда
    // квитанция «в работе»: просим повторить позже, а не показываем конфликт.
    const receipt = await db.mutationReceipt.findUnique({
      where: { mutationId },
      select: { entityId: true, resultJson: true, userId: true },
    });
    if (receipt && (receipt.userId === null || receipt.userId === user.id)) {
      if (receipt.entityId === PENDING_ENTITY_ID) return json({ result: "retry" }, 202);
      const url = receiptSuccessUrl(receipt.resultJson, OWN_PREFIXES[kind], OWN_PREFIXES[kind][0] + "ok=1");
      return json({ result: "ok", url });
    }
  }
  return json(outcome);
}
