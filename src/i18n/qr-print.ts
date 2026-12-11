// Печать QR-этикеток: /qr/print (страница, кнопка, загрузка).

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  metaTitle: "Печать QR — Onyx",
  title: "Печать QR",
  loading: "Готовим этикетки…",
  labelsCount: "Этикеток:",
  noLabels: "Нет этикеток для печати.",
  format: {
    a4: "Лист A4 · 12 шт.",
    stand: "Табличка A4",
    label: "Этикетка 60×40",
  },
  missing: (n: number) => `Не найдено кодов: ${n}.`,
  invalid: (n: number) => `Не похожи на код ONX: ${n}.`,
  truncated: (n: number) => `Сверх лимита отброшено: ${n} — напечатайте их отдельно.`,
  howToOpen:
    "Откройте печать кнопкой «QR» в карточке камня, в «Шоу-руме» или отметьте камни в «Поиске».",
  labelAria: (code: string) => `Этикетка ${code}`,
  allButton: "Все этикетки склада",
  allIntro: (total: number) =>
    `Все этикетки склада: ${total}. Печатайте по листам — каждая страница до 120 этикеток.`,
  allPage: (page: number, pages: number) => `Страница ${page} из ${pages}`,
  prevPage: "← Назад",
  nextPage: "Дальше →",
  // Печатается на табличке — страница берёт всегда ru (QR_LABEL_LOCALE).
  standHint: "Наведите камеру телефона на QR",
};

const uz: typeof ru = {
  metaTitle: "QR chop etish — Onyx",
  title: "QR chop etish",
  loading: "Yorliqlar tayyorlanmoqda…",
  labelsCount: "Yorliqlar:",
  noLabels: "Chop etish uchun yorliq yo‘q.",
  format: {
    a4: "A4 varaq · 12 ta",
    stand: "A4 lavha",
    label: "Yorliq 60×40",
  },
  missing: (n: number) => `Topilmagan kodlar: ${n}.`,
  invalid: (n: number) => `ONX kodiga o‘xshamaydi: ${n}.`,
  truncated: (n: number) => `Limitdan ortiq tashlab yuborildi: ${n} — ularni alohida chop eting.`,
  howToOpen:
    "Chop etishni tosh kartasidagi, «Shourum»dagi «QR» tugmasi orqali oching yoki «Qidiruv»da toshlarni belgilang.",
  labelAria: (code: string) => `Yorliq ${code}`,
  allButton: "Ombordagi barcha yorliqlar",
  allIntro: (total: number) =>
    `Ombordagi barcha yorliqlar: ${total}. Sahifalab chop eting — har sahifada 120 tagacha yorliq.`,
  allPage: (page: number, pages: number) => `${pages} dan ${page}-sahifa`,
  prevPage: "← Orqaga",
  nextPage: "Keyingi →",
  standHint: "Telefon kamerasini QR ga qarating",
};

const qrPrint: Record<Locale, typeof ru> = { ru, uz };
export default qrPrint;
