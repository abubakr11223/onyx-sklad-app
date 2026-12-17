// Бот директора — запросы на изменение (без БД): строгий разбор, кто что
// подтверждает, двойное нажатие, отклонение, истечение 2 часа, текст журнала.
// Полный путь по каждому виду на настоящей БД — bot-changes.integration.test.ts.
import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import {
  BOT_CHANGE_TTL_MS,
  callbackData,
  decideChange,
  expireDueChanges,
  humanError,
  levelOf,
  parseCallbackData,
  parseChangeInput,
  proposeChange,
  slotFor,
  slotsOf,
  spreadOverLocations,
  BotChangeError,
} from "@/lib/bot-changes";
import type { BotOutbox, Director } from "@/lib/director-bot";
import { describeHistoryEntry } from "@/lib/history-labels";

// ───────────── маленькая БД в памяти (с откатом транзакции) ─────────────

type Row = Record<string, unknown>;

function matches(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([k, cond]) => {
    const v = row[k];
    if (cond !== null && typeof cond === "object" && !(cond instanceof Date)) {
      const c = cond as Row;
      if ("not" in c) return v !== c.not;
      if ("lte" in c) return (v as Date).getTime() <= (c.lte as Date).getTime();
      if ("in" in c) return (c.in as unknown[]).includes(v);
      if ("startsWith" in c) return typeof v === "string" && v.startsWith(c.startsWith as string);
      return false;
    }
    return v === cond;
  });
}

const copy = (r: Row | undefined) => (r ? { ...r } : null);

function makeDb(seed: { users: Row[] }) {
  let state = { users: seed.users.map((u) => ({ ...u })), botChanges: [] as Row[], audit: [] as Row[], config: [] as Row[] };
  let seq = 0;
  const clone = () => JSON.parse(JSON.stringify(state), (k, v) => (k.endsWith("At") && typeof v === "string" ? new Date(v) : v));
  const table = (get: () => Row[]) => ({
    // Копии, как у Prisma: прочитанное не меняется задним числом.
    findUnique: async ({ where }: { where: Row }) => copy(get().find((r) => matches(r, where))),
    findFirst: async ({ where }: { where?: Row } = {}) => copy(get().find((r) => matches(r, where))),
    findMany: async ({ where }: { where?: Row } = {}) => get().filter((r) => matches(r, where)).map((r) => ({ ...r })),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const rows = get().filter((r) => matches(r, where));
      rows.forEach((r) => Object.assign(r, data));
      return { count: rows.length };
    },
    update: async ({ where, data }: { where: Row; data: Row }) => {
      const r = get().find((x) => matches(x, where));
      if (!r) throw new Error("not found");
      Object.assign(r, data);
      return r;
    },
  });
  const db = {
    user: table(() => state.users),
    botChange: {
      ...table(() => state.botChanges),
      create: async ({ data }: { data: Row }) => {
        const row = { id: `bc${String(++seq).padStart(12, "0")}`, status: "PENDING", messages: [], createdAt: new Date(), decidedAt: null, error: null, ...data };
        state.botChanges.push(row);
        return row;
      },
    },
    auditLog: { create: async ({ data }: { data: Row }) => (state.audit.push(data), { id: `a${state.audit.length}` }) },
    appConfig: { ...table(() => state.config), upsert: async () => ({}) },
    $queryRaw: async () => [],
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const snap = clone();
      try {
        return await fn(db);
      } catch (e) {
        state = snap;
        throw e;
      }
    },
  };
  return { db: db as unknown as PrismaClient, state: () => state };
}

function makeOutbox() {
  const sent: { bot: string; chatId: string; text: string; markup?: unknown }[] = [];
  const edits: { bot: string; chatId: string; text: string; markup?: unknown }[] = [];
  const answers: { bot: string; text: string; alert?: boolean }[] = [];
  let mid = 0;
  const outbox: BotOutbox = {
    send: async (bot, chatId, text, markup) => (sent.push({ bot, chatId: String(chatId), text, markup }), ++mid),
    edit: async (bot, chatId, _m, text, markup) => void edits.push({ bot, chatId: String(chatId), text, markup }),
    answer: async (bot, _id, text, alert) => void answers.push({ bot, text, alert }),
  };
  return { outbox, sent, edits, answers };
}

