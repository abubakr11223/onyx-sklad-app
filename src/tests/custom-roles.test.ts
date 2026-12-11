// T-14 — настраиваемые роли: базовая матрица + переопределения, жёсткий запрет
// прав владельца, синхронизация User.role, проводка через session.ts.
import { describe, expect, it, vi } from "vitest";
import {
  CUSTOM_BASE_ROLES,
  DENY_ALL,
  NON_OVERRIDABLE_CAPABILITIES,
  OWNER_ONLY_CAPABILITIES,
  capabilitiesFor,
  capabilitiesForUser,
  effectiveCapabilities,
  overridableCapabilities,
  sanitizeRoleOverrides,
  type Capabilities,
  type Role,
} from "@/lib/permissions";
import {
  RoleEditError,
  assignRoleDefinition,
  capabilityGroups,
  overridesFromChecked,
  parseRoleForm,
  roleCapabilities,
  setRoleArchived,
  updateRoleDefinition,
} from "@/lib/role-editor";
import { decideUnitSale } from "@/lib/sales";
import { decideReturnAccess } from "@/lib/sale-returns";
import customRoles from "@/i18n/custom-roles";

const ROLES: Role[] = ["OWNER", "MANAGER", "WAREHOUSE", "WAREHOUSE_LEAD", "PARTNER"];
const KEYS = Object.keys(DENY_ALL) as (keyof Capabilities)[];
const ALL_TRUE = Object.fromEntries(KEYS.map((k) => [k, true]));
const ALL_FALSE = Object.fromEntries(KEYS.map((k) => [k, false]));

describe("права владельца", () => {
  it("вычислены из матрицы: всё, что есть только у OWNER, + управление аккаунтами", () => {
    for (const k of [
      "canManageAccounts",
      "canSeeHistory",
      "canImportData",
      "canSeeDebts",
      "canSeeAllReservations",
      "canSeeAllClients",
      "canSetPriceHint",
      "canToggleCatalog",
      "canSeeAllCollections",
    ] as const) {
      expect(OWNER_ONLY_CAPABILITIES.has(k)).toBe(true);
    }
    // Есть у кого-то ещё — не «только владельца».
    for (const k of ["canSell", "canManageWarehouse", "canEditBatchQuantity", "canSetMinStock"] as const) {
      expect(OWNER_ONLY_CAPABILITIES.has(k)).toBe(false);
    }
  });

  it("в редакторе их нет, как и непереопределяемых", () => {
    const editable = overridableCapabilities();
    for (const k of OWNER_ONLY_CAPABILITIES) expect(editable).not.toContain(k);
    for (const k of NON_OVERRIDABLE_CAPABILITIES) expect(editable).not.toContain(k);
  });
});

describe("sanitizeRoleOverrides", () => {
  it("true для права владельца отбрасывается; снять обычное право — можно", () => {
    const s = sanitizeRoleOverrides({ canManageAccounts: true, canSeeHistory: true, canSell: false });
    expect(s).toEqual({ canSell: false });
  });
  it("неизвестные ключи, не-boolean и непереопределяемые — отбрасываются", () => {
    expect(
      sanitizeRoleOverrides({ canFly: true, canSell: "yes", canSeePurchasePrice: true, requestsRouteToManager: true }),
    ).toEqual({});
    expect(sanitizeRoleOverrides(null)).toEqual({});
    expect(sanitizeRoleOverrides([true])).toEqual({});
    expect(sanitizeRoleOverrides("x")).toEqual({});
  });
});

