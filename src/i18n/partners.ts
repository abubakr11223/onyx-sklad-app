// «Партнёры» /partnery: заводит владелец или менеджер, тип партнёра,
// закреплённый менеджер, вход и пароль. Подписи типов — src/i18n/roles.ts
// (partnerTypeLabel). Правила словаря — docs/i18n.md.

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  metaTitle: "Партнёры — Onyx",
  title: "Партнёры",

  err: {
    denied: "Недостаточно прав.",
    name: "Укажите имя.",
    email: "Введите корректный email.",
    phone: "Проверьте номер телефона.",
    type: "Выберите тип партнёра.",
    manager: "Менеджер не найден или отключён.",
    email_taken: "Этот логин уже занят.",
    phone_taken: "Этот телефон уже привязан к другому аккаунту.",
    notfound: "Партнёр не найден.",
  } as Record<string, string>,
  errPassword: (min: number) => `Пароль — не короче ${min} символов.`,
  errFailed: "Не удалось выполнить действие.",
  ok: {
    created: "Партнёр заведён. Передайте ему логин и пароль.",
    updated: "Сохранено.",
    activated: "Партнёр снова может входить.",
    deactivated: "Вход партнёра отключён.",
    password: "Пароль изменён.",
  } as Record<string, string>,

  managerNone: "Не закреплён (заявки всем менеджерам)",
  managerOwner: " (владелец)",
  managerNoTelegram: " — без Telegram",

  newPartner: "Новый партнёр",
  fName: "Имя / компания",
  fType: "Тип",
  fLogin: "Логин (email)",
  fPassword: (min: number) => `Пароль (не короче ${min})`,
  fPhone: "Телефон (необязательно)",
  fManager: "Закреплённый менеджер",
  create: "Завести партнёра",
  all: "Все",
  show: "Показать",

  emptyType: "Партнёров этого типа нет.",
  empty: "Партнёров пока нет.",
  requests: "Заявок:",
  manager: "Менеджер:",
  managerDisabled: "отключён",
  notAssigned: "не закреплён",
  disabledBadge: "отключён",
  save: "Сохранить",
  disableLogin: "Отключить вход",
  enableLogin: "Включить вход",
  newPassword: "Новый пароль",
  passwordPlaceholder: (min: number) => `Не короче ${min}`,
  change: "Сменить",
  // Правка 30 — тихая история интереса в карточке партнёра.
  interestTitle: "Интерес",
  interestViewed: "Смотрел:",
  interestTextures: "скачал текстуру:",

  // Сводка по партнёрам (loadPartnerSummary): отключённый партнёр.
  disabledSuffix: "(отключён)",
};

const uz: typeof ru = {
  metaTitle: "Hamkorlar — Onyx",
  title: "Hamkorlar",

  err: {
    denied: "Ruxsat yetarli emas.",
    name: "Ismni kiriting.",
    email: "To‘g‘ri email kiriting.",
    phone: "Telefon raqamini tekshiring.",
    type: "Hamkor turini tanlang.",
    manager: "Menejer topilmadi yoki o‘chirilgan.",
    email_taken: "Bu login band.",
    phone_taken: "Bu telefon boshqa akkauntga biriktirilgan.",
    notfound: "Hamkor topilmadi.",
  },
  errPassword: (min: number) => `Parol — kamida ${min} belgi.`,
  errFailed: "Amalni bajarib bo‘lmadi.",
  ok: {
    created: "Hamkor qo‘shildi. Unga login va parolni bering.",
    updated: "Saqlandi.",
    activated: "Hamkor yana kira oladi.",
    deactivated: "Hamkorning kirishi o‘chirildi.",
    password: "Parol o‘zgartirildi.",
  },

  managerNone: "Biriktirilmagan (barcha menejerlarga)",
  managerOwner: " (egasi)",
  managerNoTelegram: " — Telegramsiz",

  newPartner: "Yangi hamkor",
  fName: "Ism / kompaniya",
  fType: "Turi",
  fLogin: "Login (email)",
  fPassword: (min: number) => `Parol (kamida ${min})`,
  fPhone: "Telefon (ixtiyoriy)",
  fManager: "Biriktirilgan menejer",
  create: "Hamkorni qo‘shish",
  all: "Barchasi",
  show: "Ko‘rsatish",

  emptyType: "Bu turdagi hamkorlar yo‘q.",
  empty: "Hozircha hamkorlar yo‘q.",
  requests: "Arizalar:",
  manager: "Menejer:",
  managerDisabled: "o‘chirilgan",
  notAssigned: "biriktirilmagan",
  disabledBadge: "o‘chirilgan",
  save: "Saqlash",
  disableLogin: "Kirishni o‘chirish",
  enableLogin: "Kirishni yoqish",
  newPassword: "Yangi parol",
  passwordPlaceholder: (min: number) => `Kamida ${min}`,
  change: "O‘zgartirish",
  interestTitle: "Qiziqish",
  interestViewed: "Ko‘rdi:",
  interestTextures: "teksturani yuklab oldi:",

  disabledSuffix: "(o‘chirilgan)",
};

export type PartnersMessages = typeof ru;

const partners: Record<Locale, typeof ru> = { ru, uz };
export default partners;