const OWNER = { id: "owner1", name: "Даврон", role: "OWNER", isActive: true, telegramId: "100", phone: "+998900000001", createdAt: new Date("2026-01-01") };
const MANAGER = { id: "man1", name: "Менеджер 1", role: "MANAGER", isActive: true, telegramId: null, phone: null, createdAt: new Date("2026-01-02") };
const LEAD = { id: "lead1", name: "Зав. склад", role: "WAREHOUSE_LEAD", isActive: true, telegramId: "300", phone: null, createdAt: new Date("2026-01-03") };
const dir: Director = { tgId: "100", userId: "owner1", name: "Даврон" };

function setup(now = new Date("2026-12-17T10:00:00Z")) {
  const { db, state } = makeDb({ users: [OWNER, MANAGER, LEAD] });
  const o = makeOutbox();
  const clock = { now };
  const deps = { db, outbox: o.outbox, now: () => clock.now };
  return { db, state, deps, clock, ...o };
}

const press = (deps: Parameters<typeof decideChange>[0], id: string, action: "y" | "n", presser: Parameters<typeof decideChange>[1]["presser"]) =>
  decideChange(deps, { id, action, presser, callbackId: "cb" });

describe("parseChangeInput — строгая проверка", () => {
  it("неизвестный kind / лишнее поле / нет поля / неверный тип — отказ", () => {
    expect(parseChangeInput({ kind: "sql.update" }).ok).toBe(false);
    expect(parseChangeInput(null).ok).toBe(false);
    const extra = parseChangeInput({ kind: "staff.set_active", userId: "u", active: false, role: "OWNER" });
    expect(extra).toEqual({ ok: false, error: "Поле role не подходит для staff.set_active." });
    expect(parseChangeInput({ kind: "staff.set_active", userId: "u" })).toEqual({ ok: false, error: "Не хватает поля active." });
    expect(parseChangeInput({ kind: "staff.set_active", userId: "u", active: "false" }).ok).toBe(false);
    expect(parseChangeInput({ kind: "stock.write_off_batch", batchId: "b", qtySlabs: 1.5, reason: "BROKEN" }).ok).toBe(false);
    expect(parseChangeInput({ kind: "price.set", stoneTypeId: "  " }).ok).toBe(false);
  });
  it("верный ввод — только поля вида, строки обрезаны, null у цены допустим", () => {
    const r = parseChangeInput({ kind: "price.set", stoneTypeId: " st1 ", uzsM2: 450000, usdM2: null });
    expect(r).toEqual({ ok: true, change: { kind: "price.set", input: { stoneTypeId: "st1", uzsM2: 450000, usdM2: null } } });
  });
});

