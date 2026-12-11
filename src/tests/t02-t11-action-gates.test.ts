// Тендер ТЗ T-02 / T-11 — гейты server actions: без canSeeClients ни карточка
// клиента, ни задача не пишутся; менеджер не может назначить задачу другому.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { capabilitiesFor } from "@/lib/permissions";

const M = vi.hoisted(() => ({
  caps: null as unknown,
  actor: "m1" as string | null,
  clientCreate: vi.fn(),
  clientUpdate: vi.fn(),
  taskCreate: vi.fn(async () => ({ id: "t-new" })),
  auditCreate: vi.fn(async () => ({})),
  redirect: vi.fn((url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { url });
  }),
}));

vi.mock("@/lib/session", () => ({
  getCapabilities: async () => M.caps,
  currentActorId: async () => M.actor,
}));
vi.mock("@/lib/i18n/server", () => ({ getLocale: async () => "ru" }));
vi.mock("next/navigation", () => ({ redirect: M.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => {
  const managerTask = { create: M.taskCreate };
  const auditLog = { create: M.auditCreate };
  const mutationReceipt = { findUnique: async () => null, create: async () => ({}) };
  return {
    db: {
      client: { create: M.clientCreate, update: M.clientUpdate, findMany: async () => [], count: async () => 1 },
      user: { findFirst: async () => ({ id: "m1" }) },
      managerTask,
      auditLog,
      mutationReceipt,
      $transaction: async (fn: (tx: unknown) => unknown) => fn({ managerTask, auditLog, mutationReceipt }),
    },
  };
});

import { saveClientAction } from "@/app/klienty/actions";
import { saveTaskAction } from "@/app/zadachi/actions";
import { emptyClientFormState } from "@/app/klienty/client-form-state";

const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

beforeEach(() => {
  vi.clearAllMocks();
  M.actor = "m1";
});

describe("saveClientAction", () => {
  it("кладовщик — отказ, без записи", async () => {
    M.caps = capabilitiesFor("WAREHOUSE", { canSeePurchasePrice: false });
    const r = await saveClientAction(emptyClientFormState(), fd({ name: "A", type: "B2C", phone: "+998901234567" }));
    expect(r.errors.form).toBe("Недостаточно прав.");
    expect(M.clientCreate).not.toHaveBeenCalled();
  });

  it("менеджер: неверный e-mail — ошибка поля, без записи", async () => {
    M.caps = capabilitiesFor("MANAGER", { canSeePurchasePrice: false });
    const r = await saveClientAction(
      emptyClientFormState(),
      fd({ name: "A", type: "B2C", phone: "+998901234567", email: "nope" }),
    );
    expect(r.errors.email).toBeTruthy();
    expect(M.clientCreate).not.toHaveBeenCalled();
  });
});

describe("saveTaskAction", () => {
  it("кладовщик — отказ", async () => {
    M.caps = capabilitiesFor("WAREHOUSE", { canSeePurchasePrice: false });
    const r = await saveTaskAction({ errors: {} }, fd({ title: "x", dueDate: "2026-12-12" }));
    expect(r.errors.form).toBe("Недостаточно прав.");
    expect(M.taskCreate).not.toHaveBeenCalled();
  });

  it("менеджер ставит задачу «другому» — она всё равно его", async () => {
    M.caps = capabilitiesFor("MANAGER", { canSeePurchasePrice: false });
    await expect(
      saveTaskAction({ errors: {} }, fd({ title: "Позвонить", dueDate: "2030-01-01", assigneeId: "m2" })),
    ).rejects.toMatchObject({ url: "/zadachi?ok=created" });
    expect(M.taskCreate).toHaveBeenCalledTimes(1);
    expect((M.taskCreate.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data).toMatchObject({
      assigneeId: "m1",
      createdById: "m1",
    });
    expect(M.auditCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "TASK_CREATE" }) }));
  });
});
