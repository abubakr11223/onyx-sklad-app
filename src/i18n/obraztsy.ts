// Страница «Образцы» (/obraztsy): сводка, вкладки, карточки образцов,
// возврат/продление/продажа образца, выдача образца из формы продажи.
// Правила словаря — docs/i18n.md. Сообщения lib/samples — в sales-labels.ts.

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  metaTitle: "Образцы — Onyx",
  title: "Образцы",
  doneTitle: "Готово",
  ok: {
    issued: "Образец выдан. Склад подтвердит выдачу в «Отгрузках».",
    returned: "Образец возвращён на склад.",
    sold: "Оформлена продажа, образец закрыт.",
    extended: "Срок возврата продлён.",
  } as Record<string, string>,
  okUnknown: "Изменения сохранены.",
  errFallback: "Ошибка.",

  kpiActive: "Активных",
  kpiOverdue: "Просроченных",
  kpiDeposits: "Залоги на руках",
  tabActive: "Активные",
  tabClosed: "Закрытые",
  onlyOverdue: "Только просроченные",
  emptyClosed: "Закрытых образцов нет.",
  emptyActive: "Активных образцов нет.",
  issueCta: "Выдать образец",
  issueMetaTitle: "Выдать образец — Onyx",
  issueBack: "Образцы",

  awaitsWarehouse: "ожидает выдачи со склада",
  overdue: "просрочен",
  sold: "продан",
  returned: "возвращён",
  issuedLine: (date: string) => `Выдан ${date} · вернуть до`,
  deposit: " · залог ",
  where: (s: string) => `Где: ${s}`,
  manager: (name: string) => `Менеджер: ${name}`,
  returnedBtn: "Вернули",
  extendTo: "Продлить до",
  extendBtn: "Продлить срок",
  extendSave: "Продлить",

  // ── Продажа образца (SellSampleForm) ──
  sellTitle: "Оформить продажу",
  saleNotDone: "Продажа не оформлена",
  currency: "Валюта",
  payment: "Оплата",
  processing: "Оформляем…",
  sell: "Продать",

  // ── Ошибки action ──
  errNoManager: "Нет менеджера — войдите снова",
  errSellNoAccess: "Нет доступа: продажу оформляет менеджер",
  errNotFoundRefresh: "Образец не найден — обновите страницу",
  errIssueNoAccess: "Нет доступа: образцы оформляет менеджер",
  errBadDue: "Некорректная дата возврата образца",
  errDeposit: "Залог — положительное число (или пусто)",
  errUnknownType: "Неизвестный тип — обновите страницу",
  errNoPattern: "Не выбран узор партии",
  errPatternGone: "Узор партии не найден — обновите страницу",
  errSlabsInt: "Плит — целое положительное число",
  errAreaPos: "Площадь — положительное число",
  errWholeBatch: "Образец на всю партию не выдаётся — укажите объём в плитах или м²",
};

const uz: typeof ru = {
  metaTitle: "Namunalar — Onyx",
  title: "Namunalar",
  doneTitle: "Tayyor",
  ok: {
    issued: "Namuna berildi. Ombor berishni «Jo‘natmalar»da tasdiqlaydi.",
    returned: "Namuna omborga qaytarildi.",
    sold: "Sotuv rasmiylashtirildi, namuna yopildi.",
    extended: "Qaytarish muddati uzaytirildi.",
  } as Record<string, string>,
  okUnknown: "O‘zgarishlar saqlandi.",
  errFallback: "Xato.",

  kpiActive: "Faol",
  kpiOverdue: "Muddati o‘tgan",
  kpiDeposits: "Qo‘ldagi garovlar",
  tabActive: "Faol",
  tabClosed: "Yopilgan",
  onlyOverdue: "Faqat muddati o‘tganlar",
  emptyClosed: "Yopilgan namunalar yo‘q.",
  emptyActive: "Faol namunalar yo‘q.",
  issueCta: "Namuna berish",
  issueMetaTitle: "Namuna berish — Onyx",
  issueBack: "Namunalar",

  awaitsWarehouse: "ombordan berilishini kutmoqda",
  overdue: "muddati o‘tgan",
  sold: "sotilgan",
  returned: "qaytarilgan",
  issuedLine: (date: string) => `Berilgan ${date} · qaytarish muddati`,
  deposit: " · garov ",
  where: (s: string) => `Qayerda: ${s}`,
  manager: (name: string) => `Menejer: ${name}`,
  returnedBtn: "Qaytarildi",
  extendTo: "Yangi muddat",
  extendBtn: "Muddatni uzaytirish",
  extendSave: "Uzaytirish",

  sellTitle: "Sotuvni rasmiylashtirish",
  saleNotDone: "Sotuv rasmiylashtirilmadi",
  currency: "Valyuta",
  payment: "To‘lov",
  processing: "Rasmiylashtirilmoqda…",
  sell: "Sotish",

  errNoManager: "Menejer yo‘q — qayta kiring",
  errSellNoAccess: "Ruxsat yo‘q: sotuvni menejer rasmiylashtiradi",
  errNotFoundRefresh: "Namuna topilmadi — sahifani yangilang",
  errIssueNoAccess: "Ruxsat yo‘q: namunalarni menejer rasmiylashtiradi",
  errBadDue: "Namunani qaytarish sanasi noto‘g‘ri",
  errDeposit: "Garov — musbat son (yoki bo‘sh)",
  errUnknownType: "Noma’lum tur — sahifani yangilang",
  errNoPattern: "Partiya naqshi tanlanmagan",
  errPatternGone: "Partiya naqshi topilmadi — sahifani yangilang",
  errSlabsInt: "Plita — musbat butun son",
  errAreaPos: "Maydon — musbat son",
  errWholeBatch: "Butun partiyaga namuna berilmaydi — hajmni plita yoki m² da kiriting",
};

const obraztsy: Record<Locale, typeof ru> = { ru, uz };
export default obraztsy;
