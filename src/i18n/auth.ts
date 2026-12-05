// Вход: /login (LoginPageClient).

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  errLogin: "Неверный логин или пароль.",
  errThrottled: "Слишком много попыток. Подождите 15 минут — пароль менять не нужно.",
  errMagic: "Ссылка для входа недействительна или устарела. Запросите новую в Telegram.",
  email: "Логин (email)",
  password: "Пароль",
  submit: "Войти",
  tgDivider: "складчик — через Telegram",
  tgButton: "Войти через Telegram",
  tgHint: "Откройте бота и отправьте /login",
};

const uz: typeof ru = {
  errLogin: "Login yoki parol noto‘g‘ri.",
  errThrottled: "Urinishlar juda ko‘p. 15 daqiqa kuting — parolni o‘zgartirish shart emas.",
  errMagic: "Kirish havolasi yaroqsiz yoki eskirgan. Telegramda yangisini so‘rang.",
  email: "Login (email)",
  password: "Parol",
  submit: "Kirish",
  tgDivider: "omborchi — Telegram orqali",
  tgButton: "Telegram orqali kirish",
  tgHint: "Botni oching va /login yuboring",
};

const auth: Record<Locale, typeof ru> = { ru, uz };
export default auth;
