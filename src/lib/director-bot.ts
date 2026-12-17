// Бот директора (@Onyxdirbot): кто директор + отправка сообщений этим ботом.
//
// Директор — владелец (роль OWNER) или номер из DIRECTOR_BOT_PHONES, или ник
// из DIRECTOR_BOT_USERNAMES. Узнаём по Telegram id, привязанному в системе,
// по номеру, сохранённому при «Поделиться номером», или по нику.
// Логика та же, что была в /api/telegram/director (вынесена, чтобы кнопки
// подтверждения проверяли нажавшего теми же правилами).
import type { PrismaClient } from "@prisma/client";
import { normalizePhone, phonesEqual } from "@/lib/telegram-webhook";
import type { TgInlineKeyboardMarkup } from "@/lib/telegram";

export type Director = {
  /** Telegram id (строкой) — личность для «один человек = одно подтверждение». */
  tgId: string;
  /** Аккаунт в системе (если есть). */
  userId: string | null;
  name: string;
};

type Db = Pick<PrismaClient, "user" | "appConfig">;

export function directorPhones(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.DIRECTOR_BOT_PHONES ?? "")
    .split(",")
    .map((p) => normalizePhone(p))
    .filter(Boolean);
}

export function directorUsernames(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.DIRECTOR_BOT_USERNAMES ?? "")
    .split(",")
    .map((u) => u.trim().replace(/^@/, "").toLowerCase())
    .filter(Boolean);
}

/** Аккаунт пользуется ботом директора: владелец или номер из списка. */
export function isDirectorAccount(u: { role: string; phone: string | null }, phones = directorPhones()): boolean {
  return u.role === "OWNER" || phones.some((p) => phonesEqual(u.phone, p));
}

export const directorPhoneKey = (tgId: string) => `director-bot:tg:${tgId}`;
const seenKey = (tgId: string) => `director-bot:seen:${tgId}`;

type TgFrom = { id: number; username?: string; first_name?: string; last_name?: string };

function displayName(from: TgFrom): string {
  const full = [from.first_name, from.last_name].filter(Boolean).join(" ").trim();
  return full || (from.username ? `@${from.username}` : `id ${from.id}`);
}

/** Директор по Telegram-отправителю или null. Ничего не пишет. */
export async function findDirector(db: Db, from: TgFrom): Promise<Director | null> {
  const tgId = String(from.id);
  const phones = directorPhones();
  const linked = await db.user.findMany({
    where: { telegramId: tgId, isActive: true },
    select: { id: true, name: true, role: true, phone: true },
  });
  const acc = linked.find((u) => isDirectorAccount(u, phones));
  if (acc) return { tgId, userId: acc.id, name: acc.name };
  const saved = await db.appConfig.findUnique({ where: { key: directorPhoneKey(tgId) }, select: { value: true } });
  if (saved && phones.some((p) => phonesEqual(saved.value, p))) return { tgId, userId: null, name: displayName(from) };
  const uname = from.username?.toLowerCase();
  if (uname && directorUsernames().includes(uname)) return { tgId, userId: null, name: displayName(from) };
  return null;
}

/**
 * Запомнить, что этот директор пишет боту (chat id = tg id в личке). Нужно,
 * чтобы второму директору можно было отправить запрос на подтверждение.
 */
export async function rememberDirector(db: Db, d: Director, username?: string): Promise<void> {
  const value = JSON.stringify({ name: d.name, userId: d.userId, username: username ?? null });
  await db.appConfig.upsert({
    where: { key: seenKey(d.tgId) },
    create: { key: seenKey(d.tgId), value },
    update: { value },
  });
}

/** Все директора, которым бот может написать (проверены по текущему списку доступа). */
export async function knownDirectors(db: Db): Promise<Director[]> {
  const phones = directorPhones();
  const out = new Map<string, Director>();
  const users = await db.user.findMany({
    where: { isActive: true, telegramId: { not: null } },
    select: { id: true, name: true, role: true, phone: true, telegramId: true },
  });
  for (const u of users) {
    if (u.telegramId && isDirectorAccount(u, phones)) out.set(u.telegramId, { tgId: u.telegramId, userId: u.id, name: u.name });
  }
  const seen = await db.appConfig.findMany({ where: { key: { startsWith: "director-bot:seen:" } }, select: { key: true, value: true } });
  for (const s of seen) {
    const tgId = s.key.slice("director-bot:seen:".length);
    if (out.has(tgId) || !/^\d+$/.test(tgId)) continue;
    let info: { name?: string; username?: string | null } = {};
    try {
      info = JSON.parse(s.value) as typeof info;
    } catch {
      continue;
    }
    // Повторная проверка: человека могли убрать из списка доступа.
    const d = await findDirector(db, { id: Number(tgId), username: info.username ?? undefined, first_name: info.name });
    if (d) out.set(tgId, { ...d, name: info.name || d.name });
  }
  return [...out.values()];
}

// ───────────────────────── Отправка ─────────────────────────

export type BotName = "director" | "staff";

/** Отправка/правка сообщений двумя ботами. В тестах — подмена. */
export interface BotOutbox {
  send(bot: BotName, chatId: string | number, text: string, markup?: TgInlineKeyboardMarkup): Promise<number | null>;
  /** markup не передан — кнопки снимаются. */
  edit(bot: BotName, chatId: string | number, messageId: number, text: string, markup?: TgInlineKeyboardMarkup): Promise<void>;
  answer(bot: BotName, callbackId: string, text: string, alert?: boolean): Promise<void>;
}

async function call(token: string | undefined, method: string, body: Record<string, unknown>): Promise<unknown> {
  if (!token) return null;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; result?: unknown } | null;
    return json?.ok ? json.result : null;
  } catch (e) {
    console.warn(`[director-bot] ${method}:`, e);
    return null;
  }
}

/**
 * Локальная проверка без Telegram (telegram.org недоступен): TELEGRAM_OUTBOX_LOG=1
 * пишет исходящие вызовы в лог вместо отправки. В production не включается.
 */
export function outboxLogEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.TELEGRAM_OUTBOX_LOG === "1" && env.NODE_ENV !== "production";
}

let fakeMessageId = 1000;

export function telegramOutbox(env: NodeJS.ProcessEnv = process.env): BotOutbox {
  const token = (bot: BotName) => (bot === "director" ? env.DIRECTOR_BOT_TOKEN : env.TELEGRAM_BOT_TOKEN);
  const log = outboxLogEnabled(env);
  const run = async (bot: BotName, method: string, body: Record<string, unknown>) => {
    if (log) {
      console.info(`[tg-outbox] ${bot}.${method} ${JSON.stringify(body)}`);
      return method === "sendMessage" ? { message_id: ++fakeMessageId } : true;
    }
    return call(token(bot), method, body);
  };
  return {
    async send(bot, chatId, text, markup) {
      const r = (await run(bot, "sendMessage", { chat_id: chatId, text, ...(markup ? { reply_markup: markup } : {}) })) as {
        message_id?: number;
      } | null;
      return r?.message_id ?? null;
    },
    async edit(bot, chatId, messageId, text, markup) {
      await run(bot, "editMessageText", { chat_id: chatId, message_id: messageId, text, reply_markup: markup ?? { inline_keyboard: [] } });
    },
    async answer(bot, callbackId, text, alert) {
      await run(bot, "answerCallbackQuery", { callback_query_id: callbackId, text: text.slice(0, 200), ...(alert ? { show_alert: true } : {}) });
    },
  };
}
