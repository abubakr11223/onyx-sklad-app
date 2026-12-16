// ТЗ §6.8 (дизайнер / прораб / подрядчик) — сквозной путь партнёра:
// проверка наличия по заявке, защита от двойной отправки, один интерес на
// скачанную текстуру, маршрут «Мои партнёры» и телефон в уведомлении. БД — mock.
import { describe, expect, it, vi } from "vitest";
import {
  createVolumeRequest,
  formatPartnerLeadNotification,
  freeStockText,
  loadMyManager,
  notifyPartnerLeadSafe,
  volumeAvailability,
  VOLUME_REQUEST_DEDUPE_MS,
} from "@/lib/partners";
import { leadsPageWhere, recordTextureDownload } from "@/lib/leads";

const NOW = new Date("2026-12-05T10:00:00Z");
const VALUE = {
  requestedSlabs: null,
  requestedAreaM2: 100,
  siteText: "ЖК Тест",
  dueDate: null,
  note: "кухни",
};

describe("§6.8 шаг 3–4: система проверяет наличие", () => {
  const free = { slabs: 12, areaM2: 60 };
  it("хватает — «есть в наличии»", () => {
    expect(volumeAvailability({ requestedSlabs: 12, requestedAreaM2: null }, free)).toBe("enough");
    expect(volumeAvailability({ requestedSlabs: null, requestedAreaM2: 60 }, free)).toBe("enough");
    expect(volumeAvailability({ requestedSlabs: 5, requestedAreaM2: 25.5 }, free)).toBe("enough");
  });
  it("не хватает плит или м² — «заявка принята, менеджер свяжется»", () => {
    expect(volumeAvailability({ requestedSlabs: 13, requestedAreaM2: null }, free)).toBe("short");
    expect(volumeAvailability({ requestedSlabs: null, requestedAreaM2: 100 }, free)).toBe("short");
    expect(volumeAvailability({ requestedSlabs: 1, requestedAreaM2: 60.1 }, free)).toBe("short");
  });
  it("дробные плиты остатка не округляются вверх", () => {
    expect(volumeAvailability({ requestedSlabs: 3, requestedAreaM2: null }, { slabs: 2.9, areaM2: 9 })).toBe("short");
    expect(freeStockText({ slabs: 2.9, areaM2: 9.25 })).toBe("2 плиты · 9,3 м²");
  });
});

describe("«Заявка на объём»: запись и двойной тап", () => {
  const mkDb = (dup: { id: string } | null) => ({
    lead: {
      findFirst: vi.fn(async () => dup),
      create: vi.fn(async () => ({ id: "L-new" })),
    },
    auditLog: { create: vi.fn(async () => ({})) },
  });
  const args = { partnerId: "p1", stoneTypeId: "st1", stoneCode: "ONX-AAAAA", contact: null, value: VALUE };

  it("новая заявка: Lead(REQUEST, NEW) + «История» LEAD_CREATE", async () => {
    const db = mkDb(null);
    expect(await createVolumeRequest(db as never, args, NOW)).toEqual({ id: "L-new", created: true });
    const data = (db.lead.create.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data;
    expect(data).toMatchObject({ createdById: "p1", kind: "REQUEST", status: "NEW", requestedAreaM2: 100, stoneCode: "ONX-AAAAA" });
    expect(db.auditLog.create).toHaveBeenCalledTimes(1);
  });
  it("та же заявка за 2 минуты — прежняя, без второй строки и уведомления", async () => {
    const db = mkDb({ id: "L-old" });
    expect(await createVolumeRequest(db as never, args, NOW)).toEqual({ id: "L-old", created: false });
    expect(db.lead.create).not.toHaveBeenCalled();
    const where = (db.lead.findFirst.mock.calls[0] as unknown as [{ where: Record<string, unknown> }])[0].where;
    expect(where).toMatchObject({ createdById: "p1", kind: "REQUEST", stoneTypeId: "st1", requestedAreaM2: 100, note: "кухни" });
    expect((where.createdAt as { gte: Date }).gte.getTime()).toBe(NOW.getTime() - VOLUME_REQUEST_DEDUPE_MS);
  });
});

describe("скачивание текстуры партнёром — один открытый интерес", () => {
  it("первое скачивание создаёт интерес", async () => {
    const db = {
      lead: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async () => ({ id: "T1" })),
        update: vi.fn(),
      },
    };
    const r = await recordTextureDownload(db as never, { createdById: "p1", stoneTypeId: "st1", stoneCode: "ONX-BBBBB" });
    expect(r).toEqual({ id: "T1", created: true });
    expect((db.lead.create.mock.calls[0] as unknown as [{ data: unknown }])[0].data).toMatchObject({
      kind: "TEXTURE_DOWNLOAD",
      source: "PARTNER",
      stoneCode: "ONX-BBBBB",
      status: "NEW",
    });
  });
  it("повторное — освежает открытый, новой строки нет", async () => {
    const db = {
      lead: {
        findFirst: vi.fn(async () => ({ id: "T1" })),
        create: vi.fn(),
        update: vi.fn(async () => ({ id: "T1" })),
      },
    };
    const r = await recordTextureDownload(db as never, { createdById: "p1", stoneTypeId: "st1", stoneCode: "ONX-BBBBB" });
    expect(r).toEqual({ id: "T1", created: false });
    expect(db.lead.create).not.toHaveBeenCalled();
    const where = (db.lead.findFirst.mock.calls[0] as unknown as [{ where: Record<string, unknown> }])[0].where;
    expect(where).toMatchObject({ createdById: "p1", kind: "TEXTURE_DOWNLOAD", status: { in: ["NEW", "CONTACTED"] } });
  });
});

