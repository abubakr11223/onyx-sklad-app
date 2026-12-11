// «Сводка» (/svodka): рейтинг клиентов, продажи по менеджерам, сканы, ИИ-поиск,
// партнёры, объекты. Подписи периодов — для src/lib/svodka-ratings.ts.
// Правила словаря — docs/i18n.md.

import type { Locale } from "@/lib/i18n/locale";
import { pluralRu } from "@/lib/list-summary";

const ru = {
  metaTitle: "Сводка — Onyx",
  title: "Сводка",
  ownerTitle: "Сводка владельца",

  som: "сум",
  periodAll: "за всё время",
  period: (caption: string) => `Период: ${caption}.`,
  ariaPeriod: "Период",
  ariaSort: "Сортировка",
  periods: {
    today: "Сегодня",
    month: "Этот месяц",
    "prev-month": "Прошлый месяц",
    quarter: "Квартал",
    year: "Год",
    all: "Всё время",
  },
  // U2-C — короткие подписи сегмента периода (телефон: 5 сегментов в ряд).
  periodsShort: {
    today: "Сегодня",
    month: "Месяц",
    "prev-month": "Прошлый",
    quarter: "Квартал",
    year: "Год",
    all: "Всё",
  },
  sortOption: {
    "amount-UZS": "По сумме, сум",
    "amount-USD": "По сумме, $",
    area: "По м²",
    count: "По числу продаж",
  },

  // Рейтинг клиентов.
  ratingTitle: "Рейтинг клиентов",
  directory: "справочник",
  ownOnly: " Только ваши клиенты.",
  ratingNote: " Без возвратов. Долг — текущий остаток.",
  ratingEmpty: "Нет продаж клиентам за период.",
  colType: "Тип",
  colSumUzs: "Сумма, сум",
  colSumUsd: "Сумма, $",
  colM2: "м²",
  colSales: "Продаж",
  colDebt: "Долг",
  clientsCount: (n: number) => `Клиентов: ${n}`,
  showAll: "показать всех",
  expandAll: "Показать все",
  clientType: { B2C: "Частный", B2B: "Компания" },

  // Продажи по менеджерам.
  managersTitle: "Продажи по менеджерам",
  managersNote: "«Собрано» — платежи за период минус возвраты денег.",
  managersEmpty: "Нет продаж и платежей за период.",
  inactive: "неактивен",
  colCollectedUzs: "Собрано, сум",
  colCollectedUsd: "Собрано, $",
  // Q1 — под отрицательным «Собрано»: возвраты периода больше оплат периода.
  collectedNegative: "возвратов больше, чем оплат",
  colClientDebt: "Долг клиентов",

  // ИИ-поиск.
  aiTitle: "ИИ-поиск: что ищут",
  aiNote: (total: number, photo: number) => `Запросов: ${total}, из них по фото: ${photo}.`,
  aiEmpty: "За период текстовых ИИ-запросов не было.",
  colQuery: "Запрос",
  colTimes: "Раз",
  colInStock: "В наличии",
  notInStock: "нет на складе",

  // Партнёры.
  partnersTitle: "Партнёры",
  partnersNote: "«Интересы» — просмотры карточек и скачанные текстуры.",
  partnersEmpty: "Партнёров пока нет —",
  partnersAdd: "добавить",
  managerOf: (name: string) => `менеджер: ${name}`,
  colPartner: "Партнёр",
  colRequests: "Заявки",
  colInterests: "Интересы",
  colPartnerSales: "Продажи",

  // Сканы.
  scansTitle: "Чаще всего сканируют",
  scansNote: "Сканы сотрудников не считаются.",
  scansEmpty: "За период карточки по QR не открывали.",
  colOpens: "Открытий",
  codeKind: {
    STONE_TYPE: "Вид камня",
    BATCH: "Партия",
    PATTERN: "Узор",
    SLAB: "Плита",
    PIECE: "Бой / остаток",
  },

  // Итоги владельца.
  dateFrom: "С",
  dateTo: "По",
  revenue: "Выручка периода",
  salesNoReturns: (n: number) => `Продаж (без возвратов): ${n}`,
  b2bHint: "(компания или объект)",
  b2cHint: "(частные без объекта)",
  volumeNone: "объём: —",
  salesCount: (n: number) => `${n} ${pluralRu(n, "продажа", "продажи", "продаж")}`,
  unlinked: "Без карточки клиента:",
  notInSegments: "(не в B2B/B2C)",
  slabsCount: (n: number) => `${n} ${pluralRu(n, "плита", "плиты", "плит")}`,
  area: (a: string) => `${a} м²`,

  // Объекты.
  sitesTitle: "Топ объектов",
  sitesAll: "все",
  sitesEmpty: "Нет продаж с привязкой к объекту за период.",
  colSum: "Сумма",
  colSite: "Объект",
  noData: "Нет данных за выбранный период.",
};

