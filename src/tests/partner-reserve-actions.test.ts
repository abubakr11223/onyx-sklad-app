// Права: «Забронировать» и «Узнать срок» — только партнёр; «Поставить бронь» /
// «Отклонить» — только тот, кто видит «Заявки» И может бронировать.
// Плюс текст уведомления менеджеру о новых видах заявок (ru / uz).
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({
  user: null as { id: string; role: string; isActive: boolean } | null,
  availability: "IN_STOCK" as string,
  hitKind: "SLAB" as string,
  createReserve: vi.fn(),
  createLeadTime: vi.fn(),
  reserveFromLead: vi.fn(),
  decline: vi.fn(),
  notify: vi.fn(),
  loadCardFacts: vi.fn(),
}));

class Redirect extends Error {
  constructor(public url: string) {
    super("NEXT_REDIRECT");
  }
}

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirect(url);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn(async () => M.user) }));
vi.mock("@/lib/i18n/server", () => ({ getLocale: vi.fn(async () => "ru") }));
vi.mock("@/lib/telegram", () => ({ sendMessage: vi.fn() }));
vi.mock("@/lib/min-stock-hook", () => ({ checkMinStockSafe: vi.fn(async () => undefined) }));
vi.mock("@/lib/stone-code", () => ({
  normalizeStoneCode: (s: string) => s.trim().toUpperCase(),
  findByCode: vi.fn(async (_db: unknown, code: string) =>
    code === "ONX-NONE1" ? null : { kind: M.hitKind, code, stoneTypeId: "st1", ids: {} },
  ),
}));
vi.mock("@/lib/public-card", () => ({
  loadCardFacts: M.loadCardFacts,
  availabilityOf: () => M.availability,
}));
vi.mock("@/lib/reservations", () => ({
  ReservationError: class ReservationError extends Error {
    constructor(public code: string, message: string) {
      super(message);
    }
  },
  reserveUnit: vi.fn(),
  reserveBatchVolume: vi.fn(),
}));
vi.mock("@/lib/partner-reserve", async (orig) => ({
  ...(await orig<typeof import("@/lib/partner-reserve")>()),
  createReserveRequest: M.createReserve,
  createLeadTimeRequest: M.createLeadTime,
  reserveFromLead: M.reserveFromLead,
  declineReserveLead: M.decline,
}));
vi.mock("@/lib/partners", async (orig) => ({
  ...(await orig<typeof import("@/lib/partners")>()),
  notifyPartnerLeadSafe: M.notify,
}));

import { askLeadTime, submitReserveRequest, type ReserveRequestState } from "@/app/k/partner-actions";
import { declineLeadAction, reserveLeadAction } from "@/app/zayavki/bron/actions";
import { ReservationError } from "@/lib/reservations";
import { formatPartnerLeadNotification } from "@/lib/partners";

const S0: ReserveRequestState = {
  status: "idle",
  already: false,
  error: null,
  values: { requestedSlabs: "", requestedAreaM2: "", clientText: "", note: "" },
};
const fd = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.append(k, v);
  return f;
};
const as = (role: string | null) => {
  M.user = role ? { id: `u-${role}`, role, isActive: true } : null;
};
async function redirected(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof Redirect) return e.url;
    throw e;
  }
  throw new Error("expected redirect");
}

beforeEach(() => {
  for (const f of [M.createReserve, M.createLeadTime, M.reserveFromLead, M.decline, M.notify, M.loadCardFacts]) f.mockReset();
  M.availability = "IN_STOCK";
  M.hitKind = "SLAB";
  M.loadCardFacts.mockResolvedValue({ name: "Calacatta" });
  M.createReserve.mockResolvedValue({ id: "L1", created: true });
  M.createLeadTime.mockResolvedValue({ id: "Q1", created: true });
  M.reserveFromLead.mockResolvedValue({ reservationId: "res1", expiresAt: new Date() });
  M.decline.mockResolvedValue(undefined);
});

