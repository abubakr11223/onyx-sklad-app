// «Объекты» (/obekty, /obekty/[id]) и подписи объекта в карточке клиента.
// Правила словаря — docs/i18n.md. Общие подписи списка (Найти, Тип, KPI
// «Объём», «возврат», способы оплаты) — в klienty.

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  metaTitle: "Объекты — Onyx",
  cardMetaTitle: "Объект — Onyx",
  title: "Объекты",
  back: "← Объекты",
  searchPlaceholder: "Название, адрес, заказчик",
  customer: "Заказчик",

  siteType: {
    RESIDENTIAL: "Жилой",
    COMMERCIAL: "Коммерческий",
    OTHER: "Другое",
  },
  siteStatus: {
    ACTIVE: "Активен",
    COMPLETED: "Завершён",
  },

  colSite: "Объект",
  colVolume: "Объём",
  volumeDash: "объём: —",
  emptyTitle: "Объектов пока нет",
  emptyBody: "Объект добавляется при оформлении продажи.",

  // Карточка объекта.
  ok: {
    completed: "Объект отмечен завершённым.",
  },
  errors: {
    denied: "Недостаточно прав.",
    notfound: "Объект не найден.",
    already: "Объект уже завершён.",
    fail: "Не удалось обновить статус.",
  },
  done: "Готово",
  address: "Адрес:",
  contactOnSite: "Контакт на объекте:",
  totalsAria: "Итоги отгрузки",
  kpiSum: "Сумма (активные продажи)",
  kpiDebt: "В долгу по объекту",
  markCompleted: "Отметить завершённым",
  salesHeading: (n: number) => `Продажи по объекту (${n})`,
  noSales: "Продаж по объекту нет.",
};

const uz: typeof ru = {
  metaTitle: "Obyektlar — Onyx",
  cardMetaTitle: "Obyekt — Onyx",
  title: "Obyektlar",
  back: "← Obyektlar",
  searchPlaceholder: "Nomi, manzil, buyurtmachi",
  customer: "Buyurtmachi",

  siteType: {
    RESIDENTIAL: "Turar joy",
    COMMERCIAL: "Tijorat",
    OTHER: "Boshqa",
  },
  siteStatus: {
    ACTIVE: "Faol",
    COMPLETED: "Yakunlangan",
  },

  colSite: "Obyekt",
  colVolume: "Hajm",
  volumeDash: "hajm: —",
  emptyTitle: "Hozircha obyektlar yo‘q",
  emptyBody: "Obyekt sotuv rasmiylashtirilganda qo‘shiladi.",

  ok: {
    completed: "Obyekt yakunlangan deb belgilandi.",
  },
  errors: {
    denied: "Ruxsat yetarli emas.",
    notfound: "Obyekt topilmadi.",
    already: "Obyekt allaqachon yakunlangan.",
    fail: "Holatni yangilab bo‘lmadi.",
  },
  done: "Tayyor",
  address: "Manzil:",
  contactOnSite: "Obyektdagi aloqa shaxsi:",
  totalsAria: "Jo‘natish yakunlari",
  kpiSum: "Summa (faol sotuvlar)",
  kpiDebt: "Obyekt bo‘yicha qarz",
  markCompleted: "Yakunlangan deb belgilash",
  salesHeading: (n: number) => `Obyekt bo‘yicha sotuvlar (${n})`,
  noSales: "Obyekt bo‘yicha sotuvlar yo‘q.",
};

const obekty: Record<Locale, typeof ru> = { ru, uz };
export default obekty;