describe("effectiveCapabilities", () => {
  const opts = { canSeePurchasePrice: false };

  it("без роли — ровно прежняя матрица для всех 5 ролей и обоих флагов закупки", () => {
    for (const r of ROLES) {
      for (const p of [true, false]) {
        expect(effectiveCapabilities(r, { canSeePurchasePrice: p }, null)).toEqual(
          capabilitiesFor(r, { canSeePurchasePrice: p }),
        );
        expect(capabilitiesForUser({ role: r, canSeePurchasePrice: p })).toEqual(
          capabilitiesFor(r, { canSeePurchasePrice: p }),
        );
      }
    }
  });

  it("менеджер + склад: выдать право на приёмку", () => {
    const c = effectiveCapabilities("MANAGER", opts, { baseRole: "MANAGER", overrides: { canManageWarehouse: true } });
    expect(c.canManageWarehouse).toBe(true);
    expect(c.canSell).toBe(true);
  });

  it("снять право базовой роли", () => {
    const c = effectiveCapabilities("MANAGER", opts, { baseRole: "MANAGER", overrides: { canSell: false } });
    expect(c.canSell).toBe(false);
  });

  it("«выдать всё» любой базе — права владельца так и не появляются", () => {
    for (const base of CUSTOM_BASE_ROLES) {
      const c = effectiveCapabilities(base, opts, { baseRole: base, overrides: ALL_TRUE });
      for (const k of OWNER_ONLY_CAPABILITIES) expect(c[k]).toBe(false);
      // Закупка — по флагу сотрудника, а не по роли.
      expect(c.canSeePurchasePrice).toBe(capabilitiesFor(base, opts).canSeePurchasePrice);
      expect(c.requestsRouteToManager).toBe(false);
    }
  });

  it("базовая роль OWNER или PARTNER в определении → DENY_ALL (fail-closed)", () => {
    expect(effectiveCapabilities("MANAGER", opts, { baseRole: "OWNER", overrides: {} })).toEqual(DENY_ALL);
    expect(effectiveCapabilities("PARTNER", opts, { baseRole: "PARTNER", overrides: {} })).toEqual(DENY_ALL);
    expect(effectiveCapabilities("MANAGER", opts, { baseRole: "ROOT", overrides: {} })).toEqual(DENY_ALL);
  });

  it("владелец роль не получает — всегда полная колонка OWNER", () => {
    const c = effectiveCapabilities("OWNER", opts, { baseRole: "MANAGER", overrides: ALL_FALSE });
    expect(c).toEqual(capabilitiesFor("OWNER", opts));
  });

  it("роль в архиве не действует", () => {
    const c = effectiveCapabilities("MANAGER", opts, {
      baseRole: "MANAGER",
      overrides: { canSell: false },
      isArchived: true,
    });
    expect(c).toEqual(capabilitiesFor("MANAGER", opts));
  });

  it("рассинхрон User.role и baseRole — базовая матрица User.role без переопределений", () => {
    const c = effectiveCapabilities("WAREHOUSE", opts, { baseRole: "MANAGER", overrides: { canSell: true } });
    expect(c).toEqual(capabilitiesFor("WAREHOUSE", opts));
  });
});

describe("редактор роли", () => {
  it("хранит только отличия от базовой роли; что отмечено — то и действует", () => {
    const base = capabilitiesFor("WAREHOUSE", { canSeePurchasePrice: false });
    const checked = new Set(overridableCapabilities().filter((k) => base[k]));
    checked.add("canSell");
    checked.delete("canPrintQr");
    const o = overridesFromChecked("WAREHOUSE", checked);
    expect(o).toEqual({ canSell: true, canPrintQr: false });
    const eff = roleCapabilities("WAREHOUSE", o);
    for (const k of overridableCapabilities()) expect(eff[k]).toBe(checked.has(k));
  });

  it("подделанная галочка права владельца не попадает в роль", () => {
    const o = overridesFromChecked("MANAGER", new Set(["canManageAccounts", "canSeeHistory", "canImportData"]));
    expect(Object.keys(o).some((k) => OWNER_ONLY_CAPABILITIES.has(k as keyof Capabilities))).toBe(false);
  });

  it("форма: OWNER/PARTNER как базовая роль — отказ; пустое имя — отказ", () => {
    expect(parseRoleForm({ name: "Х", baseRole: "OWNER", caps: [] })).toEqual({ ok: false, error: "base" });
    expect(parseRoleForm({ name: "Х", baseRole: "PARTNER", caps: [] })).toEqual({ ok: false, error: "base" });
    expect(parseRoleForm({ name: "   ", baseRole: "MANAGER", caps: [] })).toEqual({ ok: false, error: "name" });
    const ok = parseRoleForm({ name: "  Старший  менеджер ", baseRole: "MANAGER", caps: ["canSell"] });
    expect(ok.ok && ok.value.name).toBe("Старший менеджер");
  });

  it("каждое переопределяемое право — ровно в одной группе и с подписью ru/uz", () => {
    const all = capabilityGroups().flatMap((g) => g.caps);
    expect([...all].sort()).toEqual([...overridableCapabilities()].sort());
    expect(new Set(all).size).toBe(all.length);
    for (const k of KEYS) {
      expect((customRoles.ru.caps as Record<string, string>)[k]).toBeTruthy();
      expect((customRoles.uz.caps as Record<string, string>)[k]).toBeTruthy();
    }
  });
});

