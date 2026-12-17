// Правка 36 — ответ дизайнеру одним нажатием; правка 29 — «Мои партнёры»
// с запасом и «Ждут ответа». БД — mock.
import { describe, expect, it, vi } from "vitest";
import {
  AWAITING_ANSWER_WHERE,
  LeadAnswerError,
  answerLead,
  canAnswerLead,
  leadAnswerText,
  leadsPageWhere,
  mineScopeWhere,
  parseLeadAnswer,
} from "@/lib/leads";
import { partnerLeadState } from "@/lib/partner-reserve";
import { notifyLeadAnswerSafe } from "@/lib/partners";
import { renderNotification } from "@/lib/notifications";

describe("parseLeadAnswer", () => {
  it("три ответа; лишние поля другого ответа отбрасываются", () => {
    expect(parseLeadAnswer({ answer: "AVAILABLE", days: "7", stoneTypeId: "x" })).toEqual({
      ok: true,
      value: { answer: "AVAILABLE", days: null, stoneTypeId: null },
    });
    expect(parseLeadAnswer({ answer: "ALTERNATIVE", stoneTypeId: "st2" })).toEqual({
      ok: true,
      value: { answer: "ALTERNATIVE", days: null, stoneTypeId: "st2" },
    });
    expect(parseLeadAnswer({ answer: "ALTERNATIVE", stoneTypeId: "" })).toEqual({
      ok: true,
      value: { answer: "ALTERNATIVE", days: null, stoneTypeId: null },
    });
    expect(parseLeadAnswer({ answer: "LEAD_TIME", days: " 14 " })).toEqual({
      ok: true,
      value: { answer: "LEAD_TIME", days: 14, stoneTypeId: null },
    });
  });
  it("мусор — ошибка, а не тихое усечение", () => {
    expect(parseLeadAnswer({ answer: "MAYBE" })).toEqual({ ok: false, error: "answer" });
    for (const d of ["", "0", "366", "1,5", "две", "-3"]) {
      expect(parseLeadAnswer({ answer: "LEAD_TIME", days: d })).toEqual({ ok: false, error: "days" });
    }
    expect(parseLeadAnswer({ answer: "ALTERNATIVE", stoneTypeId: "../x" })).toEqual({ ok: false, error: "stone" });
  });
});

describe("canAnswerLead", () => {
  const base = { kind: "REQUEST" as const, status: "NEW" as const, createdBy: { role: "PARTNER" } };
  it("заявка партнёра (объём / бронь / срок), открытая", () => {
    expect(canAnswerLead(base)).toBe(true);
    expect(canAnswerLead({ ...base, kind: "RESERVE" })).toBe(true);
    expect(canAnswerLead({ ...base, kind: "LEAD_TIME", status: "CONTACTED" })).toBe(true);
  });
  it("закрытая, QR-клиент, интерес — нельзя", () => {
    expect(canAnswerLead({ ...base, status: "CLOSED" })).toBe(false);
    expect(canAnswerLead({ ...base, createdBy: null })).toBe(false);
    expect(canAnswerLead({ ...base, createdBy: { role: "MANAGER" } })).toBe(false);
    expect(canAnswerLead({ ...base, kind: "VIEW" })).toBe(false);
  });
});

describe("leadAnswerText — только слова менеджера, без остатков", () => {
  it("ru и uz", () => {
    expect(leadAnswerText({ answer: "AVAILABLE" })).toBe("Есть — менеджер бронирует для вас.");
    expect(leadAnswerText({ answer: "ALTERNATIVE", altName: "Emperador" })).toBe(
      "Нет в наличии — предлагаем похожий: Emperador.",
    );
    expect(leadAnswerText({ answer: "ALTERNATIVE" })).toBe("Нет в наличии.");
    expect(leadAnswerText({ answer: "LEAD_TIME", days: 14 })).toBe("Срок поставки — около 14 дней.");
    expect(leadAnswerText({ answer: "LEAD_TIME", days: null })).toBe("Срок поставки уточняется.");
    expect(leadAnswerText({ answer: "LEAD_TIME", days: 21 }, "uz")).toBe("Yetkazish muddati — taxminan 21 kun.");
  });
  it("ни в одном ответе нет количества плит / м²", () => {
    for (const a of ["AVAILABLE", "ALTERNATIVE"] as const) {
      for (const loc of ["ru", "uz"] as const) {
        const s = leadAnswerText({ answer: a, altName: "X" }, loc);
        expect(s).not.toMatch(/\d|м²|m²|плит|plita/);
      }
    }
  });
  it("уведомление дизайнеру — тот же текст", () => {
    expect(
      renderNotification({ kind: "LEAD_ANSWER", params: { stone: "Оникс", answer: "ALTERNATIVE", alt: "Травертин" } }, "ru"),
    ).toBe("Ответ по заявке — Оникс: Нет в наличии — предлагаем похожий: Травертин.");
  });
});