const uz: typeof ru = {
  metaTitle: "Hisobot — Onyx",
  title: "Hisobot",
  ownerTitle: "Egasi hisoboti",

  som: "so‘m",
  periodAll: "butun davr uchun",
  period: (caption: string) => `Davr: ${caption}.`,
  ariaPeriod: "Davr",
  ariaSort: "Saralash",
  periods: {
    today: "Bugun",
    month: "Shu oy",
    "prev-month": "O‘tgan oy",
    quarter: "Chorak",
    year: "Yil",
    all: "Butun davr",
  },
  periodsShort: {
    today: "Bugun",
    month: "Shu oy",
    "prev-month": "O‘tgan",
    quarter: "Chorak",
    year: "Yil",
    all: "Hammasi",
  },
  sortOption: {
    "amount-UZS": "Summa bo‘yicha, so‘m",
    "amount-USD": "Summa bo‘yicha, $",
    area: "m² bo‘yicha",
    count: "Sotuvlar soni bo‘yicha",
  },

  ratingTitle: "Mijozlar reytingi",
  directory: "ma’lumotnoma",
  ownOnly: " Faqat sizning mijozlaringiz.",
  ratingNote: " Qaytarishlarsiz. Qarz — joriy qoldiq.",
  ratingEmpty: "Davr uchun mijozlarga sotuv yo‘q.",
  colType: "Turi",
  colSumUzs: "Summa, so‘m",
  colSumUsd: "Summa, $",
  colM2: "m²",
  colSales: "Sotuvlar",
  colDebt: "Qarz",
  clientsCount: (n: number) => `Mijozlar: ${n}`,
  showAll: "hammasini ko‘rsatish",
  expandAll: "Hammasini ko‘rsatish",
  clientType: { B2C: "Xususiy", B2B: "Kompaniya" },

  managersTitle: "Menejerlar bo‘yicha sotuvlar",
  managersNote: "«Yig‘ildi» — davr to‘lovlari minus qaytarilgan pullar.",
  managersEmpty: "Davr uchun sotuv va to‘lov yo‘q.",
  inactive: "faol emas",
  colCollectedUzs: "Yig‘ildi, so‘m",
  colCollectedUsd: "Yig‘ildi, $",
  collectedNegative: "qaytarish to‘lovdan ko‘p",
  colClientDebt: "Mijozlar qarzi",

  aiTitle: "SI qidiruv: nima qidirishadi",
  aiNote: (total: number, photo: number) => `So‘rovlar: ${total}, shundan foto bo‘yicha: ${photo}.`,
  aiEmpty: "Davr uchun matnli SI so‘rovlari bo‘lmadi.",
  colQuery: "So‘rov",
  colTimes: "Marta",
  colInStock: "Mavjud",
  notInStock: "omborda yo‘q",

  partnersTitle: "Hamkorlar",
  partnersNote: "«Qiziqishlar» — kartochka ko‘rishlari va yuklab olingan teksturalar.",
  partnersEmpty: "Hozircha hamkorlar yo‘q —",
  partnersAdd: "qo‘shish",
  managerOf: (name: string) => `menejer: ${name}`,
  colPartner: "Hamkor",
  colRequests: "Arizalar",
  colInterests: "Qiziqishlar",
  colPartnerSales: "Sotuvlar",

  scansTitle: "Eng ko‘p skanerlanadi",
  scansNote: "Xodimlar skanlari hisobga olinmaydi.",
  scansEmpty: "Davr uchun QR orqali kartochka ochilmadi.",
  colOpens: "Ochilishlar",
  codeKind: {
    STONE_TYPE: "Tosh turi",
    BATCH: "Partiya",
    PATTERN: "Naqsh",
    SLAB: "Plita",
    PIECE: "Siniq / qoldiq",
  },

  dateFrom: "Dan",
  dateTo: "Gacha",
  revenue: "Davr tushumi",
  salesNoReturns: (n: number) => `Sotuvlar (qaytarishlarsiz): ${n}`,
  b2bHint: "(kompaniya yoki obyekt)",
  b2cHint: "(obyektsiz xususiy)",
  volumeNone: "hajm: —",
  salesCount: (n: number) => `${n} sotuv`,
  unlinked: "Mijoz kartochkasisiz:",
  notInSegments: "(B2B/B2C ga kirmaydi)",
  slabsCount: (n: number) => `${n} plita`,
  area: (a: string) => `${a} m²`,

  sitesTitle: "Top obyektlar",
  sitesAll: "barchasi",
  sitesEmpty: "Davr uchun obyektga bog‘langan sotuv yo‘q.",
  colSum: "Summa",
  colSite: "Obyekt",
  noData: "Tanlangan davr uchun ma’lumot yo‘q.",
};

const svodka: Record<Locale, typeof ru> = { ru, uz };
export default svodka;
