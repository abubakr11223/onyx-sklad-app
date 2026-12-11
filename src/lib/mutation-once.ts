// Защита от двойного создания (onyx-ui §4.4) для простых форм «создать
// запись»: клиент, задача менеджера. Схема — как у приёмки (MutationReceipt):
//
//   • форма шлёт mutationId (UUID, один на открытую форму);
//   • квитанция уже есть → запись создана раньше, возвращаем тот же id;
//   • иначе в ОДНОЙ транзакции: доменная запись + квитанция. Параллельный
//     дубль упадёт на первичном ключе квитанции (P2002), его транзакция
//     откатится целиком (без «сироты»), и он вернёт id победителя.
//
// Без mutationId (старый клиент, прямой POST) — обычное создание.

import type { Prisma, PrismaClient } from "@prisma/client";
import { isUniqueViolation } from "@/lib/intake-receipt";

/** UUID из формы; мусор и слишком длинное — как будто id не прислали. */
export function cleanMutationId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  return /^[A-Za-z0-9-]{8,64}$/.test(s) ? s : null;
}

export type OnceClient = Pick<PrismaClient, "$transaction" | "mutationReceipt">;

export async function createOnce(
  db: OnceClient,
  args: { mutationId: string | null; kind: string; entityType: string; userId: string | null },
  create: (tx: Prisma.TransactionClient) => Promise<string>,
): Promise<{ id: string; replay: boolean }> {
  const { mutationId } = args;
  if (!mutationId) {
    const id = await db.$transaction((tx) => create(tx));
    return { id, replay: false };
  }
  const prior = await db.mutationReceipt.findUnique({
    where: { mutationId },
    select: { entityId: true, kind: true },
  });
  if (prior && prior.kind === args.kind) return { id: prior.entityId, replay: true };
  try {
    const id = await db.$transaction(async (tx) => {
      const entityId = await create(tx);
      await tx.mutationReceipt.create({
        data: {
          mutationId,
          kind: args.kind,
          userId: args.userId,
          entityType: args.entityType,
          entityId,
        },
      });
      return entityId;
    });
    return { id, replay: false };
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const winner = await db.mutationReceipt.findUnique({
      where: { mutationId },
      select: { entityId: true, kind: true },
    });
    if (winner && winner.kind === args.kind) return { id: winner.entityId, replay: true };
    throw e;
  }
}
