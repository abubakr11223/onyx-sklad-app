// Фотозапросы: /fotozapros (страница, BulkClosePanel, actions, bulk-close).
// Тексты Telegram-бота здесь НЕ живут — они у бота.

import type { Locale } from "@/lib/i18n/locale";
import { pluralRu } from "@/lib/list-summary";

const ru = {
  metaTitle: "Запросы на фото — Onyx",
  titleManage: "Запросы на фото",
  titleTasks: "Задачи на фото",
  introManage: "Запросы уходят складчикам в Telegram, фото приходят в бот.",
  introTasks: "Фото отправляйте в Telegram-бот.",

  status: {
    PENDING: "ожидает",
    DONE: "готово",
    CANCELLED: "отменён",
  } as Record<string, string>,
  delivery: {
    delivered: "доставлено",
    failed: "ошибка доставки",
    waiting: "не доставлено",
  },

  dispatchSent: "доставлено",
  dispatchPending: "ожидает отправки",
  whyNoToken: "бот не настроен",
  whyNetwork: "нет связи с Telegram",
  whyBlocked: "бот заблокирован",
  whyRejected: "Telegram отклонил сообщение",
  dispatchError: "ошибка",
  dispatchErrorWhy: (why: string) => `ошибка: ${why}`,
  recipients: (n: number) =>
    `Telegram: ${n} ${pluralRu(n, "получатель", "получателя", "получателей")}`,
  sentN: (n: number) => `доставлено ${n}`,
  failedN: (n: number) => `ошибка ${n}`,
  waitingN: (n: number) => `ожидает ${n}`,

  closedOne: "Запрос закрыт.",
  closedBulk: "Закрыто запросов:",
  closedOlder: (days: number) => ` (старше ${days} дн.)`,
  closedAll: " (все открытые)",

  workersTitle: "Складчики и Telegram",
  workersIntro: "Запросы получают активные складчики с Telegram, кроме демо-аккаунтов.",
  tgUnlinked: "Telegram отвязан.",
  tgUnlinkFailed: (code: string) => `Не удалось отвязать Telegram (${code}).`,
  noWorkersBefore: "Нет складчиков с Telegram — запросы не доставляются. Добавьте складчика в",
  noWorkersLink: "«Сотрудники»",
  noWorkersAfter: "и попросите нажать /start в боте.",
  demo: "· демо",
  inactive: "· неактивен",
  ownerChat: "· ваш личный Telegram",
  demoNoTasks: "· не получает задачи",
  tgNotLinked: "Telegram не привязан",
  unlink: "Отвязать",
  ownerChatWarn: "У складчика указан ваш личный Telegram — отвяжите его.",
  demoLinkedWarn:
    "К демо-складчику привязан Telegram — отвяжите его и привяжите реального складчика.",
  linkHint:
    "Чтобы привязать Telegram, укажите телефон в карточке сотрудника и нажмите /start в боте.",

  emptyManage: "Запросов на фото пока нет",
  emptyTasks: "Открытых задач нет",
  emptyManageBody: "Запросить фото можно в карточке камня.",
  stoneFallback: "камень",
  noLocation: "локация не указана",
  commentLabel: "Комментарий:",
  commonQueue: " · общая очередь",
  notDispatched: "Запрос никому не отправлен — проверьте Telegram складчиков.",
  photoAlt: "фото",
  closeRequest: "Закрыть запрос",

  // BulkClosePanel.
  bulkSummary: "Закрыть зависшие запросы…",
  bulkOpen: (n: number) => `открыто: ${n}`,
  bulkOlderCount: (days: number, n: number) => `, старше ${days} дн.: ${n}`,
  bulkWhat: "Что закрыть",
  bulkOnlyOlder: (days: number) => `Только старше ${days} дней`,
  bulkFreshKept: (n: number) => `Свежие не трогаем: ${n} шт.`,
  bulkAllOpen: (n: number) => `Все открытые (${n})`,
  bulkInclToday: "Включая сегодняшние",
  bulkAck: "Понимаю: фото к закрытым запросам больше не привяжутся.",
  bulkNoneOlder: (days: number) => `Нет запросов старше ${days} дн.`,
  bulkNoneOpen: "Нет открытых запросов",
  bulkCloseN: (n: number) =>
    `Закрыть ${n} ${pluralRu(n, "запрос", "запроса", "запросов")}`,

  // Ошибки actions / bulk-close.
  errDenied: "Нет доступа: закрывать запросы может менеджер или владелец",
  errNotFound: "Запрос не найден — обновите страницу",
  errNoConfirm: "Подтверждение не получено — отметьте «Понимаю» и повторите",
  errNoAck: "Отметьте «Понимаю», чтобы закрыть запросы",
  errScope: "Неизвестный режим закрытия",
  errDaysInt: "Укажите число дней целым числом больше нуля",
  errDaysRange: (max: number) => `Укажите число дней от 1 до ${max}`,
};

