// Вход: /login (LoginPageClient).

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  errLogin: "Неверный логин или пароль.",
  errThrottled: "Слишком много попыток. Подождите 15 минут — пароль менять не нужно.",
  errMagic: "Ссылка для входа недействительна или устарела. Запросите новую в Telegram.",
  email: "Логин (email)",
  password: "Пароль",
  submit: "Войти",
  submitting: "Входим…",
  tgTitle: "Складчикам: вход через Telegram-бота",
  tgHow: "Откройте бота и отправьте /login — придёт ссылка для входа.",
  tgButton: "Открыть бота",
  appLink: "Приложение для Android",
  showroomLink: "Коллекция камня",
};

const uz: typeof ru = {
  errLogin: "Login yoki parol noto‘g‘ri.",
  errThrottled: "Urinishlar juda ko‘p. 15 daqiqa kuting — parolni o‘zgartirish shart emas.",
  errMagic: "Kirish havolasi yaroqsiz yoki eskirgan. Telegramda yangisini so‘rang.",
  email: "Login (email)",
  password: "Parol",
  submit: "Kirish",
  submitting: "Kirilmoqda…",
  tgTitle: "Omborchilar uchun: Telegram-bot orqali kirish",
  tgHow: "Botni oching va /login yuboring — kirish havolasi keladi.",
  tgButton: "Botni ochish",
  appLink: "Android uchun ilova",
  showroomLink: "Tosh kolleksiyasi",
};

const auth: Record<Locale, typeof ru> = { ru, uz };
export default auth;
