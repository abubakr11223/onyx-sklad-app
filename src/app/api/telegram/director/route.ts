// Правка 33 — отдельный бот директора (@Onyxdirbot, «ONYX | Управление»).
// Основной бот сотрудников (/api/telegram/webhook) не затрагивается.
//
// Доступ — только владелец (роль OWNER): узнаём по Telegram id, привязанному
// в системе, или по номеру телефона (кнопка «Поделиться номером»).
// Ответы — ИИ-помощник только для чтения (src/lib/director-ai.ts).
// Env: DIRECTOR_BOT_TOKEN, DIRECTOR_BOT_SECRET (заголовок вебхука). Нет — 401.
import { after } from "next/server";
import { db } from "@/lib/db";
import { askDirectorAi, transcribeVoice } from "@/lib/director-ai";
import { normalizePhone, phonesEqual } from "@/lib/telegram-webhook";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type DirUpdate = {
  update_id?: number;
  message?: {
    chat: { id: number; type?: string };
    from?: { id: number; username?: string };
    text?: string;
    contact?: { phone_number: string; user_id?: number };
    voice?: { file_id: string; duration?: number; mime_type?: string };
    audio?: { file_id: string; duration?: number; mime_type?: string };
  };
};

function timingSafeEqual(a: string, b: string): boolean {
  const aBytes = new TextEncoder().encode(a);
  const bBytes = new TextEncoder().encode(b);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < aBytes.length; i++) diff |= aBytes[i] ^ (i < bBytes.length ? bBytes[i] : 0);
  return diff === 0;
}

async function tg(method: string, body: Record<string, unknown>): Promise<void> {
  const token = process.env.DIRECTOR_BOT_TOKEN;
  if (!token) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    console.warn(`[director-bot] ${method}:`, e);
  }
}

