// Заявки (лиды): очередь менеджера /zayavki, кабинет партнёра /moi-zayavki,
// подписи статусов/видов/источников (src/lib/leads.ts) и тексты объёма и
// ошибок «Заявки на объём» (src/lib/partners.ts). Тексты уведомлений в
// Telegram (formatPartnerLeadNotification) — не здесь. Правила — docs/i18n.md.

import { countRu } from "@/lib/list-summary";
import type { Locale } from "@/lib/i18n/locale";
import type { LeadKind, LeadSource, LeadStatus } from "@prisma/client";

const ru = {
  // Подписи (src/lib/leads.ts).
  status: {
    NEW: "Новая",
    CONTACTED: "Менеджер связался",
    CLOSED: "Закрыта",
  } as Record<LeadStatus, string>,
  kind: {
    REQUEST: "Заявка",
    VIEW: "Интерес (посмотрел)",
    TEXTURE_DOWNLOAD: "Интерес: скачал текстуру",
  } as Record<LeadKind, string>,
  source: {
    PARTNER: "Партнёр",
    QR_CATALOG: "QR / каталог",
  } as Record<LeadSource, string>,

  // Объём и остаток (src/lib/partners.ts).
  volSlabs: (n: number) => countRu(n, "плита", "плиты", "плит"),
  volUnknown: "объём не указан",

  // Ошибки «Заявки на объём» (?leadErr=<код>).
  volErr: {
    volume: "Укажите объём: плиты или м².",
    slabs: "Плиты — целое положительное число.",
    area: "Площадь — положительное число, например 12,5.",
    due: "Срок — дата не раньше сегодняшней.",
  },
  volErrSite: (max: number) => `Объект — не длиннее ${max} символов.`,
  volErrNote: (max: number) => `Комментарий — не длиннее ${max} символов.`,

  // /zayavki — очередь менеджера.
  metaTitle: "Заявки — Onyx",
  title: "Заявки",
  subtitle: "Заявки и интересы партнёров, заявки клиентов с QR.",
  transition: {
    NEW: "Вернуть в новые",
    CONTACTED: "Связался",
    CLOSED: "Закрыть",
  } as Record<LeadStatus, string>,
  err: {
    denied: "Недостаточно прав.",
    notfound: "Заявка не найдена.",
    status: "Неизвестный статус. Обновите страницу.",
    transition: "Этот статус сейчас выбрать нельзя. Обновите страницу.",
  } as Record<string, string>,
  errFailed: "Не удалось выполнить действие.",
  ok: {
    updated: "Статус заявки обновлён.",
  } as Record<string, string>,
  fStatus: "Статус",
  fPartnerType: "Тип партнёра",
  fPartners: "Партнёры",
  fMine: "Мои",
  emptyWithStatus: (status: string) => `Заявок со статусом «${status}» нет.`,
  empty: "Заявок пока нет.",
  noStoneType: "Вид не указан",
  from: "От:",
  clientFallback: "клиент",
  inClients: "в «Клиентах»:",
  leads: "ведёт:",
  partnerManager: "Менеджер партнёра:",
  notAssigned: "не закреплён",
  viewBody: "Открыл карточку, объём не запрашивал.",
  textureBody: (code: string) => `Скачал текстуру для 3D${code ? ` (${code})` : ""}.`,
  request: "Запрос:",
  slabsAbbr: (n: number) => `${n} пл.`,
  freeNow: "Свободно сейчас:",
  lessThanRequest: " — меньше запроса",
  phone: "Телефон:",
  contact: "Контакт:",
  site: "Объект:",
  due: "Срок:",
  saleByLead: "Продажа по заявке:",
  inSalesHistory: "в «Истории продаж»",
  codeFromCard: "Код с карточки:",
  comment: "Комментарий:",
  makeSale: "Оформить продажу",
  showMore: "Показать ещё →",

  // /moi-zayavki — кабинет партнёра.
  myMetaTitle: "Мои заявки — Onyx",
  myTitle: "Мои заявки",
  myManager: "Ваш менеджер:",
  myEmpty: "Заявок пока нет. Заявку на объём можно оставить в карточке камня.",
  openCatalog: "Открыть каталог",
  stoneUnknown: "Камень не указан",
  fromDate: (date: string) => `от ${date}`,
  dVolume: "Объём",
  dSite: "Объект",
  dDue: "Срок",
  dManager: "Менеджер",
  dComment: "Комментарий",
};

