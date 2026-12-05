// Telegram-бот на языке ПОЛУЧАТЕЛЯ (User.locale): ответы бота, задания
// складчикам, уведомления менеджерам/владельцу, выбор языка (/til, кнопки),
// чат без привязки — оба языка. Реального Telegram и БД нет: всё на моках.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TgUpdate } from "@/lib/telegram";
import { handleUpdate, resolveImageDocument, stoneCodeReply, type WebhookDeps } from "@/lib/telegram-webhook";
import {
  LANG_PICKER_TEXT,
  isLangCommand,
  languageKeyboard,
  parseLangCallback,
  tgLocationsShortUz,
  tgText,
} from "@/lib/telegram-i18n";
import { buildTaskText, createAndDispatchPhotoRequest, type PhotoRequestDeps } from "@/lib/photo-requests";
import {
  buildShipmentTaskText,
  notifyWarehouseOfShipment,
  type ShipmentNotifyDeps,
  type ShipmentNotifyRecord,
} from "@/lib/shipment-telegram-notify";
import { overdueText, summaryText, tomorrowText, type ReminderDebt } from "@/lib/debt-reminders";
import { formatPartnerLeadNotification, notifyPartnerLeadSafe } from "@/lib/partners";
import { claimedFooter, formatLeadNotification, handleLeadClaimCallback, leadClaimKeyboard } from "@/lib/public-lead";
import { formatLowStockMessage } from "@/lib/min-stock";
import { formatBotTop } from "@/lib/ai-search";
import { roleLabel } from "@/lib/role-labels";

const CYRILLIC = /[Ѐ-ӿ]/;
/** Intl ru-RU разделяет разряды неразрывным пробелом — в сравнениях обычный. */
const sp = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");

// ───────────────────────── webhook: моки ─────────────────────────

const sendMessage = vi.fn();
const userFindFirst = vi.fn();
const userFindMany = vi.fn();
const userFindUnique = vi.fn();
const userUpdate = vi.fn();
const prFindMany = vi.fn();
const answerCallbackQuery = vi.fn();
const handleCallbackQuery = vi.fn();

function deps(over: Partial<WebhookDeps> = {}): WebhookDeps {
  return {
    db: {
      user: {
        findMany: (a: unknown) => userFindMany(a),
        update: (a: unknown) => userUpdate(a),
        findFirst: (a: unknown) => userFindFirst(a),
        findUnique: (a: unknown) => userFindUnique(a),
      },
      telegramAccessRequest: { upsert: async () => ({}) },
      photoRequest: {
        findFirst: async () => null,
        findMany: (a: unknown) => prFindMany(a),
        update: async () => ({}),
      },
      photoDispatch: { findFirst: async () => null },
      photo: { create: async () => ({}) },
    },
    sendMessage: (...a: unknown[]) => sendMessage(...a),
    signMagicLinkToken: async () => "TOKEN",
    appBaseUrl: "https://onyx.test",
    separateSlabWithPhoto: async () => "slab1",
    claimTelegramUpdate: async () => "claimed",
    releaseTelegramUpdate: async () => true,
    answerCallbackQuery: (...a: unknown[]) => answerCallbackQuery(...a),
    handleCallbackQuery: (cq: unknown) => handleCallbackQuery(cq),
    ...over,
  } as unknown as WebhookDeps;
}

let nextUpdateId = 100;
function text(t: string, chatId = 555): TgUpdate {
  return {
    update_id: nextUpdateId++,
    message: { message_id: 1, from: { id: chatId }, chat: { id: chatId }, text: t },
  };
}
function photo(chatId = 555): TgUpdate {
  return {
    update_id: nextUpdateId++,
    message: {
      message_id: 2,
      from: { id: chatId },
      chat: { id: chatId },
      photo: [{ file_id: "f1", file_unique_id: "u1", width: 10, height: 10 }],
    },
  };
}
function contact(phone: string, chatId = 555): TgUpdate {
  return {
    update_id: nextUpdateId++,
    message: {
      message_id: 3,
      from: { id: chatId },
      chat: { id: chatId },
      contact: { phone_number: phone, first_name: "Ali", user_id: chatId },
    },
  };
}
function button(data: string, fromId = 555): TgUpdate {
  return {
    update_id: nextUpdateId++,
    callback_query: {
      id: "cq1",
      from: { id: fromId },
      data,
      message: { message_id: 9, chat: { id: fromId }, text: LANG_PICKER_TEXT },
    },
  };
}

