// Telegram webhook update handler'i (TG-A) — SOF va testlanadigan.
// db va sendMessage inyeksiya qilinadi (deps) — bu yerda import QILINMAYDI,
// route real bog'lamalarni uzatadi, testlar mock uzatadi.
//
// TG-A doirasi: /start onboarding + kontakt orqali telefon bog'lash.
// Fotozapros oqimi (TG-B) — bu yerda YO'Q.

import type {
  SendMessageOptions,
  SendResult,
  TgCallbackQuery,
  TgDocument,
  TgInlineKeyboardMarkup,
  TgReplyKeyboardMarkup,
  TgUpdate,
} from "@/lib/telegram";
import {
  DENY_ALL,
  capabilitiesForUser,
  type Capabilities,
  type RoleDefinitionLike,
} from "@/lib/permissions";
import type { SeparateSlabInput } from "@/lib/slab-separation";
import { normalizeStoneCode, type StoneCodeCard } from "@/lib/stone-code";
import { userLocale, type Locale } from "@/lib/i18n/locale";
import {
  LANG_PICKER_TEXT,
  chatLocaleOf,
  isLangCommand,
  languageKeyboard,
  parseLangCallback,
  tgMessages,
  tgText,
  type ChatLocale,
} from "@/lib/telegram-i18n";

// ───────────────────────── Document image format control ─────────────────────────
//
// Telegram image ikki yo'l bilan keladi: message.photo[] (siqilgan) yoki
// message.document (fayl / «Send as File»). Faqat photo[] ishlanganda skladchi
// fayl yuborsa jimlik — 3 hafta ko'rinmas bug. Qabul qoidalari:
//
//  • mime: jpeg / png / webp — brauzer + /api/photo contentTypeFromPath ko'rsatadi
//  • HEIC/HEIF: RAD — Chrome/Firefox desktop odatda ko'rsatmaydi; skladchiga
//    «Фото» qilib yuborish yoki JPEG/PNG ga aylantirish aytiladi
//  • size: 10 MiB — photo proksi serverless'da butun faylni buferlaydi; Bot API
//    getFile max 20 MB, lekin ombor surati uchun 10 MB yetarli va xavfsizroq
//  • storageKey = o'z omborimiz (deps.persistPhoto); yiqilsa — Telegram file_id

/** Brauzerda ishonchli ko'rinadigan rasm MIME'lari (document orqali). */
export const ACCEPTED_IMAGE_DOCUMENT_MIMES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
] as const;

const ACCEPTED_IMAGE_MIME_SET = new Set<string>(ACCEPTED_IMAGE_DOCUMENT_MIMES);

/** HEIC/HEIF — iPhone default; ko'p brauzerda render bo'lmaydi → rad. */
const HEIC_MIME_SET = new Set([
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
]);

/** Document (Send as File) maksimal hajm — bayt. Photo[] siqilgan, limit yo'q. */
export const MAX_IMAGE_DOCUMENT_BYTES = 10 * 1024 * 1024; // 10 MiB

/**
 * Incoming image resolution (photo[] yoki image document).
 * ok:true → file_id (storageKey); ok:false → worker'ga yuboriladigan javob.
 * null → rasm/hujjat yo'q (boshqa media yoki matn).
 */
export type ResolveImageResult =
  | { ok: true; fileId: string; source: "photo" | "document" }
  | { ok: false; reply: string };

/**
 * message.photo[] yoki rasm-document'dan file_id ajratadi.
 * Non-image document → rad matni. Pure — unit-test uchun export.
 */
export function resolveIncomingImage(
  message: NonNullable<TgUpdate["message"]>,
  locale: ChatLocale = "ru",
): ResolveImageResult | null {
  // 1) Siqilgan photo[] — Telegram o'sish tartibi, oxirgisi eng katta.
  if (Array.isArray(message.photo) && message.photo.length > 0) {
    const largest = message.photo[message.photo.length - 1]!;
    return { ok: true, fileId: largest.file_id, source: "photo" };
  }

  // 2) Document (Send as File).
  const doc = message.document;
  if (doc && typeof doc.file_id === "string" && doc.file_id.length > 0) {
    return resolveImageDocument(doc, locale);
  }

  return null;
}

/** Faqat document maydoni — mime + size + HEIC. Export unit-test. */
export function resolveImageDocument(
  doc: TgDocument,
  locale: ChatLocale = "ru",
): ResolveImageResult {
  const mime = (doc.mime_type ?? "").toLowerCase().trim();
  const name = (doc.file_name ?? "").toLowerCase();

  // HEIC: mime yoki kengaytma (ba'zi klientlar mime bermaydi).
  const looksHeic =
    HEIC_MIME_SET.has(mime) ||
    name.endsWith(".heic") ||
    name.endsWith(".heif");
  if (looksHeic) {
    return { ok: false, reply: tgText(locale, (m) => m.documentHeic) };
  }

  const looksAcceptedExt =
    name.endsWith(".jpg") ||
    name.endsWith(".jpeg") ||
    name.endsWith(".png") ||
    name.endsWith(".webp");
  const mimeOk = mime.length > 0 && ACCEPTED_IMAGE_MIME_SET.has(mime);
  // mime bo'sh bo'lsa (ba'zi Android klientlar) — faqat ishonchli kengaytma.
  if (!mimeOk && !(mime === "" && looksAcceptedExt)) {
    return { ok: false, reply: tgText(locale, (m) => m.documentNotImage) };
  }

  const size = typeof doc.file_size === "number" ? doc.file_size : undefined;
  if (size !== undefined && size > MAX_IMAGE_DOCUMENT_BYTES) {
    return {
      ok: false,
      reply: tgText(locale, (m) => m.documentTooLarge(MAX_IMAGE_DOCUMENT_MB)),
    };
  }

  return { ok: true, fileId: doc.file_id, source: "document" };
}

/**
 * Bot ishlata olmaydigan media (video, ovoz, sticker, …) uchun qisqa javob.
 * null → bunday media yo'q.
 */
export function unsupportedMediaReply(
  message: NonNullable<TgUpdate["message"]>,
  locale: ChatLocale = "ru",
): string | null {
  if (message.video || message.video_note) return tgText(locale, (m) => m.unsupportedVideo);
  if (message.voice || message.audio) return tgText(locale, (m) => m.unsupportedVoice);
  if (message.sticker) return tgText(locale, (m) => m.unsupportedSticker);
  if (message.animation) return tgText(locale, (m) => m.unsupportedAnimation);
  return null;
}

// ───────────────────────── Deps (inyeksiya) ─────────────────────────

// db'dan bizga faqat User bo'yicha 2 amal kerak. Prisma'ning to'liq tipini
// talab qilmaymiz — testlar oson mock qilishi uchun minimal shakl.
// Foto qabul qilish uchun kerakli PhotoRequest yozuvining minimal shakli.
// §4.1 L3 / §6.1 — ajratilgan Slab yaratish uchun batchId + batchLocation ham kerak.
interface PendingPhotoRequest {
  id: string;
  // §6.1 — zapros holati. Prisma `include` bilan birga barcha skalyar maydonlarni
  // (shu jumladan `status`) qaytaradi. Reply-to yopilgan (DONE/CANCELLED) zaprosga
  // tushganda yangi Slab yaratmaslik uchun kerak (aks holda cheksiz inventar drift).
  status: "PENDING" | "DONE" | "CANCELLED";
  managerId: string;
  batchId: string;
  slabId: string | null; // null = yangi ajratish; to'la = mavjud plitani QAYTA suratga olish
  batchPatternId: string | null; // ТЗ №3 — узор-подгруппа (не плита) uchun so'rov
  batch: { stoneTypeId: string; stoneType: { name: string } | null };
  // Tanlangan lokatsiya (bo'lsa) → yangi Slab shu blok/orientirni oladi va darhol
  // sotiladigan bo'ladi (needsCheck=false). Yo'q bo'lsa — «?» placeholder + needsCheck.
  batchLocation: { block: string; landmark: string } | null;
}

