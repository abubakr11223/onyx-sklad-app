// /q/[slug] — публичная QR-карточка шоу-рума (клиент сканирует образец).
// Язык — как у остальных публичных страниц: cookie onyx_lang → Accept-Language
// → ru (resolvePublicLocale). Название, порода, цвет, описание и свойства
// камня — данные из БД, не переводятся. Правила словаря — docs/i18n.md.

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  metaTitle: (name: string) => `${name} — Onyx`,
  metaNotFound: "Камень не найден — Onyx",
  notFoundTitle: "Камень не найден",
  notFoundBody: "Ссылка устарела или образец снят. Спросите менеджера в шоу-руме.",
  brand: "Onyx · натуральный камень",
  inStock: "в наличии",
  toOrder: "под заказ",
  photoKind: {
    INTERIOR_AI: "В интерьере",
    SAMPLE: "Образец",
    SLAB: "Плита",
  } as Record<string, string>,
  photoFallback: "Фото",
  photosSoon: "Фото скоро появятся",
  warehousePhotosOnly: "Фото со склада. Фото в интерьере появятся позже.",
  aboutStone: "О камне",
  rockType: "Порода",
  color: "Цвет",
  availability: "Наличие",
  downloadTexture: "Скачать текстуру",
  seeLiveTitle: "Посмотреть вживую",
  seeLivePre: "Назовите менеджеру в шоу-руме камень",
  seeLivePost: "— покажут образец и цену.",
  writeTelegram: "Написать в Telegram →",
  staffNote: "Вы вошли как сотрудник — доступны остатки, локации и цены.",
  openStaffCard: "Открыть складскую карточку →",
};

const uz: typeof ru = {
  metaTitle: (name: string) => `${name} — Onyx`,
  metaNotFound: "Tosh topilmadi — Onyx",
  notFoundTitle: "Tosh topilmadi",
  notFoundBody: "Havola eskirgan yoki namuna olib tashlangan. Shourumdagi menejerdan so‘rang.",
  brand: "Onyx · tabiiy tosh",
  inStock: "mavjud",
  toOrder: "buyurtma asosida",
  photoKind: {
    INTERIOR_AI: "Interyerda",
    SAMPLE: "Namuna",
    SLAB: "Plita",
  },
  photoFallback: "Foto",
  photosSoon: "Fotolar tez orada qo‘shiladi",
  warehousePhotosOnly: "Ombordan olingan fotolar. Interyerdagi fotolar keyinroq qo‘shiladi.",
  aboutStone: "Tosh haqida",
  rockType: "Jinsi",
  color: "Rangi",
  availability: "Mavjudligi",
  downloadTexture: "Teksturani yuklab olish",
  seeLiveTitle: "Jonli ko‘rish",
  seeLivePre: "Shourumdagi menejerga toshning nomini ayting:",
  seeLivePost: "— namuna va narxni ko‘rsatishadi.",
  writeTelegram: "Telegramda yozish →",
  staffNote: "Siz xodim sifatida kirdingiz — qoldiqlar, joylar va narxlar ochiq.",
  openStaffCard: "Ombor kartochkasini ochish →",
};

export type QPageMessages = typeof ru;

const qPage: Record<Locale, typeof ru> = { ru, uz };
export default qPage;