describe("партнёр: «Забронировать»", () => {
  it.each([null, "OWNER", "MANAGER", "WAREHOUSE", "WAREHOUSE_LEAD"])("%s — отказ, заявки нет", async (role) => {
    as(role);
    const st = await submitReserveRequest(S0, fd({ stoneCode: "ONX-SLAB1" }));
    expect(st).toMatchObject({ status: "error", error: "denied" });
    expect(M.createReserve).not.toHaveBeenCalled();
    expect(M.loadCardFacts).not.toHaveBeenCalled();
  });

  it("плита в наличии: запрос создан, менеджер уведомлён один раз", async () => {
    as("PARTNER");
    const st = await submitReserveRequest(S0, fd({ stoneCode: "onx-slab1", clientText: "Иван" }));
    expect(st).toMatchObject({ status: "ok", already: false, error: null });
    expect(M.createReserve.mock.calls[0][1]).toMatchObject({
      partnerId: "u-PARTNER",
      stoneCode: "ONX-SLAB1",
      value: { clientText: "Иван", requestedSlabs: null },
    });
    expect(M.notify).toHaveBeenCalledTimes(1);
  });

  it("повтор (двойной тап): тот же запрос, второго уведомления нет", async () => {
    as("PARTNER");
    M.createReserve.mockResolvedValue({ id: "L1", created: false });
    const st = await submitReserveRequest(S0, fd({ stoneCode: "ONX-SLAB1" }));
    expect(st).toMatchObject({ status: "ok", already: true });
    expect(M.notify).not.toHaveBeenCalled();
  });

  it("плита уже занята — «уже занят», введённое не теряется", async () => {
    as("PARTNER");
    M.availability = "OUT_OF_STOCK";
    const st = await submitReserveRequest(S0, fd({ stoneCode: "ONX-SLAB1", clientText: "Иван", note: "срочно" }));
    expect(st).toMatchObject({ status: "error", error: "occupied", values: { clientText: "Иван", note: "срочно" } });
    expect(M.createReserve).not.toHaveBeenCalled();
  });

  it("вид / партия без объёма — ошибка поля; неизвестный код — «камень не найден»", async () => {
    as("PARTNER");
    M.hitKind = "STONE_TYPE";
    expect(await submitReserveRequest(S0, fd({ stoneCode: "ONX-TYPE1" }))).toMatchObject({ error: "volume" });
    expect(await submitReserveRequest(S0, fd({ stoneCode: "ONX-NONE1" }))).toMatchObject({ error: "stone" });
    expect(M.createReserve).not.toHaveBeenCalled();
  });

  it("карточку партнёр читает как партнёр — без прав сотрудника", async () => {
    as("PARTNER");
    await submitReserveRequest(S0, fd({ stoneCode: "ONX-SLAB1" }));
    const opts = M.loadCardFacts.mock.calls[0][2];
    expect(opts.viewer).toBe("partner");
    expect(Object.values(opts.caps).some((v) => v === true)).toBe(false);
  });
});

describe("партнёр: «Узнать срок»", () => {
  it("не партнёр — ошибка, вопроса нет", async () => {
    for (const role of [null, "MANAGER", "OWNER"]) {
      as(role);
      expect(await askLeadTime({ status: "idle" }, fd({ stoneCode: "ONX-TYPE1" }))).toEqual({ status: "error" });
    }
    expect(M.createLeadTime).not.toHaveBeenCalled();
  });
  it("партнёр — один тап; повтор не уведомляет второй раз", async () => {
    as("PARTNER");
    expect(await askLeadTime({ status: "idle" }, fd({ stoneCode: "ONX-TYPE1" }))).toEqual({ status: "ok" });
    M.createLeadTime.mockResolvedValue({ id: "Q1", created: false });
    expect(await askLeadTime({ status: "idle" }, fd({ stoneCode: "ONX-TYPE1" }))).toEqual({ status: "ok" });
    expect(M.notify).toHaveBeenCalledTimes(1);
  });
});