/** Kontakt bog'lash uchun minimal User qatori (telefon + mavjud TG). */
export type LinkUserRow = {
  id: string;
  name: string;
  phone: string | null;
  telegramId: string | null;
  /** Язык сотрудника (User.locale) — ответы бота на нём. */
  locale?: Locale | null;
};

/** Привязанный активный сотрудник этого чата (роль + язык). */
type ChatUser = { id: string; role: string; locale?: Locale | null };

export interface WebhookDeps {
  /**
   * Правка 33 — ИИ-помощник директора (только чтение). Свободный текст от
   * владельца → ответ модели; null → обычная подсказка. Нет зависимости → выключено.
   */
  askDirector?: (question: string) => Promise<string | null>;
  /**
   * Фото по запросу сохранено → менеджеру в приложение (колокольчик), с
   * Telegram или без. Route: notify-events.notifyPhotoReadySafe. Не задано
   * (тесты) — только Telegram.
   */
  notifyPhotoReady?(photoRequestId: string): Promise<unknown>;
  db: {
    user: {
      findMany(args: {
        where: { isActive: boolean; phone: { not: null } };
        select: { id: true; name: true; phone: true; telegramId: true; locale: true };
      }): Promise<LinkUserRow[]>;
      // Bog'lash (telegramId) yoki bot tilini saqlash (/til tugmalari → locale).
      update(args: {
        where: { id: string };
        data:
          | { telegramId: string | null; twoFactorEnabled?: boolean }
          | { locale: Locale };
      }): Promise<unknown>;
      // Foto oqimi (TG-B2): yuboruvchini telegramId bo'yicha topish.
      // W11-B: also used to find who currently holds a chat id (isActive any).
      findFirst(args: {
        where:
          | { telegramId: string; isActive: boolean }
          | { telegramId: string };
        select:
          | { id: true; role: true; locale: true }
          | { id: true; name: true; phone: true; telegramId: true; role: true };
      }): Promise<
        | { id: string; role: string; locale?: Locale | null }
        | {
            id: string;
            name: string;
            phone: string | null;
            telegramId: string | null;
            role: string;
          }
        | null
      >;
      // Menejerni xabardor qilish uchun telegramId'ni olish.
      findUnique(args: {
        where: { id: string };
        select: { telegramId: true; locale: true };
      }): Promise<{ telegramId: string | null; locale?: Locale | null } | null>;
    };
    // Onboarding — заявка на доступ через Telegram. Телефон не привязан ни к
    // одному аккаунту → создаём/обновляем PENDING-заявку (владелец одобрит в /accounts).
    // W11-B: ambiguous phone / reclaim also create PENDING so owner sees them.
    telegramAccessRequest: {
      upsert(args: {
        where: { telegramId: string };
        create: {
          telegramId: string;
          name: string | null;
          username: string | null;
          phone: string | null;
        };
        update: {
          name: string | null;
          username: string | null;
          phone: string | null;
          status: string;
        };
      }): Promise<unknown>;
    };
    photoRequest: {
      // §5.3 reply-to: AYNAN o'sha zapros (id). Status e'tiborga OLINMAYDI —
      // §6.1 bo'yicha bir zapros N plita to'playdi; yopilgani alohida rad etiladi.
      findFirst(args: {
        where: { id: string };
        include: {
          batch: {
            select: {
              stoneTypeId: true;
              stoneType: { select: { name: true } };
            };
          };
          batchLocation: { select: { block: true; landmark: true } };
        };
      }): Promise<PendingPhotoRequest | null>;
      // Bare-foto disambiguation: ochiq (PENDING) zaproslar (umumiy navbat yoki
      // shu skladchiga). 0 → yo'q; 1 → FIFO biriktir; 2+ → biriktirmay, reply so'ra.
      findMany(args: {
        where: {
          status: "PENDING";
          OR: Array<{ assigneeId: null } | { assigneeId: string }>;
        };
        orderBy?: { createdAt: "asc" };
        include: {
          batch: {
            select: {
              stoneTypeId: true;
              stoneType: { select: { name: true } };
            };
          };
          batchLocation: { select: { block: true; landmark: true } };
        };
      }): Promise<PendingPhotoRequest[]>;
      // ТЗ №3 — узор-запрос закрывается ОДНИМ фото (DONE).
      update(args: {
        where: { id: string };
        data: { status: "DONE"; completedAt: Date };
      }): Promise<unknown>;
    };
    // §5.3 — reply-to bo'yicha fotozaprosni topish: skladchi bot yuborgan vazifa
    // xabariga reply qilgan foto o'sha xabarning message_id'sini olib keladi.
    photoDispatch: {
      findFirst(args: {
        where: { chatId: string; messageId: number };
        select: { photoRequestId: true };
      }): Promise<{ photoRequestId: string } | null>;
    };
    photo: {
      create(args: {
        data: {
          storageKey: string;
          kind: "SLAB" | "SAMPLE";
          takenAt: Date;
          takenById: string;
          stoneTypeId: string;
          slabId: string | null;
          batchPatternId?: string | null;
          photoRequestId: string;
        };
      }): Promise<unknown>;
    };
  };
  // BUG-04: sendMessage endi SendResult qaytaradi (yetkazildi/xato). Webhook
  // oqimi natijani ISHLATMAYDI, shuning uchun void | SendResult — real klient
  // (SendResult) ham, testlar mock'i (undefined) ham mos keladi.
  sendMessage(
    chatId: number | string,
    text: string,
    opts?: SendMessageOptions,
  ): Promise<void | SendResult>;
  // SK-4b: Telegram magic-link login. Handler'ni hermetik saqlash uchun
  // imzolovchi va bazaviy URL inyeksiya qilinadi (route real, testlar mock).
  // signMagicLinkToken — auth.ts'dagi sof HMAC imzolovchisi (DB YO'Q).
  signMagicLinkToken(userId: string, expiresAtMs: number): Promise<string>;
  // appBaseUrl — magic-link URL'ining bazasi, masalan `https://onyx.example`.
  appBaseUrl: string;
  // §4.1 L3 / §6.1 — выделение «Плиты №N» (+ Photo.SLAB, W10-B atomik).
  // Транзакция с batch-lock'ом и guard'ом остатка §3 + photo.create bir TX
  // (slab-separation.separateSlabWithPhoto). Handler DI-чистый; route inject.
  // storageKey — persistPhoto natijasi (ombor nusxasi TX'dan OLDIN, tashqarida).
  separateSlabWithPhoto(
    input: SeparateSlabInput,
    photo: { storageKey: string; takenById: string },
  ): Promise<string>;
  /**
   * W9-D — claim update_id before domain work (TelegramWebhookReceipt).
   * Injected so unit tests can assert replay without a real DB.
   * Default in route: claimTelegramUpdateId from telegram-update-receipt.ts.
   *  • claimed      → process
   *  • already_seen → no-op (no second Photo/slab)
   *  • error        → process anyway (availability > silent drop; log upstream)
   */
  claimTelegramUpdate(
    updateId: number,
  ): Promise<"claimed" | "already_seen" | "error">;
  /**
   * W10-B — domain throw bo'lsa claim'ni olib tashlash (Telegram retry ishlasin).
   * Default: releaseTelegramUpdateId. Never throws.
   */
  releaseTelegramUpdate(updateId: number): Promise<boolean>;
  /**
   * ТЗ №20 G (§8.4) — сотрудник прислал код «ONX-7K3QD» → сводка камня.
   * Inject: route → stone-code.loadStoneCodeCard; тесты — mock. Необязателен:
   * без него код обрабатывается как обычный текст (подсказка).
   */
  lookupStoneCode?(code: string, locale?: Locale): Promise<StoneCodeCard | null>;
  /**
   * T-14 — настраиваемая роль сотрудника (null — только базовая). Не передано
   * (тесты, старые вызывающие) — права базовой роли, как до T-14.
   */
  loadRoleDefinition?(userId: string): Promise<RoleDefinitionLike | null>;
  /** База ссылки на карточку (PUBLIC_BASE_URL, lib/qr.publicBaseUrl). */
  stoneCodeBaseUrl?: string;
  /**
   * ТЗ №20 H (§9.2) — нажатие inline-кнопки («Менеджер связался» под
   * уведомлением о заявке). Inject: route → public-lead.handleLeadClaimCallback.
   * Без него callback_query молча игнорируется (как раньше).
   */
  handleCallbackQuery?(cq: TgCallbackQuery): Promise<unknown>;
  /**
   * Ответ на нажатие кнопки языка («O‘zbekcha» / «Русский»): убирает «часики»
   * и показывает подтверждение. Inject: route → answerCallbackQuery. Без него
   * язык всё равно сохраняется и приходит сообщение-подтверждение.
   */
  answerCallbackQuery?(
    callbackQueryId: string,
    text: string,
    showAlert?: boolean,
  ): Promise<unknown>;
  /**
   * ТЗ №20 K (§12.4) — `/naiti` текст или фото с подписью `/naiti` → топ-5
   * камней с наличием и ссылками. Inject: route → ai-search. Без него
   * команда отвечает подсказкой.
   */
  aiSearch?(
    input: { text: string } | { photoFileId: string },
    locale?: Locale,
  ): Promise<string>;
  /**
   * Bot rasmini O'Z omborimizga ko'chirish (bot o'chirilsa ham rasm qolsin).
   * Qaytaradi: Photo.storageKey — ombor kaliti yoki (ko'chirib bo'lmasa)
   * file_id. Inject: route → telegram-photo-copy.persistBotPhoto. Berilmagan
   * (testlar, eski chaqiruvchilar) — eskicha file_id.
   */
  persistPhoto?(fileId: string, pathPrefix: string): Promise<string>;
}

