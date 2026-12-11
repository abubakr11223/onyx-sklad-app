// «Клиенты» (/klienty, /klienty/[id]) и общие подписи справочников
// клиентов/объектов (тип продажи, способ оплаты, KPI). Правила словаря —
// docs/i18n.md. Общие слова (Поиск, Все, Телефон, Менеджер) — в common.

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  metaTitle: "Клиенты — Onyx",
  cardMetaTitle: "Клиент — Onyx",
  title: "Клиенты",
  back: "← Клиенты",
  searchPlaceholder: "Имя, телефон или e-mail",
  type: "Тип",
  find: "Найти",

  clientType: {
    B2C: "Частный",
    B2B: "Компания",
  },

  colSales: "Продаж",
  colPurchases: "Покупки",
  colDebt: "Долг",
  debtWord: "долг",
  salesCount: "Продаж:",

  nothingFoundTitle: "Ничего не найдено",
  changeFilters: "Измените условия поиска.",
  emptyTitle: "Клиентов пока нет",
  emptyBody: "Добавьте клиента кнопкой «Добавить клиента» или при оформлении продажи.",
  // Q1 — карточка клиента, которого менеджер не видит.
  otherManagerTitle: "Этот клиент у другого менеджера",
  otherManagerBody: "Карточку ведёт другой менеджер. Нужен доступ — спросите владельца.",

  // Деньги и объём (src/lib/clients-directory.ts — formatMoneyLoc / formatVolumeLine).
  sum: "сум",

  // Карточка клиента.
  extraContacts: "Ещё:",
  totalsAria: "Итоги",
  kpiPurchased: "Куплено (активные продажи)",
  kpiDebt: "В долгу (активные)",
  kpiVolume: "Объём",
  kpiSales: "Продаж (без возвратов)",
  tabsLabel: "Разделы карточки клиента",
  tabs: {
    prodazhi: "Продажи",
    obekty: "Объекты",
    dolgi: "Долги",
    broni: "Брони",
    obraztsy: "Образцы",
    podborki: "Подборки",
  },
  sitesHeading: (n: number) => `Объекты (${n})`,
  noSites: "Нет привязанных объектов.",
  noVolume: "без объёма",
  salesHeading: (n: number) => `Продажи (${n})`,
  noSales: "Продаж нет.",
  returned: "возврат",
  slabsShort: (n: number) => `${n} пл.`,
  siteOf: (name: string) => `объект: ${name}`,
  noSite: "без объекта",
  debtsHeading: (n: number) => `Активные долги (${n})`,
  payDebt: (currency: string) => `Внести платёж клиента (${currency})`,
  noDebts: "Активных долгов нет.",
  dueDate: (date: string) => `срок ${date}`,
  toDebtors: "к должникам",
  reservationsHeading: (n: number) => `Активные брони (${n})`,
  noReservations: "Активных броней нет.",
  until: (date: string) => `до ${date}`,
  samplesHeading: (n: number) => `Активные образцы (${n})`,
  noSamples: "Активных образцов нет.",
  overdue: "просрочен",
  allSamples: "Все образцы",
  collectionsHeading: (n: number) => `Подборки камней (${n})`,
  noCollectionsBefore: "Подборок нет. Собрать подборку можно в разделе ",
  noCollectionsLink: "«Подборки»",
  noCollectionsAfter: ".",
  collectionClosed: "закрыта",
  stonesCount: "камней:",
  likesCount: "нравится:",
  clientLink: "Ссылка клиента",

  // Язык документов клиента (накладная печатается на нём).
  docLanguage: "Язык документов",
  langSaved: "Язык документов сохранён.",
  errors: {
    denied: "Недостаточно прав.",
    notfound: "Клиент не найден.",
    locale: "Выберите язык из списка.",
  },
  done: "Готово",

  // Тип продажи / брони (код SaleRecord.targetType).
  targetType: {
    SLAB: "Плита",
    PIECE: "Бой / остаток",
    BATCH_VOLUME: "Объём из партии",
    PATTERN_VOLUME: "Узор",
    WHOLE_BATCH: "Партия целиком",
    SHOWROOM: "Шоу-рум",
  } as Record<string, string>,

  // Способ оплаты (код SaleRecord.paymentMethod).
  paymentMethod: {
    CASH: "Наличные",
    CARD: "Карта",
    CREDIT: "В долг",
    TRANSFER: "Перечисление",
  } as Record<string, string>,
};