describe("менеджер: «Поставить бронь» / «Отклонить»", () => {
  const FORM = { leadId: "L1", target: "SLAB:slab1", customerName: "Иван · Лола", days: "3" };

  it.each([null, "PARTNER", "WAREHOUSE", "WAREHOUSE_LEAD"])("%s — отказ, бронь не ставится", async (role) => {
    as(role);
    const st = await reserveLeadAction({ error: null, occupied: false }, fd(FORM));
    expect(st.error).toBeTruthy();
    expect(M.reserveFromLead).not.toHaveBeenCalled();
    expect(await redirected(declineLeadAction(fd({ leadId: "L1", reason: "x" })))).toBe("/zayavki?error=denied");
    expect(M.decline).not.toHaveBeenCalled();
  });

  it.each(["MANAGER", "OWNER"])("%s — бронь от своего имени, назад в «Заявки»", async (role) => {
    as(role);
    expect(await redirected(reserveLeadAction({ error: null, occupied: false }, fd(FORM)))).toBe("/zayavki?ok=reserved");
    expect(M.reserveFromLead.mock.calls[0][1]).toMatchObject({
      leadId: "L1",
      managerId: `u-${role}`,
      target: "SLAB:slab1",
      days: 3,
      customerName: "Иван · Лола",
    });
  });

  it("плита уже занята — менеджер видит причину и флаг «занят»", async () => {
    as("MANAGER");
    M.reserveFromLead.mockRejectedValue(new (ReservationError as never as new (c: string, m: string) => Error)("UNIT_UNAVAILABLE", "Плита уже занята"));
    const st = await reserveLeadAction({ error: null, occupied: false }, fd(FORM));
    expect(st).toEqual({ error: "Плита уже занята", occupied: true });
  });

  it("объём без количества и пустой клиент — ошибка до склада", async () => {
    as("MANAGER");
    const a = await reserveLeadAction({ error: null, occupied: false }, fd({ ...FORM, target: "BATCH:b1" }));
    const b = await reserveLeadAction({ error: null, occupied: false }, fd({ ...FORM, customerName: " " }));
    expect(a.error && b.error).toBeTruthy();
    expect(M.reserveFromLead).not.toHaveBeenCalled();
  });

  it("отклонить: причина уходит в домен; пустая — назад к полю", async () => {
    as("MANAGER");
    expect(await redirected(declineLeadAction(fd({ leadId: "L1", reason: "occupied" })))).toBe("/zayavki?ok=declined");
    expect(M.decline.mock.calls[0][1]).toEqual({ leadId: "L1", managerId: "u-MANAGER", reason: "occupied" });
    const { LeadReserveError } = await import("@/lib/partner-reserve");
    M.decline.mockRejectedValue(new LeadReserveError("reason"));
    expect(await redirected(declineLeadAction(fd({ leadId: "L1", reason: "" })))).toBe("/zayavki/bron/L1?err=reason#otkaz");
  });
});

describe("уведомление менеджеру", () => {
  const base = {
    partnerName: "Лола",
    partnerType: "DESIGNER" as const,
    partnerPhone: "+998901234567",
    stoneName: "Calacatta",
    stoneCode: "ONX-SLAB1",
    requestedSlabs: null,
    requestedAreaM2: null,
    siteText: null,
    dueDate: null,
    note: null,
    contact: "Иван Петров",
  };
  it("запрос брони: камень, партнёр, телефон, для кого; плита — без «объём не указан»", () => {
    const t = formatPartnerLeadNotification({ ...base, kind: "RESERVE" } as never);
    expect(t).toContain("Calacatta ONX-SLAB1");
    expect(t).toContain("Лола");
    expect(t).toContain("+998901234567");
    expect(t).toContain("Иван Петров");
    expect(t).not.toMatch(/не указан/i);
    const vol = formatPartnerLeadNotification({ ...base, kind: "RESERVE", requestedSlabs: 3 } as never);
    expect(vol).toMatch(/3 плит/);
  });
  it("срок поставки и узбекский текст без кириллицы шаблона", () => {
    const ru = formatPartnerLeadNotification({ ...base, kind: "LEAD_TIME" } as never);
    expect(ru).toMatch(/срок/i);
    const uz = formatPartnerLeadNotification({ ...base, kind: "RESERVE", contact: null, partnerName: "Lola", stoneName: "Calacatta" } as never, "uz");
    expect(uz).not.toMatch(/[а-яё]/i);
  });
});