// ───────────────────────── Matnlar (ru/uz) ─────────────────────────
//
// Matnlar — src/i18n/telegram.ts; til — QABUL QILUVCHINIKI (User.locale).
// Chat hali bog'lanmagan (locale = null) → ikki til bitta xabarda (ru, keyin uz).

const MAX_IMAGE_DOCUMENT_MB = Math.floor(MAX_IMAGE_DOCUMENT_BYTES / (1024 * 1024));

/** Две отдельные кнопки под сообщением: «Каталог» и «Открыть склад». */
export function quickLinksKeyboard(
  baseUrl: string,
  locale: Locale = "ru",
): TgInlineKeyboardMarkup {
  const base = baseUrl.replace(/\/+$/, "");
  const m = tgMessages(locale);
  return {
    inline_keyboard: [
      [
        { text: m.katalogButton, url: `${base}/katalog` },
        { text: m.openWarehouseButton, web_app: { url: `${base}/tg` } },
      ],
    ],
  };
}

/** Ответ бота по коду: название, наличие, локация, ссылка. Export — unit-test. */
export function stoneCodeReply(
  card: StoneCodeCard,
  baseUrl: string,
  locale: Locale = "ru",
): string {
  const base = baseUrl.replace(/\/+$/, "");
  const m = tgMessages(locale);
  return [
    `${card.title}`,
    `${card.kindLabel} · ${card.code}`,
    m.codeAvailability(card.availability),
    m.codeLocation(card.location),
    `${base}/k/${card.code}`,
  ].join("\n");
}

/** Bare-foto 2+ PENDING ro'yxati (batch/tosh nomi + lokatsiya). Export — unit-test. */
export function buildPhotoAmbiguousMessage(
  pending: Array<{
    batch: { stoneType: { name: string } | null };
    batchLocation: { block: string; landmark: string } | null;
  }>,
  locale: ChatLocale = "ru",
): string {
  return tgText(locale, (m) => {
    const lines = pending.map((r, i) => {
      const name = r.batch.stoneType?.name ?? m.stoneFallback;
      const loc = r.batchLocation
        ? m.photoAmbiguousLocation(r.batchLocation.block, r.batchLocation.landmark)
        : m.photoAmbiguousNoLocation;
      return `${i + 1}) ${name} — ${loc}`;
    });
    return [m.photoAmbiguousHeader, ...lines].join("\n");
  });
}

// Бой камня (фото, контур ИИ, замеры) — только в панели, раздел «Разбить».
// Бот на «бой»/«singan» и /singan отвечает одной строкой со ссылкой.
const brokenStoneMoved = (appBaseUrl: string, locale: ChatLocale) =>
  tgText(locale, (m) =>
    appBaseUrl
      ? m.brokenMovedTo(`${appBaseUrl.replace(/\/+$/, "")}/razbit`)
      : m.brokenMoved,
  );

// request_contact klaviaturasi — telefonni bir tugma bilan ulashish.
// Chat bog'lanmagan → tugma ikki tilda («📱 Поделиться номером · Raqamni yuborish»).
function contactKeyboard(locale: ChatLocale): TgReplyKeyboardMarkup {
  const text = locale
    ? tgMessages(locale).contactButton
    : `${tgMessages("ru").contactButton} · ${tgMessages("uz").contactButton.replace(/^📱\s*/u, "")}`;
  return {
    keyboard: [[{ text, request_contact: true }]],
    one_time_keyboard: true,
    resize_keyboard: true,
  };
}

/** Bog'langandan keyin — tilni tanlash tugmalari (ikki tilda yozuv). */
async function sendLanguagePicker(chatId: number | string, deps: WebhookDeps): Promise<void> {
  await deps.sendMessage(chatId, LANG_PICKER_TEXT, { reply_markup: languageKeyboard() });
}

// ───────────────────────── Yordamchilar ─────────────────────────

/**
 * Telefon → faqat raqamlar + UZ milliy formatni xalqaro 998… ga keltirish.
 *
 *  • `+998 90 123-45-67` / `998901234567` / `(998) 90…` → `998901234567`
 *  • milliy 9 raqam `90 123 45 67` (Telegram ba'zan shunday) → `998901234567`
 *  • `00998…` → `998…`
 *
 * Ikki HAQIQIY turli raqam bir xil stringga tushmaydi (faqat format farqlari
 * birlashtiriladi). `90…` (9) va `99890…` (12) endi MOS — avval jim non-match
 * access-request yo'liga tashlardi («регистрация не работает»).
 */
