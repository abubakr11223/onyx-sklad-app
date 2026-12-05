// «Должники» (/dolzhniki, /dolzhniki/klient/[id]) и подписи денег/покупки из
// src/lib/debts-ui.ts. Правила словаря — docs/i18n.md.

import type { Locale } from "@/lib/i18n/locale";
import { pluralRu } from "@/lib/list-summary";

const ru = {
  metaTitle: "Должники — Onyx",
  title: "Должники",

  // ?err= / ?ok= (коды из actions.ts).
  errors: {
    denied: "Недостаточно прав.",
    notfound: "Долг не найден.",
    already: "Долг уже погашен.",
    inactive: "Долг не активен.",
    date: "Укажите корректную дату погашения.",
    fail: "Не удалось погасить долг.",
    amount: "Сумма платежа — положительное число, не больше остатка долга.",
  },
  errFallback: "Не удалось выполнить действие.",
  ok: {
    repaid: "Долг погашен.",
    paid: "Платёж внесён.",
    clientpaid: "Платёж клиента разложен по долгам.",
  },
  okFallback: "Готово.",

  // Форма платежа.
  sum: "Сумма",
  method: "Способ",
  addPayment: "Внести платёж",
  payAllDebts: "Платёж по всем долгам клиента",
  payMethod: { CASH: "Наличные", CARD: "Карта", TRANSFER: "Перечисление", CREDIT: "В долг" },
  remaining: "Остаток:",

  // Строка / карточка долга.
  colPurchase: "Покупка",
  colAmount: "Сумма долга",
  colDue: "Срок",
  soldOn: (date: string) => `Продажа ${date}`,
  dueOn: (date: string) => `срок ${date}`,
  overdue: "просрочен",
  comment: (text: string) => `Комментарий: ${text}`,
  repaidOn: (date: string) => `Погашен ${date}`,
  acceptPayment: "Принять оплату",
  payments: "Платежи",

  // Итоги.
  kpiDebtUzs: "Долг, сум",
  kpiDebtUsd: "Долг, $",
  kpiDebtors: "Должников",
  kpiOverdue: "Просрочено",
  debtsCount: (n: number) => `${n} ${pluralRu(n, "долг", "долга", "долгов")}`,
  revenueTitle: "Выручка по способам оплаты",
  revenueHint: "Продажи без возвратов.",

  tabActive: "Активные",
  tabRepaid: "Погашенные",

  // Фильтр.
  clientPh: "имя или телефон",
  currency: "Валюта",
  som: "Сум",
  overdueOnly: "Только просроченные",
  apply: "Применить",

  emptyActive: "Активных долгов нет.",
  emptyRepaid: "Погашенных долгов пока нет.",
  totalLine: "Итого:",

  // Деньги и покупка (src/lib/debts-ui.ts).
  money: { som: "сум" },
  purchase: {
    slabs: (n: number) => `${n} плит`,
    area: (a: string) => `${a} м²`,
    SLAB: "Плита",
    PIECE: "Бой/остаток",
    BATCH_VOLUME: "Объём партии",
    WHOLE_BATCH: "Партия целиком",
    PATTERN_VOLUME: "Узор",
  },

  // Платёж клиента по нескольким долгам.
  client: {
    metaTitle: "Платёж клиента — Onyx",
    back: "← Должники",
    title: "Платёж клиента",
    notFound: "Клиент не найден",
    curSom: "сум",
    errTitle: "Платёж не внесён",
    noDebts: "Открытых долгов в этой валюте нет.",
    summary: (n: number, total: string) => `Долгов: ${n} · всего ${total}`,
    brought: "Клиент принёс",
    allocate: "Разложить",
    debtRow: (date: string, left: string) => `Продажа ${date} · остаток ${left}`,
    amountAria: (date: string) => `Сумма на долг от ${date}`,
    closed: "(закрыт)",
    left: (left: string) => `(остаток ${left})`,
  },

  // Тексты ошибок из src/lib/payments.ts и действий — ровно как там; на
  // узбекском подменяются по совпадению (dolzhnikiMessage).
  domain: {
    allocNegative: "Суммы раскладки — неотрицательные числа",
    checkMethodDate: "Проверьте способ и дату платежа",
    amountPositive: "Сумма платежа — положительное число",
    notClientDebt: "Долг не принадлежит клиенту или уже закрыт",
    overDebt: "Сумма по долгу больше его остатка",
    atLeastOne: "Укажите сумму хотя бы по одному долгу",
    notFound: "Долг не найден",
    closed: "Долг уже закрыт — обновите страницу",
    pickMethod: "Выберите способ оплаты",
  },
  /** «Сумма больше всех долгов клиента в этой валюте (X)». */
  overTotal: (total: string) => `Сумма больше всех долгов клиента в этой валюте (${total})`,
};

