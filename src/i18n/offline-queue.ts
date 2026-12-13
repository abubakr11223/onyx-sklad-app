// Офлайн-запись (продажа, отгрузка, бой/разрез): тексты очереди «записано на
// телефоне, уйдёт само» и списка неотправленного (src/lib/offline/*).

import type { Locale } from "@/lib/i18n/locale";
import type { OutboxKind } from "@/lib/offline/outbox";

const ru = {
  kind: {
    sale: "Продажа",
    ship: "Отгрузка",
    break: "Бой",
    cut: "Разрез",
  } satisfies Record<OutboxKind, string>,
  /** Форма записана в очередь (нет сети). */
  queuedTitle: "Сохранено на телефоне",
  queuedBody:
    "Интернета нет. Запись уйдёт сама, когда появится связь, — тогда же сервер проверит остаток. Итог будет в списке «Не отправлено».",
  newEntry: "Ввести ещё",
  /** Плашка внизу экрана. */
  pill: (n: number) => `Не отправлено: ${n}`,
  pillProblem: (n: number) => `Не принято: ${n}`,
  sheetTitle: "Не отправлено",
  sheetEmpty: "Всё отправлено.",
  status: {
    pending: "Ждёт интернета",
    rejected: "Сервер не принял",
    unknown: "Не знаем, записалось ли — проверьте вручную",
  },
  sendNow: "Отправить сейчас",
  retry: "Отправить ещё раз",
  remove: "Удалить",
  removeConfirm: "Запись будет удалена с телефона и не отправится. Удалить?",
  close: "Закрыть",
  needsLogin: "Чтобы отправить сохранённое, войдите заново.",
  sentToast: (n: number) => (n === 1 ? "Связь есть: сохранённая запись отправлена" : `Связь есть: отправлено записей — ${n}`),
  rejectedToast: (n: number) => `Не принято записей: ${n}. Откройте «Не отправлено».`,
  open: "Открыть",
  savedAt: "сохранено",
};

const uz: typeof ru = {
  kind: {
    sale: "Sotuv",
    ship: "Jo‘natma",
    break: "Siniq",
    cut: "Kesish",
  },
  queuedTitle: "Telefonda saqlandi",
  queuedBody:
    "Internet yo‘q. Aloqa paydo bo‘lganda yozuv o‘zi yuboriladi — server qoldiqni o‘shanda tekshiradi. Natija «Yuborilmagan» ro‘yxatida bo‘ladi.",
  newEntry: "Yana kiritish",
  pill: (n) => `Yuborilmagan: ${n}`,
  pillProblem: (n) => `Qabul qilinmagan: ${n}`,
  sheetTitle: "Yuborilmagan",
  sheetEmpty: "Hammasi yuborildi.",
  status: {
    pending: "Internetni kutmoqda",
    rejected: "Server qabul qilmadi",
    unknown: "Yozilgan-yozilmagani noma’lum — qo‘lda tekshiring",
  },
  sendNow: "Hozir yuborish",
  retry: "Qayta yuborish",
  remove: "O‘chirish",
  removeConfirm: "Yozuv telefondan o‘chiriladi va yuborilmaydi. O‘chirilsinmi?",
  close: "Yopish",
  needsLogin: "Saqlanganlarni yuborish uchun qaytadan kiring.",
  sentToast: (n) => (n === 1 ? "Aloqa bor: saqlangan yozuv yuborildi" : `Aloqa bor: ${n} ta yozuv yuborildi`),
  rejectedToast: (n) => `${n} ta yozuv qabul qilinmadi. «Yuborilmagan»ni oching.`,
  open: "Ochish",
  savedAt: "saqlangan",
};

const offlineQueue: Record<Locale, typeof ru> = { ru, uz };
export default offlineQueue;
