// Офлайн-просмотр (M1): полоса «нет интернета», отказ отправки формы без сети,
// страница /offline.html и страница ошибки приложения (mobile/www/offline.html).
// Статические HTML не импортируют словарь — тест src/tests/mobile-shell.test.ts
// сверяет, что в них те же строки.

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  /** Полоса сверху: нет сети или страница показана из сохранённых. */
  banner: "Нет интернета — показаны сохранённые данные",
  /** Сеть есть, но сервер ответил медленно — показана копия, свежие данные уже грузятся. */
  refreshing: "Обновляем данные…",
  /** Тост при попытке отправить форму без сети. */
  submitOffline: "Нет интернета — не отправлено. Повторите, когда появится связь.",
  /** /offline.html — открыта страница, которой нет в сохранённых. */
  pageTitle: "Нет интернета",
  pageBody: "Эта страница ещё не сохранена на телефоне. Откроется, когда появится связь.",
  retry: "Повторить",
  /** Приложение не смогло открыть сайт (первый запуск без сети, ошибка сервера). */
  appErrorTitle: "Onyx не открылся",
  appErrorBody: "Проверьте интернет и повторите.",
};

const uz: typeof ru = {
  banner: "Internet yo‘q — saqlangan ma’lumotlar ko‘rsatilmoqda",
  refreshing: "Ma’lumotlar yangilanmoqda…",
  submitOffline: "Internet yo‘q — yuborilmadi. Aloqa paydo bo‘lganda qayta urinib ko‘ring.",
  pageTitle: "Internet yo‘q",
  pageBody: "Bu sahifa hali telefonda saqlanmagan. Aloqa paydo bo‘lganda ochiladi.",
  retry: "Qayta urinish",
  appErrorTitle: "Onyx ochilmadi",
  appErrorBody: "Internetni tekshiring va qayta urinib ko‘ring.",
};

const offline: Record<Locale, typeof ru> = { ru, uz };
export default offline;
