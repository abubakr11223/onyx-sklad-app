// Тендер ТЗ T-02 — создание и правка карточки клиента (раздел «Клиенты»).
//
// Кто правит: владелец (canSeeAllClients) — любую карточку, менеджер — ту,
// что ведёт он (Client.managerId). Это то же правило, что у языка документов
// (canAccessDirectoryRecord). Правка пишет AuditLog CLIENT_EDIT с разницей
// полей; пустая правка (ничего не поменялось) в журнал не попадает.
//
// Дубли: телефон — единственный надёжный ключ человека. Создание с занятым
// телефоном отклоняется (предлагаем открыть существующую карточку); правка на
// чужой телефон — тоже. Совпадение имени — только предупреждение (два «Тимура»
// — норма), второй нажим «Добавить» создаёт.

import { Prisma, type PrismaClient } from "@prisma/client";
import {
  classifyNewClientDuplicate,
  findClientByNormalizedPhone,
  type ClientType,
} from "@/lib/clients";
import { canAccessDirectoryRecord } from "@/lib/clients-directory";
import {
  clientProfileDiff,
  type ValidClientProfile,
} from "@/lib/client-profile";
import { createOnce } from "@/lib/mutation-once";

type Db = PrismaClient;

export const CLIENT_CREATE_MUTATION_KIND = "CLIENT_CREATE";

/** Сколько последних карточек сверяем по телефону (как форма продажи). */
const DEDUP_SCAN = 2000;

function profileData(p: ValidClientProfile) {
  return {
    name: p.name,
    type: p.type,
    phone: p.phone,
    kind: p.kind,
    email: p.email,
    extraContacts: p.extraContacts,
    comment: p.comment,
    source: p.source,
    sourceNote: p.sourceNote,
  };
}

/** Json?: null → Prisma.DbNull (колонка NULL), объект — как есть. */
function jsonField(
  v: Record<string, string | undefined> | null,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return v ? (v as Prisma.InputJsonValue) : Prisma.DbNull;
}

export type CreateClientResult =
  | { ok: true; id: string }
  | { ok: false; reason: "duplicate"; existing: { id: string; name: string } }
  | { ok: false; reason: "same_name"; similar: { id: string; name: string; phone: string }[] };

export async function createClientProfile(
  db: Db,
  args: {
    profile: ValidClientProfile;
    managerId: string;
    allowSameName: boolean;
    mutationId: string | null;
  },
): Promise<CreateClientResult> {
  // Повтор той же формы (двойной тап) — та же карточка, без проверки дублей:
  // иначе второй запрос сам себе показал бы «телефон уже есть».
  if (args.mutationId) {
    const prior = await db.mutationReceipt.findUnique({
      where: { mutationId: args.mutationId },
      select: { entityId: true, kind: true },
    });
    if (prior && prior.kind === CLIENT_CREATE_MUTATION_KIND) return { ok: true, id: prior.entityId };
  }

  const candidates = await db.client.findMany({
    select: { id: true, name: true, phone: true },
    orderBy: { createdAt: "desc" },
    take: DEDUP_SCAN,
  });
  const dup = classifyNewClientDuplicate(candidates, args.profile);
  if (dup.kind === "phone") {
    return { ok: false, reason: "duplicate", existing: { id: dup.existing.id, name: dup.existing.name } };
  }
  if (dup.kind === "name" && !args.allowSameName) {
    return { ok: false, reason: "same_name", similar: dup.similar };
  }

  const p = args.profile;
  const { id } = await createOnce(
    db,
    {
      mutationId: args.mutationId,
      kind: CLIENT_CREATE_MUTATION_KIND,
      entityType: "Client",
      userId: args.managerId,
    },
    async (tx) => {
      const row = await tx.client.create({
        data: {
          ...profileData(p),
          messengers: jsonField(p.messengers),
          requisites: jsonField(p.requisites),
          managerId: args.managerId,
        },
        select: { id: true },
      });
      return row.id;
    },
  );
  return { ok: true, id };
}

export type UpdateClientResult =
  | { ok: true; changed: string[] }
  | { ok: false; reason: "not_found" | "forbidden" }
  | { ok: false; reason: "phone_taken"; existing: { id: string; name: string } };

export async function updateClientProfile(
  db: Db,
  args: {
    clientId: string;
    profile: ValidClientProfile;
    canSeeAllClients: boolean;
    actorId: string | null;
  },
): Promise<UpdateClientResult> {
  const before = await db.client.findUnique({
    where: { id: args.clientId },
    select: {
      id: true,
      managerId: true,
      name: true,
      type: true,
      phone: true,
      kind: true,
      email: true,
      extraContacts: true,
      comment: true,
      source: true,
      sourceNote: true,
      messengers: true,
      requisites: true,
    },
  });
  if (!before) return { ok: false, reason: "not_found" };
  if (
    !canAccessDirectoryRecord({
      canSeeAllClients: args.canSeeAllClients,
      actorId: args.actorId,
      recordManagerId: before.managerId,
    })
  ) {
    return { ok: false, reason: "forbidden" };
  }

  const p = args.profile;
  const diff = clientProfileDiff({ ...before, type: before.type as ClientType }, p);
  const changed = Object.keys(diff);
  if (changed.length === 0) return { ok: true, changed };

  if (diff.phone) {
    const others = await db.client.findMany({
      where: { id: { not: before.id } },
      select: { id: true, name: true, phone: true },
      orderBy: { createdAt: "desc" },
      take: DEDUP_SCAN,
    });
    const taken = findClientByNormalizedPhone(others, p.phone);
    if (taken) return { ok: false, reason: "phone_taken", existing: { id: taken.id, name: taken.name } };
  }

  await db.$transaction([
    db.client.update({
      where: { id: before.id },
      data: {
        ...profileData(p),
        messengers: jsonField(p.messengers),
        requisites: jsonField(p.requisites),
      },
    }),
    db.auditLog.create({
      data: {
        userId: args.actorId,
        action: "CLIENT_EDIT",
        entityType: "Client",
        entityId: before.id,
        payload: { changes: diff } as Prisma.InputJsonValue,
      },
    }),
  ]);
  return { ok: true, changed };
}
