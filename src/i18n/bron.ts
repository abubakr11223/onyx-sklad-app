// Страница «Брони» (/bron): список, форма новой брони, снятие, история,
// выбор клиента. Правила словаря — docs/i18n.md. Сообщения lib/reservations —
// в sales-labels.ts.

import type { Locale } from "@/lib/i18n/locale";
import { countRu } from "@/lib/list-summary";

const ru = {
  metaTitle: "Брони — Onyx",
  title: "Брони",
  defaultDays: (n: number) =>
    `По умолчанию бронь держится ${countRu(n, "день", "дня", "дней")}, затем снимается сама.`,
  okCreated: "Бронь оформлена.",
  okCancelled: "Бронь снята — камень снова «В наличии».",
  okExtended: "Бронь продлена.",

  // ── Активные ──
  activeTitle: "Активные брони",
  staleLink: "Ссылка устарела — ",
  staleLinkCta: "откройте список с начала",
  noActive: "Активных броней нет.",
  noRowsOnPage: "Нет записей на этой странице.",
  clientLine: "Клиент:",
  managerLine: "Менеджер:",
  until: (dt: string) => `до ${dt}`,
  expiresToday: "Сегодня истекает",
  expiresTomorrow: "Истекает завтра",
  capWhatActive: "активных броней (на странице)",
  shownOnPage: (n: number, total: number) =>
    `Показано ${n} на этой странице (всего активных: ${total}).`,

  // ── Новая бронь ──
  newTitle: "Новая бронь",
  stonePlaceholder: "Травертин",
  find: "Найти",
  catalogLimited: "Каталог ограничен",
  capWhatTypes: "видов камня",
  nestedTruncated: "Списки плит и партий тоже неполные — уточните название камня.",

  // ── История ──
  historyTitle: "История (последние 20)",
  noHistory: "Завершённых броней пока нет.",
  historyClient: "клиент",
  historyManager: "менеджер",
  historyStatus: {
    COMPLETED: "продан",
    CANCELLED: "снята",
    EXPIRED: "истекла",
  } as Record<string, string>,

  // ── Подписи камня ──
  /** «… — партия от 10.06 · узор «…», объём: 10 пл.» */
  batchLabel: (stone: string, date: string, pattern: string, qty: string) =>
    `${stone} — партия от ${date}${pattern}, объём: ${qty}`,
  patternSuffix: (desc: string) => ` · узор «${desc}»`,
  batchFrom: (date: string) => `Партия от ${date}`,
  batchCheck: " · партия «проверить»",
  batchCheckClosed: " · партия «проверить» — бронь закрыта",
  freeList: (parts: string) => `свободно: ${parts}`,
  approxSlabs: (n: number) => `~${n} пл.`,

  // ── Форма ──
  noStock: "Свободного камня для брони нет.",
  errTitle: "Бронь не оформлена",
  altTitle: "Похожие варианты в наличии",
  altBody: "Выбранный камень недоступен. Нажмите на вариант, чтобы подставить его в форму.",
  pickType: "— выберите вид —",
  whatLabel: "Что бронируем",
  pickTarget: "— выберите плиту, остаток или объём —",
  groupSlabs: "Плиты",
  groupPieces: "Бой и остатки",
  groupBatches: "Объём из партии / узор",
  freeForReserve: "Свободно под бронь:",
  noData: "нет данных",
  slabsHowMany: "Сколько плит",
  daysLabel: "Срок, дней",
  daysPlaceholder: (n: number) => `по умолчанию ${n}`,
  reserving: "Бронирование…",
  reserve: "Забронировать",

  // ── Продление ──
  extendTo: "Продлить до",
  extendBtn: "Продлить",

  // ── Снятие ──
  cancelOpen: "Снять бронь…",
  cancelTitle: "Снять бронь?",
  cancelBodyBefore: "Камень",
  cancelBodyAfter: "вернётся «В наличии». Отменить это нельзя.",
  cancelling: "Снятие…",
  cancelYes: "Да, снять",

  // ── Выбор клиента ──
  clientNoneCreate: "Никого не найдено — создайте клиента",
  clientChange: "Сменить",
  clientSearchPlaceholder: "Имя или телефон клиента",
  clientSearching: "Поиск…",
  clientPick: (name: string, phone: string) => `Выбрать ${name} · ${phone}`,
  clientNew: "+ Новый клиент",
  clientNameLabel: "Имя / название",
  clientCreateAnyway: "Всё равно создать",
  clientCreate: "Создать клиента",

  // ── Ошибки action ──
  errNoAccess: "Нет доступа: бронь доступна менеджеру",
  errStone: "Выберите вид камня",
  errTarget: "Выберите камень, объём партии или узор",
  errClient: "Выберите клиента из справочника — анонимных броней не бывает",
  errDays: "Срок — целое число дней",
  errSlabsInt: "Целое число плит",
  errAreaNum: "Число, например 12,5",
  errManager: "Менеджер не найден — войдите снова",
  errPatternGone: "Узор не найден — обновите страницу",
};

