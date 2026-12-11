// Тендер ТЗ T-11 — данные для формы задачи: исполнители (владелец) и клиенты,
// которых автор видит (clientVisibleWhere — то же правило, что «Клиенты»).

import { db } from "@/lib/db";
import { clientVisibleWhere } from "@/lib/clients";
import { listTaskAssignees, type TaskActor } from "@/lib/manager-tasks";

const CLIENT_OPTIONS = 300;

export async function loadTaskFormOptions(
  actor: TaskActor,
  includeClientId: string | null,
): Promise<{ assignees: { id: string; name: string }[]; clients: { id: string; name: string }[] }> {
  const [assignees, clients] = await Promise.all([
    actor.canSeeAllClients ? listTaskAssignees(db) : Promise.resolve([]),
    db.client.findMany({
      where: clientVisibleWhere(actor),
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: CLIENT_OPTIONS,
      select: { id: true, name: true },
    }),
  ]);
  // Клиент из ссылки («+ задача» в карточке) или уже привязанный — всегда в списке.
  if (includeClientId && !clients.some((c) => c.id === includeClientId)) {
    const extra = await db.client.findUnique({
      where: { id: includeClientId },
      select: { id: true, name: true },
    });
    if (extra) clients.unshift(extra);
  }
  clients.sort((a, b) => a.name.localeCompare(b.name, "ru"));
  return { assignees, clients };
}
