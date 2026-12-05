// Язык документов клиента (Client.locale): накладная печатается на нём.
// Правит тот, кто видит карточку: владелец — любую, менеджер — только свою
// (TZ §12). Проверка — на сервере (updateClientLocale + action), значение —
// только ru / uz.
import { beforeEach, describe, expect, it, vi } from "vitest";

const clientFindUnique = vi.fn();
const clientUpdate = vi.fn();
vi.mock("@/lib/db", () => ({
  db: {
    client: {
      findUnique: (...a: unknown[]) => clientFindUnique(...a),
      update: (...a: unknown[]) => clientUpdate(...a),
    },
  },
}));

class RedirectError extends Error {
  constructor(public url: string) {
    super(`REDIRECT:${url}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new RedirectError(url);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const getCapabilities = vi.fn();
const currentActorId = vi.fn();
vi.mock("@/lib/session", () => ({
  getCapabilities: () => getCapabilities(),
  currentActorId: () => currentActorId(),
}));

import { capabilitiesFor } from "@/lib/permissions";
import { updateClientLocale } from "@/lib/clients-directory";
import { setClientLocaleAction } from "@/app/klienty/actions";
import { db } from "@/lib/db";

function fd(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof RedirectError) return e.url;
    throw e;
  }
  throw new Error("no redirect");
}

beforeEach(() => {
  vi.clearAllMocks();
  clientFindUnique.mockResolvedValue({ id: "cl1", managerId: "mgr-A" });
  clientUpdate.mockResolvedValue({});
});

describe("updateClientLocale", () => {
  it("владелец меняет язык любого клиента", async () => {
    const r = await updateClientLocale(db, {
      clientId: "cl1",
      locale: "uz",
      canSeeAllClients: true,
      actorId: "owner",
    });
    expect(r).toEqual({ ok: true, locale: "uz" });
    expect(clientUpdate).toHaveBeenCalledWith({ where: { id: "cl1" }, data: { locale: "uz" } });
  });

  it("менеджер — только своего клиента", async () => {
    const own = await updateClientLocale(db, {
      clientId: "cl1",
      locale: "ru",
      canSeeAllClients: false,
      actorId: "mgr-A",
    });
    expect(own.ok).toBe(true);

    clientUpdate.mockClear();
    const foreign = await updateClientLocale(db, {
      clientId: "cl1",
      locale: "uz",
      canSeeAllClients: false,
      actorId: "mgr-B",
    });
    expect(foreign).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(clientUpdate).not.toHaveBeenCalled();
  });

  it("язык не из списка — INVALID, в БД не ходим", async () => {
    for (const bad of ["en", "", "UZ", null, 1]) {
      const r = await updateClientLocale(db, {
        clientId: "cl1",
        locale: bad,
        canSeeAllClients: true,
        actorId: "owner",
      });
      expect(r).toEqual({ ok: false, code: "INVALID" });
    }
    expect(clientFindUnique).not.toHaveBeenCalled();
    expect(clientUpdate).not.toHaveBeenCalled();
  });

  it("нет клиента — NOT_FOUND", async () => {
    clientFindUnique.mockResolvedValue(null);
    const r = await updateClientLocale(db, {
      clientId: "nope",
      locale: "uz",
      canSeeAllClients: true,
      actorId: "owner",
    });
    expect(r).toEqual({ ok: false, code: "NOT_FOUND" });
  });
});

describe("setClientLocaleAction", () => {
  it("складчик (нет canSeeClients) — отказ, без записи", async () => {
    getCapabilities.mockResolvedValue(capabilitiesFor("WAREHOUSE", { canSeePurchasePrice: false }));
    currentActorId.mockResolvedValue("wh");
    const url = await redirectOf(
      setClientLocaleAction(fd({ clientId: "cl1", locale: "uz" })),
    );
    expect(url).toBe("/klienty?err=denied");
    expect(clientUpdate).not.toHaveBeenCalled();
  });

  it("чужой клиент менеджера — отказ в списке, без записи", async () => {
    getCapabilities.mockResolvedValue(capabilitiesFor("MANAGER", { canSeePurchasePrice: false }));
    currentActorId.mockResolvedValue("mgr-B");
    const url = await redirectOf(
      setClientLocaleAction(fd({ clientId: "cl1", locale: "uz" })),
    );
    expect(url).toBe("/klienty?err=denied");
    expect(clientUpdate).not.toHaveBeenCalled();
  });

  it("мусор в locale — ошибка на карточке (вкладка сохраняется)", async () => {
    getCapabilities.mockResolvedValue(capabilitiesFor("OWNER", { canSeePurchasePrice: true }));
    currentActorId.mockResolvedValue("owner");
    const url = await redirectOf(
      setClientLocaleAction(fd({ clientId: "cl1", locale: "kz", tab: "dolgi" })),
    );
    expect(url).toBe("/klienty/cl1?tab=dolgi&err=locale");
    expect(clientUpdate).not.toHaveBeenCalled();
  });

  it("свой клиент — язык сохранён, ?ok=locale; неизвестная вкладка не попадает в ссылку", async () => {
    getCapabilities.mockResolvedValue(capabilitiesFor("MANAGER", { canSeePurchasePrice: false }));
    currentActorId.mockResolvedValue("mgr-A");
    const url = await redirectOf(
      setClientLocaleAction(fd({ clientId: "cl1", locale: "uz", tab: "../x" })),
    );
    expect(url).toBe("/klienty/cl1?ok=locale");
    expect(clientUpdate).toHaveBeenCalledWith({ where: { id: "cl1" }, data: { locale: "uz" } });
  });
});