describe("уровни подтверждения", () => {
  it("цены/задачи/сотрудники — 1; склад — директор + зав. складом; деньги — два директора", () => {
    expect(levelOf("price.set")).toBe("single");
    expect(levelOf("task.create")).toBe("single");
    expect(levelOf("staff.set_active")).toBe("single");
    for (const k of ["stock.adjust", "stock.write_off_batch", "stock.write_off_unit", "stock.move_slab", "stock.move_qty"] as const) {
      expect(levelOf(k)).toBe("lead");
    }
    for (const k of ["money.debt_payment", "money.debt_write_off", "money.sale_cancel"] as const) expect(levelOf(k)).toBe("director2");
    expect(slotsOf("lead")).toEqual(["requester", "lead"]);
    expect(slotsOf("director2")).toEqual(["requester", "director2"]);
  });

  it("slotFor: сначала директор, потом второй; один человек дважды не считается", () => {
    const base = { level: "lead", requestedByTgId: "100", requestedByUserId: "owner1", approvals: [] as never[] };
    const lead = { bot: "staff" as const, tgId: "300", lead: { id: "lead1", name: "Зав" } };
    expect(slotFor(base, lead)).toBeNull(); // директор ещё не подтвердил
    const afterDir = { ...base, approvals: [{ slot: "requester" as const, tgId: "100", userId: "owner1", name: "Д", at: "" }] };
    expect(slotFor(afterDir, lead)).toBe("lead");
    expect(slotFor(afterDir, { bot: "staff", tgId: "301", lead: null })).toBeNull(); // не зав. складом
    expect(slotFor(afterDir, { bot: "director", tgId: "200", director: { tgId: "200", userId: null, name: "И" } })).toBeNull();
    expect(slotFor(base, { bot: "director", tgId: "100", director: dir })).toBe("requester");
    expect(slotFor(base, { bot: "director", tgId: "100", director: null })).toBeNull();

    const money = { ...afterDir, level: "director2" };
    expect(slotFor(money, { bot: "director", tgId: "200", director: { tgId: "200", userId: null, name: "Ислом" } })).toBe("director2");
    // Тот же аккаунт с другого Telegram — тот же человек.
    expect(slotFor(money, { bot: "director", tgId: "999", director: { tgId: "999", userId: "owner1", name: "Даврон" } })).toBeNull();
    expect(slotFor(money, lead)).toBeNull(); // деньги зав. складом не подтверждает
  });

  it("callback_data ≤ 64 байт и разбирается обратно", () => {
    const d = callbackData("y", "cmxabcdefghijklmnopqrstuv");
    expect(Buffer.byteLength(d)).toBeLessThanOrEqual(64);
    expect(parseCallbackData(d)).toEqual({ action: "y", id: "cmxabcdefghijklmnopqrstuv" });
    expect(parseCallbackData("lead:claim:x")).toBeNull();
    expect(parseCallbackData(undefined)).toBeNull();
  });
});

