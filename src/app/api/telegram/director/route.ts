// Правка 33 — отдельный бот директора (@Onyxdirbot, «ONYX | Управление»).
// Основной бот сотрудников (/api/telegram/webhook) не затрагивается.
//
// Доступ — только владелец (роль OWNER): узнаём по Telegram id, привязанному
// в системе, или по номеру телефона (кнопка «Поделиться номером»).
// Ответы — ИИ-помощник только для чтения (src/lib/director-ai.ts).
// Env: DIRECTOR_BOT_TOKEN, DIRECTOR_BOT_SECRET (заголовок вебхука). Нет — 401.
import { after } from "next/server";
import { db } from "@/lib/db";
import { askDirectorAi } from "@/lib/director-ai";
import { normalizePhone, phonesEqual } from "@/lib/telegram-webhook";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type DirUpdate = {
  update_id?: number;
  message?: {
    chat: { id: number; type?: string };
    from?: { id: number };
    text?: string;
    contact?: { phone_number: string; user_id?: number };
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
  "Спросите обычным текстом, например:\n• Сколько продали сегодня?\n• Кто должен больше всех?\n• Сколько осталось Statuario?\n• Сколько новых заявок?";

async function handle(update: DirUpdate): Promise<void> {
  const msg = update.message;
  if (!msg || !msg.from || msg.chat.type && msg.chat.type !== "private") return;
  const chatId = msg.chat.id;
  const tgId = String(msg.from.id);

  let owner = await db.user.findFirst({
    where: { telegramId: tgId, isActive: true, role: "OWNER" },
    select: { id: true, name: true },
  });

  // Номер телефона → владелец с этим номером (только свой контакт).
  if (!owner && msg.contact) {
    if (msg.contact.user_id !== undefined && msg.contact.user_id !== msg.from.id) {
      await say(chatId, "Отправьте, пожалуйста, свой номер — кнопкой ниже.", ASK_CONTACT);
      return;
    }
    const wanted = normalizePhone(msg.contact.phone_number);
    const owners = await db.user.findMany({
      where: { isActive: true, role: "OWNER", phone: { not: null } },
      select: { id: true, name: true, phone: true, telegramId: true },
    });
    const match = owners.find((u) => phonesEqual(u.phone, wanted));
    if (match && (!match.telegramId || match.telegramId === tgId)) {
      if (!match.telegramId) await db.user.update({ where: { id: match.id }, data: { telegramId: tgId } });
      owner = { id: match.id, name: match.name };
      await say(chatId, `Здравствуйте, ${match.name}! Доступ открыт.\n\n${HELP}`, {
        reply_markup: { remove_keyboard: true },
      });
      return;
    }
    await say(chatId, "Этот бот только для директора компании. Доступ не найден.", {
      reply_markup: { remove_keyboard: true },
    });
    return;
  }

  if (!owner) {
    await say(chatId, "Это бот директора Onyx. Чтобы войти, поделитесь номером телефона.", ASK_CONTACT);
    return;
  }

  const text = (msg.text ?? "").trim();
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
