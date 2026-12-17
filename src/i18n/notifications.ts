// Уведомления в приложении (колокольчик, /uvedomleniya): заголовки и текст
// каждого вида события. Текст строится при показе — на языке читателя
// (src/lib/notifications.ts renderNotification), поэтому здесь функции.

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  metaTitle: "Уведомления — Onyx",
  title: "Уведомления",
  bell: "Уведомления",
  empty: "Уведомлений нет",
  markAllRead: "Прочитать все",
  stoneFallback: "Камень",
  shipmentKind: { SALE: "продажа", SAMPLE: "образец", SHOWROOM: "шоу-рум" } as Record<string, string>,
  photoRequest: (stone: string) => `Фотозапрос: ${stone}`,
  photoRequestAt: (stone: string, where: string) => `Фотозапрос: ${stone} · ${where}`,
  photoReady: (stone: string) => `Фото готово: ${stone}`,
  shipmentTask: (kind: string, stone: string, client: string) =>
    `Новая отгрузка (${kind}): ${stone} → ${client}`,
  taskDue: (title: string, when: string) => `Задача: ${title} — ${when}`,
  debtTomorrow: (customer: string, sum: string) => `Завтра срок долга: ${customer} — ${sum}`,
  debtOverdue: (days: string, customer: string, sum: string) =>
    `Долг просрочен на ${days}: ${customer} — ${sum}`,
  debtSummary: (n: number) => `Просроченных долгов: ${n}`,
  debtSummaryNone: "Просроченных долгов нет",
  reservationExpiring: (until: string, stone: string, customer: string) =>
    `Бронь истекает ${until}: ${stone} — ${customer}`,
  lowStock: (stone: string, qty: string, threshold: string) =>
    `Мало на складе: ${stone} — ${qty} (порог ${threshold})`,
  leadNew: (stone: string, client: string) => `Новая заявка: ${stone} — ${client}`,
  leadAsksTime: (stone: string, client: string) => `Вопрос о сроке: ${stone} — ${client}`,
  partnerLead: (kind: string, partner: string, stone: string) =>
    `Заявка партнёра (${kind}): ${partner} — ${stone}`,
  leadAnswer: (stone: string, answer: string) => `Ответ по заявке — ${stone}: ${answer}`,
  stockIn: (stone: string) => `Приёмка: ${stone}`,
  stockInQty: (stone: string, qty: string) => `Приёмка: ${stone} — ${qty}`,
  sale: (stone: string, customer: string, sum: string) => `Продажа: ${stone} — ${customer} · ${sum}`,
  saleBy: (stone: string, customer: string, sum: string, manager: string) =>
    `Продажа: ${stone} — ${customer} · ${sum} (${manager})`,
};

const uz: typeof ru = {
  metaTitle: "Bildirishnomalar — Onyx",
  title: "Bildirishnomalar",
  bell: "Bildirishnomalar",
  empty: "Bildirishnoma yo‘q",
  markAllRead: "Hammasini o‘qilgan qilish",
  stoneFallback: "Tosh",
  shipmentKind: { SALE: "sotuv", SAMPLE: "namuna", SHOWROOM: "shourum" },
  photoRequest: (stone: string) => `Foto so‘rov: ${stone}`,
  photoRequestAt: (stone: string, where: string) => `Foto so‘rov: ${stone} · ${where}`,
  photoReady: (stone: string) => `Foto tayyor: ${stone}`,
  shipmentTask: (kind: string, stone: string, client: string) =>
    `Yangi jo‘natma (${kind}): ${stone} → ${client}`,
  taskDue: (title: string, when: string) => `Vazifa: ${title} — ${when}`,
  debtTomorrow: (customer: string, sum: string) => `Ertaga qarz muddati: ${customer} — ${sum}`,
  debtOverdue: (days: string, customer: string, sum: string) =>
    `Qarz ${days} kechikdi: ${customer} — ${sum}`,
  debtSummary: (n: number) => `Muddati o‘tgan qarzlar: ${n}`,
  debtSummaryNone: "Muddati o‘tgan qarz yo‘q",
  reservationExpiring: (until: string, stone: string, customer: string) =>
    `Bron muddati tugaydi ${until}: ${stone} — ${customer}`,
  lowStock: (stone: string, qty: string, threshold: string) =>
    `Omborda kam qoldi: ${stone} — ${qty} (chegara ${threshold})`,
  leadNew: (stone: string, client: string) => `Yangi ariza: ${stone} — ${client}`,
  leadAsksTime: (stone: string, client: string) => `Muddat so‘raldi: ${stone} — ${client}`,
  partnerLead: (kind: string, partner: string, stone: string) =>
    `Hamkor arizasi (${kind}): ${partner} — ${stone}`,
  leadAnswer: (stone: string, answer: string) => `Ariza bo‘yicha javob — ${stone}: ${answer}`,
  stockIn: (stone: string) => `Qabul: ${stone}`,
  stockInQty: (stone: string, qty: string) => `Qabul: ${stone} — ${qty}`,
  sale: (stone: string, customer: string, sum: string) => `Sotuv: ${stone} — ${customer} · ${sum}`,
  saleBy: (stone: string, customer: string, sum: string, manager: string) =>
    `Sotuv: ${stone} — ${customer} · ${sum} (${manager})`,
};

const notifications: Record<Locale, typeof ru> = { ru, uz };
export default notifications;
export type NotificationsMessages = typeof ru;