describe("partnerLeadState — ответ", () => {
  const base = { kind: "REQUEST" as const, status: "CONTACTED" as const, closeReason: null, reservation: null };
  it("ответ виден дизайнеру вместо «Менеджер связался»", () => {
    expect(partnerLeadState({ ...base, answer: "AVAILABLE" })).toEqual({ kind: "answered", answer: "AVAILABLE", days: null });
    expect(partnerLeadState({ ...base, answer: "LEAD_TIME", answerDays: 30 })).toEqual({
      kind: "answered",
      answer: "LEAD_TIME",
      days: 30,
    });
    expect(partnerLeadState(base)).toEqual({ kind: "contacted" });
  });
  it("бронь по заявке объёма важнее ответа", () => {
    const until = new Date("2026-12-20T10:00:00Z");
    expect(
      partnerLeadState({ ...base, status: "CLOSED", answer: "AVAILABLE", reservation: { status: "ACTIVE", expiresAt: until } }),
    ).toEqual({ kind: "reserved", until });
  });
  it("запрос брони: отказ и «уже занят» важнее ответа", () => {
    const r = { ...base, kind: "RESERVE" as const };
    expect(partnerLeadState({ ...r, status: "CLOSED", closeReason: "нет", answer: "AVAILABLE" })).toEqual({
      kind: "declined",
      reason: "нет",
    });
    expect(partnerLeadState({ ...r, unitFree: false, answer: "AVAILABLE" })).toEqual({ kind: "occupied" });
  });
});

describe("leadsPageWhere — «Мои партнёры» и «Ждут ответа»", () => {
  it("скрыты только чужие партнёры с действующим менеджером", () => {
    expect(mineScopeWhere("m1")).toEqual({
      NOT: {
        createdBy: {
          role: "PARTNER",
          partnerManagerId: { not: "m1" },
          partnerManager: { isActive: true, role: { in: ["MANAGER", "OWNER"] } },
        },
      },
    });
    expect(leadsPageWhere({ cursor: null, mineScopeManagerId: "m1", awaiting: true })).toEqual({
      AND: [{ kind: { notIn: ["VIEW", "TEXTURE_DOWNLOAD"] } }, mineScopeWhere("m1"), AWAITING_ANSWER_WHERE],
    });
    expect(AWAITING_ANSWER_WHERE).toEqual({ status: "CONTACTED", answeredAt: null, createdBy: { role: "PARTNER" } });
  });
});

function mkAnswerDb(lead: Record<string, unknown> | null, opts: { alt?: unknown; count?: number } = {}) {
  const updateMany = vi.fn(async (_a: unknown) => ({ count: opts.count ?? 1 }));
  const audit = vi.fn(async (_a: unknown) => ({}));
  const tx = {
    lead: { findUnique: vi.fn(async () => lead), updateMany },
    stoneType: { findUnique: vi.fn(async () => opts.alt ?? null) },
    auditLog: { create: audit },
  };
  const db = { $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)) };
  return { db, updateMany, audit, tx };
}