const sent = () => sendMessage.mock.calls.map((c) => c[1] as string);

beforeEach(() => {
  for (const f of [sendMessage, userFindFirst, userFindMany, userFindUnique, userUpdate, prFindMany, answerCallbackQuery, handleCallbackQuery]) {
    f.mockReset();
  }
  sendMessage.mockResolvedValue(undefined);
  userFindFirst.mockResolvedValue(null);
  userFindMany.mockResolvedValue([]);
  userFindUnique.mockResolvedValue(null);
  userUpdate.mockResolvedValue({});
  prFindMany.mockResolvedValue([]);
});

// ───────────────────────── чат без привязки ─────────────────────────

describe("чат не привязан — оба языка одним сообщением", () => {
  it("/start: сначала русский, пустая строка, потом узбекский; кнопка контакта на обоих", async () => {
    await handleUpdate(text("/start"), deps());
    expect(sendMessage).toHaveBeenCalledTimes(1);
    const [, body, opts] = sendMessage.mock.calls[0];
    const [ru, uz] = (body as string).split("\n\nOnyx bot — akkauntni ulash.");
    expect(ru.startsWith("Onyx bot — привязка аккаунта.")).toBe(true);
    expect(uz).toBeDefined();
    expect(CYRILLIC.test(uz)).toBe(false);
    expect((body as string).indexOf("Поделиться номером")).toBeLessThan(
      (body as string).indexOf("Raqamni yuborish"),
    );
    expect(opts.reply_markup.keyboard[0][0]).toEqual({
      text: "📱 Поделиться номером · Raqamni yuborish",
      request_contact: true,
    });
  });

  it("неизвестный номер → заявка: «Заявка на доступ отправлена…» + узбекский", async () => {
    await handleUpdate(contact("998900000000"), deps());
    expect(sent()).toEqual([
      "Заявка на доступ отправлена. Как только владелец её одобрит, доступ откроется и вы получите сообщение.\n\n" +
        "Kirish uchun ariza yuborildi. Egasi tasdiqlashi bilan kirish ochiladi va sizga xabar keladi.",
    ]);
  });

  it("tgText(null): одинаковый текст не дублируется", () => {
    expect(tgText(null, () => "OK")).toBe("OK");
  });
});

// ───────────────────────── привязанный сотрудник ─────────────────────────

