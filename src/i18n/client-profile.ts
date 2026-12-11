// Тендер ТЗ T-02 — расширенная карточка клиента: вид, e-mail, мессенджеры,
// источник, реквизиты; форма «Новый клиент» / «Изменить клиента».
// Правила словаря — docs/i18n.md.

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  newTitle: "Новый клиент",
  editTitle: "Изменить клиента",
  newMetaTitle: "Новый клиент — Onyx",
  editMetaTitle: "Изменить клиента — Onyx",
  addClient: "Добавить клиента",
  edit: "Изменить",
  save: "Сохранить",
  create: "Добавить клиента",
  saving: "Сохраняем…",
  saved: "Карточка клиента сохранена.",
  created: "Клиент добавлен.",
  notSaved: "Не сохранено",

  groupMain: "Клиент",
  groupContacts: "Контакты",
  groupSource: "Откуда пришёл",
  groupRequisites: "Реквизиты",
  requisitesHint: "Для юрлица, дизайн-студии, подрядчика и застройщика.",

  name: "Имя или название",
  type: "Тип",
  kind: "Вид клиента",
  kindAuto: (label: string) => `По типу: ${label}`,
  phone: "Телефон",
  email: "E-mail",
  extraContacts: "Ещё контакты",
  comment: "Комментарий",
  source: "Источник",
  sourceNone: "Не указан",
  sourceNote: "Уточнение",
  sourceNotePlaceholder: "Кто посоветовал, какая реклама…",

  messengers: {
    telegram: "Telegram",
    whatsapp: "WhatsApp",
    instagram: "Instagram",
  },
  requisites: {
    inn: "ИНН",
    mfo: "МФО",
    account: "Расчётный счёт",
    bank: "Банк",
    legalAddress: "Юр. адрес",
    director: "Директор",
  },

  kinds: {
    INDIVIDUAL: "Физлицо",
    COMPANY: "Юрлицо",
    DESIGN_STUDIO: "Дизайн-студия",
    CONTRACTOR: "Подрядчик",
    DEVELOPER: "Застройщик",
  },
  sources: {
    SHOWROOM: "Шоу-рум",
    REFERRAL: "Рекомендация",
    INSTAGRAM: "Instagram",
    TELEGRAM: "Telegram",
    WEBSITE: "Сайт",
    PARTNER: "Партнёр",
    REPEAT: "Повторный клиент",
    OTHER: "Другое",
  },

  // Карточка.
  responsible: "Ответственный",
  kindFilter: "Вид",
  dealsHistory: "История сделок",

  // Дубли при создании.
  phoneDup: (name: string) => `Клиент с этим телефоном уже есть: ${name}.`,
  openExisting: "Открыть карточку",
  sameName: "Клиент с таким именем уже есть. Если это другой человек — нажмите «Добавить клиента» ещё раз.",
  phoneTaken: (name: string) => `Этот телефон уже у клиента «${name}».`,

  errors: {
    denied: "Недостаточно прав.",
    notFound: "Клиент не найден.",
    forbidden: "Изменять карточку может её менеджер или владелец.",
    noActor: "Войдите заново.",
    failed: "Не удалось сохранить. Попробуйте ещё раз.",
  },

  v: {
    nameRequired: "Укажите имя или название",
    typeRequired: "Выберите тип клиента",
    typeUnknown: "Неизвестный тип клиента",
    phoneRequired: "Укажите телефон",
    phoneShort: "Телефон слишком короткий",
    kindUnknown: "Неизвестный вид клиента",
    emailInvalid: "Проверьте e-mail: например, name@mail.uz",
    sourceUnknown: "Неизвестный источник",
    innInvalid: "ИНН — 9 цифр",
    mfoInvalid: "МФО — 5 цифр",
    accountInvalid: "Расчётный счёт — 20 цифр",
  },
};