const uz: typeof ru = {
  metaTitle: "Bronlar — Onyx",
  title: "Bronlar",
  defaultDays: (n: number) => `Odatda bron ${n} kun turadi, keyin o‘zi olib tashlanadi.`,
  okCreated: "Bron rasmiylashtirildi.",
  okCancelled: "Bron olib tashlandi — tosh yana «Mavjud».",
  okExtended: "Bron uzaytirildi.",

  activeTitle: "Faol bronlar",
  staleLink: "Havola eskirgan — ",
  staleLinkCta: "ro‘yxatni boshidan oching",
  noActive: "Faol bronlar yo‘q.",
  noRowsOnPage: "Bu sahifada yozuv yo‘q.",
  clientLine: "Mijoz:",
  managerLine: "Menejer:",
  until: (dt: string) => `${dt} gacha`,
  expiresToday: "Bugun tugaydi",
  expiresTomorrow: "Ertaga tugaydi",
  capWhatActive: "faol bron (sahifada)",
  shownOnPage: (n: number, total: number) =>
    `Bu sahifada ${n} ta ko‘rsatildi (jami faol: ${total}).`,

  newTitle: "Yangi bron",
  stonePlaceholder: "Travertin",
  find: "Topish",
  catalogLimited: "Katalog cheklangan",
  capWhatTypes: "tosh turi",
  nestedTruncated: "Plita va partiyalar ro‘yxati ham to‘liq emas — tosh nomini aniqlashtiring.",

  historyTitle: "Tarix (oxirgi 20 ta)",
  noHistory: "Yakunlangan bronlar hozircha yo‘q.",
  historyClient: "mijoz",
  historyManager: "menejer",
  historyStatus: {
    COMPLETED: "sotildi",
    CANCELLED: "olib tashlandi",
    EXPIRED: "muddati o‘tdi",
  } as Record<string, string>,

  batchLabel: (stone: string, date: string, pattern: string, qty: string) =>
    `${stone} — ${date} partiyasi${pattern}, hajm: ${qty}`,
  patternSuffix: (desc: string) => ` · naqsh «${desc}»`,
  batchFrom: (date: string) => `${date} partiyasi`,
  batchCheck: " · partiya «tekshirish»",
  batchCheckClosed: " · partiya «tekshirish» — bron yopiq",
  freeList: (parts: string) => `bo‘sh: ${parts}`,
  approxSlabs: (n: number) => `~${n} plita`,

  noStock: "Bron uchun bo‘sh tosh yo‘q.",
  errTitle: "Bron rasmiylashtirilmadi",
  altTitle: "Mavjud o‘xshash variantlar",
  altBody: "Tanlangan tosh mavjud emas. Formaga qo‘yish uchun variantni bosing.",
  pickType: "— turini tanlang —",
  whatLabel: "Nimani bron qilamiz",
  pickTarget: "— plita, qoldiq yoki hajmni tanlang —",
  groupSlabs: "Plitalar",
  groupPieces: "Siniq va qoldiqlar",
  groupBatches: "Partiyadan hajm / naqsh",
  freeForReserve: "Bron uchun bo‘sh:",
  noData: "ma’lumot yo‘q",
  slabsHowMany: "Necha plita",
  daysLabel: "Muddat, kun",
  daysPlaceholder: (n: number) => `odatda ${n}`,
  reserving: "Bron qilinmoqda…",
  reserve: "Bron qilish",

  extendTo: "Yangi muddat",
  extendBtn: "Uzaytirish",

  cancelOpen: "Bronni olib tashlash…",
  cancelTitle: "Bron olib tashlansinmi?",
  cancelBodyBefore: "Tosh",
  cancelBodyAfter: "yana «Mavjud» bo‘ladi. Buni qaytarib bo‘lmaydi.",
  cancelling: "Olib tashlanmoqda…",
  cancelYes: "Ha, olib tashlash",

  clientNoneCreate: "Hech kim topilmadi — mijoz yarating",
  clientChange: "Almashtirish",
  clientSearchPlaceholder: "Mijoz ismi yoki telefoni",
  clientSearching: "Qidirilmoqda…",
  clientPick: (name: string, phone: string) => `Tanlash: ${name} · ${phone}`,
  clientNew: "+ Yangi mijoz",
  clientNameLabel: "Ism / nomi",
  clientCreateAnyway: "Baribir yaratish",
  clientCreate: "Mijoz yaratish",

  errNoAccess: "Ruxsat yo‘q: bron menejer uchun",
  errStone: "Tosh turini tanlang",
  errTarget: "Tosh, partiya hajmi yoki naqshni tanlang",
  errClient: "Mijozni ro‘yxatdan tanlang — anonim bron bo‘lmaydi",
  errDays: "Muddat — butun kunlar soni",
  errSlabsInt: "Plitalar soni — butun son",
  errAreaNum: "Son, masalan 12,5",
  errManager: "Menejer topilmadi — qayta kiring",
  errPatternGone: "Naqsh topilmadi — sahifani yangilang",
};

const bron: Record<Locale, typeof ru> = { ru, uz };
export default bron;