describe("привязанный сотрудник — на его языке", () => {
  it("uz: подсказка и кнопки на узбекском, без кириллицы", async () => {
    userFindFirst.mockResolvedValue({ id: "w1", role: "WAREHOUSE", locale: "uz" });
    await handleUpdate(text("salom"), deps());
    const [, body, opts] = sendMessage.mock.calls[0];
    expect(body).toContain("Onyx bot: topshiriq bo‘yicha foto yuboring");
    expect(body).toContain("/til — bot tili (o‘zbekcha / ruscha).");
    expect(CYRILLIC.test(body as string)).toBe(false);
    expect(opts.reply_markup.inline_keyboard[0].map((b: { text: string }) => b.text)).toEqual([
      "📖 Katalog",
      "📦 Omborni ochish",
    ]);
  });

  it("ru (по умолчанию): русская подсказка без узбекского хвоста", async () => {
    userFindFirst.mockResolvedValue({ id: "w1", role: "WAREHOUSE", locale: "ru" });
    await handleUpdate(text("привет"), deps());
    expect(sent()[0]).toContain("Onyx bot: отправьте фото по заданию");
    expect(sent()[0]).toContain("/til — язык бота (русский / узбекский).");
    expect(sent()[0]).not.toContain("topshiriq");
  });

  it("uz: /login — ссылка с узбекским текстом", async () => {
    userFindFirst.mockResolvedValue({ id: "w1", role: "WAREHOUSE", locale: "uz" });
    await handleUpdate(text("/login"), deps());
    expect(sent()[0]).toBe(
      "Kirish havolasi (2 daqiqa amal qiladi):\nhttps://onyx.test/login/tg?token=TOKEN\nBu havolani hech kimga yubormang.",
    );
  });

  it("uz: фото по заданию — «Foto saqlandi», менеджеру — на ЕГО языке", async () => {
    userFindFirst.mockResolvedValue({ id: "w1", role: "WAREHOUSE", locale: "uz" });
    prFindMany.mockResolvedValue([
      {
        id: "r1",
        status: "PENDING",
        managerId: "m1",
        batchId: "b1",
        slabId: null,
        batchPatternId: null,
        batch: { stoneTypeId: "st1", stoneType: null },
        batchLocation: { block: "A", landmark: "2" },
      },
    ]);
    userFindUnique.mockResolvedValue({ telegramId: "777", locale: "ru" });
    await handleUpdate(photo(), deps());
    expect(sent()).toEqual(["✅ Foto saqlandi, rahmat.", "📷 Фото готово: камень."]);
    expect(userFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({ select: { telegramId: true, locale: true } }),
    );

    sendMessage.mockClear();
    userFindUnique.mockResolvedValue({ telegramId: "777", locale: "uz" });
    await handleUpdate(photo(), deps());
    expect(sent()[1]).toBe("📷 Foto tayyor: tosh.");
  });

  it("uz: HEIC-файл — отказ на узбекском", () => {
    const r = resolveImageDocument({ file_id: "x", file_unique_id: "ux", mime_type: "image/heic" }, "uz");
    expect(r.ok).toBe(false);
    expect(!r.ok && CYRILLIC.test(r.reply)).toBe(false);
    expect(!r.ok && r.reply).toContain("HEIC/HEIF formati");
  });

  it("uz: карточка по коду — подписи «Holati» / «Joyi»", () => {
    const t = stoneCodeReply(
      {
        code: "ONX-7K3QD",
        kind: "BATCH",
        kindLabel: "Partiya",
        stoneTypeId: "st1",
        title: "Travertin",
        availability: "bo‘sh 3 plita",
        location: "Blok A1 · mo‘ljal 2",
      },
      "https://onyx.test",
      "uz",
    );
    expect(t).toContain("Holati: bo‘sh 3 plita");
    expect(t).toContain("Joyi: Blok A1 · mo‘ljal 2");
    expect(CYRILLIC.test(t)).toBe(false);
  });

  it("uz: локации кратко (как formatLocationsShort)", () => {
    expect(tgLocationsShortUz([])).toBe("joyi ko‘rsatilmagan");
    expect(tgLocationsShortUz([{ block: "A1", landmark: "2", slabsHere: 3 }])).toBe("Blok A1 · mo‘ljal 2");
    expect(
      tgLocationsShortUz([
        { block: "A1", landmark: "2", slabsHere: 3 },
        { block: "B3", landmark: "", slabsHere: null },
      ]),
    ).toBe("Blok A1·2, B3");
  });
});

// ───────────────────────── выбор языка ─────────────────────────