// ── Запись: фейковая транзакция ──
function fakeDb(state: {
  users: { id: string; role: string; roleDefinitionId: string | null }[];
  roles: { id: string; name: string; baseRole: string; overrides: unknown; isArchived: boolean }[];
}) {
  const audit: unknown[] = [];
  const tx = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const u = state.users.find((x) => x.id === where.id);
        return u ? { ...u } : null;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        Object.assign(state.users.find((u) => u.id === where.id)!, data);
      },
      updateMany: async ({ where, data }: { where: { roleDefinitionId: string; role?: { not: string } }; data: Record<string, unknown> }) => {
        const hit = state.users.filter(
          (u) => u.roleDefinitionId === where.roleDefinitionId && (!where.role || u.role !== where.role.not),
        );
        hit.forEach((u) => Object.assign(u, data));
        return { count: hit.length };
      },
    },
    roleDefinition: {
      // Копия, как у Prisma: строка не меняется «из-под» вызывающего.
      findUnique: async ({ where }: { where: { id: string } }) => {
        const r = state.roles.find((x) => x.id === where.id);
        return r ? { ...r } : null;
      },
      findFirst: async ({ where }: { where: { name: { equals: string }; id?: { not: string } } }) =>
        state.roles.find(
          (x) => x.name.toLowerCase() === where.name.equals.toLowerCase() && x.id !== where.id?.not,
        ) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        Object.assign(state.roles.find((r) => r.id === where.id)!, data);
      },
    },
    auditLog: { create: async (a: unknown) => void audit.push(a) },
  };
  return { audit, database: { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } as never };
}

describe("назначение и синхронизация User.role", () => {
  const roles = () => [
    { id: "r1", name: "Склад+продажа", baseRole: "WAREHOUSE", overrides: { canSell: true }, isArchived: false },
    { id: "r2", name: "Архивная", baseRole: "MANAGER", overrides: {}, isArchived: true },
  ];

  it("назначение ставит User.role = baseRole и пишет ROLE_EDIT", async () => {
    const st = { users: [{ id: "u1", role: "MANAGER", roleDefinitionId: null }], roles: roles() };
    const { audit, database } = fakeDb(st);
    await assignRoleDefinition("owner", "u1", "r1", database);
    expect(st.users[0]).toMatchObject({ role: "WAREHOUSE", roleDefinitionId: "r1" });
    expect(JSON.stringify(audit)).toContain("ROLE_EDIT");
  });

  it("владельцу и партнёру своя роль не назначается; архивная — тоже", async () => {
    const st = {
      users: [
        { id: "o", role: "OWNER", roleDefinitionId: null },
        { id: "p", role: "PARTNER", roleDefinitionId: null },
        { id: "m", role: "MANAGER", roleDefinitionId: null },
      ],
      roles: roles(),
    };
    const { database } = fakeDb(st);
    await expect(assignRoleDefinition("owner", "o", "r1", database)).rejects.toEqual(new RoleEditError("target"));
    await expect(assignRoleDefinition("owner", "p", "r1", database)).rejects.toEqual(new RoleEditError("target"));
    await expect(assignRoleDefinition("owner", "m", "r2", database)).rejects.toEqual(new RoleEditError("archived"));
    expect(st.users.map((u) => u.role)).toEqual(["OWNER", "PARTNER", "MANAGER"]);
  });

  it("смена базовой роли в определении синхронизирует сотрудников", async () => {
    const st = { users: [{ id: "u1", role: "WAREHOUSE", roleDefinitionId: "r1" }], roles: roles() };
    const { database } = fakeDb(st);
    await updateRoleDefinition("owner", "r1", { name: "X", baseRole: "MANAGER", overrides: {} }, database);
    expect(st.users[0].role).toBe("MANAGER");
  });

  it("архив снимает роль с сотрудников (они остаются на базовой)", async () => {
    const st = { users: [{ id: "u1", role: "WAREHOUSE", roleDefinitionId: "r1" }], roles: roles() };
    const { database } = fakeDb(st);
    await setRoleArchived("owner", "r1", true, database);
    expect(st.users[0]).toMatchObject({ role: "WAREHOUSE", roleDefinitionId: null });
    expect(st.roles[0].isArchived).toBe(true);
  });
});

