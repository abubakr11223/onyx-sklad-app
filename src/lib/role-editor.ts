// T-14 (тендер §4.10.2) — редактор настраиваемых ролей: группы галочек,
// разбор формы и запись RoleDefinition (+ синхронизация User.role) с
// AuditLog ROLE_EDIT. Правила безопасности — в permissions.ts
// (sanitizeRoleOverrides / effectiveCapabilities); здесь они применяются
// ещё раз при записи, чтобы в БД не попадало то, что всё равно отбросится.

import type { Prisma, PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import {
  OWNER_ONLY_CAPABILITIES,
  capabilitiesFor,
  isCustomBaseRole,
  overridableCapabilities,
  sanitizeRoleOverrides,
  type Capabilities,
  type CustomBaseRole,
  type RoleOverrides,
} from "@/lib/permissions";

export type CapabilityKey = keyof Capabilities;
export type CapabilityGroupKey = "sales" | "warehouse" | "media" | "other";

/**
 * Группы галочек. Право, которого нет ни в одной группе (новое — его добавил
 * другой раздел), попадает в «Другое»: ничего не теряется.
 */
const GROUPS: { key: Exclude<CapabilityGroupKey, "other">; caps: CapabilityKey[] }[] = [
  {
    key: "sales",
    caps: [
      "canSeePrices",
      "canSell",
      "canReserve",
      "canSeeLeads",
      "canSeeClients",
      "canManageCollections",
      "canManagePartners",
      "canSeePriceHint",
    ],
  },
  {
    key: "warehouse",
    caps: [
      "canManageWarehouse",
      "canSeeExactRemainder",
      "canEditBatchQuantity",
      "canWriteOffStock",
      "canEditWarehouseMap",
      "canSetMinStock",
      "canPrintQr",
      "canSeeShipments",
      "canConfirmShipment",
      "canManageSuppliers",
      "canEditStoneApplications",
    ],
  },
  {
    key: "media",
    caps: [
      "canRequestPhoto",
      "canViewPhotoTasks",
      "canSeeShowroom",
      "canSendToShowroom",
      "canUploadInterior",
      "canUploadTexture",
      "canEditBatchPhotos",
      "canDownloadTexture",
    ],
  },
];

/** Переопределяемые права по группам (пустые группы опускаются). */
export function capabilityGroups(): { key: CapabilityGroupKey; caps: CapabilityKey[] }[] {
  const allowed = new Set(overridableCapabilities());
  const placed = new Set<CapabilityKey>();
  const out: { key: CapabilityGroupKey; caps: CapabilityKey[] }[] = [];
  for (const g of GROUPS) {
    const caps = g.caps.filter((k) => allowed.has(k));
    caps.forEach((k) => placed.add(k));
    if (caps.length) out.push({ key: g.key, caps });
  }
  const rest = [...allowed].filter((k) => !placed.has(k));
  if (rest.length) out.push({ key: "other", caps: rest });
  return out;
}

/** Права владельца (для справки в редакторе: «не выдаются»). */
export function ownerOnlyCapabilityList(): CapabilityKey[] {
  return [...OWNER_ONLY_CAPABILITIES];
}

/** Эффективные права роли (для галочек редактора и списка). */
export function roleCapabilities(baseRole: CustomBaseRole, overrides: unknown): Capabilities {
  return { ...capabilitiesFor(baseRole, { canSeePurchasePrice: false }), ...sanitizeRoleOverrides(overrides) };
}

/**
 * Галочки формы → минимальные переопределения: храним только отличия от
 * базовой роли. Тогда «что отмечено — то и действует», а смена базовой роли
 * при сохранении пересчитывает отличия от новой базы.
 */
export function overridesFromChecked(
  baseRole: CustomBaseRole,
  checked: ReadonlySet<string>,
): RoleOverrides {
  const base = capabilitiesFor(baseRole, { canSeePurchasePrice: false });
  const raw: Record<string, boolean> = {};
  for (const k of overridableCapabilities()) {
    const want = checked.has(k);
    if (want !== base[k]) raw[k] = want;
  }
  return sanitizeRoleOverrides(raw);
}

export const ROLE_NAME_MAX = 60;

export type RoleFormError = "name" | "base";

export function parseRoleForm(input: {
  name: string;
  baseRole: string;
  caps: string[];
}):
  | { ok: true; value: { name: string; baseRole: CustomBaseRole; overrides: RoleOverrides } }
  | { ok: false; error: RoleFormError } {
  const name = input.name.replace(/\s+/g, " ").trim();
  if (!name || name.length > ROLE_NAME_MAX) return { ok: false, error: "name" };
  if (!isCustomBaseRole(input.baseRole)) return { ok: false, error: "base" };
  const overrides = overridesFromChecked(input.baseRole, new Set(input.caps));
  return { ok: true, value: { name, baseRole: input.baseRole, overrides } };
}

// ───────────────────────── Запись ─────────────────────────

type Db = Pick<PrismaClient, "$transaction">;
type Tx = Prisma.TransactionClient;

async function audit(tx: Tx, actorId: string, entityId: string, payload: Prisma.InputJsonValue) {
  await tx.auditLog.create({
    data: { userId: actorId, action: "ROLE_EDIT", entityType: "RoleDefinition", entityId, payload },
  });
}

export class RoleEditError extends Error {
  constructor(public code: "notfound" | "archived" | "target" | "name_taken") {
    super(code);
  }
}

/**
 * Название занято другой ролью (без учёта регистра: «Кассир» и «кассир» в
 * списке не различить). Уникальный индекс БД ловит только точное совпадение.
 */
async function assertNameFree(tx: Tx, name: string, exceptId?: string): Promise<void> {
  const clash = await tx.roleDefinition.findFirst({
    where: {
      name: { equals: name, mode: "insensitive" },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  if (clash) throw new RoleEditError("name_taken");
}

export const ROLE_CREATE_RECEIPT_KIND = "ROLE_CREATE";

/**
 * Создание роли. `mutationId` (квитанция формы) — защита от двойного
 * нажатия на сервере: повтор с тем же id возвращает уже созданную роль, а не
 * вторую (и не «имя занято»).
 */
export async function createRoleDefinition(
  actorId: string,
  value: { name: string; baseRole: CustomBaseRole; overrides: RoleOverrides },
  database: Pick<PrismaClient, "$transaction" | "mutationReceipt"> = db,
  mutationId?: string | null,
): Promise<string> {
  const replay = async () =>
    mutationId
      ? (
          await database.mutationReceipt.findUnique({
            where: { mutationId },
            select: { entityId: true, kind: true },
          })
        )?.entityId ?? null
      : null;
  const done = await replay();
  if (done) return done;
  try {
    return await database.$transaction(async (tx) => {
      await assertNameFree(tx, value.name);
      const row = await tx.roleDefinition.create({
        data: { name: value.name, baseRole: value.baseRole, overrides: value.overrides },
        select: { id: true },
      });
      if (mutationId) {
        await tx.mutationReceipt.create({
          data: {
            mutationId,
            kind: ROLE_CREATE_RECEIPT_KIND,
            userId: actorId,
            entityType: "RoleDefinition",
            entityId: row.id,
          },
        });
      }
      await audit(tx, actorId, row.id, { kind: "role.create", ...value });
      return row.id;
    });
  } catch (e) {
    // Параллельный двойной сабмит: второй упал на уникальности — отдаём первый.
    const raced = await replay();
    if (raced) return raced;
    throw e;
  }
}

/**
 * Правка роли. Базовая роль сменилась — User.role всех её сотрудников
 * обновляется той же транзакцией (иначе effectiveCapabilities увидит
 * рассинхрон и отбросит переопределения).
 */
export async function updateRoleDefinition(
  actorId: string,
  id: string,
  value: { name: string; baseRole: CustomBaseRole; overrides: RoleOverrides },
  database: Db = db,
): Promise<void> {
  await database.$transaction(async (tx) => {
    const prev = await tx.roleDefinition.findUnique({
      where: { id },
      select: { name: true, baseRole: true, overrides: true, isArchived: true },
    });
    if (!prev) throw new RoleEditError("notfound");
    if (prev.isArchived) throw new RoleEditError("archived");
    await assertNameFree(tx, value.name, id);
    await tx.roleDefinition.update({
      where: { id },
      data: { name: value.name, baseRole: value.baseRole, overrides: value.overrides },
    });
    let synced = 0;
    if (prev.baseRole !== value.baseRole) {
      const r = await tx.user.updateMany({
        where: { roleDefinitionId: id, role: { not: "OWNER" } },
        data: { role: value.baseRole },
      });
      synced = r.count;
    }
    await audit(tx, actorId, id, {
      kind: "role.update",
      from: { name: prev.name, baseRole: prev.baseRole, overrides: prev.overrides ?? {} },
      to: value,
      usersSynced: synced,
    });
  });
}

/**
 * В архив: сотрудники роли возвращаются к базовой роли (roleDefinitionId =
 * null, User.role не меняется — он уже равен базовой). Обратимо.
 */
export async function setRoleArchived(
  actorId: string,
  id: string,
  archived: boolean,
  database: Db = db,
): Promise<void> {
  await database.$transaction(async (tx) => {
    const prev = await tx.roleDefinition.findUnique({ where: { id }, select: { isArchived: true } });
    if (!prev) throw new RoleEditError("notfound");
    if (prev.isArchived === archived) return;
    await tx.roleDefinition.update({ where: { id }, data: { isArchived: archived } });
    let unassigned = 0;
    if (archived) {
      const r = await tx.user.updateMany({
        where: { roleDefinitionId: id },
        data: { roleDefinitionId: null },
      });
      unassigned = r.count;
    }
    await audit(tx, actorId, id, { kind: archived ? "role.archive" : "role.unarchive", unassigned });
  });
}

/**
 * Назначить сотруднику роль (null — снять). Только менеджер/склад: владелец
 * (корень прав) и партнёр (внешний пользователь) своей роли не получают.
 * User.role := baseRole определения.
 */
export async function assignRoleDefinition(
  actorId: string,
  userId: string,
  roleDefinitionId: string | null,
  database: Db = db,
): Promise<void> {
  await database.$transaction(async (tx) => {
    const target = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, roleDefinitionId: true },
    });
    if (!target) throw new RoleEditError("notfound");
    if (!isCustomBaseRole(target.role)) throw new RoleEditError("target");
    if (target.roleDefinitionId === roleDefinitionId) return;

    let role = target.role;
    if (roleDefinitionId) {
      const def = await tx.roleDefinition.findUnique({
        where: { id: roleDefinitionId },
        select: { baseRole: true, isArchived: true },
      });
      if (!def) throw new RoleEditError("notfound");
      if (def.isArchived) throw new RoleEditError("archived");
      if (!isCustomBaseRole(def.baseRole)) throw new RoleEditError("target");
      role = def.baseRole;
    }
    await tx.user.update({ where: { id: userId }, data: { roleDefinitionId, role } });
    await tx.auditLog.create({
      data: {
        userId: actorId,
        action: "ROLE_EDIT",
        entityType: "User",
        entityId: userId,
        payload: {
          kind: "role.assign",
          from: target.roleDefinitionId,
          to: roleDefinitionId,
          role: { from: target.role, to: role },
        },
      },
    });
  });
}

/**
 * Активные роли для выбора в карточке сотрудника. Сбой чтения → пустой список
 * (карточка сотрудника не должна падать из-за справочника ролей; назначение
 * всё равно проверяется сервером).
 */
export async function listActiveRoles(
  database: Pick<PrismaClient, "roleDefinition"> = db,
): Promise<{ id: string; name: string; baseRole: string }[]> {
  try {
    return await database.roleDefinition.findMany({
      where: { isArchived: false },
      orderBy: { name: "asc" },
      select: { id: true, name: true, baseRole: true },
    });
  } catch (e) {
    console.warn("[roles] список ролей не прочитан:", e);
    return [];
  }
}