describe("выбор языка: привязка, /til, кнопки", () => {
  it("после привязки по номеру — приветствие на языке сотрудника и кнопки языка", async () => {
    userFindMany.mockResolvedValue([
      { id: "u1", name: "Ali", phone: "+998901234567", telegramId: null, locale: "uz" },
    ]);
    await handleUpdate(contact("998901234567"), deps());
    expect(userFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ select: expect.objectContaining({ locale: true }) }),
    );
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(sent()[0]).toBe("Siz ro‘yxatdan o‘tdingiz, Ali. Endi foto so‘rovlar shu yerga keladi.");
    expect(sendMessage.mock.calls[1][1]).toBe("Tilni tanlang / Выберите язык");
    expect(sendMessage.mock.calls[1][2]).toEqual({ reply_markup: languageKeyboard() });
    expect(languageKeyboard().inline_keyboard[0]).toEqual([
      { text: "O‘zbekcha", callback_data: "lang:uz" },
      { text: "Русский", callback_data: "lang:ru" },
    ]);
  });

  it("/til и /lang — те же кнопки (только привязанному)", async () => {
    userFindFirst.mockResolvedValue({ id: "u1", role: "MANAGER", locale: "ru" });
    for (const cmd of ["/til", "/lang", "/til@OnyxSkladBot"]) {
      sendMessage.mockClear();
      await handleUpdate(text(cmd), deps());
      expect(sendMessage).toHaveBeenCalledTimes(1);
      expect(sendMessage.mock.calls[0][1]).toBe(LANG_PICKER_TEXT);
      expect(sendMessage.mock.calls[0][2]).toEqual({ reply_markup: languageKeyboard() });
    }
    expect(isLangCommand("/tilfoo")).toBe(false);
  });

  it("/til в непривязанном чате — подсказка на обоих языках, без кнопок", async () => {
    await handleUpdate(text("/til"), deps());
    expect(sent()).toEqual(["Сначала привяжите номер: /start.\n\nAvval raqamni ulang: /start."]);
    expect(sendMessage.mock.calls[0][2]).toBeUndefined();
  });

  it("кнопка «O‘zbekcha» — сохраняет User.locale своего аккаунта и подтверждает по-узбекски", async () => {
    userFindFirst.mockResolvedValue({ id: "u1", role: "WAREHOUSE", locale: "ru" });
    await handleUpdate(button("lang:uz"), deps());
    expect(userFindFirst).toHaveBeenCalledWith({
      where: { telegramId: "555", isActive: true },
      select: { id: true, role: true, locale: true },
    });
    expect(userUpdate).toHaveBeenCalledTimes(1);
    expect(userUpdate).toHaveBeenCalledWith({ where: { id: "u1" }, data: { locale: "uz" } });
    expect(answerCallbackQuery).toHaveBeenCalledWith("cq1", "Bot tili: o‘zbekcha.", false);
    expect(sendMessage).toHaveBeenCalledWith(555, "Bot tili: o‘zbekcha.");
    expect(handleCallbackQuery).not.toHaveBeenCalled();
  });

  it("кнопка «Русский» — подтверждение по-русски", async () => {
    userFindFirst.mockResolvedValue({ id: "u1", role: "WAREHOUSE", locale: "uz" });
    await handleUpdate(button("lang:ru"), deps());
    expect(userUpdate).toHaveBeenCalledWith({ where: { id: "u1" }, data: { locale: "ru" } });
    expect(sent()).toEqual(["Язык бота: русский."]);
  });

  it("чужой (непривязанный) Telegram — ничего не сохраняется", async () => {
    userFindFirst.mockResolvedValue(null);
    await handleUpdate(button("lang:uz", 999), deps());
    expect(userUpdate).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
    expect(answerCallbackQuery).toHaveBeenCalledWith(
      "cq1",
      "Сначала привяжите номер: /start.\n\nAvval raqamni ulang: /start.",
      true,
    );
  });

  it("подделанные данные кнопки — отказ, ничего не сохраняется", async () => {
    userFindFirst.mockResolvedValue({ id: "u1", role: "WAREHOUSE", locale: "ru" });
    for (const data of ["lang:en", "lang:", "lang:uz;DROP", "lang:UZ", "lang:ru "]) {
      await handleUpdate(button(data), deps());
    }
    expect(userUpdate).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
    expect(answerCallbackQuery).toHaveBeenCalledTimes(5);
    expect(answerCallbackQuery.mock.calls[0]).toEqual(["cq1", "Неизвестный язык.", true]);
    expect(handleCallbackQuery).not.toHaveBeenCalled();
  });

  it("кнопка заявки (lc:…) по-прежнему уходит обработчику заявок", async () => {
    await handleUpdate(button("lc:lead1"), deps());
    expect(handleCallbackQuery).toHaveBeenCalledTimes(1);
    expect(userUpdate).not.toHaveBeenCalled();
  });

  it("parseLangCallback: только точные lang:ru / lang:uz", () => {
    expect(parseLangCallback("lang:ru")).toBe("ru");
    expect(parseLangCallback("lang:uz")).toBe("uz");
    expect(parseLangCallback("lang:xx")).toBe("invalid");
    expect(parseLangCallback("lc:1")).toBeNull();
    expect(parseLangCallback(undefined)).toBeNull();
  });
});

