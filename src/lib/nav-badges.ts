// Бейджи оболочки: непрочитанные уведомления (колокольчик) и «ждущая работа»
// на пунктах меню — Фотозапросы, Отгрузки, Заявки, Задачи.
//
// Число на бейдже = число строк в списке, куда ведёт пункт: те же
// where-хелперы, что у плиток главной (src/lib/home-tasks.ts). Только count(),
// один Promise.all, без N+1; сбой одного счётчика — 0, а не ошибка оболочки.

import type { PrismaClient } from "@prisma/client";
import type { Capabilities } from "@/lib/permissions";
import {
  leadsScopeId,
  newLeadsWhere,
  overdueTasksCountWhere,
  pendingPhotosWhere,
  shipTodayWhere,
} from "@/lib/home-tasks";
import { unreadNotificationCount } from "@/lib/notifications";
import type { ShellCounts } from "@/lib/shell-counts";

function zero(tag: string) {
  return (e: unknown) => {
    console.warn(`[nav-badges] ${tag}:`, e);
    return 0;
  };
}

export async function loadShellCounts(
  db: Pick<PrismaClient, "notification" | "photoRequest" | "shipment" | "lead" | "managerTask">,
  args: { caps: Capabilities; actorId: string; now?: Date },
): Promise<ShellCounts> {
  const { caps, actorId } = args;
  const now = args.now ?? new Date();
  const none = Promise.resolve(0);
  const [unread, photos, ship, leads, tasks] = await Promise.all([
    unreadNotificationCount(db, actorId).catch(zero("unread")),
    caps.canViewPhotoTasks
      ? db.photoRequest.count({ where: pendingPhotosWhere(caps, actorId) }).catch(zero("photos"))
      : none,
    caps.canSeeShipments
      ? db.shipment.count({ where: shipTodayWhere(caps, actorId) }).catch(zero("shipments"))
      : none,
    caps.canSeeLeads ? db.lead.count({ where: newLeadsWhere(leadsScopeId(caps, actorId)) }).catch(zero("leads")) : none,
    caps.canSeeClients
      ? db.managerTask.count({ where: overdueTasksCountWhere(caps, actorId, now) }).catch(zero("tasks"))
      : none,
  ]);
  const sections: ShellCounts["sections"] = {};
  if (photos > 0) sections["/fotozapros"] = photos;
  if (ship > 0) sections["/otgruzki"] = ship;
  if (leads > 0) sections["/zayavki"] = leads;
  if (tasks > 0) sections["/zadachi"] = tasks;
  return { unread, sections };
}
