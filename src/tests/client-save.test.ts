// Тендер ТЗ T-02 — создание / правка карточки клиента (lib/client-save.ts):
// дубли телефона, предупреждение об имени, повтор формы (mutationId),
// право правки (автор или владелец), AuditLog CLIENT_EDIT только при правке.
import { describe, expect, it, vi } from "vitest";
import { Prisma, type PrismaClient } from "@prisma/client";
import { createClientProfile, updateClientProfile, CLIENT_CREATE_MUTATION_KIND } from "@/lib/client-save";
import { validateClientProfile, type ValidClientProfile } from "@/lib/client-profile";

function profile(over: Record<string, string> = {}): ValidClientProfile {
  const r = validateClientProfile({ name: "Тимур", type: "B2C", phone: "+998 90 123-45-67", ...over });
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.data;
}

type Row = Record<string, unknown> & { id: string; managerId: string; phone: string; name: string };

function fakeDb(rows: Row[] = [], receipts: Record<string, { entityId: string; kind: string }> = {}) {
  const audit: unknown[] = [];
  const created: unknown[] = [];
  const updated: unknown[] = [];
  const client = {
    findMany: vi.fn(async (args: { where?: { id?: { not: string } } }) =>
      rows.filter((r) => !args?.where?.id || r.id !== args.where.id.not),
    ),
    findUnique: vi.fn(async ({ where }: { where: { id: string } }) => rows.find((r) => r.id === where.id) ?? null),
    create: vi.fn(async ({ data }: { data: unknown }) => {
      created.push(data);
      return { id: "new-1" };
    }),
    update: vi.fn((args: unknown) => {
      updated.push(args);
      return args;
    }),
  };
  const auditLog = {
    create: vi.fn((args: { data: unknown }) => {
      audit.push(args.data);
      return args;
    }),
  };
  const mutationReceipt = {
    findUnique: vi.fn(async ({ where }: { where: { mutationId: string } }) => receipts[where.mutationId] ?? null),
    create: vi.fn(async ({ data }: { data: { mutationId: string; entityId: string; kind: string } }) => {
      receipts[data.mutationId] = { entityId: data.entityId, kind: data.kind };
      return data;
    }),
  };
  const db = {
    client,
    auditLog,
    mutationReceipt,
    $transaction: vi.fn(async (arg: unknown) => {
      if (typeof arg === "function") return arg({ client, auditLog, mutationReceipt });
      return Promise.all(arg as unknown[]);
    }),
  };
  return { db: db as unknown as PrismaClient, audit, created, updated, receipts };
}

const stored = (over: Partial<Row> = {}): Row => ({
  id: "c1",
  managerId: "m1",
  name: "Тимур",
  type: "B2C",
  phone: "+998 90 123-45-67",
  kind: null,
  email: null,
  extraContacts: null,
  comment: null,
  source: null,
  sourceNote: null,
  messengers: null,
  requisites: null,
  ...over,
});

