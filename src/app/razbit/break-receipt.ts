// «Разбить» — защита от двойной записи (MutationReceipt). Перенесено из
// «Боя по фото» (W3-T2) при слиянии /singan в /razbit.
//
// Проблема: двойное касание «Подтвердить» (или авто-повтор запроса на слабой
// сети) записывало бой дважды и списывало из партии две плиты. Отключённой
// кнопки мало: она защищает одну вкладку и только при живом JS.
//
// Схема «заявка → запись → отметка» (доменная запись живёт в своей транзакции
// lib/breaking.ts, поэтому квитанция — вокруг неё, а не внутри):
//
//   1. claimBreak   — INSERT квитанции с ПУСТЫМ entityId («в работе»).
//      Дубль наткнётся на первичный ключ (P2002) и НЕ пойдёт писать бой.
//   2. breakSlab / splitSlab / registerDirectPiecesMany — доменная запись.
//   3. completeBreak — в квитанцию пишется id результата и адрес экрана успеха
//      (повтор покажет тот же результат, без второй записи).
//   4. releaseBreak — доменная запись НЕ удалась (нет свободных плит и т. п.):
//      заявка снимается, иначе исправленный повтор с тем же mutationId
//      навсегда считался бы дублем.
//
// Модуль чистый относительно БД: клиент передаётся аргументом (структурный тип),
// поэтому проверяется юнит-тестами с поддельным клиентом, без Postgres.

import type { PrismaClient } from "@prisma/client";
import { isUniqueViolation } from "@/lib/intake-receipt";

export const BREAK_MUTATION_KIND = "BREAK";
export const BREAK_ENTITY_TYPE = "Piece";

/** entityId квитанции, пока бой ещё не записан («заявка в работе»). */
export const BREAK_PENDING_ENTITY_ID = "";

/** Что нужно экрану успеха при повторе — без повторного запроса в БД. */
export interface BreakReceiptResult {
  /** Адрес экрана успеха (`/razbit?ok=1…`). */
  successUrl: string;
}

interface ReceiptRow {
  entityId: string;
  resultJson: unknown;
}

/** Только модель MutationReceipt — в тестах подставляется поддельный клиент. */
export type BreakReceiptClient = Pick<PrismaClient, "mutationReceipt">;

export type BreakClaim =
  /** Заявка наша — можно писать. */
  | { status: "fresh" }
  /** Бой по этому mutationId уже записан — показываем тот же результат. */
  | { status: "done"; entityId: string; result: BreakReceiptResult }
  /** Заявка занята, но результата ещё нет (параллельный дубль в полёте). */
  | { status: "in_flight" };

/** Квитанция из БД → адрес успеха. Только свой экран: чужой адрес не отдаём. */
function resultFromJson(raw: unknown): BreakReceiptResult {
  const j = (raw ?? {}) as Partial<BreakReceiptResult>;
  const url = typeof j.successUrl === "string" ? j.successUrl : "";
  // Тендер ТЗ T-19 — разрез по чертежу возвращается на свой экран /razbit/rez.
  const own = url.startsWith("/razbit?") || url.startsWith("/razbit/rez?");
  return { successUrl: own ? url : "/razbit?ok=1" };
}

function claimFromRow(row: ReceiptRow): BreakClaim {
  if (row.entityId === BREAK_PENDING_ENTITY_ID) return { status: "in_flight" };
  return {
    status: "done",
    entityId: row.entityId,
    result: resultFromJson(row.resultJson),
  };
}

/**
 * Занимает mutationId под запись боя. Второй вызов с тем же id доменную запись
 * НЕ разрешает (done / in_flight).
 */
export async function claimBreak(
  client: BreakReceiptClient,
  args: { mutationId: string; userId: string | null },
): Promise<BreakClaim> {
  const existing = await client.mutationReceipt.findUnique({
    where: { mutationId: args.mutationId },
    select: { entityId: true, resultJson: true },
  });
  if (existing) return claimFromRow(existing);

  try {
    await client.mutationReceipt.create({
      data: {
        mutationId: args.mutationId,
        kind: BREAK_MUTATION_KIND,
        userId: args.userId,
        entityType: BREAK_ENTITY_TYPE,
        entityId: BREAK_PENDING_ENTITY_ID,
      },
    });
  } catch (e) {
    // Гонка: между findUnique и create успел вклиниться дубль.
    if (isUniqueViolation(e)) {
      const winner = await client.mutationReceipt.findUnique({
        where: { mutationId: args.mutationId },
        select: { entityId: true, resultJson: true },
      });
      return winner ? claimFromRow(winner) : { status: "in_flight" };
    }
    throw e;
  }
  return { status: "fresh" };
}

/** Бой записан — фиксируем результат в квитанции (повтор покажет его же). */
export async function completeBreak(
  client: BreakReceiptClient,
  args: { mutationId: string; entityId: string; result: BreakReceiptResult },
): Promise<void> {
  await client.mutationReceipt.update({
    where: { mutationId: args.mutationId },
    data: {
      entityId: args.entityId,
      resultJson: { successUrl: args.result.successUrl },
    },
  });
}

/**
 * Доменная запись не удалась — снимаем заявку, чтобы исправленный повтор с тем
 * же mutationId прошёл. Сбой удаления только логируется: исходная ошибка важнее.
 */
export async function releaseBreak(
  client: BreakReceiptClient,
  mutationId: string,
): Promise<void> {
  try {
    await client.mutationReceipt.delete({ where: { mutationId } });
  } catch (err) {
    console.error("[razbit] заявку не удалось снять:", err);
  }
}
