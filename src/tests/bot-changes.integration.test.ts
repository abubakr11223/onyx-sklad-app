// Бот директора — каждый вид изменения на НАСТОЯЩЕЙ БД: превью «было → станет»,
// до подтверждения ничего не меняется, после — меняется доменной функцией
// приложения (+ её AuditLog + запись «через бота директора»), повтор/параллельное
// нажатие выполняет ровно один раз, изменившийся остаток → FAILED.
//
// Darvoza: DATABASE_URL bo'lmasa — o'tkazib yuboriladi.
//   DATABASE_URL="postgresql://…/onyx_test" npx vitest run src/tests/bot-changes.integration.test.ts
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { BotOutbox, Director } from "@/lib/director-bot";

const DB_URL = process.env.DATABASE_URL;

vi.mock("@/lib/min-stock-hook", () => ({ checkMinStockSafe: vi.fn(async () => null) }));

describe.skipIf(!DB_URL)("бот директора — изменения с подтверждением (БД)", () => {
  let db: typeof import("@/lib/db").db;
  let bc: typeof import("@/lib/bot-changes");
  const tag = randomUUID().slice(0, 6);
  const TG = { dir: `9100${Date.now() % 100000}1`, dir2: `9100${Date.now() % 100000}2`, lead: `9100${Date.now() % 100000}3` };
  const ids = {
    owner: "",
    lead: "",
    manager: "",
    stone: "",
    batch: "",
    loc1: "",
    loc2: "",
    slab: "",
    soldSlabs: [] as string[],
    sales: [] as string[],
    debts: [] as string[],
    changes: [] as string[],
  };
  let requester: Director;
  const sent: { bot: string; chatId: string; text: string; markup?: unknown }[] = [];
  const answers: string[] = [];
  const outbox: BotOutbox = {
    send: async (bot, chatId, text, markup) => (sent.push({ bot, chatId: String(chatId), text, markup }), sent.length),
    edit: async () => undefined,
    answer: async (_b, _id, text) => void answers.push(text),
  };
  const deps = () => ({ db, outbox });
  const dirPresser = () => ({ bot: "director" as const, tgId: TG.dir, director: requester });
  const leadPresser = () => ({ bot: "staff" as const, tgId: TG.lead, lead: { id: ids.lead, name: `[A10] Зав ${tag}` } });
  const dir2Presser = () => ({
    bot: "director" as const,
    tgId: TG.dir2,
    director: { tgId: TG.dir2, userId: null, name: "Ислом" },
  });
  const press = (id: string, action: "y" | "n", presser: Parameters<typeof bc.decideChange>[1]["presser"]) =>
    bc.decideChange(deps(), { id, action, presser, callbackId: "cb" });

  /** Пробелы-разделители тысяч (NBSP) → обычные, чтобы сверять текст. */
  const norm = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");
  async function propose(input: Record<string, unknown>) {
    const r = await bc.proposeChange(deps(), requester, input);
    if (!r.ok) throw new Error(r.error);
    ids.changes.push(r.id);
    return { ...r, preview: norm(r.preview) };
  }
  const status = async (id: string) => (await db.botChange.findUniqueOrThrow({ where: { id } })).status;

  async function soldSlabSale(price: number, paid: number) {
    const s = await db.slab.create({
      data: {
        batchId: ids.batch,
        stoneTypeId: ids.stone,
        label: `Плита S${ids.soldSlabs.length + 2}`,
        status: "SOLD",
        lengthMm: 300,
        widthMm: 150,
        areaM2: "4.500",
        block: "A",
        landmark: "1",
        separatedById: ids.owner,
      },
      select: { id: true },
    });
    ids.soldSlabs.push(s.id);
    const sale = await db.saleRecord.create({
      data: {
        managerId: ids.manager,
        customerName: `[A10] Клиент ${tag}`,
        targetType: "SLAB",
        slabId: s.id,
        price: price.toFixed(2),
        currency: "USD",
        paymentMethod: "CASH",
        soldAt: new Date("2026-12-10T08:00:00Z"),
      },
      select: { id: true },
    });
    ids.sales.push(sale.id);
    if (paid > 0) {
      await db.payment.create({
        data: { saleRecordId: sale.id, amount: paid.toFixed(2), currency: "USD", method: "CASH", paidAt: new Date("2026-12-10T08:00:00Z"), receivedById: ids.owner },
      });
    }
    const debt = await db.debt.create({
      data: { saleRecordId: sale.id, amount: (price - paid).toFixed(2), currency: "USD", repaidAmount: "0" },
      select: { id: true },
    });
    ids.debts.push(debt.id);
    return { saleId: sale.id, debtId: debt.id, slabId: s.id };
  }

  let createdBlockC: string | null = null;
  let createdLandmark: string | null = null;
  beforeAll(async () => {
    vi.stubEnv("DIRECTOR_BOT_USERNAMES", `a10dir2${tag}`);
    vi.stubEnv("DIRECTOR_BOT_PHONES", "");
    db = (await import("@/lib/db")).db;
    bc = await import("@/lib/bot-changes");
    const owner = await db.user.findFirstOrThrow({ where: { role: "OWNER", isActive: true }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } });
    ids.owner = owner.id;
    requester = { tgId: TG.dir, userId: owner.id, name: owner.name };
    const lead = await db.user.create({ data: { name: `[A10] Зав ${tag}`, role: "WAREHOUSE_LEAD", telegramId: TG.lead }, select: { id: true } });
    ids.lead = lead.id;
    const man = await db.user.create({ data: { name: `[A10] Менеджер ${tag}`, role: "MANAGER" }, select: { id: true } });
    ids.manager = man.id;
    // Второй директор писал боту (ник в DIRECTOR_BOT_USERNAMES).
    await db.appConfig.create({
      data: { key: `director-bot:seen:${TG.dir2}`, value: JSON.stringify({ name: "Ислом", userId: null, username: `a10dir2${tag}` }) },
    });
    const st = await db.stoneType.create({
      data: { name: `[A10] Бот-тест ${tag}`, rockType: "Мрамор", qrSlug: `a10-bot-${tag}`, priceHintUzsM2: "450000.00" },
      select: { id: true },
    });
    ids.stone = st.id;
    const b = await db.batch.create({
      data: {
        stoneTypeId: st.id,
        arrivedAt: new Date("2026-12-01"),
        supplierNote: `[A10] ${tag}`,
        slabsTotal: 10,
        areaTotalM2: "45.000",
        areaManual: false,
        lengthMm: 300,
        widthMm: 150,
        thicknessMm: "2.0",
      },
      select: { id: true },
    });
    ids.batch = b.id;
    ids.loc1 = (await db.batchLocation.create({ data: { batchId: b.id, block: "A", landmark: "1", slabsHere: 9, areaHereM2: "40.500" }, select: { id: true } })).id;
    ids.loc2 = (await db.batchLocation.create({ data: { batchId: b.id, block: "B", landmark: "2", slabsHere: 0, areaHereM2: "0" }, select: { id: true } })).id;
    // Блок «C» с ориентиром 3 на карте склада (в пустой БД CI их нет) — создаём, если нужно.
    const blockC = await db.warehouseBlock.findUnique({ where: { letter: "C" }, select: { id: true } });
    if (!blockC) {
      createdBlockC = (await db.warehouseBlock.create({ data: { letter: "C", landmarks: { create: { number: "3" } } }, select: { id: true } })).id;
    } else if (!(await db.warehouseLandmark.findUnique({ where: { blockId_number: { blockId: blockC.id, number: "3" } } }))) {
      createdLandmark = (await db.warehouseLandmark.create({ data: { blockId: blockC.id, number: "3" }, select: { id: true } })).id;
    }
    ids.slab = (
      await db.slab.create({
        data: { batchId: b.id, stoneTypeId: st.id, label: "Плита 1", lengthMm: 300, widthMm: 150, areaM2: "4.500", block: "A", landmark: "1", separatedById: owner.id },
        select: { id: true },
      })
    ).id;
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    if (!db) return;
    const entityIds = [ids.stone, ids.batch, ids.loc1, ids.loc2, ids.slab, ...ids.soldSlabs, ...ids.sales, ...ids.debts, ...ids.changes, ids.manager, ids.lead];
    const tasks = await db.managerTask.findMany({ where: { assigneeId: ids.manager }, select: { id: true } });
    await db.auditLog.deleteMany({ where: { entityId: { in: [...entityIds, ...tasks.map((t) => t.id)] } } });
    await db.managerTask.deleteMany({ where: { assigneeId: ids.manager } });
    await db.payment.deleteMany({ where: { saleRecordId: { in: ids.sales } } });
    await db.saleReturn.deleteMany({ where: { saleRecordId: { in: ids.sales } } });
    await db.debt.deleteMany({ where: { id: { in: ids.debts } } });
    await db.saleRecord.deleteMany({ where: { id: { in: ids.sales } } });
    await db.slab.deleteMany({ where: { batchId: ids.batch } });
    await db.batchLocation.deleteMany({ where: { batchId: ids.batch } });
    await db.batch.deleteMany({ where: { id: ids.batch } });
    await db.stoneType.deleteMany({ where: { id: ids.stone } });
    await db.botChange.deleteMany({ where: { id: { in: ids.changes } } });
    if (createdBlockC) await db.warehouseBlock.deleteMany({ where: { id: createdBlockC } });
    if (createdLandmark) await db.warehouseLandmark.deleteMany({ where: { id: createdLandmark } });
    await db.appConfig.deleteMany({ where: { key: `director-bot:seen:${TG.dir2}` } });
    await db.user.deleteMany({ where: { id: { in: [ids.lead, ids.manager] } } });
  });

  const botAudit = (id: string) => db.auditLog.findFirst({ where: { entityType: "BotChange", entityId: id } });

  it("цена за м²: превью было → станет; одно подтверждение директора; журнал приложения", async () => {
    const r = await propose({ kind: "price.set", stoneTypeId: ids.stone, uzsM2: 500000, usdM2: 40 });
    expect(r.preview).toContain("Сум/м²: 450 000 сум → 500 000 сум");
    expect(r.preview).toContain("$/м²: не задано → $40");
    expect(Number((await db.stoneType.findUniqueOrThrow({ where: { id: ids.stone } })).priceHintUzsM2)).toBe(450000);
    await press(r.id, "y", dirPresser());
    const st = await db.stoneType.findUniqueOrThrow({ where: { id: ids.stone } });
    expect([Number(st.priceHintUzsM2), Number(st.priceHintUsdM2)]).toEqual([500000, 40]);
    expect(await status(r.id)).toBe("APPLIED");
    const a = await db.auditLog.findFirst({ where: { entityId: ids.stone, action: "STATUS_CHANGE" }, orderBy: { createdAt: "desc" } });
    expect(a?.payload).toMatchObject({ kind: "stonetype.pricehint", priceHintUzsM2: 500000, priceHintUsdM2: 40 });
    expect(norm(String((a?.payload as { from?: string }).from))).toBe("450 000 сум/м²");
    expect(a?.userId).toBe(ids.owner);
    expect((await botAudit(r.id))?.payload).toMatchObject({ confirmedBy: [requester.name], via: "через бота директора" });
  });

  it("цена: поменяли в приложении после запроса → FAILED «уже поменяли»", async () => {
    const r = await propose({ kind: "price.set", stoneTypeId: ids.stone, uzsM2: 550000 });
    await db.stoneType.update({ where: { id: ids.stone }, data: { priceHintUzsM2: "520000.00" } });
    await press(r.id, "y", dirPresser());
    const row = await db.botChange.findUniqueOrThrow({ where: { id: r.id } });
    expect(row.status).toBe("FAILED");
    expect(row.error).toContain("Цену уже поменяли");
    expect(Number((await db.stoneType.findUniqueOrThrow({ where: { id: ids.stone } })).priceHintUzsM2)).toBe(520000);
  });

  it("списание объёма: директор → зав. складом (бот сотрудников) → выполнено writeOffBatchInTx", async () => {
    sent.length = 0;
    const r = await propose({ kind: "stock.write_off_batch", batchId: ids.batch, qtySlabs: 2, reason: "BROKEN", comment: "при погрузке" });
    expect(r.preview).toContain("Списать: 2 плиты · 9 м²");
    expect(r.preview).toContain("Свободно: 9 плит · 40,5 м² → 7 плит · 31,5 м²");
    expect(r.preview).toContain("Причина: Раскололась: при погрузке");
    // Зав. складом не может подтвердить раньше директора.
    answers.length = 0;
    await press(r.id, "y", leadPresser());
    expect(answers).toEqual(["Этот запрос подтверждает не вы."]);
    await press(r.id, "y", dirPresser());
    expect(await status(r.id)).toBe("PENDING");
    const toLead = sent.find((m) => m.bot === "staff" && m.chatId === TG.lead);
    expect(toLead?.text).toContain("Запрос от");
    expect(JSON.stringify(toLead?.markup)).toContain(`bc:y:${r.id}`);
    expect((await db.batch.findUniqueOrThrow({ where: { id: ids.batch } })).slabsAdjusted).toBe(0);
    await press(r.id, "y", leadPresser());
    expect(await status(r.id)).toBe("APPLIED");
    const b = await db.batch.findUniqueOrThrow({ where: { id: ids.batch } });
    expect([b.slabsAdjusted, Number(b.areaAdjustedM2)]).toEqual([-2, -9]);
    const wo = await db.auditLog.findFirst({ where: { entityId: ids.batch, action: "WRITE_OFF" } });
    expect(wo?.payload).toMatchObject({ kind: "BATCH_WRITE_OFF", qtySlabs: 2, reasonCode: "BROKEN" });
    expect((await botAudit(r.id))?.payload).toMatchObject({ confirmedBy: [requester.name, `[A10] Зав ${tag}`] });
  });

  it("списание: остаток изменился до подтверждения → FAILED, ничего не списано", async () => {
    const r = await propose({ kind: "stock.write_off_batch", batchId: ids.batch, qtySlabs: 7, reason: "DEFECT" });
    await press(r.id, "y", dirPresser());
    // Пока ждали зав. склада — в приложении списали 1 плиту (та же функция, что у кнопки «Списать»).
    const { writeOffBatchInTx } = await import("@/lib/write-off");
    await db.$transaction((tx) => writeOffBatchInTx(tx, { batchId: ids.batch, qtySlabs: 1, qtyAreaM2: null, reason: "DEFECT", actorId: ids.owner }));
    await press(r.id, "y", leadPresser());
    const row = await db.botChange.findUniqueOrThrow({ where: { id: r.id } });
    expect(row.status).toBe("FAILED");
    expect(row.error).toBeTruthy();
    expect((await db.batch.findUniqueOrThrow({ where: { id: ids.batch } })).slabsAdjusted).toBe(-3);
  });

  it("зав. складом отклоняет — REJECTED, директору сообщение", async () => {
    sent.length = 0;
    const r = await propose({ kind: "stock.move_qty", fromLocationId: ids.loc1, toLocationId: ids.loc2, qtySlabs: 2 });
    expect(r.preview).toContain("Откуда: Блок A · ориентир 1");
    await press(r.id, "y", dirPresser());
    await press(r.id, "n", leadPresser());
    expect(await status(r.id)).toBe("REJECTED");
    expect(sent.at(-1)).toMatchObject({ bot: "director", chatId: TG.dir });
    expect(sent.at(-1)!.text).toContain("отклонил(а)");
    expect((await db.batchLocation.findUniqueOrThrow({ where: { id: ids.loc2 } })).slabsHere).toBe(0);
  });

  it("перенос количества: два одновременных нажатия зав. склада — выполнено ровно один раз", async () => {
    const r = await propose({ kind: "stock.move_qty", fromLocationId: ids.loc1, toLocationId: ids.loc2, qtySlabs: 2 });
    await press(r.id, "y", dirPresser());
    await Promise.all([press(r.id, "y", leadPresser()), press(r.id, "y", leadPresser()), press(r.id, "y", leadPresser())]);
    expect(await status(r.id)).toBe("APPLIED");
    expect((await db.batchLocation.findUniqueOrThrow({ where: { id: ids.loc2 } })).slabsHere).toBe(2);
    // 9 − 2 (списание) − 1 (списание в приложении) − 2 (перенос).
    expect((await db.batchLocation.findUniqueOrThrow({ where: { id: ids.loc1 } })).slabsHere).toBe(4);
    expect(await db.auditLog.count({ where: { entityType: "BotChange", entityId: r.id } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: ids.loc1, action: "MOVE" } })).toBe(1);
  });

  it("остаток партии (правка партии) и место плиты, списание плиты по коду", async () => {
    const adj = await propose({ kind: "stock.adjust", batchId: ids.batch, freeSlabs: 5 });
    // Свободно 6 (10 − 3 списано − 1 отдельная плита); места: A1 4, B2 2.
    expect(adj.preview).toContain("Свободно: 6 плит · 27 м² → 5 плит · 22,5 м²");
    expect(adj.preview).toContain("Всего в партии: 10 плит · 45 м² → 9 плит · 40,5 м²");
    expect(adj.preview).toContain("Блок A · ориентир 1: 4 плиты · 18 м² → 3 плиты · 13,5 м²");
    await press(adj.id, "y", dirPresser());
    await press(adj.id, "y", leadPresser());
    expect(await status(adj.id)).toBe("APPLIED");
    expect((await db.batch.findUniqueOrThrow({ where: { id: ids.batch } })).slabsTotal).toBe(9);
    expect((await db.batchLocation.findUniqueOrThrow({ where: { id: ids.loc1 } })).slabsHere).toBe(3);
    expect(await db.auditLog.findFirst({ where: { entityId: ids.batch, action: "ADJUSTMENT" } })).toBeTruthy();

    const code = (await db.slab.findUniqueOrThrow({ where: { id: ids.slab } })).code;
    const mv = await propose({ kind: "stock.move_slab", code, block: "c", landmark: "3" });
    expect(mv.preview).toContain("Место: Блок A · ориентир 1 → Блок C · ориентир 3");
    await press(mv.id, "y", dirPresser());
    await press(mv.id, "y", leadPresser());
    expect(await db.slab.findUniqueOrThrow({ where: { id: ids.slab } })).toMatchObject({ block: "C", landmark: "3" });

    const bad = await bc.proposeChange(deps(), requester, { kind: "stock.move_slab", code, block: "Z", landmark: "9" });
    expect(bad.ok).toBe(false);

    const wo = await propose({ kind: "stock.write_off_unit", code, reason: "трещина по краю" });
    expect(wo.preview).toContain("Статус: в наличии → списана");
    await press(wo.id, "y", dirPresser());
    await press(wo.id, "y", leadPresser());
    expect((await db.slab.findUniqueOrThrow({ where: { id: ids.slab } })).status).toBe("WRITTEN_OFF");
    const again = await bc.proposeChange(deps(), requester, { kind: "stock.write_off_unit", code, reason: "ещё раз" });
    expect(again.ok).toBe(false);
  });

  it("платёж по долгу: нужен ДРУГОЙ директор; тот же человек второй раз не считается", async () => {
    const { debtId } = await soldSlabSale(1000, 400);
    sent.length = 0;
    const r = await propose({ kind: "money.debt_payment", debtId, amount: 200, method: "CASH" });
    expect(r.preview).toContain("Сумма: $200 (наличные)");
    expect(r.preview).toContain("Долг: $600 → $400");
    await press(r.id, "y", dirPresser());
    const toDir2 = sent.find((m) => m.bot === "director" && m.chatId === TG.dir2);
    expect(toDir2).toBeTruthy();
    // Тот же директор (тот же аккаунт) с другого Telegram — не второй человек.
    answers.length = 0;
    await press(r.id, "y", { bot: "director", tgId: "9999999", director: { tgId: "9999999", userId: ids.owner, name: "Он же" } });
    expect(answers).toEqual(["Этот запрос подтверждает не вы."]);
    await press(r.id, "y", dirPresser());
    expect(await status(r.id)).toBe("PENDING");
    await press(r.id, "y", dir2Presser());
    expect(await status(r.id)).toBe("APPLIED");
    const d = await db.debt.findUniqueOrThrow({ where: { id: debtId } });
    expect(Number(d.repaidAmount)).toBe(200);
    expect(await db.payment.count({ where: { debtId } })).toBe(1);
    expect((await botAudit(r.id))?.payload).toMatchObject({ confirmedBy: [requester.name, "Ислом"] });
  });

  it("списать долг и отменить продажу (возврат денег, долг снят, плита вернулась)", async () => {
    const one = await soldSlabSale(500, 0);
    const w = await propose({ kind: "money.debt_write_off", debtId: one.debtId, reason: "клиент уехал" });
    expect(w.preview).toContain("Долг: $500 → 0");
    await press(w.id, "y", dirPresser());
    await press(w.id, "y", dir2Presser());
    expect((await db.debt.findUniqueOrThrow({ where: { id: one.debtId } })).status).toBe("CANCELLED");

    const two = await soldSlabSale(1000, 300);
    const c = await propose({ kind: "money.sale_cancel", saleRecordId: two.saleId, reason: "передумал", refundMethod: "CARD" });
    expect(c.preview).toContain("Долг: $700 → снимается");
    expect(c.preview).toContain("Вернуть клиенту: $300 (карта)");
    await press(c.id, "y", dirPresser());
    await Promise.all([press(c.id, "y", dir2Presser()), press(c.id, "y", dir2Presser())]);
    expect(await status(c.id)).toBe("APPLIED");
    const sale = await db.saleRecord.findUniqueOrThrow({ where: { id: two.saleId } });
    expect(sale.returnedAt).not.toBeNull();
    expect((await db.debt.findUniqueOrThrow({ where: { id: two.debtId } })).status).toBe("CANCELLED");
    expect(await db.payment.count({ where: { saleRecordId: two.saleId, kind: "REFUND" } })).toBe(1);
    expect((await db.slab.findUniqueOrThrow({ where: { id: two.slabId } })).status).toBe("RETURNED");
    expect(await db.saleReturn.count({ where: { saleRecordId: two.saleId } })).toBe(1);
  });

  it("задача сотруднику и отключение доступа — одно подтверждение", async () => {
    const t = await propose({ kind: "task.create", assigneeId: ids.manager, title: "Позвонить клиенту", dueDate: "2026-12-20" });
    expect(t.preview).toContain(`Новая задача — [A10] Менеджер ${tag} (менеджер)`);
    expect(t.preview).toContain("Срок: 20.12.2026");
    expect(await db.managerTask.count({ where: { assigneeId: ids.manager } })).toBe(0);
    await press(t.id, "y", dirPresser());
    const task = await db.managerTask.findFirstOrThrow({ where: { assigneeId: ids.manager } });
    expect(task).toMatchObject({ title: "Позвонить клиенту", createdById: ids.owner });

    const off = await propose({ kind: "staff.set_active", userId: ids.manager, active: false });
    await press(off.id, "y", dirPresser());
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.manager } })).isActive).toBe(false);
    const on = await propose({ kind: "staff.set_active", userId: ids.manager, active: true });
    await press(on.id, "y", dirPresser());
    expect((await db.user.findUniqueOrThrow({ where: { id: ids.manager } })).isActive).toBe(true);
  });

  it("истёкший запрос не выполняется (нажатие и cron)", async () => {
    const r = await propose({ kind: "price.set", stoneTypeId: ids.stone, usdM2: 45 });
    await db.botChange.update({ where: { id: r.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await bc.expireDueChanges(deps())).toBeGreaterThanOrEqual(1);
    expect(await status(r.id)).toBe("EXPIRED");
    answers.length = 0;
    await press(r.id, "y", dirPresser());
    expect(answers).toEqual(["Запрос истёк."]);
    expect(Number((await db.stoneType.findUniqueOrThrow({ where: { id: ids.stone } })).priceHintUsdM2)).toBe(40);
  });
});
