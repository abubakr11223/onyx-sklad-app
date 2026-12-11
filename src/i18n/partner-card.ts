// Карточка камня /k/<код> для дизайнера: «Забронировать» (запрос менеджеру),
// «Узнать срок», «Скачать для 3D». Правила — docs/i18n.md.

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  // «Забронировать» — партнёр просит, бронь ставит менеджер.
  reserve: "Забронировать",
  reserveHint: "Бронь ставит менеджер. Статус — в «Моих заявках».",
  reserveSlabs: "Плит",
  reserveArea: "м²",
  reserveFor: "Для кого",
  reserveForPh: "Клиент или объект",
  reserveSending: "Отправляем…",
  reserveOk: "Запрос у менеджера.",
  reserveAlready: "Запрос уже у менеджера.",
  reserveOpen: "Запрос брони у менеджера",
  // Строка, а не функция: словарь целиком уходит в клиентские компоненты.
  myReserveUntil: "Ваша бронь до {date}",
  myLeads: "Мои заявки",
  reserveErr: {
    volume: "Укажите, сколько бронировать: плиты или м².",
    slabs: "Плиты — целое положительное число.",
    area: "Площадь — положительное число, например 12,5.",
    client: "«Для кого» — не длиннее 120 символов.",
    note: "Комментарий — не длиннее 500 символов.",
    denied: "Бронь могут запросить только партнёры.",
    stone: "Камень не найден. Обновите страницу.",
    occupied: "Камень уже занят.",
    failed: "Не удалось отправить запрос. Попробуйте ещё раз.",
  } as Record<string, string>,
  // «Узнать срок» — камня нет, срок поставки не указан.
  askLeadTime: "Узнать срок",
  askLeadTimeOk: "Спросили у менеджера",
  askLeadTimeErr: "Не удалось отправить. Попробуйте ещё раз.",
  // «Скачать для 3D».
  download3d: "Скачать для 3D",
  download3dHint:
    "ZIP: фото плиты (оригинал и 2048 px), бесшовная текстура, карты roughness, bump и normal, info.txt с размером в см.",
};

const uz: typeof ru = {
  reserve: "Bron qilish",
  reserveHint: "Bronni menejer qo‘yadi. Holati — «Mening arizalarim»da.",
  reserveSlabs: "Plita",
  reserveArea: "m²",
  reserveFor: "Kim uchun",
  reserveForPh: "Mijoz yoki obyekt",
  reserveSending: "Yuborilmoqda…",
  reserveOk: "So‘rov menejerda.",
  reserveAlready: "So‘rov allaqachon menejerda.",
  reserveOpen: "Bron so‘rovi menejerda",
  myReserveUntil: "Sizning broningiz {date} gacha",
  myLeads: "Mening arizalarim",
  reserveErr: {
    volume: "Qancha bron qilishni kiriting: plita yoki m².",
    slabs: "Plitalar — musbat butun son.",
    area: "Maydon — musbat son, masalan 12,5.",
    client: "«Kim uchun» — 120 belgidan oshmasin.",
    note: "Izoh — 500 belgidan oshmasin.",
    denied: "Bronni faqat hamkorlar so‘rashi mumkin.",
    stone: "Tosh topilmadi. Sahifani yangilang.",
    occupied: "Tosh allaqachon band.",
    failed: "So‘rovni yuborib bo‘lmadi. Qayta urinib ko‘ring.",
  },
  askLeadTime: "Muddatni bilish",
  askLeadTimeOk: "Menejerdan so‘raldi",
  askLeadTimeErr: "Yuborib bo‘lmadi. Qayta urinib ko‘ring.",
  download3d: "3D uchun yuklab olish",
  download3dHint:
    "ZIP: plita surati (asl va 2048 px), choksiz tekstura, roughness, bump va normal xaritalari, o‘lchami sm da yozilgan info.txt.",
};

export type PartnerCardMessages = typeof ru;

const partnerCard: Record<Locale, typeof ru> = { ru, uz };
export default partnerCard;