describe("createClientProfile", () => {
  it("занятый телефон (в любом формате) — не создаёт, отдаёт существующего", async () => {
    const { db, created } = fakeDb([stored({ id: "old", name: "Тимур А.", phone: "998901234567" })]);
    const r = await createClientProfile(db, { profile: profile(), managerId: "m2", allowSameName: true, mutationId: null });
    expect(r).toEqual({ ok: false, reason: "duplicate", existing: { id: "old", name: "Тимур А." } });
    expect(created).toHaveLength(0);
  });

  it("то же имя — предупреждение; с подтверждением — создаёт на автора", async () => {
    const { db, created } = fakeDb([stored({ id: "old", phone: "+998 93 000-00-00" })]);
    const warn = await createClientProfile(db, { profile: profile(), managerId: "m2", allowSameName: false, mutationId: null });
    expect(warn.ok).toBe(false);
    expect(!warn.ok && warn.reason).toBe("same_name");
    const ok = await createClientProfile(db, { profile: profile(), managerId: "m2", allowSameName: true, mutationId: null });
    expect(ok).toEqual({ ok: true, id: "new-1" });
    expect(created[0]).toMatchObject({ name: "Тимур", managerId: "m2", messengers: Prisma.DbNull, requisites: Prisma.DbNull });
  });

  it("повтор той же формы (mutationId) — та же карточка, без второго create", async () => {
    const { db, created, receipts } = fakeDb();
    const p = profile({ email: "t@mail.uz", messenger_telegram: "@t" });
    const a = await createClientProfile(db, { profile: p, managerId: "m1", allowSameName: false, mutationId: "mut-12345678" });
    expect(a).toEqual({ ok: true, id: "new-1" });
    expect(receipts["mut-12345678"]).toEqual({ entityId: "new-1", kind: CLIENT_CREATE_MUTATION_KIND });
    expect(created[0]).toMatchObject({ email: "t@mail.uz", messengers: { telegram: "@t" } });
    const b = await createClientProfile(db, { profile: p, managerId: "m1", allowSameName: false, mutationId: "mut-12345678" });
    expect(b).toEqual({ ok: true, id: "new-1" });
    expect(created).toHaveLength(1);
  });
});

describe("updateClientProfile", () => {
  it("чужая карточка менеджеру — forbidden, без записи", async () => {
    const { db, updated, audit } = fakeDb([stored({ managerId: "m1" })]);
    const r = await updateClientProfile(db, {
      clientId: "c1",
      profile: profile({ email: "x@mail.uz" }),
      canSeeAllClients: false,
      actorId: "m2",
    });
    expect(r).toEqual({ ok: false, reason: "forbidden" });
    expect(updated).toHaveLength(0);
    expect(audit).toHaveLength(0);
  });

  it("автор правит: update + CLIENT_EDIT с разницей полей", async () => {
    const { db, updated, audit } = fakeDb([stored()]);
    const r = await updateClientProfile(db, {
      clientId: "c1",
      profile: profile({ email: "t@mail.uz", source: "INSTAGRAM" }),
      canSeeAllClients: false,
      actorId: "m1",
    });
    expect(r).toEqual({ ok: true, changed: ["email", "source"] });
    expect(updated).toHaveLength(1);
    expect(audit).toEqual([
      {
        userId: "m1",
        action: "CLIENT_EDIT",
        entityType: "Client",
        entityId: "c1",
        payload: {
          changes: {
            email: { from: null, to: "t@mail.uz" },
            source: { from: null, to: "INSTAGRAM" },
          },
        },
      },
    ]);
  });

  it("владелец правит любую; ничего не поменялось — без записи и журнала", async () => {
    const { db, updated, audit } = fakeDb([stored()]);
    const r = await updateClientProfile(db, { clientId: "c1", profile: profile(), canSeeAllClients: true, actorId: "o1" });
    expect(r).toEqual({ ok: true, changed: [] });
    expect(updated).toHaveLength(0);
    expect(audit).toHaveLength(0);
  });

  it("новый телефон занят другим клиентом — phone_taken", async () => {
    const { db, updated } = fakeDb([stored(), stored({ id: "c2", name: "Алишер", phone: "+998 97 111 22 33" })]);
    const r = await updateClientProfile(db, {
      clientId: "c1",
      profile: profile({ phone: "998971112233" }),
      canSeeAllClients: true,
      actorId: "o1",
    });
    expect(r).toEqual({ ok: false, reason: "phone_taken", existing: { id: "c2", name: "Алишер" } });
    expect(updated).toHaveLength(0);
  });

  it("нет карточки — not_found", async () => {
    const { db } = fakeDb();
    const r = await updateClientProfile(db, { clientId: "zz", profile: profile(), canSeeAllClients: true, actorId: "o1" });
    expect(r).toEqual({ ok: false, reason: "not_found" });
  });
});