/** Файл из Telegram (голосовое) — байты или null. До 20 МБ (лимит Bot API). */
async function downloadFile(fileId: string): Promise<Uint8Array | null> {
  const token = process.env.DIRECTOR_BOT_TOKEN;
  if (!token) return null;
  try {
    const meta = (await (
      await fetch(`https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`, {
        signal: AbortSignal.timeout(10_000),
      })
    ).json()) as { ok: boolean; result?: { file_path?: string } };
    const path = meta.ok ? meta.result?.file_path : undefined;
    if (!path) return null;
    const res = await fetch(`https://api.telegram.org/file/bot${token}/${path}`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch (e) {
    console.warn("[director-bot] downloadFile:", e);
    return null;
  }
}

const say = (chatId: number, text: string, extra: Record<string, unknown> = {}) =>
  tg("sendMessage", { chat_id: chatId, text, ...extra });

const ASK_CONTACT = {
  reply_markup: {
    keyboard: [[{ text: "📱 Поделиться номером", request_contact: true }]],
    resize_keyboard: true,
    one_time_keyboard: true,
  },
};

const HELP =
  "Спросите текстом или голосовым, например:\n• Сколько продали сегодня?\n• Кто должен больше всех?\n• Сколько осталось Statuario?\n• Сколько новых заявок?";

async function handle(update: DirUpdate): Promise<void> {
  const msg = update.message;
  if (!msg || !msg.from || msg.chat.type && msg.chat.type !== "private") return;
  const chatId = msg.chat.id;
  const tgId = String(msg.from.id);

  // Доступ: владелец (OWNER) или номера из DIRECTOR_BOT_PHONES (через запятую).
  const extraPhones = (process.env.DIRECTOR_BOT_PHONES ?? "")
    .split(",")
    .map((p) => normalizePhone(p))
    .filter(Boolean);
  const allowed = (u: { role: string; phone: string | null }) =>
    u.role === "OWNER" || extraPhones.some((p) => phonesEqual(u.phone, p));

  const linked = await db.user.findMany({
    where: { telegramId: tgId, isActive: true },
    select: { id: true, name: true, role: true, phone: true },
  });
  let owner: { id: string; name: string } | null = linked.find(allowed) ?? null;
  // Номер из списка без аккаунта в системе: запомнен при «Поделиться номером».
  const cfgKey = `director-bot:tg:${tgId}`;
  if (!owner) {
    const saved = await db.appConfig.findUnique({ where: { key: cfgKey }, select: { value: true } });
    if (saved && extraPhones.some((p) => phonesEqual(saved.value, p))) owner = { id: tgId, name: "" };
  }
  // Ник Telegram из DIRECTOR_BOT_USERNAMES (через запятую, без @, регистр не важен).
  const extraUsernames = (process.env.DIRECTOR_BOT_USERNAMES ?? "")
    .split(",")
    .map((u) => u.trim().replace(/^@/, "").toLowerCase())
    .filter(Boolean);
  const uname = msg.from.username?.toLowerCase();
  if (!owner && uname && extraUsernames.includes(uname)) owner = { id: tgId, name: "" };

  // Номер телефона → владелец с этим номером (только свой контакт).
  if (!owner && msg.contact) {
    if (msg.contact.user_id !== undefined && msg.contact.user_id !== msg.from.id) {
      await say(chatId, "Отправьте, пожалуйста, свой номер — кнопкой ниже.", ASK_CONTACT);
      return;
    }
    const wanted = normalizePhone(msg.contact.phone_number);
    const candidates = await db.user.findMany({
      where: { isActive: true, phone: { not: null } },
      select: { id: true, name: true, role: true, phone: true, telegramId: true },
    });
    const match = candidates.find((u) => phonesEqual(u.phone, wanted) && allowed(u));
    if (match && (!match.telegramId || match.telegramId === tgId)) {
      if (!match.telegramId) await db.user.update({ where: { id: match.id }, data: { telegramId: tgId } });
      owner = { id: match.id, name: match.name };
      await say(chatId, `Здравствуйте, ${match.name}! Доступ открыт.\n\n${HELP}`, {
        reply_markup: { remove_keyboard: true },
      });
      return;
    }
    if (extraPhones.some((p) => phonesEqual(wanted, p))) {
      await db.appConfig.upsert({
        where: { key: cfgKey },
        create: { key: cfgKey, value: wanted },
        update: { value: wanted },
      });
      await say(chatId, `Доступ открыт.\n\n${HELP}`, { reply_markup: { remove_keyboard: true } });
      return;
    }
    console.warn(`[director-bot] отказ: tg=${tgId} phone=${wanted}`);
    await say(chatId, `Этот бот только для директора компании. Номер +${wanted} не в списке доступа.`, {
      reply_markup: { remove_keyboard: true },
    });
    return;
  }

  if (!owner) {
    await say(chatId, "Это бот директора Onyx. Чтобы войти, поделитесь номером телефона.", ASK_CONTACT);
    return;
  }

  let text = (msg.text ?? "").trim();
  // Голосовое → расшифровка → обычный вопрос.
  const voice = msg.voice ?? msg.audio;
  if (!text && voice) {
    if ((voice.duration ?? 0) > 120) {
      await say(chatId, "Голосовое слишком длинное — до 2 минут, пожалуйста.");
      return;
    }
    await tg("sendChatAction", { chat_id: chatId, action: "typing" });
    const audio = await downloadFile(voice.file_id);
    const heard = audio ? await transcribeVoice(audio, voice.mime_type ?? "audio/ogg") : null;
    if (!heard) {
      await say(chatId, "Не получилось разобрать голосовое. Попробуйте ещё раз или напишите текстом.");
      return;
    }
    text = heard;
    await say(chatId, `🎤 «${heard}»`);
  }
  if (!text || text.startsWith("/")) {
    await say(chatId, HELP);
    return;
  }

  await tg("sendChatAction", { chat_id: chatId, action: "typing" });
  const answer = await askDirectorAi(db, text);
  await say(chatId, answer ?? "ИИ сейчас недоступен. Попробуйте через минуту.");
}

export async function POST(req: Request) {
  const expected = process.env.DIRECTOR_BOT_SECRET;
  const got = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (!expected || !process.env.DIRECTOR_BOT_TOKEN || !timingSafeEqual(got, expected)) {
    return new Response("unauthorized", { status: 401 });
  }
  let update: DirUpdate;
  try {
    update = (await req.json()) as DirUpdate;
  } catch {
    return new Response("bad request", { status: 400 });
  }
  // Сразу 200 (Telegram не повторит), ответ ИИ — после.
  after(async () => {
    try {
      await handle(update);
    } catch (e) {
      console.error("[director-bot] ошибка:", e);
    }
  });
  return new Response("ok");
}