// ───────────────────────── задания складчикам ─────────────────────────

describe("фото-задание — каждому складчику на его языке", () => {
  it("buildTaskText uz: без кириллицы, блок/ориентир по-узбекски", () => {
    const t = buildTaskText("Travertin", { block: "A", landmark: "2" }, "tez", "uz");
    expect(t).toBe(
      "📷 Topshiriq: Travertin toshini suratga oling. Blok A · mo‘ljal 2.\n" +
        "Izoh: tez\n" +
        "Fotoni shu xabarga javob (reply) qilib yuboring.",
    );
    expect(buildTaskText("Travertin", null, null, "uz")).toContain("Joyi ko‘rsatilmagan.");
  });

  it("рассылка: uz-складчику — по-узбекски, ru-складчику — по-русски", async () => {
    const send = vi.fn(async () => ({ ok: true as const, messageId: 1 }));
    const d = {
      db: {
        batch: {
          findUnique: async () => ({
            id: "b1",
            stoneType: { name: "Travertin" },
            locations: [{ id: "l1", block: "A", landmark: "2" }],
          }),
        },
        photoRequest: { create: async () => ({ id: "pr1" }) },
        user: {
          findMany: vi.fn(async () => [
            { id: "w1", telegramId: "111", name: "Ali", phone: "+998901111111", locale: "uz" },
            { id: "w2", telegramId: "222", name: "Иван", phone: "+998902222222", locale: "ru" },
          ]),
        },
        photoDispatch: { upsert: async () => ({}) },
        auditLog: { create: async () => ({}) },
      },
      sendMessage: send,
    } as unknown as PhotoRequestDeps;
    await createAndDispatchPhotoRequest({ managerId: "m1", batchId: "b1", batchLocationId: "l1" }, d);
    expect(d.db.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ select: expect.objectContaining({ locale: true }) }),
    );
    const calls = send.mock.calls as unknown as [string, string][];
    expect(calls[0][0]).toBe("111");
    expect(calls[0][1]).toContain("📷 Topshiriq: Travertin toshini suratga oling.");
    expect(CYRILLIC.test(calls[0][1])).toBe(false);
    expect(calls[1][0]).toBe("222");
    expect(calls[1][1]).toContain("📷 Задача: сфотографируйте камень Travertin.");
  });
});

describe("задача на отгрузку — каждому складчику на его языке", () => {
  const SHIP: ShipmentNotifyRecord = {
    id: "sh1",
    kind: "SAMPLE",
    cancelledAt: null,
    completedAt: null,
    note: null,
    client: { name: "Timur" },
    manager: { name: "Aziz" },
    lines: [
      {
        targetType: "BATCH_VOLUME",
        locationSnapshot: null,
        qtyOrderedSlabs: 2,
        qtyOrderedAreaM2: 5.5,
        slab: null,
        piece: null,
        batch: { stoneType: { name: "Travertin" } },
      },
    ],
  };

  it("buildShipmentTaskText uz", () => {
    const t = buildShipmentTaskText(SHIP, "uz");
    expect(t).toBe(
      [
        "📦 Topshiriq: jo‘natish (NAMUNA)",
        "Nima: Travertin · 2 plita / 5.5 m²",
        "Qayerda: joyi ko‘rsatilmagan",
        "Kimga: Timur",
        "Rasmiylashtirdi: Aziz",
        "«Jo‘natmalar» bo‘limini oching va topshirishni tasdiqlang.",
      ].join("\n"),
    );
  });

  it("рассылка по языку получателя", async () => {
    const send = vi.fn(async () => ({ ok: true as const, messageId: 1 }));
    const d = {
      db: {
        shipment: { findUnique: async () => SHIP },
        user: {
          findMany: async () => [
            { id: "w1", telegramId: "111", name: "Ali", phone: "+998901111111", locale: "uz" },
            { id: "w2", telegramId: "222", name: "Иван", phone: "+998902222222", locale: null },
          ],
        },
        mutationReceipt: { findUnique: async () => null, create: async () => ({}), update: async () => ({}) },
        auditLog: { create: async () => ({}) },
      },
      sendMessage: send,
    } as unknown as ShipmentNotifyDeps;
    await notifyWarehouseOfShipment("sh1", {}, d);
    const calls = send.mock.calls as unknown as [string, string][];
    expect(calls[0][1]).toContain("📦 Topshiriq: jo‘natish (NAMUNA)");
    expect(calls[1][1]).toContain("📦 Задача: отгрузка (ОБРАЗЕЦ)");
  });
});