const uz: typeof ru = {
  metaTitle: "Foto so‘rovlar — Onyx",
  titleManage: "Foto so‘rovlar",
  titleTasks: "Foto vazifalari",
  introManage: "So‘rovlar omborchilarga Telegramda boradi, foto botga keladi.",
  introTasks: "Fotoni Telegram botga yuboring.",

  status: {
    PENDING: "kutilmoqda",
    DONE: "tayyor",
    CANCELLED: "bekor qilingan",
  },
  delivery: {
    delivered: "yetkazildi",
    failed: "yetkazishda xato",
    waiting: "yetkazilmagan",
  },

  dispatchSent: "yetkazildi",
  dispatchPending: "yuborish kutilmoqda",
  whyNoToken: "bot sozlanmagan",
  whyNetwork: "Telegram bilan aloqa yo‘q",
  whyBlocked: "bot bloklangan",
  whyRejected: "Telegram xabarni qabul qilmadi",
  dispatchError: "xato",
  dispatchErrorWhy: (why: string) => `xato: ${why}`,
  recipients: (n: number) => `Telegram: ${n} qabul qiluvchi`,
  sentN: (n: number) => `yetkazildi ${n}`,
  failedN: (n: number) => `xato ${n}`,
  waitingN: (n: number) => `kutilmoqda ${n}`,

  closedOne: "So‘rov yopildi.",
  closedBulk: "Yopilgan so‘rovlar:",
  closedOlder: (days: number) => ` (${days} kundan eski)`,
  closedAll: " (barcha ochiqlari)",

  workersTitle: "Omborchilar va Telegram",
  workersIntro: "So‘rovlarni Telegrami bor faol omborchilar oladi, demo akkauntlardan tashqari.",
  tgUnlinked: "Telegram uzildi.",
  tgUnlinkFailed: (code: string) => `Telegramni uzib bo‘lmadi (${code}).`,
  noWorkersBefore: "Telegrami bor omborchi yo‘q — so‘rovlar yetkazilmaydi. Omborchini",
  noWorkersLink: "«Xodimlar»",
  noWorkersAfter: "bo‘limiga qo‘shing va botda /start bosishini so‘rang.",
  demo: "· demo",
  inactive: "· faol emas",
  ownerChat: "· sizning shaxsiy Telegramingiz",
  demoNoTasks: "· vazifa olmaydi",
  tgNotLinked: "Telegram ulanmagan",
  unlink: "Uzish",
  ownerChatWarn: "Omborchida sizning shaxsiy Telegramingiz ko‘rsatilgan — uni uzing.",
  demoLinkedWarn:
    "Demo omborchiga Telegram ulangan — uni uzing va haqiqiy omborchini ulang.",
  linkHint:
    "Telegramni ulash uchun xodim kartasida telefonni ko‘rsating va botda /start bosing.",

  emptyManage: "Hozircha foto so‘rovlar yo‘q",
  emptyTasks: "Ochiq vazifalar yo‘q",
  emptyManageBody: "Fotoni tosh kartasida so‘rash mumkin.",
  stoneFallback: "tosh",
  noLocation: "joy ko‘rsatilmagan",
  commentLabel: "Izoh:",
  commonQueue: " · umumiy navbat",
  notDispatched: "So‘rov hech kimga yuborilmagan — omborchilarning Telegramini tekshiring.",
  photoAlt: "foto",
  closeRequest: "So‘rovni yopish",

  bulkSummary: "Osilib qolgan so‘rovlarni yopish…",
  bulkOpen: (n: number) => `ochiq: ${n}`,
  bulkOlderCount: (days: number, n: number) => `, ${days} kundan eski: ${n}`,
  bulkWhat: "Nimani yopish",
  bulkOnlyOlder: (days: number) => `Faqat ${days} kundan eskilari`,
  bulkFreshKept: (n: number) => `Yangilariga tegilmaydi: ${n} ta`,
  bulkAllOpen: (n: number) => `Barcha ochiqlari (${n})`,
  bulkInclToday: "Bugungilari ham",
  bulkAck: "Tushunaman: yopilgan so‘rovlarga foto endi bog‘lanmaydi.",
  bulkNoneOlder: (days: number) => `${days} kundan eski so‘rov yo‘q`,
  bulkNoneOpen: "Ochiq so‘rov yo‘q",
  bulkCloseN: (n: number) => `${n} ta so‘rovni yopish`,

  errDenied: "Ruxsat yo‘q: so‘rovlarni menejer yoki egasi yopadi",
  errNotFound: "So‘rov topilmadi — sahifani yangilang",
  errNoConfirm: "Tasdiq olinmadi — «Tushunaman»ni belgilang va qaytadan urinib ko‘ring",
  errNoAck: "So‘rovlarni yopish uchun «Tushunaman»ni belgilang",
  errScope: "Yopish rejimi noma’lum",
  errDaysInt: "Kunlar sonini noldan katta butun son bilan kiriting",
  errDaysRange: (max: number) => `Kunlar soni 1 dan ${max} gacha bo‘lsin`,
};

const fotozapros: Record<Locale, typeof ru> = { ru, uz };
export default fotozapros;