const uz: typeof ru = {
  newTitle: "Yangi mijoz",
  editTitle: "Mijozni tahrirlash",
  newMetaTitle: "Yangi mijoz — Onyx",
  editMetaTitle: "Mijozni tahrirlash — Onyx",
  addClient: "Mijoz qo‘shish",
  edit: "Tahrirlash",
  save: "Saqlash",
  create: "Mijoz qo‘shish",
  saving: "Saqlanmoqda…",
  saved: "Mijoz kartasi saqlandi.",
  created: "Mijoz qo‘shildi.",
  notSaved: "Saqlanmadi",

  groupMain: "Mijoz",
  groupContacts: "Kontaktlar",
  groupSource: "Qayerdan kelgan",
  groupRequisites: "Rekvizitlar",
  requisitesHint: "Yuridik shaxs, dizayn-studiya, pudratchi va quruvchi uchun.",

  name: "Ism yoki nomi",
  type: "Turi",
  kind: "Mijoz turi (batafsil)",
  kindAuto: (label: string) => `Turi bo‘yicha: ${label}`,
  phone: "Telefon",
  email: "E-mail",
  extraContacts: "Boshqa kontaktlar",
  comment: "Izoh",
  source: "Manba",
  sourceNone: "Ko‘rsatilmagan",
  sourceNote: "Aniqlik",
  sourceNotePlaceholder: "Kim tavsiya qildi, qaysi reklama…",

  messengers: {
    telegram: "Telegram",
    whatsapp: "WhatsApp",
    instagram: "Instagram",
  },
  requisites: {
    inn: "STIR (INN)",
    mfo: "MFO",
    account: "Hisob raqami",
    bank: "Bank",
    legalAddress: "Yuridik manzil",
    director: "Direktor",
  },

  kinds: {
    INDIVIDUAL: "Jismoniy shaxs",
    COMPANY: "Yuridik shaxs",
    DESIGN_STUDIO: "Dizayn-studiya",
    CONTRACTOR: "Pudratchi",
    DEVELOPER: "Quruvchi",
  },
  sources: {
    SHOWROOM: "Shou-rum",
    REFERRAL: "Tavsiya",
    INSTAGRAM: "Instagram",
    TELEGRAM: "Telegram",
    WEBSITE: "Sayt",
    PARTNER: "Hamkor",
    REPEAT: "Qayta mijoz",
    OTHER: "Boshqa",
  },

  responsible: "Mas’ul",
  kindFilter: "Turi (batafsil)",
  dealsHistory: "Bitimlar tarixi",

  phoneDup: (name: string) => `Bu telefon bilan mijoz bor: ${name}.`,
  openExisting: "Kartani ochish",
  sameName: "Shu ismli mijoz bor. Agar bu boshqa odam bo‘lsa — «Mijoz qo‘shish»ni yana bosing.",
  phoneTaken: (name: string) => `Bu telefon «${name}» mijozida bor.`,

  errors: {
    denied: "Ruxsat yetarli emas.",
    notFound: "Mijoz topilmadi.",
    forbidden: "Kartani uning menejeri yoki egasi o‘zgartiradi.",
    noActor: "Qaytadan kiring.",
    failed: "Saqlab bo‘lmadi. Yana urinib ko‘ring.",
  },

  v: {
    nameRequired: "Ism yoki nomini kiriting",
    typeRequired: "Mijoz turini tanlang",
    typeUnknown: "Noma’lum mijoz turi",
    phoneRequired: "Telefonni kiriting",
    phoneShort: "Telefon juda qisqa",
    kindUnknown: "Noma’lum mijoz turi",
    emailInvalid: "E-mailni tekshiring: masalan, name@mail.uz",
    sourceUnknown: "Noma’lum manba",
    innInvalid: "STIR — 9 ta raqam",
    mfoInvalid: "MFO — 5 ta raqam",
    accountInvalid: "Hisob raqami — 20 ta raqam",
  },
};

const clientProfile: Record<Locale, typeof ru> = { ru, uz };
export default clientProfile;