describe("answerLead", () => {
  const LEAD = {
    id: "L1",
    kind: "REQUEST",
    status: "NEW",
    stoneTypeId: "st1",
    createdById: "p1",
    answer: null,
    answerDays: null,
    answerStoneTypeId: null,
    createdBy: { role: "PARTNER" },
  };
  const NOW = new Date("2026-12-17T08:00:00Z");

  it("«Есть»: ответ записан, NEW → CONTACTED за этим менеджером, аудит", async () => {
    const { db, updateMany, audit } = mkAnswerDb(LEAD);
    const r = await answerLead(db as never, {
      id: "L1",
      managerId: "m1",
      input: { answer: "AVAILABLE", days: null, stoneTypeId: null },
      now: NOW,
    });
    expect(r).toEqual({ id: "L1", partnerId: "p1", changed: true });
    expect(updateMany.mock.calls[0][0]).toEqual({
      where: { id: "L1", status: { not: "CLOSED" } },
      data: {
        answer: "AVAILABLE",
        answerDays: null,
        answerStoneTypeId: null,
        answeredAt: NOW,
        assignedManagerId: "m1",
        status: "CONTACTED",
      },
    });
    expect((audit.mock.calls[0][0] as { data: { payload: unknown } }).data.payload).toMatchObject({
      kind: "lead.answer",
      answer: "AVAILABLE",
      to: "CONTACTED",
    });
  });

  it("тот же ответ второй раз (двойной тап) — ничего не пишет", async () => {
    const { db, updateMany } = mkAnswerDb({ ...LEAD, status: "CONTACTED", answer: "LEAD_TIME", answerDays: 14 });
    const r = await answerLead(db as never, {
      id: "L1",
      managerId: "m1",
      input: { answer: "LEAD_TIME", days: 14, stoneTypeId: null },
    });
    expect(r.changed).toBe(false);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("смена ответа в работе статус не трогает", async () => {
    const { db, updateMany } = mkAnswerDb(
      { ...LEAD, status: "CONTACTED", answer: "LEAD_TIME", answerDays: 14 },
      { alt: { id: "st2", isArchived: false } },
    );
    await answerLead(db as never, {
      id: "L1",
      managerId: "m1",
      input: { answer: "ALTERNATIVE", days: null, stoneTypeId: "st2" },
    });
    const data = (updateMany.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data.status).toBeUndefined();
    expect(data).toMatchObject({ answer: "ALTERNATIVE", answerStoneTypeId: "st2", answerDays: null });
  });

  it("отказы: нет заявки, не партнёр, интерес, закрыта, похожий = тот же / архив, гонка закрытия", async () => {
    const input = { answer: "AVAILABLE" as const, days: null, stoneTypeId: null };
    const cases: Array<[Record<string, unknown> | null, string, { alt?: unknown; count?: number }?, string?]> = [
      [null, "notfound"],
      [{ ...LEAD, createdBy: null, createdById: null }, "notfound"],
      [{ ...LEAD, kind: "VIEW" }, "notfound"],
      [{ ...LEAD, status: "CLOSED" }, "closed"],
      [LEAD, "stone", {}, "st1"],
      [LEAD, "stone", { alt: { id: "st9", isArchived: true } }, "st9"],
      [LEAD, "closed", { count: 0 }],
    ];
    for (const [lead, code, opts, alt] of cases) {
      const { db } = mkAnswerDb(lead, opts);
      await expect(
        answerLead(db as never, {
          id: "L1",
          managerId: "m1",
          input: alt ? { answer: "ALTERNATIVE", days: null, stoneTypeId: alt } : input,
        }),
      ).rejects.toEqual(new LeadAnswerError(code as never));
    }
  });
});

describe("notifyLeadAnswerSafe — ответ уходит дизайнеру", () => {
  const lead = (over: Record<string, unknown> = {}) => ({
    id: "L1",
    answer: "ALTERNATIVE",
    answerDays: null,
    answeredAt: new Date(),
    stoneCode: null,
    stoneType: { name: "Оникс", code: "ONX-AAAAA" },
    answerStoneType: { name: "Травертин" },
    createdById: "p1",
    createdBy: { role: "PARTNER", isActive: true, telegramId: "777", locale: "ru" },
    ...over,
  });
  const mk = (l: unknown, created = [{ id: "n1", userId: "p1" }]) => {
    const createManyAndReturn = vi.fn(async (_a: unknown) => created);
    return {
      db: { lead: { findUnique: vi.fn(async () => l) }, notification: { createManyAndReturn } },
      createManyAndReturn,
    };
  };

  it("в приложение (колокольчик) и в Telegram партнёра — без количеств", async () => {
    const { db, createManyAndReturn } = mk(lead());
    const send = vi.fn(async (_c: string, _t: string) => ({ ok: true as const, messageId: 1 }));
    expect(await notifyLeadAnswerSafe(db as never, send, "L1")).toEqual({ inApp: 1, telegram: true });
    const arg = createManyAndReturn.mock.calls[0][0] as { data: Array<Record<string, unknown>> };
    expect(arg.data[0]).toMatchObject({
      userId: "p1",
      kind: "LEAD_ANSWER",
      href: "/moi-zayavki",
      dedupeKey: "lead-answer:L1:ALTERNATIVE::Травертин",
      params: { stone: "Оникс", answer: "ALTERNATIVE", days: null, alt: "Травертин" },
    });
    expect(send.mock.calls[0][0]).toBe("777");
    expect(send.mock.calls[0][1]).toContain("Оникс: Нет в наличии — предлагаем похожий: Травертин.");
  });

  it("повтор того же ответа (строка уже была) — Telegram второй раз не шлём", async () => {
    const { db } = mk(lead(), []);
    const send = vi.fn();
    expect(await notifyLeadAnswerSafe(db as never, send as never, "L1")).toEqual({ inApp: 0, telegram: false });
    expect(send).not.toHaveBeenCalled();
  });

  it("без Telegram — только в приложение; QR-заявка / нет ответа — ничего", async () => {
    const a = mk(lead({ createdBy: { role: "PARTNER", isActive: true, telegramId: null, locale: "ru" } }));
    const send = vi.fn();
    expect(await notifyLeadAnswerSafe(a.db as never, send as never, "L1")).toEqual({ inApp: 1, telegram: false });
    expect(send).not.toHaveBeenCalled();
    for (const l of [lead({ createdById: null, createdBy: null }), lead({ answer: null })]) {
      const b = mk(l);
      expect(await notifyLeadAnswerSafe(b.db as never, send as never, "L1")).toEqual({ inApp: 0, telegram: false });
      expect(b.createManyAndReturn).not.toHaveBeenCalled();
    }
  });
});