const uz: typeof ru = {
  metaTitle: "Mijozlar — Onyx",
  cardMetaTitle: "Mijoz — Onyx",
  title: "Mijozlar",
  back: "← Mijozlar",
  searchPlaceholder: "Ism, telefon yoki e-mail",
  type: "Turi",
  find: "Topish",

  clientType: {
    B2C: "Xususiy",
    B2B: "Kompaniya",
  },

  colSales: "Sotuvlar",
  colPurchases: "Xaridlar",
  colDebt: "Qarz",
  debtWord: "qarz",
  salesCount: "Sotuvlar:",

  nothingFoundTitle: "Hech narsa topilmadi",
  changeFilters: "Qidiruv shartlarini o‘zgartiring.",
  emptyTitle: "Hozircha mijozlar yo‘q",
  emptyBody: "Mijozni «Mijoz qo‘shish» tugmasi bilan yoki sotuvda qo‘shing.",
  otherManagerTitle: "Bu mijoz boshqa menejerda",
  otherManagerBody: "Kartochkani boshqa menejer yuritadi. Kirish kerak bo‘lsa — egasidan so‘rang.",

  sum: "so‘m",

  extraContacts: "Qo‘shimcha:",
  totalsAria: "Yakunlar",
  kpiPurchased: "Xarid qilingan (faol sotuvlar)",
  kpiDebt: "Qarzda (faol)",
  kpiVolume: "Hajm",
  kpiSales: "Sotuvlar (qaytarishlarsiz)",
  tabsLabel: "Mijoz kartasi bo‘limlari",
  tabs: {
    prodazhi: "Sotuvlar",
    obekty: "Obyektlar",
    dolgi: "Qarzlar",
    broni: "Bronlar",
    obraztsy: "Namunalar",
    podborki: "To‘plamlar",
  },
  sitesHeading: (n: number) => `Obyektlar (${n})`,
  noSites: "Bog‘langan obyektlar yo‘q.",
  noVolume: "hajmsiz",
  salesHeading: (n: number) => `Sotuvlar (${n})`,
  noSales: "Sotuvlar yo‘q.",
  returned: "qaytarilgan",
  slabsShort: (n: number) => `${n} plita`,
  siteOf: (name: string) => `obyekt: ${name}`,
  noSite: "obyektsiz",
  debtsHeading: (n: number) => `Faol qarzlar (${n})`,
  payDebt: (currency: string) => `Mijoz to‘lovini kiritish (${currency})`,
  noDebts: "Faol qarzlar yo‘q.",
  dueDate: (date: string) => `muddat ${date}`,
  toDebtors: "qarzdorlarga",
  reservationsHeading: (n: number) => `Faol bronlar (${n})`,
  noReservations: "Faol bronlar yo‘q.",
  until: (date: string) => `${date} gacha`,
  samplesHeading: (n: number) => `Faol namunalar (${n})`,
  noSamples: "Faol namunalar yo‘q.",
  overdue: "muddati o‘tgan",
  allSamples: "Barcha namunalar",
  collectionsHeading: (n: number) => `Tosh to‘plamlari (${n})`,
  noCollectionsBefore: "To‘plamlar yo‘q. To‘plamni ",
  noCollectionsLink: "«To‘plamlar»",
  noCollectionsAfter: " bo‘limida yig‘ish mumkin.",
  collectionClosed: "yopilgan",
  stonesCount: "toshlar:",
  likesCount: "yoqdi:",
  clientLink: "Mijoz havolasi",

  docLanguage: "Hujjatlar tili",
  langSaved: "Hujjatlar tili saqlandi.",
  errors: {
    denied: "Ruxsat yetarli emas.",
    notfound: "Mijoz topilmadi.",
    locale: "Ro‘yxatdan tilni tanlang.",
  },
  done: "Tayyor",

  targetType: {
    SLAB: "Plita",
    PIECE: "Siniq / qoldiq",
    BATCH_VOLUME: "Partiyadan hajm",
    PATTERN_VOLUME: "Naqsh",
    WHOLE_BATCH: "Butun partiya",
    SHOWROOM: "Shourum",
  },

  paymentMethod: {
    CASH: "Naqd",
    CARD: "Karta",
    CREDIT: "Qarzga",
    TRANSFER: "O‘tkazma",
  },
};

const klienty: Record<Locale, typeof ru> = { ru, uz };
export default klienty;
