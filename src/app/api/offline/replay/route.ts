// Офлайн-очередь — повтор записи, сделанной без интернета.
//
// POST multipart: служебные поля __offlineKind (вид из OUTBOX_KINDS) и
// __offlineUid + поля формы как есть (с mutationId). Зовёт ТОТ ЖЕ server
// action, что и форма: права, остаток, брони, цены — всё проверяется заново,
// ничего «доверенного» с телефона не принимается. Двойной записи нет:
//  • продажа, отгрузка, бой, разрез, приёмка — квитанцию MutationReceipt
//    держит сам action (форма шлёт mutationId всегда);
//  • остальные формы (GUARD_KINDS) — квитанцию держит этот route: заявка до
//    вызова action, отметка после успеха, снятие при отказе.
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
import {
  claimMutation,
  completeMutation,
  PENDING_ENTITY_ID,
  receiptSuccessUrl,
  releaseMutation,
} from "@/lib/mutation-claim";
import {
  isGuardKind,
  isOutboxKind,
  REPLAY_KIND_FIELD,
  REPLAY_UID_FIELD,
  type GuardKind,
  type SelfReceiptKind,
} from "@/lib/offline/outbox";
import {
  isNextHttpFallback,
  outcomeFromAnyState,
  outcomeFromRedirect,
  outcomeFromState,
  redirectUrlOf,
  type ReplayOutcome,
} from "@/lib/offline/replay-outcome";
import { submitIntake } from "@/app/priemka/actions";
import { GUARD_ACTIONS } from "./guard-actions";
import { submitSale } from "@/app/prodazha/actions";
import { confirmShipmentAction } from "@/app/otgruzki/actions";
import { submitBreak } from "@/app/razbit/actions";
import { cutAction } from "@/app/razbit/shape-actions";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

/** Свой экран успеха у каждого вида (для квитанции, записанной раньше). */
const OWN_PREFIXES: Record<SelfReceiptKind, readonly string[]> = {
  sale: ["/prodazha?"],
  ship: ["/otgruzki?"],
  break: ["/razbit?"],
  cut: ["/razbit/rez?", "/razbit?"],
  intake: ["/priemka?", "/priemka/plity/"],
};

async function runAction(kind: SelfReceiptKind, fd: FormData): Promise<unknown> {
  switch (kind) {
    case "sale":
      return submitSale({ errors: {}, conflict: null }, fd);
    case "ship":
      return confirmShipmentAction(fd);
    case "break":
      return submitBreak({ errors: {} }, fd);
    case "cut":
      return cutAction({ errors: {} }, fd);
    case "intake":
      return submitIntake({ errors: {} } as Parameters<typeof submitIntake>[0], fd);
  }
}

/** Свой адрес успеха (относительный, без «//»), иначе null. */
function ownUrl(url: string | null | undefined): string | null {
  return typeof url === "string" && url.startsWith("/") && !url.startsWith("//") ? url : null;
}

/** Итог вызова action: redirect / состояние / падение. null — упал (повторить). */
async function callAction(
  run: () => Promise<unknown>,
  fromState: (s: unknown) => ReplayOutcome,
): Promise<ReplayOutcome | null> {
  try {
    return fromState(await run());
  } catch (e) {
    const url = redirectUrlOf(e);
    if (url) return outcomeFromRedirect(url);
    if (isNextHttpFallback(e)) return { result: "rejected", message: "—" };
    console.error("[offline/replay] action упал:", e);
    return null;
  }
}

/** Формы общего перехвата: квитанция здесь, вокруг вызова action. */
async function replayGuarded(kind: GuardKind, fd: FormData, mutationId: string, userId: string) {
  const claim = await claimMutation(db, {
    mutationId,
    userId,
    kind: `OFFLINE_${kind}`,
    entityType: "offline",
    ownPrefixes: ["/"],
    fallbackUrl: "",
  });
  if (claim.status === "in_flight") return json({ result: "retry" }, 202);
  if (claim.status === "done") return json({ result: "ok", url: ownUrl(claim.successUrl) });

  fd.delete("mutationId");
  const outcome = await callAction(() => GUARD_ACTIONS[kind](fd), outcomeFromAnyState);
  if (!outcome) {
    // Упал не отказом (сбой БД, сети до хранилища фото) — заявку снимаем,
    // очередь повторит позже. Если запись всё же прошла, повтор её не
    // задвоит только у идемпотентных форм — поэтому лимит попыток в очереди.
    await releaseMutation(db, mutationId);
    return json({ result: "retry" }, 503);
  }
  if (outcome.result === "rejected") {
    await releaseMutation(db, mutationId);
    return json(outcome);
  }
  await completeMutation(db, { mutationId, entityId: mutationId, successUrl: ownUrl(outcome.url) ?? "" });
  return json({ result: "ok", url: ownUrl(outcome.url) });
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

  if (isGuardKind(kind)) return replayGuarded(kind, fd, mutationId, user.id);
  const selfKind = kind as SelfReceiptKind;

  const outcome = await callAction(() => runAction(selfKind, fd), outcomeFromState);
  if (!outcome) return json({ result: "retry" }, 503);

  if (outcome.result === "rejected") {
    // Отказ мог быть «эта запись уже пишется» (параллельный повтор) — тогда
    // квитанция «в работе»: просим повторить позже, а не показываем конфликт.
    const receipt = await db.mutationReceipt.findUnique({
      where: { mutationId },
      select: { entityId: true, resultJson: true, userId: true },
    });
    if (receipt && (receipt.userId === null || receipt.userId === user.id)) {
      if (receipt.entityId === PENDING_ENTITY_ID) return json({ result: "retry" }, 202);
      const own = OWN_PREFIXES[selfKind];
      const url = receiptSuccessUrl(receipt.resultJson, own, own[0] + "ok=1");
      return json({ result: "ok", url });
    }
  }
  return json(outcome);
}