// ───────────────────────── долги, остаток, заявки ─────────────────────────

describe("напоминания о долгах — на языке получателя", () => {
  const debt: ReminderDebt = {
    id: "d1",
    amount: "1500000",
    repaidAmount: null,
    currency: "UZS",
    dueDate: new Date("2026-10-25T18:59:59.999Z"),
    remindedDueAt: null,
    overdueRemindDay: 0,
    customerName: "Timur",
    soldAt: new Date("2026-10-21T10:00:00+05:00"),
    manager: { id: "m1", name: "Aziz", telegramId: "100", locale: "uz" },
  };

  it("uz: «Ertaga muddat», сумма в so‘m, без кириллицы", () => {
    const t = sp(tomorrowText(debt, "https://onyx.test", "uz"));
    expect(t.split("\n")[0]).toBe("Ertaga muddat: Timur, 1 500 000 so‘m, sotuv 21.10");
    expect(CYRILLIC.test(t)).toBe(false);
    const o = sp(overdueText(debt, 7, "https://onyx.test", "uz"));
    expect(o.split("\n").slice(0, 2)).toEqual(["Muddati 7 kun o‘tdi: Timur, 1 500 000 so‘m", "sotuv 21.10 · menejer Aziz"]);
    const s = summaryText([debt], new Date("2026-11-02T09:00:00+05:00"), "https://onyx.test", "uz");
    expect(s).toContain("Qarzlar, 02.11");
    expect(s).toContain("Top-5 (so‘m):");
    expect(CYRILLIC.test(s)).toBe(false);
  });

  it("ru — как было", () => {
    expect(sp(tomorrowText(debt, "https://onyx.test")).split("\n")[0]).toBe(
      "Завтра срок: Timur, 1 500 000 сум, продажа 21.10",
    );
  });
});

describe("остаток ниже порога — владельцу на его языке", () => {
  it("uz", () => {
    expect(formatLowStockMessage("Travertin", { slabs: 4, areaM2: 10 }, { qty: 10, unit: "SLABS" }, "uz")).toBe(
      "Travertin: 4 plita qoldi (chegara 10)",
    );
    expect(formatLowStockMessage("Travertin", { slabs: 4, areaM2: 10 }, { qty: 10, unit: "SLABS" })).toBe(
      "Travertin: осталось 4 плиты (порог 10)",
    );
  });
});

