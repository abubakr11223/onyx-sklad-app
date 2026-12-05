// Главная (src/app/page.tsx).

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  metaTitle: "Onyx — складская система",
  title: "Главная",
  tileBatches: "Партии",
  tileNeedsCheck: "Требует проверки",
  tilePhotos: "Фото в очереди",
  tileReservations: "Активные брони",
  checkBadge: "проверить",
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
  tileBatches: "Partiyalar",
  tileNeedsCheck: "Tekshirish kerak",
  tilePhotos: "Navbatdagi foto",
  tileReservations: "Faol bronlar",
  checkBadge: "tekshirish",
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