describe("домен учитывает роль", () => {
  const sale = {
    unitStatus: "AVAILABLE" as const,
    needsCheck: false,
    activeReservationManagerId: null,
    actingManagerId: "u1",
  };
  it("продажа: без canSell — по базовой роли (как раньше); с canSell — по праву", () => {
    expect(decideUnitSale({ ...sale, actingRole: "WAREHOUSE" }).ok).toBe(false);
    expect(decideUnitSale({ ...sale, actingRole: "WAREHOUSE", canSell: true }).ok).toBe(true);
    expect(decideUnitSale({ ...sale, actingRole: "MANAGER", canSell: false }).ok).toBe(false);
  });
  it("возврат: настраиваемая роль с продажей — только свои продажи", () => {
    const base = { actingUserId: "u1", canSell: true, actingRole: "WAREHOUSE" as const };
    expect(decideReturnAccess({ ...base, saleManagerId: "u1" }).ok).toBe(true);
    expect(decideReturnAccess({ ...base, saleManagerId: "u2" }).ok).toBe(false);
    expect(decideReturnAccess({ actingUserId: "o", actingRole: "OWNER", saleManagerId: "u2" }).ok).toBe(true);
  });
});

// ── session.ts: права читаются вместе с ролью ──
const findFirst = vi.fn();
vi.mock("@/lib/db", () => ({ db: { user: { findFirst: (...a: unknown[]) => findFirst(...a) } } }));
const cookieGet = vi.fn();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: cookieGet }) }));
vi.mock("next/navigation", () => ({
  redirect: (u: string) => {
    throw new Error(`REDIRECT:${u}`);
  },
}));

describe("session.getCapabilities", () => {
  it("учитывает настраиваемую роль из того же запроса пользователя", async () => {
    process.env.AUTH_COOKIE_SECRET = "test-secret-for-vitest-please-ignore";
    const { signSessionToken } = await import("@/lib/auth");
    const { getCapabilities } = await import("@/lib/session");
    cookieGet.mockReturnValue({ value: await signSessionToken("u1", 0) });
    findFirst.mockResolvedValue({
      id: "u1",
      name: "A",
      role: "WAREHOUSE",
      canSeePurchasePrice: false,
      tokenVersion: 0,
      roleDefinition: { baseRole: "WAREHOUSE", overrides: { canSell: true, canManageAccounts: true }, isArchived: false },
    });
    const caps = await getCapabilities();
    expect(caps.canSell).toBe(true);
    expect(caps.canManageAccounts).toBe(false);
    expect(findFirst.mock.calls[0][0].select.roleDefinition).toBeTruthy();
  });
});

describe("создание роли — защита от двойного нажатия", () => {
  it("повтор с той же квитанцией возвращает ту же роль, вторая не создаётся", async () => {
    const { createRoleDefinition } = await import("@/lib/role-editor");
    const receipts = new Map<string, { entityId: string; kind: string }>();
    let created = 0;
    const tx = {
      roleDefinition: { findFirst: async () => null, create: async () => ({ id: `r${++created}` }) },
      mutationReceipt: {
        create: async ({ data }: { data: { mutationId: string; entityId: string; kind: string } }) =>
          void receipts.set(data.mutationId, data),
      },
      auditLog: { create: async () => ({}) },
    };
    const database = {
      $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
      mutationReceipt: {
        findUnique: async ({ where }: { where: { mutationId: string } }) => receipts.get(where.mutationId) ?? null,
      },
    } as never;
    const value = { name: "X", baseRole: "MANAGER" as const, overrides: {} };
    const a = await createRoleDefinition("owner", value, database, "m-1");
    const b = await createRoleDefinition("owner", value, database, "m-1");
    expect(a).toBe(b);
    expect(created).toBe(1);
  });
});

describe("название роли уникально без учёта регистра", () => {
  it("создание с именем, отличающимся только регистром, отклоняется", async () => {
    const { createRoleDefinition, RoleEditError } = await import("@/lib/role-editor");
    let created = 0;
    const tx = {
      roleDefinition: {
        findFirst: async ({ where }: { where: { name: { equals: string; mode: string } } }) =>
          where.name.mode === "insensitive" && where.name.equals.toLowerCase() === "кассир" ? { id: "r1" } : null,
        create: async () => ({ id: `r${++created}` }),
      },
      auditLog: { create: async () => ({}) },
    };
    const database = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) } as never;
    await expect(
      createRoleDefinition("owner", { name: "КАССИР", baseRole: "MANAGER", overrides: {} }, database),
    ).rejects.toBeInstanceOf(RoleEditError);
    expect(created).toBe(0);
  });
});
