// Защита от двойной записи для продажи и отгрузки (офлайн-очередь, двойное
// касание, обрыв связи после записи). Та же схема «заявка → запись →
// отметка», что у боя (src/app/razbit/break-receipt.ts), но для любого вида:
//
//   1. claimMutation    — INSERT MutationReceipt с ПУСТЫМ entityId («в работе»).
//      Дубль упрётся в первичный ключ и НЕ пойдёт писать второй раз.
//   2. доменная запись (sellUnit / sellBatchVolume / confirmShipment …).
//   3. completeMutation — в квитанцию пишется id и адрес экрана успеха:
//      повтор покажет тот же экран, а не продаст второй раз.
//   4. releaseMutation  — запись НЕ удалась (уже продан, нет остатка): заявка
//      снимается, исправленный повтор с тем же mutationId проходит.
//
// Без mutationId (старая форма, прямой POST) вызывающий просто не зовёт claim.
// Модуль чистый относительно БД: клиент — аргумент (тесты с поддельным).

import type { PrismaClient } from "@prisma/client";
import { isUniqueViolation } from "@/lib/intake-receipt";

/** entityId квитанции, пока запись ещё не сделана (как у боя). */
export const PENDING_ENTITY_ID = "";

export type ClaimClient = Pick<PrismaClient, "mutationReceipt">;

export type MutationClaim =
  | { status: "fresh" }
  | { status: "done"; entityId: string; successUrl: string }
  | { status: "in_flight" };

interface Row {
  entityId: string;
  resultJson: unknown;
  kind: string;
}

/** Адрес успеха из квитанции — только свой экран (чужой адрес не отдаём). */
export function receiptSuccessUrl(raw: unknown, ownPrefixes: readonly string[], fallback: string): string {
  const j = (raw ?? {}) as { successUrl?: unknown };
  const url = typeof j.successUrl === "string" ? j.successUrl : "";
  return ownPrefixes.some((p) => url.startsWith(p)) ? url : fallback;
}

function fromRow(row: Row, ownPrefixes: readonly string[], fallback: string): MutationClaim {
  if (row.entityId === PENDING_ENTITY_ID) return { status: "in_flight" };
  return {
    status: "done",
    entityId: row.entityId,
    successUrl: receiptSuccessUrl(row.resultJson, ownPrefixes, fallback),
  };
}

export async function claimMutation(
  client: ClaimClient,
  args: {
    mutationId: string;
    userId: string | null;
    kind: string;
    entityType: string;
    /** Разрешённые начала адреса успеха («/prodazha?»). */
    ownPrefixes: readonly string[];
    /** Адрес, если в квитанции нет своего. */
    fallbackUrl: string;
  },
): Promise<MutationClaim> {
  const select = { entityId: true, resultJson: true, kind: true } as const;
  const existing = await client.mutationReceipt.findUnique({ where: { mutationId: args.mutationId }, select });
  if (existing) {
    // Тот же UUID, но другой вид записи — не наш дубль: не пишем ничего.
    if (existing.kind !== args.kind) return { status: "in_flight" };
    return fromRow(existing, args.ownPrefixes, args.fallbackUrl);
  }
  try {
    await client.mutationReceipt.create({
      data: {
        mutationId: args.mutationId,
        kind: args.kind,
        userId: args.userId,
        entityType: args.entityType,
        entityId: PENDING_ENTITY_ID,
      },
    });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const winner = await client.mutationReceipt.findUnique({ where: { mutationId: args.mutationId }, select });
    if (!winner || winner.kind !== args.kind) return { status: "in_flight" };
    return fromRow(winner, args.ownPrefixes, args.fallbackUrl);
  }
  return { status: "fresh" };
}

export async function completeMutation(
  client: ClaimClient,
  args: { mutationId: string; entityId: string; successUrl: string },
): Promise<void> {
  try {
    await client.mutationReceipt.update({
      where: { mutationId: args.mutationId },
      data: { entityId: args.entityId || args.mutationId, resultJson: { successUrl: args.successUrl } },
    });
  } catch (err) {
    // Запись уже сделана — сбой отметки её не откатывает.
    console.error("[mutation-claim] квитанцию не удалось закрыть (запись сделана):", err);
  }
}

export async function releaseMutation(client: ClaimClient, mutationId: string): Promise<void> {
  try {
    await client.mutationReceipt.delete({ where: { mutationId } });
  } catch (err) {
    console.error("[mutation-claim] заявку не удалось снять:", err);
  }
}
