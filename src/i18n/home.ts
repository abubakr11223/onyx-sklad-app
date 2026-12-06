// Главная (src/app/page.tsx): задачи роли со счётчиком (src/lib/home-tasks.ts).

import type { Locale } from "@/lib/i18n/locale";
import { pluralRu } from "@/lib/list-summary";
import type { HomeTaskKey } from "@/lib/home-tasks";

const ru = {
  metaTitle: "Onyx — складская система",
  title: "Главная",
  tasksTitle: "Что сделать сейчас",
  task: {
    shipToday: "К отгрузке сегодня",
    photos: "Фотозапросы",
    needsCheck: "Требует проверки",
    reservationsExpiring: "Брони истекают скоро",
    newLeads: "Новые заявки",
    debts: "Долги",
    salesToday: "Продажи сегодня",
  } satisfies Record<HomeTaskKey, string>,
  /** Своя подпись менеджера — он видит только свои брони. */
  myReservationsExpiring: "Мои брони истекают скоро",
  reservationsHint: "сегодня и завтра",
  debtors: (n: number) => `${n} ${pluralRu(n, "должник", "должника", "должников")}`,
  noDebts: "долгов нет",
  lowStockTitle: "Заканчивается",
  lowStockBadge: "пора заказывать",
  lowStockHint: "Свободный остаток ниже порога (без броней, шоу-рума и образцов).",
  colType: "Вид",
  colRemainder: "Остаток",
  colThreshold: "Порог",
  slabsUnit: "пл.",
};

const uz: typeof ru = {
  metaTitle: "Onyx — ombor tizimi",
  title: "Bosh sahifa",
  tasksTitle: "Hozir nima qilish kerak",
  task: {
    shipToday: "Bugun jo‘natiladi",
    photos: "Foto so‘rovlar",
    needsCheck: "Tekshirish kerak",
    reservationsExpiring: "Muddati tugayotgan bronlar",
    newLeads: "Yangi arizalar",
    debts: "Qarzlar",
    salesToday: "Bugungi sotuvlar",
  },
  myReservationsExpiring: "Muddati tugayotgan bronlarim",
  reservationsHint: "bugun va ertaga",
  debtors: (n: number) => `${n} qarzdor`,
  noDebts: "qarz yo‘q",
  lowStockTitle: "Tugayapti",
  lowStockBadge: "buyurtma berish vaqti",
  lowStockHint: "Bo‘sh qoldiq chegaradan past (bronlar, shourum va namunalarsiz).",
  colType: "Tosh turi",
  colRemainder: "Qoldiq",
  colThreshold: "Chegara",
  slabsUnit: "plita",
};

const home: Record<Locale, typeof ru> = { ru, uz };
export default home;
