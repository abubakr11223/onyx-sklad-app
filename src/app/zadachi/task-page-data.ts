// Тендер ТЗ T-11 — данные для формы задачи: исполнители (владелец) и уже
// выбранный клиент (для пикера: имя, телефон, тип). Остальных клиентов
// пикер ищет по мере ввода (searchClientsForTask).

import { db } from "@/lib/db";
import { listTaskAssignees, type TaskActor } from "@/lib/manager-tasks";
import type { ClientSearchHit } from "@/lib/client-search";
import type { ClientType } from "@/lib/clients";

export async function loadTaskFormOptions(
  actor: TaskActor,
  clientId: string | null,
): Promise<{ assignees: { id: string; name: string }[]; client: ClientSearchHit | null }> {
  const [assignees, row] = await Promise.all([
    actor.canSeeAllClients ? listTaskAssignees(db) : Promise.resolve([]),
    clientId
      ? db.client.findUnique({ where: { id: clientId }, select: { id: true, name: true, phone: true, type: true } })
      : Promise.resolve(null),
  ]);
  return { assignees, client: row ? { ...row, type: row.type as ClientType } : null };
}