describe("запрос → подтверждение → выполнение (сотрудник: отключить доступ)", () => {
  it("превью «было → станет», кнопки у директора, до нажатия ничего не меняется", async () => {
    const t = setup();
    const r = await proposeChange(t.deps, dir, { kind: "staff.set_active", userId: "man1", active: false });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.preview).toContain("Отключить доступ — Менеджер 1 (менеджер)");
    expect(r.preview).toContain("включён → отключён");
    expect(t.state().users.find((u) => u.id === "man1")!.isActive).toBe(true); // прогон вхолостую откатился
    expect(t.state().audit).toHaveLength(0);
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0].chatId).toBe("100");
    expect(JSON.stringify(t.sent[0].markup)).toContain(`bc:y:${r.id}`);
    expect(t.sent[0].text).toContain("Срок — 2 часа");
  });

  it("подтверждение директора — выполнено один раз; повторное нажатие — «уже выполнено»", async () => {
    const t = setup();
    const r = await proposeChange(t.deps, dir, { kind: "staff.set_active", userId: "man1", active: false });
    if (!r.ok) throw new Error(r.error);
    const presser = { bot: "director" as const, tgId: "100", director: dir };
    await press(t.deps, r.id, "y", presser);
    await press(t.deps, r.id, "y", presser);
    expect(t.state().users.find((u) => u.id === "man1")!.isActive).toBe(false);
    expect(t.state().botChanges[0].status).toBe("APPLIED");
    const kinds = t.state().audit.map((a) => (a.payload as Row).kind);
    expect(kinds).toEqual(["account.deactivate", "botchange.apply"]);
    const botAudit = t.state().audit[1].payload as Row;
    expect(botAudit.confirmedBy).toEqual(["Даврон"]);
    expect(botAudit.requestedBy).toBe("Даврон");
    expect(t.answers.map((a) => a.text)).toEqual(["Подтверждено — выполняю.", "Уже выполнено."]);
    expect(t.edits.at(-1)!.text).toContain("✅ Выполнено. Подтвердили: Даврон.");
  });

  it("чужой человек жмёт кнопку — вежливый отказ, ничего не меняется", async () => {
    const t = setup();
    const r = await proposeChange(t.deps, dir, { kind: "staff.set_active", userId: "man1", active: false });
    if (!r.ok) throw new Error(r.error);
    await press(t.deps, r.id, "y", { bot: "director", tgId: "555", director: null });
    await press(t.deps, r.id, "y", { bot: "staff", tgId: "300", lead: { id: "lead1", name: "Зав" } });
    expect(t.answers.map((a) => a.text)).toEqual(["Этот запрос подтверждает не вы.", "Этот запрос подтверждает не вы."]);
    expect(t.state().botChanges[0].status).toBe("PENDING");
    expect(t.state().users.find((u) => u.id === "man1")!.isActive).toBe(true);
  });

  it("«Отклонить» — запрос отклонён, нажатие «Подтвердить» после этого ничего не делает", async () => {
    const t = setup();
    const r = await proposeChange(t.deps, dir, { kind: "staff.set_active", userId: "man1", active: false });
    if (!r.ok) throw new Error(r.error);
    const presser = { bot: "director" as const, tgId: "100", director: dir };
    await press(t.deps, r.id, "n", presser);
    await press(t.deps, r.id, "y", presser);
    expect(t.state().botChanges[0].status).toBe("REJECTED");
    expect(t.state().users.find((u) => u.id === "man1")!.isActive).toBe(true);
    expect(t.answers.map((a) => a.text)).toEqual(["Отклонено.", "Запрос отклонён."]);
    expect(t.edits.at(-1)!.text).toContain("✖️ Отклонил(а): Даврон");
  });

  it("истечение 2 часа: нажатие после срока — «истёк», ничего не меняется, директору сообщение", async () => {
    const t = setup();
    const r = await proposeChange(t.deps, dir, { kind: "staff.set_active", userId: "man1", active: false });
    if (!r.ok) throw new Error(r.error);
    t.clock.now = new Date(t.clock.now.getTime() + BOT_CHANGE_TTL_MS + 60_000);
    await press(t.deps, r.id, "y", { bot: "director", tgId: "100", director: dir });
    expect(t.state().botChanges[0].status).toBe("EXPIRED");
    expect(t.state().users.find((u) => u.id === "man1")!.isActive).toBe(true);
    expect(t.answers[0]).toMatchObject({ text: expect.stringContaining("истёк"), alert: true });
    expect(t.sent.at(-1)!.text).toContain("Запрос истёк");
  });

  it("cron: просроченные PENDING → EXPIRED (повтор безопасен), свежие не трогает", async () => {
    const t = setup();
    const a = await proposeChange(t.deps, dir, { kind: "staff.set_active", userId: "man1", active: false });
    t.clock.now = new Date(t.clock.now.getTime() + BOT_CHANGE_TTL_MS - 60_000);
    const b = await proposeChange(t.deps, dir, { kind: "staff.set_active", userId: "man1", active: false });
    t.clock.now = new Date(t.clock.now.getTime() + 2 * 60_000);
    expect(await expireDueChanges(t.deps)).toBe(1);
    expect(await expireDueChanges(t.deps)).toBe(0);
    const st = Object.fromEntries(t.state().botChanges.map((r) => [r.id, r.status]));
    expect(a.ok && st[a.id]).toBe("EXPIRED");
    expect(b.ok && st[b.id]).toBe("PENDING");
  });

  it("ошибка домена при выполнении → FAILED с понятной причиной, данные не тронуты", async () => {
    const t = setup();
    const r = await proposeChange(t.deps, dir, { kind: "staff.set_active", userId: "man1", active: false });
    if (!r.ok) throw new Error(r.error);
    // Пока ждали — сотрудника отключили в приложении.
    t.state().users.find((u) => u.id === "man1")!.isActive = false;
    await press(t.deps, r.id, "y", { bot: "director", tgId: "100", director: dir });
    const row = t.state().botChanges[0];
    expect(row.status).toBe("FAILED");
    expect(row.error).toBe("Доступ уже отключён.");
    expect(t.state().audit).toHaveLength(0);
    expect(t.edits.at(-1)!.text).toContain("⚠️ Не выполнено: Доступ уже отключён.");
  });

  it("владельца отключить нельзя — запрос не создаётся", async () => {
    const t = setup();
    const r = await proposeChange(t.deps, dir, { kind: "staff.set_active", userId: "owner1", active: false });
    expect(r).toEqual({ ok: false, error: "Доступ владельца так не меняется." });
    expect(t.state().botChanges).toHaveLength(0);
    expect(t.sent).toHaveLength(0);
  });
});