const uz: typeof ru = {
  status: {
    NEW: "Yangi",
    CONTACTED: "Menejer bog‘landi",
    CLOSED: "Yopilgan",
  },
  kind: {
    REQUEST: "Ariza",
    VIEW: "Qiziqish (ko‘rdi)",
    TEXTURE_DOWNLOAD: "Qiziqish: teksturani yuklab oldi",
  },
  source: {
    PARTNER: "Hamkor",
    QR_CATALOG: "QR / katalog",
  },

  volSlabs: (n: number) => `${n} plita`,
  volUnknown: "hajm ko‘rsatilmagan",

  volErr: {
    volume: "Hajmni kiriting: plita yoki m².",
    slabs: "Plitalar — musbat butun son.",
    area: "Maydon — musbat son, masalan 12,5.",
    due: "Muddat — bugundan oldingi sana bo‘lmasin.",
  },
  volErrSite: (max: number) => `Obyekt — ${max} belgidan oshmasin.`,
  volErrNote: (max: number) => `Izoh — ${max} belgidan oshmasin.`,

  metaTitle: "Arizalar — Onyx",
  title: "Arizalar",
  subtitle: "Hamkorlarning arizalari va qiziqishlari, QR orqali mijozlar arizalari.",
  transition: {
    NEW: "Yangilarga qaytarish",
    CONTACTED: "Bog‘landim",
    CLOSED: "Yopish",
  },
  err: {
    denied: "Ruxsat yetarli emas.",
    notfound: "Ariza topilmadi.",
    status: "Noma’lum holat. Sahifani yangilang.",
    transition: "Bu holatni hozir tanlab bo‘lmaydi. Sahifani yangilang.",
  },
  errFailed: "Amalni bajarib bo‘lmadi.",
  ok: {
    updated: "Ariza holati yangilandi.",
  },
  fStatus: "Holat",
  fPartnerType: "Hamkor turi",
  fPartners: "Hamkorlar",
  fMine: "Meniki",
  emptyWithStatus: (status: string) => `«${status}» holatidagi arizalar yo‘q.`,
  empty: "Hozircha arizalar yo‘q.",
  noStoneType: "Tur ko‘rsatilmagan",
  from: "Kimdan:",
  clientFallback: "mijoz",
  inClients: "«Mijozlar»da:",
  leads: "olib boradi:",
  partnerManager: "Hamkor menejeri:",
  notAssigned: "biriktirilmagan",
  viewBody: "Kartochkani ochdi, hajm so‘ramadi.",
  textureBody: (code: string) => `3D uchun teksturani yuklab oldi${code ? ` (${code})` : ""}.`,
  request: "So‘rov:",
  slabsAbbr: (n: number) => `${n} plita`,
  freeNow: "Hozir bo‘sh:",
  lessThanRequest: " — so‘rovdan kam",
  phone: "Telefon:",
  contact: "Aloqa:",
  site: "Obyekt:",
  due: "Muddat:",
  saleByLead: "Ariza bo‘yicha sotuv:",
  inSalesHistory: "«Sotuvlar tarixi»da",
  codeFromCard: "Kartochkadagi kod:",
  comment: "Izoh:",
  makeSale: "Sotuvni rasmiylashtirish",
  showMore: "Yana ko‘rsatish →",

  myMetaTitle: "Mening arizalarim — Onyx",
  myTitle: "Mening arizalarim",
  myManager: "Menejeringiz:",
  myEmpty: "Hozircha arizalar yo‘q. Hajmga arizani tosh kartochkasida qoldirish mumkin.",
  openCatalog: "Katalogni ochish",
  stoneUnknown: "Tosh ko‘rsatilmagan",
  fromDate: (date: string) => `Yuborilgan: ${date}`,
  dVolume: "Hajm",
  dSite: "Obyekt",
  dDue: "Muddat",
  dManager: "Menejer",
  dComment: "Izoh",
};

export type LeadsMessages = typeof ru;

const leads: Record<Locale, typeof ru> = { ru, uz };
export default leads;