describe("маршрут: заявки партнёров закреплённого менеджера", () => {
  it("«Мои партнёры» — фильтр по partnerManagerId партнёра", () => {
    expect(leadsPageWhere({ cursor: null, partnerManagerId: "m1" })).toEqual({
      AND: [{ kind: { notIn: ["VIEW", "TEXTURE_DOWNLOAD"] } }, { createdBy: { role: "PARTNER", partnerManagerId: "m1" } }],
    });
  });
  it("сочетается со статусом и типом партнёра", () => {
    expect(leadsPageWhere({ cursor: null, status: "NEW", partnerType: "FOREMAN", partnerManagerId: "m1" })).toEqual({
      AND: [
        { kind: { notIn: ["VIEW", "TEXTURE_DOWNLOAD"] } },
        { status: "NEW" },
        { createdBy: { role: "PARTNER", partnerManagerId: "m1" } },
        { createdBy: { role: "PARTNER", partnerType: "FOREMAN" } },
      ],
    });
  });
  it("без фильтра — все заявки, кроме просмотров и скачиваний (правка 30)", () => {
    expect(leadsPageWhere({ cursor: null })).toEqual({ kind: { notIn: ["VIEW", "TEXTURE_DOWNLOAD"] } });
  });
});

describe("уведомление менеджеру: перезвонить и наличие", () => {
  const base = {
    partnerName: "СтройМонтаж",
    partnerType: "CONTRACTOR" as const,
    stoneName: "Оникс",
    stoneCode: "ONX-CCCCC",
    requestedSlabs: null,
    requestedAreaM2: 100,
    siteText: null,
    dueDate: null,
    note: null,
    contact: null,
  };
  it("заявка: телефон партнёра и «свободно сейчас — меньше запроса»", () => {
    const t = formatPartnerLeadNotification({
      ...base,
      kind: "REQUEST",
      partnerPhone: "+998901234567",
      free: { slabs: 12, areaM2: 60 },
    });
    expect(t).toContain("Партнёр: СтройМонтаж (подрядчик)");
    expect(t).toContain("Телефон: +998901234567");
    expect(t).toContain("Свободно сейчас: 12 плит · 60 м² — меньше запроса");
  });
  it("интерес — с телефоном, без остатка", () => {
    const t = formatPartnerLeadNotification({
      ...base,
      kind: "TEXTURE_DOWNLOAD",
      partnerPhone: "+998901234567",
      free: { slabs: 12, areaM2: 60 },
    });
    expect(t).toContain("скачал текстуру");
    expect(t).toContain("Телефон: +998901234567");
    expect(t).not.toContain("Свободно");
  });
  it("notifyPartnerLeadSafe передаёт телефон и остаток закреплённому менеджеру", async () => {
    const db = {
      lead: {
        findUnique: vi.fn(async () => ({
          id: "L1",
          kind: "REQUEST",
          createdById: "p1",
          requestedSlabs: 3,
          requestedAreaM2: null,
          siteText: null,
          dueDate: null,
          note: null,
          contact: null,
          stoneCode: "ONX-CCCCC",
          createdBy: { name: "Бобур", role: "PARTNER", partnerType: "FOREMAN", phone: "+998907777777" },
          stoneType: { name: "Оникс", code: "ONX-CCCCC" },
        })),
      },
      user: {
        findUnique: vi.fn(async () => ({ partnerManager: { telegramId: "555", isActive: true, role: "MANAGER" } })),
        findMany: vi.fn(async () => []),
      },
    };
    const send = vi.fn<(chat: string, text: string, opts?: unknown) => Promise<never>>(
      async () => ({ ok: true }) as never,
    );
    expect(await notifyPartnerLeadSafe(db as never, send, "L1", { free: { slabs: 2, areaM2: 10 } })).toBe(1);
    expect(send.mock.calls[0][0]).toBe("555");
    expect(send.mock.calls[0][1]).toContain("Телефон: +998907777777");
    expect(send.mock.calls[0][1]).toContain("Свободно сейчас: 2 плит · 10 м² — меньше запроса");
  });
});

describe("«Мои заявки»: ваш менеджер", () => {
  const mk = (m: unknown) => ({ user: { findUnique: vi.fn(async () => ({ partnerManager: m })) } });
  it("активный менеджер — имя и телефон", async () => {
    expect(
      await loadMyManager(mk({ name: "Дилшод", phone: "+998901", isActive: true, role: "MANAGER" }) as never, "p1"),
    ).toEqual({ name: "Дилшод", phone: "+998901" });
  });
  it("не закреплён / отключён / не менеджер — null", async () => {
    for (const m of [null, { name: "X", phone: null, isActive: false, role: "MANAGER" }, { name: "X", phone: null, isActive: true, role: "WAREHOUSE" }]) {
      expect(await loadMyManager(mk(m) as never, "p1")).toBeNull();
    }
  });
});