export function normalizePhone(s: string | null | undefined): string {
  if (!s) return "";
  let d = s.replace(/\D+/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  // UZ mobile: 9 digits starting with 9 (90/91/93/94/95/97/98/99…)
  if (d.length === 9 && d.startsWith("9")) d = "998" + d;
  return d;
}

/** Ikki saqlangan/yuborilgan telefon bir xil shaxsga tegishlimi (normalize keyin). */
export function phonesEqual(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const na = normalizePhone(a);
  const nb = normalizePhone(b);
  return na.length > 0 && na === nb;
}

/**
 * `/start` buyrug'ini aniqlaydi. Birinchi so'z aynan `/start` yoki
 * `/start@BotName` bo'lsa true. `/startfoo` kabi yopishgan matnga tegmaydi.
 */
function isStartCommand(text: string): boolean {
  const first = text.trim().split(/\s+/)[0];
  return first === "/start" || first.startsWith("/start@");
}

/**
 * `/login` login niyatini aniqlaydi (SK-4b). Ikki shakl:
 *  - to'g'ridan `/login` yoki `/login@BotName`;
 *  - deep-link: `t.me/<bot>?start=login` → Telegram `/start login` yuboradi.
 * `/loginfoo` kabi yopishgan matnga tegmaydi.
 */
/**
 * Подпись к фото про бой камня? «singan» (латиница) или «бой» (кириллица) в
 * любом месте подписи, без учёта регистра. Такие фото не идут в фотозапрос.
 */
function isBrokenStoneCaption(caption: string): boolean {
  return /singan|бой/i.test(caption);
}

/**
 * `/singan` buyrug'ini aniqlaydi (isLoginCommand uslubi): birinchi so'z aynan
 * `/singan` yoki `/singan@BotName`. `/singanfoo` kabi yopishgan matnga tegmaydi.
 */
function isSinganCommand(text: string): boolean {
  const first = text.trim().split(/\s+/)[0];
  return first === "/singan" || first.startsWith("/singan@");
}

/** ТЗ №20 K — `/naiti …` (или `/naiti@BotName …`). Возвращает текст после команды или null. */
export function naitiCommandText(text: string | undefined): string | null {
  if (typeof text !== "string") return null;
  const m = /^\s*\/naiti(?:@\S+)?(?:\s+([\s\S]*))?$/i.exec(text);
  return m ? (m[1] ?? "").trim() : null;
}


/** `/katalog` (или `/catalog`, с @BotName) — открыть каталог. */
function isKatalogCommand(text: string): boolean {
  const first = text.trim().split(/\s+/)[0].toLowerCase();
  return ["/katalog", "/catalog"].some((c) => first === c || first.startsWith(`${c}@`));
}

function isLoginCommand(text: string): boolean {
  const parts = text.trim().split(/\s+/);
  const first = parts[0];
  if (first === "/login" || first.startsWith("/login@")) return true;
  if ((first === "/start" || first.startsWith("/start@")) && parts[1] === "login") {
    return true;
  }
  return false;
}

// ───────────────────────── Handler ─────────────────────────

/**
 * Bitta Telegram update'ini qayta ishlaydi. HECH QACHON throw qilmaydi —
 * webhook auth o'tgach doim 200 qaytishi kerak (aks holda Telegram cheksiz
 * qayta uradi). Ichki xatolar tutiladi va loglanadi.
 */
export async function handleUpdate(
  update: TgUpdate,
  deps: WebhookDeps,
): Promise<void> {
  // W9-D / W10-B — claim before domain; on domain failure RELEASE so Telegram
  // retry is not a permanent no-op (sharp edge: claim kept + TX rolled back
  // would drop the photo forever).
  let claimedUpdateId: number | null = null;
  try {
    // W9-D — update_id at-most-once. Telegram retries the same update when it
    // does not get a timely 200; without a claim, handlePhoto would
    // separateSlab + photo again (duplicate slabs / SAMPLE photos).
    // Claim BEFORE domain work. already_seen → full no-op. error → process
    // once (fail-open) so a receipt-table outage does not drop all updates.
    if (typeof update.update_id === "number") {
      const claim = await deps.claimTelegramUpdate(update.update_id);
      if (claim === "already_seen") return;
      if (claim === "claimed") claimedUpdateId = update.update_id;
    }

    // ТЗ №20 H — inline-кнопка. Повтор того же update_id уже отсечён claim'ом
    // выше; сам захват заявки и так атомарный (первый нажавший — один).
    // Кнопки языка (`lang:…`) — свои; остальные — обработчику заявок.
    if (update.callback_query) {
      const lang = parseLangCallback(update.callback_query.data);
      if (lang !== null) {
        await handleLangCallback(update.callback_query, lang, deps);
        return;
      }
      if (deps.handleCallbackQuery) await deps.handleCallbackQuery(update.callback_query);
      return;
    }

    const message = update.message ?? update.edited_message;
    if (!message) return; // boshqa update turlari — chat yo'q / e'tiborsiz.

    const chatId = message.chat.id;

    // 1) Kontakt ulashildi → telefon bo'yicha User topib bog'lash.
    //    (Kontakt tahrirlanmaydi — edited_message tekshiruvidan oldin xavfsiz.)
    if (message.contact) {
      await handleContact(
        message.contact,
        message.from?.id,
        chatId,
        deps,
        message.from?.username,
      );
      return;
    }

    // Kim yozyapti va qaysi tilda javob beramiz: bog'langan faol xodim → uning
    // tili (User.locale); bog'lanmagan chat → ikki til (null).
    const chatUser = await findChatUser(chatId, deps);
    const locale = chatLocaleOf(chatUser);

    // W2-T4 — edited_message KONTRAKTI: foto/hujjat tahriri qayta ishlanMAYDI.
    // Telegram tahrir uchun YANGI update_id beradi (update_id-claim ushlamaydi),
    // lekin chat+message_id o'sha-o'sha — qayta ishlash ikkinchi «Плита №N» va
    // ikkinchi Photo yaratadi (dublikat plita bug'i). DB'da chat+message_id
    // xaritasi saqlanmaydi (sxema o'zgarmaydi), shuning uchun race-siz yechim:
    // media'li tahrirni butunlay e'tiborsiz qoldirib, muloyim javob beramiz.
    // Matn tahrirlari (masalan /login) avvalgidek ishlanadi — yon ta'siri
    // idempotent, plita/foto yaratmaydi.
    if (!update.message && update.edited_message) {
      const editedHasMedia =
        (Array.isArray(message.photo) && message.photo.length > 0) ||
        message.document !== undefined;
      if (editedHasMedia) {
        await deps.sendMessage(chatId, tgText(locale, (m) => m.editedMediaIgnored));
        return;
      }
    }

    // 2) Rasm: photo[] YOKI image document — bitta resolve → bitta claim/attach yo'li.
    //    Document non-image / HEIC / oversized → darhol qisqa javob (jimlik YO'Q).
    const image = resolveIncomingImage(message, locale);
    if (image) {
      if (!image.ok) {
        await deps.sendMessage(chatId, image.reply);
        return;
      }
      // 2a0) ТЗ №20 K — фото с подписью /naiti → ИИ-поиск по фото.
      if (naitiCommandText(message.caption) !== null) {
        await handleNaiti(chatId, { photoFileId: image.fileId }, deps, chatUser, locale);
        return;
      }
      // 2a) Фото с подписью «бой»/«singan» — бой камня теперь в панели
      //     («Разбить»): отвечаем ссылкой. В фотозапрос такое фото НЕ идёт —
      //     как и раньше, когда эта подпись уводила в ИИ-обводку.
      if (
        typeof message.caption === "string" &&
        isBrokenStoneCaption(message.caption)
      ) {
        await deps.sendMessage(chatId, brokenStoneMoved(deps.appBaseUrl, locale));
        return;
      }
      // 2b) Fotozapros: PENDING claim + multi-pending 05ba2a3 + file_id storageKey.
      await handlePhoto(message, deps, image.fileId, chatUser, locale);
      return;
    }

    // 2c) Video / voice / sticker / GIF — qisqa rad (jimlik bug'ini yopish).
    const unsupported = unsupportedMediaReply(message, locale);
    if (unsupported) {
      await deps.sendMessage(chatId, unsupported);
      return;
    }

    // 2d) `/singan` — бой камня теперь в панели: одна строка со ссылкой.
    if (typeof message.text === "string" && isSinganCommand(message.text)) {
      await deps.sendMessage(chatId, brokenStoneMoved(deps.appBaseUrl, locale));
      return;
    }

    // 2d0) ТЗ №20 K (§12.4) — `/naiti текст` → топ-5 по ИИ-поиску.
    const naiti = naitiCommandText(message.text);
    if (naiti !== null) {
      if (!naiti) await deps.sendMessage(chatId, tgText(locale, (m) => m.naitiHelp));
      else await handleNaiti(chatId, { text: naiti }, deps, chatUser, locale);
      return;
    }

    // 2e) ТЗ №20 (§8.4) — /katalog → кнопки «Каталог» и «Открыть склад».
    if (typeof message.text === "string" && isKatalogCommand(message.text)) {
      await deps.sendMessage(chatId, tgText(locale, (m) => m.katalog), {
        reply_markup: quickLinksKeyboard(
          deps.stoneCodeBaseUrl || deps.appBaseUrl,
          locale ?? "ru",
        ),
      });
      return;
    }

    // 2f) `/til` (`/lang`) — tilni tanlash tugmalari. Faqat bog'langan xodim:
    //     til User.locale'ga yoziladi, bog'lanmagan chatda yozadigan joy yo'q.
    if (isLangCommand(message.text)) {
      if (!chatUser) {
        await deps.sendMessage(chatId, tgText(null, (m) => m.langNotLinked));
      } else {
        await sendLanguagePicker(chatId, deps);
      }
      return;
    }

    // 3) /login (yoki `/start login` deep-link) → magic-link yuborish.
    //    /start dan OLDIN tekshiriladi (chunki `/start login` ikkalasiga ham mos).
    if (typeof message.text === "string" && isLoginCommand(message.text)) {
      await handleLogin(chatId, deps, chatUser, locale);
      return;
    }

    // 3b) ТЗ №20 G (§8.4) — код камня «ONX-7K3QD» (или ссылка /k/ONX-…).
    //     Только с префиксом ONX: обычное слово из 5 букв кодом не считается.
    if (typeof message.text === "string" && deps.lookupStoneCode) {
      const code = normalizeStoneCode(message.text, { requirePrefix: true });
      if (code) {
        await handleStoneCode(chatId, code, deps, chatUser, locale);
        return;
      }
    }

    // 4) /start buyrug'i → kontakt so'rash klaviaturasi.
    if (typeof message.text === "string" && isStartCommand(message.text)) {
      await deps.sendMessage(chatId, tgText(locale, (m) => m.askContact), {
        reply_markup: contactKeyboard(locale),
      });
      return;
    }

    // 4b) Правка 33 — владелец пишет обычный вопрос → ИИ-помощник (только чтение).
    if (
      deps.askDirector &&
      chatUser?.role === "OWNER" &&
      typeof message.text === "string" &&
      message.text.trim() &&
      !message.text.trim().startsWith("/")
    ) {
      const answer = await deps.askDirector(message.text.trim()).catch((e: unknown) => {
        console.warn("[telegram] askDirector:", e);
        return null;
      });
      if (answer) {
        await deps.sendMessage(chatId, answer);
        return;
      }
    }

    // 5) Boshqa matn / noma'lum xabar — qisqa yo'riqnoma (jimlik YO'Q) +
    //    ТЗ №20 — те же две кнопки, чтобы каталог был под рукой.
    await deps.sendMessage(chatId, tgText(locale, (m) => m.unknownHelp), {
      reply_markup: quickLinksKeyboard(
        deps.stoneCodeBaseUrl || deps.appBaseUrl,
        locale ?? "ru",
      ),
    });
  } catch (err) {
    // W10-B — domain yiqilsa claim'ni bo'shat: Telegram qayta yuborsa qayta urinadi.
    // Success pathda claim qoladi (replay → already_seen).
    if (claimedUpdateId !== null) {
      try {
        await deps.releaseTelegramUpdate(claimedUpdateId);
      } catch (releaseErr) {
        console.error(
          "[telegram-webhook] releaseTelegramUpdate xatosi:",
          releaseErr,
        );
      }
    }
    // Webhook doim 200 qaytishi uchun xatoni yutamiz.
    console.error("[telegram-webhook] handleUpdate xatosi:", err);
  }
}

/** Shu chatga bog'langan FAOL xodim (rol + til) yoki null. */
/**
 * T-14 — права сотрудника в боте с учётом настраиваемой роли. Роль читается
 * отдельной зависимостью (findChatUser остаётся прежним — его форму используют
 * все ветки бота). Зависимости нет → базовая роль; сбой чтения → DENY_ALL.
 */
async function chatCapabilities(user: ChatUser, deps: WebhookDeps): Promise<Capabilities> {
  let roleDefinition: RoleDefinitionLike | null = null;
  try {
    roleDefinition = deps.loadRoleDefinition ? await deps.loadRoleDefinition(user.id) : null;
  } catch (e) {
    // Fail-closed: роль могла СНИМАТЬ права — без неё не даём ничего.
    console.warn("[telegram] роль сотрудника не прочитана — отказ:", e);
    return DENY_ALL;
  }
  return capabilitiesForUser({ role: user.role, roleDefinition });
}

async function findChatUser(
  chatId: number | string,
  deps: WebhookDeps,
): Promise<ChatUser | null> {
  const user = await deps.db.user.findFirst({
    where: { telegramId: String(chatId), isActive: true },
    select: { id: true, role: true, locale: true },
  });
  return (user as ChatUser | null) ?? null;
}

/**
 * Tugma «O‘zbekcha» / «Русский» (callback_data `lang:uz` / `lang:ru`).
 * Faqat bosgan odamning O'Z yozuvi o'zgaradi: from.id → bog'langan faol xodim.
 * Noto'g'ri data yoki bog'lanmagan odam → hech narsa yozilmaydi.
 */
async function handleLangCallback(
  cq: TgCallbackQuery,
  lang: Locale | "invalid",
  deps: WebhookDeps,
): Promise<void> {
  const answer = async (text: string, alert = false) => {
    if (deps.answerCallbackQuery) await deps.answerCallbackQuery(cq.id, text, alert);
  };
  const fromId = cq.from?.id;
  const user = typeof fromId === "number" ? await findChatUser(fromId, deps) : null;
  if (lang === "invalid") {
    await answer(tgText(chatLocaleOf(user), (m) => m.langUnknown), true);
    return;
  }
  if (!user || typeof fromId !== "number") {
    await answer(tgText(null, (m) => m.langNotLinked), true);
    return;
  }
  await deps.db.user.update({ where: { id: user.id }, data: { locale: lang } });
  const text = tgMessages(lang).langSaved;
  await answer(text);
  // Shaxsiy chat id = foydalanuvchi id — tasdiq aynan bosgan odamga boradi.
  await deps.sendMessage(fromId, text);
}

/**
 * ТЗ №20 G (§8.4) — сводка камня по коду. Только привязанный активный
 * сотрудник (печать QR / наличие и локации — не для партнёра, §15).
 */
/** ТЗ №20 K — `/naiti`: только сотрудникам (как поиск по коду). */
async function handleNaiti(
  chatId: number,
  input: { text: string } | { photoFileId: string },
  deps: WebhookDeps,
  user: ChatUser | null,
  locale: ChatLocale,
): Promise<void> {
  if (!user || !(await chatCapabilities(user, deps)).canPrintQr) {
    await deps.sendMessage(chatId, tgText(locale, (m) => m.naitiNotStaff));
    return;
  }
  if (!deps.aiSearch) {
    await deps.sendMessage(chatId, tgText(locale, (m) => m.naitiHelp));
    return;
  }
  await deps.sendMessage(chatId, await deps.aiSearch(input, userLocale(user)));
}

async function handleStoneCode(
  chatId: number,
  code: string,
  deps: WebhookDeps,
  user: ChatUser | null,
  locale: ChatLocale,
): Promise<void> {
  if (!user || !(await chatCapabilities(user, deps)).canPrintQr) {
    await deps.sendMessage(chatId, tgText(locale, (m) => m.codeNotStaff));
    return;
  }
  const lang = userLocale(user);
  const card = await deps.lookupStoneCode!(code, lang);
  if (!card) {
    await deps.sendMessage(chatId, tgMessages(lang).codeNotFound(code));
    return;
  }
  await deps.sendMessage(
    chatId,
    stoneCodeReply(card, deps.stoneCodeBaseUrl || deps.appBaseUrl, lang),
  );
}

/**
 * `/login` oqimi (SK-4b). Bu Telegram chat'i faol foydalanuvchiga bog'langan
 * bo'lsa — 2 daqiqalik magic-link yuboriladi; aks holda «ro'yxatda yo'q» xabari.
 * DB YOZUV YO'Q: token stateless imzolangan (auth.signMagicLinkToken).
 *
 * ⚠️ Stateless token DB'siz haqiqiy bir-martalik bo'la olmaydi — 2 daqiqalik
 * qisqa muddat yumshatuvi (deps.signMagicLinkToken'ga now+ttl beriladi).
 */
async function handleLogin(
  chatId: number,
  deps: WebhookDeps,
  user: ChatUser | null,
  locale: ChatLocale,
): Promise<void> {
  if (!user) {
    await deps.sendMessage(chatId, tgText(locale, (m) => m.loginNotRegistered));
    return;
  }
  const expiresAtMs = Date.now() + 2 * 60 * 1000; // 2 daqiqa.
  const token = await deps.signMagicLinkToken(user.id, expiresAtMs);
  // Himoya: token bo'sh (AUTH_COOKIE_SECRET yo'q) yoki bazaviy URL yo'q bo'lsa —
  // buzuq «/login/tg?token=» havolasi yuborilmasin. Aniq xabar beramiz.
  if (!token || !deps.appBaseUrl) {
    console.warn(
      "[telegram-webhook] /login: token yoki appBaseUrl bo'sh — env sozlanmagan (AUTH_COOKIE_SECRET / APP_BASE_URL).",
    );
    await deps.sendMessage(chatId, tgText(locale, (m) => m.loginUnavailable));
    return;
  }
  const url = `${deps.appBaseUrl}/login/tg?token=${token}`;
  await deps.sendMessage(chatId, tgText(locale, (m) => m.loginLink(url)));
}

/**
 * Owner panelida ko'rinadigan PENDING ariza (o1 /accounts). Bot UI qurmaydi —
 * faqat TelegramAccessRequest yozadi.
 */
async function upsertOwnerVisibleRequest(
  deps: WebhookDeps,
  args: {
    telegramId: string;
    name: string | null;
    username?: string | null;
    phone: string | null;
  },
): Promise<void> {
  await deps.db.telegramAccessRequest.upsert({
    where: { telegramId: args.telegramId },
    create: {
      telegramId: args.telegramId,
      name: args.name,
      username: args.username ?? null,
      phone: args.phone,
    },
    update: {
      name: args.name,
      username: args.username ?? null,
      phone: args.phone,
      status: "PENDING",
    },
  });
}

async function handleContact(
  contact: NonNullable<TgUpdate["message"]>["contact"],
  fromId: number | undefined,
  chatId: number,
  deps: WebhookDeps,
  username?: string,
): Promise<void> {
  if (!contact) return;

  // Guard: faqat foydalanuvchining O'Z kontakti bog'lanadi (forward emas).
  // contact.user_id — kontakt egasi; from.id — xabar yuboruvchi.
  if (contact.user_id == null || fromId == null || contact.user_id !== fromId) {
    await deps.sendMessage(chatId, tgText(null, (m) => m.ownContactOnly));
    return;
  }

  const wanted = normalizePhone(contact.phone_number);
  if (!wanted) {
    await deps.sendMessage(chatId, tgText(null, (m) => m.notFound));
    return;
  }

  const contactName =
    [contact.first_name, contact.last_name].filter(Boolean).join(" ").trim() ||
    null;
  const chatKey = String(chatId);

  // Faol, telefonli userlar — normal shakl bo'yicha solishtiramiz.
  const users = await deps.db.user.findMany({
    where: { isActive: true, phone: { not: null } },
    select: { id: true, name: true, phone: true, telegramId: true, locale: true },
  });

  const matches = users.filter((u) => phonesEqual(u.phone, wanted));

  if (matches.length === 0) {
    // Onboarding: телефон не привязан ни к одному аккаунту → это НОВЫЙ человек.
    try {
      await upsertOwnerVisibleRequest(deps, {
        telegramId: chatKey,
        name: contactName,
        username: username ?? null,
        phone: wanted,
      });
      await deps.sendMessage(chatId, tgText(null, (m) => m.accessRequested));
    } catch (err) {
      console.error("[telegram-webhook] access-request upsert xatosi:", err);
      await deps.sendMessage(chatId, tgText(null, (m) => m.tryLater));
    }
    return;
  }

  if (matches.length > 1) {
    // Bir xil raqam bir nechta yozuvda — tasodifiy tanlamaymiz.
    // Owner ko'rsin: PENDING ariza (o1 /accounts ro'yxati).
    const names = matches.map((m) => m.name).join(", ");
    try {
      await upsertOwnerVisibleRequest(deps, {
        telegramId: chatKey,
        name: `⚠ Несколько аккаунтов с номером ${wanted}: ${names}`,
        username: username ?? null,
        phone: wanted,
      });
    } catch (err) {
      console.error("[telegram-webhook] ambiguous access-request xatosi:", err);
    }
    await deps.sendMessage(chatId, tgText(null, (m) => m.ambiguous));
    return;
  }

  const match = matches[0]!;
  // Endi kim ekani ma'lum — javoblar uning tilida (User.locale).
  const m = tgMessages(userLocale(match));

  // Allaqachon shu chat shu akkauntga bog'langan — no-op success.
  if (match.telegramId === chatKey) {
    await deps.sendMessage(chatId, m.linked(match.name), {
      reply_markup: { remove_keyboard: true },
    });
    await sendLanguagePicker(chatId, deps);
    return;
  }

  // Bu chat boshqa userga birikkanmi? (demo sklad / egasining TG — real hodisa).
  // findMany faqat isActive+phone: inactive yoki phonesiz holderni o'tkazib
  // yubormaslik uchun telegramId bo'yicha findFirst (isActive filter YO'Q).
  let holder: LinkUserRow | null =
    users.find((u) => u.telegramId === chatKey && u.id !== match.id) ?? null;
  if (!holder) {
    const anyHolder = await deps.db.user.findFirst({
      where: { telegramId: chatKey },
      select: {
        id: true,
        name: true,
        phone: true,
        telegramId: true,
        role: true,
      },
    });
    if (anyHolder && anyHolder.id !== match.id && "name" in anyHolder) {
      holder = {
        id: anyHolder.id,
        name: anyHolder.name,
        phone: anyHolder.phone,
        telegramId: anyHolder.telegramId,
      };
    }
  }

  if (holder) {
    // W11-B reclaim: telefon isboti match foydasiga. Chat id jim o'tmaydi —
    // holder'dan aniq tozalanadi + owner PENDING ariza + worker xabar.
    try {
      await deps.db.user.update({
        where: { id: holder.id },
        // T-16: без Telegram код входа прийти не может — снимаем и его, иначе
        // прежний владелец чата не войдёт вовсе («Telegram не привязан»).
        data: { telegramId: null, twoFactorEnabled: false },
      });
      await deps.db.user.update({
        where: { id: match.id },
        data: { telegramId: chatKey },
      });
      try {
        await upsertOwnerVisibleRequest(deps, {
          telegramId: chatKey,
          name: `⚠ Telegram перепривязан: было «${holder.name}», стало «${match.name}» (телефон ${wanted})`,
          username: username ?? null,
          phone: wanted,
        });
      } catch (err) {
        console.error("[telegram-webhook] reclaim notice upsert xatosi:", err);
      }
      await deps.sendMessage(
        chatId,
        m.relinked(match.name, holder.name),
        { reply_markup: { remove_keyboard: true } },
      );
      await sendLanguagePicker(chatId, deps);
    } catch (err) {
      console.error("[telegram-webhook] reclaim link xatosi:", err);
      const code = (err as { code?: string })?.code;
      if (code === "P2002") {
        try {
          await upsertOwnerVisibleRequest(deps, {
            telegramId: chatKey,
            name: `⚠ Конфликт Telegram-чата: не удалось привязать «${match.name}» (телефон ${wanted})`,
            username: username ?? null,
            phone: wanted,
          });
        } catch {
          /* ignore */
        }
        await deps.sendMessage(chatId, m.alreadyLinked);
      } else {
        await deps.sendMessage(chatId, m.tryLater);
      }
    }
    return;
  }

  // Oddiy bog'lash (chat bo'sh yoki faqat match o'zi eski chatni almashtiradi —
  // bir xil akkauntning boshqa qurilmasidan qayta bog'lash). Boshqa akkauntdan
  // chatni jim o'g'irlamaymiz: yuqoridagi holder yo'li majburiy.
  try {
    await deps.db.user.update({
      where: { id: match.id },
      data: { telegramId: chatKey },
    });
  } catch (err) {
    // Race: boshqa yozuv shu payt chatni egallagan → P2002 (findFirst orasida).
    const code = (err as { code?: string })?.code;
    if (code === "P2002") {
      try {
        await upsertOwnerVisibleRequest(deps, {
          telegramId: chatKey,
          name: `⚠ Конфликт Telegram-чата: «${match.name}» / телефон ${wanted}`,
          username: username ?? null,
          phone: wanted,
        });
      } catch {
        /* ignore */
      }
      await deps.sendMessage(chatId, m.alreadyLinked);
    } else {
      await deps.sendMessage(chatId, m.tryLater);
    }
    return;
  }
  await deps.sendMessage(chatId, m.linked(match.name), {
    reply_markup: { remove_keyboard: true },
  });
  await sendLanguagePicker(chatId, deps);
}

/**
 * Skladchi yuborgan fotoni qabul qiladi (TG-B2). Faqat bog'langan (telegramId,
 * isActive) foydalanuvchi topshira oladi. Foto eng eski PENDING zaprosga
 * biriktiriladi (umumiy navbat yoki o'ziga tayinlangan), zapros DONE bo'ladi,
 * menejer xabardor qilinadi. Rasm o'z omborimizga ko'chiriladi (persistPhoto);
 * ko'chirib bo'lmasa — eskicha Telegram file_id (proksi orqali ko'rsatiladi).
 *
 * handleUpdate try/catch ichida — bu funksiya throw qilsa ham webhook 200 qaytadi.
 */
async function handlePhoto(
  message: NonNullable<TgUpdate["message"]>,
  deps: WebhookDeps,
  /** photo[] eng katta yoki image document file_id (resolveIncomingImage). */
  fileId: string,
  /** Shu chatning bog'langan faol xodimi (findChatUser) yoki null. */
  user: ChatUser | null,
  locale: ChatLocale,
): Promise<void> {
  const chatId = message.chat.id;

  // (1) Yuboruvchi bog'langan va faol bo'lishi shart.
  if (!user) {
    await deps.sendMessage(chatId, tgText(locale, (m) => m.photoNotRegistered));
    return;
  }
  const m = tgMessages(userLocale(user));

  // (1b) D3 — foto-zaproslar FAQAT sklad xodimlariga yuboriladi (photo-requests.ts:
  // role WAREHOUSE). Sklad huquqi bo'lmagan rol (MANAGER/PARTNER/noma'lum) navbatdagi
  // zaprosni egallab qo'ymasin: hech qanday findFirst/updateMany va Photo create YO'Q.
  if (!(await chatCapabilities(user, deps)).canManageWarehouse) {
    await deps.sendMessage(chatId, m.photoNotWarehouse);
    return;
  }

  // (2) fileId — photo[] yoki image document (resolveIncomingImage). Omborga
  //     ko'chirish zapros aniqlangandan KEYIN (rad etilgan rasm yuklanmasin).

  const requestInclude = {
    batch: {
      select: { stoneTypeId: true, stoneType: { select: { name: true } } },
    },
    batchLocation: { select: { block: true, landmark: true } },
  } as const;

  // (3) §5.3 — REPLY-TO ustunligi. Skladchi bot yuborgan aniq vazifa xabariga
  // reply qilib foto yuborgan bo'lsa (≥2 ochiq so'rovda toshni adashtirmaslik
  // uchun), o'sha xabar bo'yicha PhotoDispatch topamiz va foto AYNAN shu
  // fotozaprosga biriktiriladi — FIFO fallback'dan OLDIN, undan ustun.
  //
  // §6.1 — LIFECYCLE: bir zapros N plita to'playdi (skladchi 3 plitani fotolab
  // yuboradi → 3 alohida Slab). Shuning uchun zaprosni BIRINCHI fotoda YOPMAYMIZ.
  // Zaprosni menejer «Готово» tugmasi bilan DONE qiladi (/fotozapros). Reply-to
  // AYNAN o'z zaprosiga bog'lanadi, LEKIN zapros allaqachon YOPILGAN (DONE/CANCELLED)
  // bo'lsa — RAD etamiz (yangi Slab yaratmaymiz): menejer «Готово» bosgach eski
  // vazifaga javob berilgan foto cheksiz inventar drift qilmasin (mahsulot qарори).
  let claimed: PendingPhotoRequest | null = null;
  let replyToResolved = false; // reply aynan bizning vazifa xabarimizga tushdimi

  const replyToMessageId = message.reply_to_message?.message_id;
  if (typeof replyToMessageId === "number") {
    const dispatch = await deps.db.photoDispatch.findFirst({
      where: { chatId: String(chatId), messageId: replyToMessageId },
      select: { photoRequestId: true },
    });
    if (dispatch) {
      replyToResolved = true; // shu skladchiga yuborilgan tanish vazifa xabari.
      claimed = await deps.db.photoRequest.findFirst({
        where: { id: dispatch.photoRequestId },
        include: requestInclude,
      });
    }
  }

  // (3b) §6.1 — reply AYNAN tanish zaprosga tushdi-yu, lekin u allaqachon YOPILGAN
  // (menejer «Готово» → DONE, yoki CANCELLED): RAD etamiz — yangi Slab/Photo YO'Q,
  // skladchiga zapros yopilganini aytamiz (aks holda yopilgandan keyingi har bir
  // javob yangi plita ajratib inventarni cheksiz shishirar edi).
  if (replyToResolved && claimed && claimed.status !== "PENDING") {
    await deps.sendMessage(chatId, m.photoRequestClosed);
    return;
  }

  // (4) Bare / begona-reply fallback — FAQAT tanish vazifaga reply BO'LMAGANDA.
  // Reply aynan vazifaga tushgan-u, lekin zapros topilmasa (o'chirilgan) —
  // bu yerga TUSHMAYMIZ (boshqa toshga noto'g'ri biriktirmaslik): «faol so'rov yo'q».
  //
  // Audit 3.1 xavfsiz disambiguation:
  //  • 0 PENDING → «faol so'rov yo'q»
  //  • 1 PENDING → hozirgidek biriktir (tez yo'l / FIFO)
  //  • 2+ PENDING → BIRIKTIRMAYMIZ (noto'g'ri tosh xavfi); ochiq so'rovlar
  //    ro'yxati + reply so'rash (mavjud reply-first mantiq ishlaydi)
  if (!claimed && !replyToResolved) {
    const pending = await deps.db.photoRequest.findMany({
      where: {
        status: "PENDING",
        OR: [{ assigneeId: null }, { assigneeId: user.id }],
      },
      orderBy: { createdAt: "asc" },
      include: requestInclude,
    });
    if (pending.length === 0) {
      await deps.sendMessage(chatId, m.photoNoRequest);
      return;
    }
    if (pending.length === 1) {
      claimed = pending[0]!;
    } else {
      await deps.sendMessage(chatId, buildPhotoAmbiguousMessage(pending, userLocale(user)));
      return;
    }
  }
  if (!claimed) {
    await deps.sendMessage(chatId, m.photoNoRequest);
    return;
  }

  // (4a) Rasmni o'z omborimizga — DB yozuvidan OLDIN, TX tashqarisida.
  const storageKey = await botPhotoStorageKey(deps, fileId, claimed.id);

  // (4b) ТЗ №3 — УЗОР-подгруппа: фото привязывается к узору (Photo.batchPatternId),
  // БЕЗ создания плиты (это не отдельная плита, а образец узора). Один снимок
  // ЗАКРЫВАЕТ запрос (DONE) — в отличие от слэб-запроса, что копит N плит.
  if (claimed.batchPatternId) {
    await deps.db.photo.create({
      data: {
        storageKey,
        kind: "SAMPLE", // vid/узор namunasi (плита EMAS)
        takenAt: new Date(),
        takenById: user.id,
        stoneTypeId: claimed.batch.stoneTypeId,
        slabId: null,
        batchPatternId: claimed.batchPatternId,
        photoRequestId: claimed.id,
      },
    });
    await deps.db.photoRequest.update({
      where: { id: claimed.id },
      data: { status: "DONE", completedAt: new Date() },
    });
    await deps.sendMessage(chatId, m.photoSaved);
    // Менежерни хабардор қиламиз (алоҳида try/catch — асосий оқим бузилмасин).
    try {
      await deps.notifyPhotoReady?.(claimed.id);
    } catch (err) {
      console.error("[telegram-webhook] уведомление в приложение (узор):", err);
    }
    try {
      const manager = await deps.db.user.findUnique({
        where: { id: claimed.managerId },
        select: { telegramId: true, locale: true },
      });
      if (manager?.telegramId) {
        const mm = tgMessages(userLocale(manager));
        const stoneName = claimed.batch.stoneType?.name ?? mm.stoneFallback;
        await deps.sendMessage(manager.telegramId, mm.managerPhotoReady(stoneName));
      }
    } catch (err) {
      console.error("[telegram-webhook] менежерни хабардор қилиш хатоси (узор):", err);
    }
    return;
  }

  // (5) §4.1 L3 / §6.1 — Slab + Photo.
  // Yangi ajratish (slabId==null): HAR foto → bitta «Плита №N» + Photo.SLAB
  // BIR tranzaksiyada (W10-B separateSlabWithPhoto). Eski: separateSlab COMMIT
  // so'ng photo.create yiqilsa → fotosiz plita + update_id claim → retry no-op.
  // Qayta surat (slabId to'la): faqat Photo (yangi slab YO'Q).
  //
  // Network: sendMessage TX DAN KEYIN (past). Ombor nusxasi (4a) — TX'dan oldin.
  const loc = claimed.batchLocation;
  if (claimed.slabId == null) {
    try {
      await deps.separateSlabWithPhoto(
        {
          batchId: claimed.batchId,
          stoneTypeId: claimed.batch.stoneTypeId,
          photoRequestId: claimed.id,
          block: loc?.block ?? "?",
          landmark: loc?.landmark ?? "?",
          needsCheck: loc == null,
          separatedById: user.id,
        },
        { storageKey, takenById: user.id },
      );
    } catch (err) {
      const code = (err as { code?: string })?.code;
      // ПОСТОЯННАЯ ошибка (партия исчерпана / партия исчезла): повтор её никогда
      // не исправит. Раньше она улетала в общий catch, тот освобождал claim, и
      // Telegram гонял один и тот же update по кругу — а складчик не получал
      // НИЧЕГО: ни ✅, ни ошибки. Отвечаем человеку и оставляем claim.
      if (code === "INSUFFICIENT_REMAINDER" || code === "BATCH_NOT_FOUND") {
        console.error("[telegram-webhook] plita ajratilmadi:", err);
        await deps.sendMessage(
          chatId,
          code === "INSUFFICIENT_REMAINDER"
            ? m.photoSlabFull
            : m.photoSlabFailed,
        );
        return;
      }
      // ВРЕМЕННАЯ (обрыв БД, откат TX) — пробрасываем: claim освобождается,
      // Telegram повторит, и фото ещё может сохраниться (W10-B).
      throw err;
    }
  } else {
    await deps.db.photo.create({
      data: {
        storageKey,
        kind: "SLAB",
        takenAt: new Date(),
        takenById: user.id,
        stoneTypeId: claimed.batch.stoneTypeId,
        slabId: claimed.slabId,
        photoRequestId: claimed.id,
      },
    });
  }

  // (6) Skladchiga tasdiq — DB TX tashqarisida (sekin tarmoq lock ushlamasin).
  await deps.sendMessage(chatId, m.photoSaved);

  // (7) Menejerni xabardor qilamiz — ALOHIDA try/catch: bu yiqilsa skladchining
  // saqlash+javob oqimi buzilmasin. Muvaffaqiyatsizlik claim'ni BO'SHATMAYDI
  // (slab+photo allaqachon commit).
  try {
    await deps.notifyPhotoReady?.(claimed.id);
  } catch (err) {
    console.error("[telegram-webhook] уведомление в приложение:", err);
  }
  try {
    const manager = await deps.db.user.findUnique({
      where: { id: claimed.managerId },
      select: { telegramId: true, locale: true },
    });
    if (manager?.telegramId) {
      const mm = tgMessages(userLocale(manager));
      const stoneName = claimed.batch.stoneType?.name ?? mm.stoneFallback;
      await deps.sendMessage(manager.telegramId, mm.managerPhotoReady(stoneName));
    }
  } catch (err) {
    console.error("[telegram-webhook] menejerni xabardor qilish xatosi:", err);
  }
}

/**
 * Photo.storageKey bot rasmi uchun. persistPhoto yo'q / yiqildi / bo'sh qaytardi
 * → file_id: rasm hech qachon yo'qolmaydi va skladchining oqimi to'xtamaydi.
 */
async function botPhotoStorageKey(
  deps: WebhookDeps,
  fileId: string,
  photoRequestId: string,
): Promise<string> {
  if (!deps.persistPhoto) return fileId;
  try {
    const key = await deps.persistPhoto(
      fileId,
      `photo-requests/${photoRequestId}/tg-${Date.now()}`,
    );
    return key || fileId;
  } catch (err) {
    console.error("[telegram-webhook] rasm omborga ko'chmadi — file_id saqlanadi:", err);
    return fileId;
  }
}
