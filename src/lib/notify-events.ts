// События → уведомления в приложении (src/lib/notifications.ts).
//
// Получатели — те же, что у Telegram-бота в соответствующем модуле, но БЕЗ
// условия «telegramId не пустой»: человек без бота тоже узнаёт о событии.
// Бот при этом не меняется — это второй канал, а не замена.
//
// Все функции *Safe: звать после коммита, никогда не бросают.

import type { PrismaClient, Role } from "@prisma/client";
import { notifyUsers, type CreatedNotification, type NotificationWriter } from "@/lib/notifications";

type Db = Pick<PrismaClient, "user"> & NotificationWriter;

/** Склад: складчик и зав. складом (как у фотозапросов и отгрузок бота). */
export const WAREHOUSE_ROLES: readonly Role[] = ["WAREHOUSE", "WAREHOUSE_LEAD"];
/** Офис: владелец и менеджер (как у заявок бота). */
export const OFFICE_ROLES: readonly Role[] = ["OWNER", "MANAGER"];
export const OWNER_ROLES: readonly Role[] = ["OWNER"];

/** Активные сотрудники ролей — telegramId НЕ требуется. */
export async function activeUserIdsByRoles(
  db: Pick<PrismaClient, "user">,
  roles: readonly Role[],
): Promise<string[]> {
  const rows = await db.user.findMany({
    where: { isActive: true, role: { in: [...roles] } },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** Получатель активен? (менеджер фотозапроса, исполнитель задачи…) */
async function activeIds(db: Pick<PrismaClient, "user">, ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await db.user.findMany({
    where: { id: { in: [...ids] }, isActive: true },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

async function safe(tag: string, fn: () => Promise<CreatedNotification[]>): Promise<CreatedNotification[]> {
  try {
    return await fn();
  } catch (e) {
    console.warn(`[notify-events] ${tag}:`, e);
    return [];
  }
}

// ───────────────────────── Фотозапросы ─────────────────────────

/** Новый фотозапрос → склад (photo-requests.ts шлёт то же в Telegram). */
export function notifyPhotoRequestSafe(
  db: Db & Pick<PrismaClient, "photoRequest">,
  requestId: string,
): Promise<CreatedNotification[]> {
  return safe("photo-request", async () => {
    const req = await db.photoRequest.findUnique({
      where: { id: requestId },
      select: {
        id: true,
        batch: {
          select: {
            stoneType: { select: { name: true } },
            locations: { select: { block: true, landmark: true }, take: 2 },
          },
        },
        batchLocation: { select: { block: true, landmark: true } },
      },
    });
    if (!req) return [];
    // Как текст бота: выбранная локация, иначе единственная у партии.
    const loc =
      req.batchLocation ?? (req.batch.locations.length === 1 ? req.batch.locations[0] : null);
    const to = await activeUserIdsByRoles(db, WAREHOUSE_ROLES);
    return notifyUsers(db, to, {
      kind: "PHOTO_REQUEST",
      params: {
        stone: req.batch.stoneType?.name ?? null,
        block: loc?.block ?? null,
        landmark: loc?.landmark ?? null,
      },
      href: "/fotozapros",
      dedupeKey: `photo-request:${req.id}`,
    });
  });
}

/**
 * Фото по запросу пришло → менеджеру, создавшему запрос. Один раз на запрос:
 * запрос на плиты копит N фото, колокольчик не должен звенеть N раз.
 */
export function notifyPhotoReadySafe(
  db: Db & Pick<PrismaClient, "photoRequest">,
  requestId: string,
): Promise<CreatedNotification[]> {
  return safe("photo-ready", async () => {
    const req = await db.photoRequest.findUnique({
      where: { id: requestId },
      select: { id: true, managerId: true, batch: { select: { stoneType: { select: { name: true } } } } },
    });
    if (!req) return [];
    const to = await activeIds(db, [req.managerId]);
    return notifyUsers(db, to, {
      kind: "PHOTO_READY",
      params: { stone: req.batch.stoneType?.name ?? null },
      href: "/fotozapros",
      dedupeKey: `photo-ready:${req.id}`,
    });
  });
}

// ───────────────────────── Отгрузки ─────────────────────────

/** Новая задача на отгрузку → склад (shipment-telegram-notify.ts — Telegram). */
export function notifyShipmentTaskSafe(
  db: Db & Pick<PrismaClient, "shipment">,
  shipmentId: string,
): Promise<CreatedNotification[]> {
  return safe("shipment", async () => {
    const ship = await db.shipment.findUnique({
      where: { id: shipmentId },
      select: {
        id: true,
        kind: true,
        cancelledAt: true,
        client: { select: { name: true } },
        lines: {
          take: 1,
          select: {
            slab: { select: { label: true, stoneType: { select: { name: true } } } },
            piece: { select: { stoneType: { select: { name: true } } } },
            batch: { select: { stoneType: { select: { name: true } } } },
          },
        },
      },
    });
    if (!ship || ship.cancelledAt) return [];
    const line = ship.lines[0];
    const name =
      line?.slab?.stoneType?.name ?? line?.piece?.stoneType?.name ?? line?.batch?.stoneType?.name ?? null;
    const label = line?.slab?.label?.trim();
    const to = await activeUserIdsByRoles(db, WAREHOUSE_ROLES);
    return notifyUsers(db, to, {
      kind: "SHIPMENT_TASK",
      params: {
        shipmentKind: ship.kind,
        stone: name && label ? `${name} · ${label}` : name,
        client: ship.client?.name ?? null,
      },
      href: `/otgruzki/${encodeURIComponent(ship.id)}`,
      dedupeKey: `shipment:${ship.id}`,
    });
  });
}

// ───────────────────────── Продажа ─────────────────────────

function cents(v: { toString(): string } | null | undefined): number {
  if (v == null) return 0;
  const n = Number(v.toString());
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

/** Каждая продажа → владельцу (кроме того, кто продал сам). */
export function notifySaleSafe(
  db: Db & Pick<PrismaClient, "saleRecord">,
  saleId: string,
  actorId: string | null,
): Promise<CreatedNotification[]> {
  return safe("sale", async () => {
    const sale = await db.saleRecord.findUnique({
      where: { id: saleId },
      select: {
        id: true,
        customerName: true,
        price: true,
        currency: true,
        manager: { select: { name: true } },
        slab: { select: { label: true, stoneType: { select: { name: true } } } },
        piece: { select: { stoneType: { select: { name: true } } } },
        batch: { select: { stoneType: { select: { name: true } } } },
      },
    });
    if (!sale) return [];
    const name =
      sale.slab?.stoneType?.name ?? sale.piece?.stoneType?.name ?? sale.batch?.stoneType?.name ?? null;
    const label = sale.slab?.label?.trim();
    const to = await activeUserIdsByRoles(db, OWNER_ROLES);
    return notifyUsers(
      db,
      to,
      {
        kind: "SALE",
        params: {
          stone: name && label ? `${name} · ${label}` : name,
          customer: sale.customerName,
          cents: cents(sale.price),
          currency: sale.currency ?? "UZS",
          manager: sale.manager?.name ?? null,
        },
        href: "/prodazha?view=history",
        dedupeKey: `sale:${sale.id}`,
      },
      { exclude: actorId },
    );
  });
}

// ───────────────────────── Приёмка ─────────────────────────

/** Новая партия на складе → владелец и менеджеры (кроме принявшего). */
export function notifyStockInSafe(
  db: Db,
  args: {
    batchId: string;
    stoneTypeId: string | null;
    stoneName: string;
    slabs: number | null;
    areaM2: number | null;
    actorId: string | null;
  },
): Promise<CreatedNotification[]> {
  return safe("stock-in", async () => {
    const to = await activeUserIdsByRoles(db, OFFICE_ROLES);
    return notifyUsers(
      db,
      to,
      {
        kind: "STOCK_IN",
        params: { stone: args.stoneName, slabs: args.slabs, area: args.areaM2 },
        href: args.stoneTypeId ? `/kamen/${encodeURIComponent(args.stoneTypeId)}` : "/poisk",
        dedupeKey: `stock-in:${args.batchId}`,
      },
      { exclude: args.actorId },
    );
  });
}

// ───────────────────────── Заявки ─────────────────────────

/**
 * Кому заявка партнёра: закреплённый менеджер (активный менеджер/владелец),
 * иначе все владельцы и менеджеры — как partnerLeadRecipientChats, но без
 * условия Telegram (закреплённый менеджер без бота тоже получает).
 */
export async function partnerLeadRecipientIds(
  db: Pick<PrismaClient, "user">,
  partnerId: string,
): Promise<string[]> {
  const partner = await db.user.findUnique({
    where: { id: partnerId },
    select: { partnerManager: { select: { id: true, isActive: true, role: true } } },
  });
  const m = partner?.partnerManager;
  if (m && m.isActive && (m.role === "MANAGER" || m.role === "OWNER")) return [m.id];
  return activeUserIdsByRoles(db, OFFICE_ROLES);
}

/**
 * Новая заявка → в приложение. Заявка партнёра — его менеджеру (или всем
 * офисным); заявка клиента с карточки/подборки — владельцам и менеджерам.
 */
export function notifyLeadSafe(
  db: Db & Pick<PrismaClient, "lead">,
  leadId: string,
): Promise<CreatedNotification[]> {
  return safe("lead", async () => {
    const lead = await db.lead.findUnique({
      where: { id: leadId },
      select: {
        id: true,
        kind: true,
        clientName: true,
        stoneCode: true,
        createdById: true,
        createdBy: { select: { name: true, role: true } },
        stoneType: { select: { name: true } },
      },
    });
    if (!lead) return [];
    // Правка 30: просмотр камня / скачанная текстура — не заявка. В «Уведомления»
    // (непрочитанные = работа) не попадает; история — в карточке партнёра.
    if (lead.kind === "VIEW" || lead.kind === "TEXTURE_DOWNLOAD") return [];
    const stone = lead.stoneType?.name ?? lead.stoneCode ?? null;
    const href = "/zayavki?status=NEW";
    if (lead.createdById && lead.createdBy?.role === "PARTNER") {
      const to = await partnerLeadRecipientIds(db, lead.createdById);
      return notifyUsers(db, to, {
        kind: "PARTNER_LEAD",
        params: { partner: lead.createdBy.name, stone, leadKind: lead.kind },
        href,
        dedupeKey: `lead:${lead.id}`,
      });
    }
    if (lead.createdById) return [];
    const to = await activeUserIdsByRoles(db, OFFICE_ROLES);
    return notifyUsers(db, to, {
      kind: "LEAD_NEW",
      params: { stone, client: lead.clientName ?? null, leadTime: lead.kind === "LEAD_TIME" },
      href,
      dedupeKey: `lead:${lead.id}`,
    });
  });
}
