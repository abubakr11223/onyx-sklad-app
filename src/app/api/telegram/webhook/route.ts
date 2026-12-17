// Telegram webhook route (TG-A). setWebhook'da berilgan maxfiy satr
// `x-telegram-bot-api-secret-token` sarlavhasida keladi — uni timing-safe
// solishtiramiz (auth.ts naqshi). Auth o'tsa update handler chaqiriladi va
// DOIM 200 qaytadi (Telegram qayta urmasligi uchun). Auth xatosi → 401.
import { askDirectorAi } from "@/lib/director-ai";
import { botAiSearchReply } from "@/lib/ai-search";
import { readPhotoBytes } from "@/lib/traits-store";
import { signMagicLinkToken } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  answerCallbackQuery,
  downloadFile,
  editMessageText,
  getFile,
  sendMessage,
} from "@/lib/telegram";
import { putPhotoBlob } from "@/lib/photo-blob";
import { persistBotPhoto } from "@/lib/telegram-photo-copy";
import type { TgUpdate } from "@/lib/telegram";
import { handleUpdate } from "@/lib/telegram-webhook";
import { loadStoneCodeCard } from "@/lib/stone-code";
import { publicBaseUrl } from "@/lib/qr";
import { handleLeadClaimCallback } from "@/lib/public-lead";
import { handleStaffChangeCallback } from "@/lib/bot-changes";
import { telegramOutbox } from "@/lib/director-bot";
import { separateSlabWithPhoto } from "@/lib/slab-separation";
import { notifyPhotoReadySafe } from "@/lib/notify-events";
import {
  claimTelegramUpdateId,
  releaseTelegramUpdateId,
} from "@/lib/telegram-update-receipt";

export const dynamic = "force-dynamic";

/**
 * Doimiy vaqtli satr solishtirish (auth.ts'dagi bilan bir xil naqsh).
 * Uzunlik farqi ham hisobga olinadi; birinchi farqda chiqib ketmaydi.
 */
function timingSafeEqual(a: string, b: string): boolean {
  const aBytes = new TextEncoder().encode(a);
  const bBytes = new TextEncoder().encode(b);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < aBytes.length; i++) {
    diff |= aBytes[i] ^ (i < bBytes.length ? bBytes[i] : 0);
  }
  return diff === 0;
}

/** Sarlavha maxfiy satri to'g'ri kelsa true. Secret o'rnatilmagan → false (fail-closed). */
function isAuthorized(req: Request): boolean {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expected || expected.length === 0) {
    console.warn("[telegram-webhook] TELEGRAM_WEBHOOK_SECRET o'rnatilmagan — rad etildi.");
    return false;
  }
  const got = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  return timingSafeEqual(got, expected);
}

export async function POST(req: Request) {
  if (!isAuthorized(req)) {
    return new Response("unauthorized", { status: 401 });
  }

  let update: TgUpdate;
  try {
    update = (await req.json()) as TgUpdate;
  } catch {
    return new Response("bad request", { status: 400 });
  }

  // Auth o'tdi — nima bo'lsa ham 200 qaytamiz (handler o'zi xatolarni yutadi).
  // SK-4b: magic-link imzolovchisi + bazaviy URL inyeksiya qilinadi.
  await handleUpdate(update, {
    db,
    sendMessage,
    signMagicLinkToken,
    appBaseUrl: process.env.APP_BASE_URL ?? "",
    // Аудит ТЗ №7 #1 + W10-B — Slab+Photo.SLAB bitta TX (batch-lock + guard §3).
    separateSlabWithPhoto: (input, photo) =>
      separateSlabWithPhoto(input, photo),
    // Фото по запросу — менеджеру в приложение (колокольчик).
    notifyPhotoReady: (requestId) => notifyPhotoReadySafe(db, requestId),
    // W9-D — update_id receipt (TelegramWebhookReceipt); replay = no-op.
    claimTelegramUpdate: (updateId) => claimTelegramUpdateId(updateId),
    // W10-B — domain fail → release claim (retry ishlasin).
    releaseTelegramUpdate: (updateId) => releaseTelegramUpdateId(updateId),
    // ТЗ №20 G (§8.4) — код камня → сводка (наличие из общих помощников).
    // Подписи карточки — на языке сотрудника, приславшего код.
    lookupStoneCode: (code, locale) => loadStoneCodeCard(db, code, locale),
    // T-14 — настраиваемая роль сотрудника для проверок прав в боте.
    loadRoleDefinition: async (userId) =>
      (
        await db.user.findUnique({
          where: { id: userId },
          select: { roleDefinition: { select: { baseRole: true, overrides: true, isArchived: true } } },
        })
      )?.roleDefinition ?? null,
    stoneCodeBaseUrl: publicBaseUrl(),
    // Правка 33 — ИИ-помощник директора (только чтение), только при DIRECTOR_AI=1.
    askDirector: process.env.DIRECTOR_AI === "1" ? (q) => askDirectorAi(db, q) : undefined,
    // ТЗ №20 K (§12.4) — /naiti: ИИ-поиск, топ-5 с наличием и ссылками.
    aiSearch: (input, locale) =>
      botAiSearchReply(db, input, publicBaseUrl(), { downloadPhoto: readPhotoBytes }, locale),
    // ТЗ №20 H (§9.2) — «Менеджер связался»: первый нажавший берёт заявку.
    // Бот директора — зав. складом подтверждает/отклоняет изменение склада («bc:…»).
    handleCallbackQuery: async (cq) =>
      (await handleStaffChangeCallback(cq, { db, outbox: telegramOutbox() })) ||
      handleLeadClaimCallback(cq, {
        db,
        answer: (id, text, alert) => answerCallbackQuery(id, text, alert),
        edit: (chatId, messageId, text) => editMessageText(chatId, messageId, text),
      }),
    // Кнопки языка «O‘zbekcha» / «Русский» — подтверждение нажатия.
    answerCallbackQuery: (id, text, alert) => answerCallbackQuery(id, text, alert),
    // Bot rasmi — o'z omborimizga (bot o'chirilsa ham qoladi); yiqilsa file_id.
    persistPhoto: (fileId, pathPrefix) =>
      persistBotPhoto(fileId, pathPrefix, { getFile, downloadFile, putPhotoBlob }),
  });
  return Response.json({ ok: true });
}