describe("кому нужно второе подтверждение", () => {
  it("склад без зав. склада с Telegram — запрос не создаётся", async () => {
    const { db, state } = makeDb({ users: [OWNER, { ...LEAD, telegramId: null }] });
    const o = makeOutbox();
    const r = await proposeChange({ db, outbox: o.outbox }, dir, { kind: "stock.write_off_unit", code: "ONX-AAAAA", reason: "трещина" });
    expect(r).toEqual({ ok: false, error: "Нет зав. склада с привязанным Telegram — некому подтвердить. Запрос не создан." });
    expect(state().botChanges).toHaveLength(0);
  });

  it("деньги без второго директора — запрос не создаётся", async () => {
    vi.stubEnv("DIRECTOR_BOT_PHONES", "");
    vi.stubEnv("DIRECTOR_BOT_USERNAMES", "");
    const { db, state } = makeDb({ users: [OWNER] });
    const o = makeOutbox();
    const r = await proposeChange({ db, outbox: o.outbox }, dir, { kind: "money.debt_write_off", debtId: "d1", reason: "безнадёжен" });
    expect(r).toEqual({ ok: false, error: "Второй директор ещё не пользуется ботом — некому подтвердить. Запрос не создан." });
    expect(state().botChanges).toHaveLength(0);
    vi.unstubAllEnvs();
  });
});

describe("журнал и ошибки", () => {
  it("запись «через бота директора» в /istoriya: что, кто запросил, кто подтвердил", () => {
    const d = describeHistoryEntry({
      action: "STATUS_CHANGE",
      entityType: "BotChange",
      entityId: "bc1",
      payload: {
        kind: "botchange.apply",
        title: "Списание — Calacatta · партия ONX-AAAAA",
        lines: ["Списать: 2 плиты"],
        requestedBy: "Даврон",
        confirmedBy: ["Даврон", "Зав. склад"],
      },
    } as never);
    expect(d.summary).toBe("Списание — Calacatta · партия ONX-AAAAA");
    expect(d.changes).toEqual(["Через бота директора. Запросил(а): Даврон; подтвердили: Даврон, Зав. склад", "Списать: 2 плиты"]);
  });

  it("humanError: доменная ошибка — её текст; неожиданная — общий текст", () => {
    expect(humanError(new BotChangeError("Цену уже поменяли."))).toBe("Цену уже поменяли.");
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(humanError(new Error("connection reset"))).toBe("Не получилось выполнить — ошибка на сервере. Данные не изменены.");
    spy.mockRestore();
  });
});

describe("spreadOverLocations — остаток партии по местам", () => {
  const locs = [
    { id: "a", slabsHere: 2, areaHereM2: 9 },
    { id: "b", slabsHere: 5, areaHereM2: 22.5 },
    { id: "c", slabsHere: null, areaHereM2: null },
  ];
  it("убыль — с самого полного места, м² вместе с плитами; сумма сходится", () => {
    const r = spreadOverLocations(locs, -6, -27);
    expect(r.map((l) => [l.slabsHere, l.areaHereM2])).toEqual([[1, 4.5], [0, 0], [null, null]]);
  });
  it("прибыль — на самое полное место", () => {
    const r = spreadOverLocations(locs, 2, 9);
    expect(r.map((l) => [l.slabsHere, l.areaHereM2])).toEqual([[2, 9], [7, 31.5], [null, null]]);
  });
  it("только м² и без мест — без падений", () => {
    expect(spreadOverLocations(locs, 0, -1.25)[1].areaHereM2).toBe(21.25);
    expect(spreadOverLocations([], -1, -1)).toEqual([]);
  });
});