describe("заявка/интерес партнёра — менеджеру на его языке", () => {
  const base = {
    partnerName: "Aziz",
    partnerType: "FOREMAN" as const,
    stoneName: "Travertin",
    stoneCode: "ONX-7K3QD",
    requestedSlabs: 10,
    requestedAreaM2: null,
    siteText: "Olmazor",
    dueDate: null,
    note: "tez",
    contact: null,
    partnerPhone: "+998901234567",
    free: { slabs: 3, areaM2: 12.5 },
  };

  it("uz-текст без кириллицы", () => {
    const t = formatPartnerLeadNotification({ ...base, kind: "REQUEST" }, "uz");
    expect(t).toBe(
      [
        "Hamkor arizasi: Travertin ONX-7K3QD, 10 plita",
        "Hamkor: Aziz (prorab)",
        "Telefon: +998901234567",
        "Hozir bo‘sh: 3 plita · 12,5 m² — so‘ralgandan kam",
        "Obyekt: Olmazor",
        "Izoh: tez",
      ].join("\n"),
    );
    expect(CYRILLIC.test(formatPartnerLeadNotification({ ...base, kind: "VIEW" }, "uz"))).toBe(false);
  });

  it("рассылка: текст и кнопка «Menejer bog‘landi» на языке менеджера", async () => {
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
          stoneCode: "ONX-7K3QD",
          createdBy: { name: "Aziz", role: "PARTNER", partnerType: "DESIGNER", phone: null },
          stoneType: { name: "Travertin", code: "ONX-AAAAA" },
        })),
      },
      user: {
        findUnique: vi.fn(async () => ({ partnerManager: null })),
        findMany: vi.fn(async () => [
          { telegramId: "1", locale: "uz" },
          { telegramId: "2", locale: "ru" },
        ]),
      },
    };
    const send = vi.fn<(chat: string, text: string, opts?: unknown) => Promise<never>>(async () => ({ ok: true }) as never);
    expect(await notifyPartnerLeadSafe(db as never, send, "L1")).toBe(2);
    expect(send.mock.calls[0][1]).toContain("Hamkor arizasi: Travertin ONX-7K3QD, 3 plita");
    expect(JSON.stringify(send.mock.calls[0][2])).toContain("Menejer bog‘landi");
    expect(send.mock.calls[1][1]).toContain("Заявка партнёра: Travertin ONX-7K3QD, 3 плит");
    expect(JSON.stringify(send.mock.calls[1][2])).toContain("Менеджер связался");
  });
});

describe("заявка клиента (QR) и «Менеджер связался»", () => {
  it("текст и кнопка по-узбекски", () => {
    const t = formatLeadNotification(
      { stoneName: "Travertin", code: "ONX-7K3QD", clientName: "Aziz", phone: "+998", comment: "oshxona" },
      "uz",
    );
    expect(t).toBe("Yangi ariza: Travertin ONX-7K3QD, Aziz +998\nIzoh: oshxona\nManba: QR / katalog");
    expect(leadClaimKeyboard("L1", "uz").inline_keyboard[0][0].text).toBe("Menejer bog‘landi");
    expect(claimedFooter("Aziz", "uz")).toBe("Oldi: Aziz");
  });

  it("ответ нажавшему — на его языке; непривязанному — на обоих", async () => {
    const answer = vi.fn(async () => true);
    const edit = vi.fn(async () => true);
    const db = {
      user: {
        findFirst: vi.fn(async (a: { where: { telegramId: string } }) =>
          a.where.telegramId === "111" ? { id: "u1", name: "Aziz", role: "PARTNER", locale: "uz" } : null,
        ),
        findMany: vi.fn(async () => []),
      },
    };
    await handleLeadClaimCallback({ id: "cq", from: { id: 111 }, data: "lc:lead1" }, { db: db as never, answer, edit });
    expect(answer).toHaveBeenLastCalledWith("cq", "Arizalarni menejerlar va egasi oladi.", true);
    await handleLeadClaimCallback({ id: "cq", from: { id: 222 }, data: "lc:lead1" }, { db: db as never, answer, edit });
    expect(answer).toHaveBeenLastCalledWith(
      "cq",
      "Заявки берут менеджеры и владелец.\n\nArizalarni menejerlar va egasi oladi.",
      true,
    );
  });
});

describe("доступ из «Сотрудников» и ИИ-поиск", () => {
  it("одобрение: оба языка, роль на каждом языке", () => {
    const t = tgText(null, (m, l) => m.accessApproved(roleLabel("WAREHOUSE", l)));
    const [ru, uz] = t.split("\n\n");
    expect(ru).toBe(`Доступ открыт. Ваша роль: ${roleLabel("WAREHOUSE")}. Задачи и фотозапросы будут приходить сюда.`);
    expect(uz).toBe(`Kirish ochildi. Rolingiz: ${roleLabel("WAREHOUSE", "uz")}. Topshiriqlar va foto so‘rovlar shu yerga keladi.`);
    expect(CYRILLIC.test(uz)).toBe(false);
  });

  it("/naiti — ответ поиска по-узбекски", () => {
    const t = formatBotTop({ items: [], aiOk: true, params: new URLSearchParams() }, "https://x", "text", "uz");
    expect(t).toBe("So‘rov bo‘yicha topildi:\nHech narsa topilmadi. Katalog: https://x/katalog");
  });
});