const uz: typeof ru = {
  metaTitle: "Qarzdorlar — Onyx",
  title: "Qarzdorlar",

  errors: {
    denied: "Ruxsat yetarli emas.",
    notfound: "Qarz topilmadi.",
    already: "Qarz allaqachon yopilgan.",
    inactive: "Qarz faol emas.",
    date: "To‘lov sanasini to‘g‘ri kiriting.",
    fail: "Qarzni yopib bo‘lmadi.",
    amount: "To‘lov summasi — musbat son, qarz qoldig‘idan oshmasin.",
  },
  errFallback: "Amalni bajarib bo‘lmadi.",
  ok: {
    repaid: "Qarz yopildi.",
    paid: "To‘lov kiritildi.",
    clientpaid: "Mijoz to‘lovi qarzlarga taqsimlandi.",
  },
  okFallback: "Tayyor.",

  sum: "Summa",
  method: "Usul",
  addPayment: "To‘lov kiritish",
  payAllDebts: "Mijozning barcha qarzlari bo‘yicha to‘lov",
  payMethod: { CASH: "Naqd", CARD: "Karta", TRANSFER: "O‘tkazma", CREDIT: "Qarzga" },
  remaining: "Qoldiq:",

  colPurchase: "Xarid",
  colAmount: "Qarz summasi",
  colDue: "Muddat",
  soldOn: (date: string) => `Sotuv ${date}`,
  dueOn: (date: string) => `muddat ${date}`,
  overdue: "muddati o‘tgan",
  comment: (text: string) => `Izoh: ${text}`,
  repaidOn: (date: string) => `Yopilgan ${date}`,
  acceptPayment: "To‘lov qabul qilish",
  payments: "To‘lovlar",

  kpiDebtUzs: "Qarz, so‘m",
  kpiDebtUsd: "Qarz, $",
  kpiDebtors: "Qarzdorlar",
  kpiOverdue: "Muddati o‘tgan",
  debtsCount: (n: number) => `${n} qarz`,
  revenueTitle: "To‘lov usullari bo‘yicha tushum",
  revenueHint: "Qaytarishlarsiz sotuvlar.",

  tabActive: "Faol",
  tabRepaid: "Yopilgan",

  clientPh: "ism yoki telefon",
  currency: "Valyuta",
  som: "So‘m",
  overdueOnly: "Faqat muddati o‘tganlar",
  apply: "Qo‘llash",

  emptyActive: "Faol qarzlar yo‘q.",
  emptyRepaid: "Yopilgan qarzlar hozircha yo‘q.",
  totalLine: "Jami:",

  money: { som: "so‘m" },
  purchase: {
    slabs: (n: number) => `${n} plita`,
    area: (a: string) => `${a} m²`,
    SLAB: "Plita",
    PIECE: "Siniq/qoldiq",
    BATCH_VOLUME: "Partiya hajmi",
    WHOLE_BATCH: "Butun partiya",
    PATTERN_VOLUME: "Naqsh",
  },

  client: {
    metaTitle: "Mijoz to‘lovi — Onyx",
    back: "← Qarzdorlar",
    title: "Mijoz to‘lovi",
    notFound: "Mijoz topilmadi",
    curSom: "so‘m",
    errTitle: "To‘lov kiritilmadi",
    noDebts: "Bu valyutada ochiq qarz yo‘q.",
    summary: (n: number, total: string) => `Qarzlar: ${n} · jami ${total}`,
    brought: "Mijoz olib keldi",
    allocate: "Taqsimlash",
    debtRow: (date: string, left: string) => `Sotuv ${date} · qoldiq ${left}`,
    amountAria: (date: string) => `${date} sanadagi qarz uchun summa`,
    closed: "(yopildi)",
    left: (left: string) => `(qoldiq ${left})`,
  },

  domain: {
    allocNegative: "Taqsimot summalari — manfiy bo‘lmagan sonlar",
    checkMethodDate: "To‘lov usuli va sanasini tekshiring",
    amountPositive: "To‘lov summasi — musbat son",
    notClientDebt: "Qarz bu mijozga tegishli emas yoki yopilgan",
    overDebt: "Qarz bo‘yicha summa uning qoldig‘idan ko‘p",
    atLeastOne: "Kamida bitta qarz bo‘yicha summa kiriting",
    notFound: "Qarz topilmadi",
    closed: "Qarz allaqachon yopilgan — sahifani yangilang",
    pickMethod: "To‘lov usulini tanlang",
  },
  overTotal: (total: string) => `Summa mijozning bu valyutadagi barcha qarzlaridan ko‘p (${total})`,
};

const dolzhniki: Record<Locale, typeof ru> = { ru, uz };
export default dolzhniki;

/** Русский текст ошибки платежа (payments.ts / действие) → язык интерфейса. */
export function dolzhnikiMessage(message: string, locale: Locale): string {
  if (locale === "ru") return message;
  const keys = Object.keys(ru.domain) as (keyof typeof ru.domain)[];
  const k = keys.find((key) => ru.domain[key] === message);
  if (k) return dolzhniki[locale].domain[k];
  const over = /^Сумма больше всех долгов клиента в этой валюте \((.*)\)$/.exec(message);
  if (over) return dolzhniki[locale].overTotal(over[1]);
  return message;
}
