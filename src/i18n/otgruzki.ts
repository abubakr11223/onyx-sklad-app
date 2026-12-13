// «Отгрузки» — список задач склада (/otgruzki) и подписи списка из
// src/lib/shipments.ts. Накладная (/otgruzki/[id]) — отдельный словарь.
// Правила словаря — docs/i18n.md.

import type { Locale } from "@/lib/i18n/locale";
import { pluralRu } from "@/lib/list-summary";

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });

const ru = {
  metaTitle: "Отгрузки — Onyx",
  title: "Отгрузки",
  done: "Готово",
  failed: "Не удалось",

  okShipped: "Отгрузка подтверждена.",
  okReturn: "Возврат принят — камень снова в наличии.",
  okPlan: "Дата отгрузки сохранена.",
  warnPhotoTitle: "Фото не приложено",

  tabOpen: "К отгрузке",
  tabToday: "На сегодня",
  tabArchive: "Архив",

  // Фильтр.
  fClient: "Клиент, камень или код",
  fKind: "Тип",
  fFrom: "С даты",
  fTo: "По дату",
  fManager: "Менеджер",
  resetFilter: "Сбросить фильтр",
  filter: "Фильтр",
  filterFrom: (d: string) => `с ${d}`,
  filterTo: (d: string) => `по ${d}`,
  otherDays: (n: number) =>
    `Ещё ${n} ${pluralRu(n, "задача", "задачи", "задач")} на другие дни.`,
  showAll: "Показать все",

  // Тип задачи.
  kindSale: "Продажа",
  kindSample: "Образец",
  kindShowroom: "Шоу-рум",
  urgent: "Срочно",

  // Возвраты к приёму.
  returnsTitle: "Возвраты к приёму",
  stoneFallback: "Камень",
  patternQuoted: (name: string) => `узор «${name}»`,
  takeBack: "Принять назад:",
  returnTo: (where: string) => `вернуть в ${where}`,
  destRemainder: "Куда: в бой и остатки, с пометкой «проверить»",
  destSame: "Куда: в тот же узор и место",
  reason: "Причина:",
  returnBy: (name: string) => `Возврат оформил ${name}`,
  fullReturn: "полный возврат",
  partialReturn: "частичный возврат",
  awaitsAccept: "Ждёт приёма",
  acceptReturn: "Принять возврат",

  emptyOpen: "Нет задач к отгрузке.",
  emptyArchive: "Архив пуст.",

  // Карточка задачи.
  plan: "План",
  pickup: "Заберут",
  overdue: "просрочено",
  issued: "выдано",
  returnDue: (date: string) => `Вернуть до ${date}`,
  comment: "Комментарий:",
  managerLine: (name: string) => `Менеджер ${name}`,
  soldOn: (date: string) => `продажа ${date}`,
  sampleWord: "образец",
  ordered: "Заказано:",
  shipped: "отгружено:",
  waybill: "Накладная",
  changeDate: "Изменить дату",
  setDate: "Указать дату",
  modeNone: "не указано",
  modePickup: "самовывоз",
  modeDelivery: "доставка на объект",
  unmarkUrgent: "Снять «срочно»",
  markUrgent: "Отметить срочной",
  lineShipped: "Отгружено",
  shipLine: "Отгрузить строку",
  qtySlabsLabel: "Плит",
  qtyAreaLabel: "м²",
  partTitle: "Отгрузить часть",
  partHint: "Пусто — весь остаток.",
  factPhoto: "Фото выдачи",
  ship: "Отгрузить",
  takeFrom: "Где взять:",
  more: "Подробнее",
  photo: "Фото",
  gallery: "Галерея",
  photoAdded: "Фото добавлено",
  photoRemove: "Убрать",
  photoTooBig: (mb: string) => `Фото слишком большое (${mb} МБ) — снимите ещё раз.`,
  /** «3 плиты · 12,6 м²» — пустые части не пишем. */
  qtyFull: (slabs: number | null, areaM2: number | null) =>
    [
      slabs !== null && slabs !== undefined &&
        `${slabs} ${pluralRu(slabs, "плита", "плиты", "плит")}`,
      areaM2 !== null && areaM2 !== undefined && `${m2Fmt.format(areaM2)} м²`,
    ]
      .filter(Boolean)
      .join(" · "),

  /** «12 пл. · 40,5 м²» — пустые части не пишем. */
  qty: (slabs: number | null, areaM2: number | null) =>
    [
      slabs !== null && slabs !== undefined && `${slabs} пл.`,
      areaM2 !== null && areaM2 !== undefined && `${m2Fmt.format(areaM2)} м²`,
    ]
      .filter(Boolean)
      .join(" · "),
  lines: (n: number) => `${n} ${pluralRu(n, "строка", "строки", "строк")}`,

  // Статусы (shipmentStatusLabel).
  status: {
    OPEN: "К отгрузке",
    PARTIAL: "Отгружено частично",
    DONE: "Отгружено",
    CANCELLED: "Отменено",
  },

  // Подпись камня в списке (mapShipmentListRow).
  unitBroken: "бой",
  unitRemainder: "остаток",
  unitVolume: "объём",
  unitVolumeSample: "объём (образец)",
  thicknessUnknown: "толщина не указана",
  location: (block: string, landmark: string) =>
    String(landmark).trim() ? `Блок ${block} · ориентир ${landmark}` : `Блок ${block}`,

  // Ошибки действий (текст уходит в ?err=).
  errors: {
    confirmDenied: "Нет доступа: отгрузку подтверждает склад",
    noUser: "Нет пользователя — войдите снова",
    noShipment: "Не указана отгрузка",
    confirmFailed: "Не удалось подтвердить отгрузку",
    inFlight: "Эта отгрузка уже записывается — обновите страницу через несколько секунд",
    urgentDenied: "Срочность отмечает менеджер",
    notFound: "Отгрузка не найдена",
    planDenied: "Дату отгрузки меняет менеджер",
    badDate: "Неверная дата или время",
    returnDenied: "Нет доступа: возврат принимает склад",
    noReturn: "Не указан возврат",
  },
  // Предупреждения о фото факта (?warn=).
  warn: {
    notImage: "Фото отгрузки — только изображение, отгрузка записана без него",
    tooBig: "Фото отгрузки слишком большое (макс. 15 МБ), отгрузка записана без него",
    uploadFailed: "Не удалось загрузить фото, отгрузка записана без него",
    attachFailed: "Отгрузка записана, но фото приложить не удалось",
  },
  // Тексты доменных ошибок (src/lib/shipments.ts, src/lib/sale-returns.ts) —
  // ровно как там; на узбекском подменяются по совпадению (otgruzkiMessage).
  domain: {
    userNotFound: "Пользователь не найден",
    confirmRole: "Отгрузку подтверждает складчик или владелец",
    notFound: "Отгрузка не найдена",
    cancelled: "Отгрузка отменена (возврат продажи/образца)",
    alreadyDone: "Уже отгружено полностью",
    noLines: "Нет строк отгрузки",
    lineNotFound: "Строка отгрузки не найдена",
    unitShipped: "Единица уже отгружена",
    qtyRequired: "Укажите количество к отгрузке",
    badQty: "Неверное количество: плиты — целым числом, м² — числом больше нуля",
    overQty: "Нельзя отгрузить больше остатка по заказу",
    concurrent: "Отгрузку изменили параллельно — обновите страницу",
    retUserOff: "Пользователь не найден или отключён",
    retRole: "Приём возврата подтверждает склад или владелец",
    retNotFound: "Возврат не найден",
    retAccepted: "Этот возврат уже принят складом",
    retNothing: "По этому возврату нечего принимать — камень не отгружался",
    retNoBatch: "Партия продажи не найдена",
    retConcurrent: "Возврат уже принят параллельно — обновите страницу",
  },
};

const uz: typeof ru = {
  metaTitle: "Jo‘natmalar — Onyx",
  title: "Jo‘natmalar",
  done: "Tayyor",
  failed: "Bajarilmadi",

  okShipped: "Jo‘natma tasdiqlandi.",
  okReturn: "Qaytarish qabul qilindi — tosh yana mavjud.",
  okPlan: "Jo‘natish sanasi saqlandi.",
  warnPhotoTitle: "Foto biriktirilmadi",

  tabOpen: "Jo‘natishga",
  tabToday: "Bugunga",
  tabArchive: "Arxiv",

  fClient: "Mijoz, tosh yoki kod",
  fKind: "Turi",
  fFrom: "Sanadan",
  fTo: "Sanagacha",
  fManager: "Menejer",
  resetFilter: "Filtrni tozalash",
  filter: "Filtr",
  filterFrom: (d: string) => `${d} dan`,
  filterTo: (d: string) => `${d} gacha`,
  otherDays: (n: number) => `Boshqa kunlarga yana ${n} ta vazifa.`,
  showAll: "Hammasini ko‘rsatish",

  kindSale: "Sotuv",
  kindSample: "Namuna",
  kindShowroom: "Shourum",
  urgent: "Shoshilinch",

  returnsTitle: "Qabulni kutayotgan qaytarishlar",
  stoneFallback: "Tosh",
  patternQuoted: (name: string) => `naqsh «${name}»`,
  takeBack: "Qaytarib olish:",
  returnTo: (where: string) => `joyi: ${where}`,
  destRemainder: "Qayerga: siniq va qoldiqlarga, «tekshirish» belgisi bilan",
  destSame: "Qayerga: o‘sha naqsh va joyga",
  reason: "Sabab:",
  returnBy: (name: string) => `Qaytarishni rasmiylashtirdi: ${name}`,
  fullReturn: "to‘liq qaytarish",
  partialReturn: "qisman qaytarish",
  awaitsAccept: "Qabulni kutmoqda",
  acceptReturn: "Qaytarishni qabul qilish",

  emptyOpen: "Jo‘natish uchun vazifa yo‘q.",
  emptyArchive: "Arxiv bo‘sh.",

  plan: "Reja",
  pickup: "Olib ketishadi",
  overdue: "muddati o‘tgan",
  issued: "berildi",
  returnDue: (date: string) => `Qaytarish muddati: ${date}`,
  comment: "Izoh:",
  managerLine: (name: string) => `Menejer ${name}`,
  soldOn: (date: string) => `sotuv ${date}`,
  sampleWord: "namuna",
  ordered: "Buyurtma:",
  shipped: "jo‘natildi:",
  waybill: "Yuk xati",
  changeDate: "Sanani o‘zgartirish",
  setDate: "Sanani belgilash",
  modeNone: "ko‘rsatilmagan",
  modePickup: "olib ketish",
  modeDelivery: "obyektga yetkazish",
  unmarkUrgent: "«Shoshilinch»ni olib tashlash",
  markUrgent: "Shoshilinch deb belgilash",
  lineShipped: "Jo‘natildi",
  shipLine: "Qatorni jo‘natish",
  qtySlabsLabel: "Plita",
  qtyAreaLabel: "m²",
  partTitle: "Bir qismini jo‘natish",
  partHint: "Bo‘sh — butun qoldiq.",
  factPhoto: "Berish fotosi",
  ship: "Jo‘natish",
  takeFrom: "Qayerdan olish:",
  more: "Batafsil",
  photo: "Foto",
  gallery: "Galereya",
  photoAdded: "Foto qo‘shildi",
  photoRemove: "Olib tashlash",
  photoTooBig: (mb: string) => `Foto juda katta (${mb} MB) — qaytadan suratga oling.`,
  qtyFull: (slabs: number | null, areaM2: number | null) =>
    [
      slabs !== null && slabs !== undefined && `${slabs} plita`,
      areaM2 !== null && areaM2 !== undefined && `${m2Fmt.format(areaM2)} m²`,
    ]
      .filter(Boolean)
      .join(" · "),

  qty: (slabs: number | null, areaM2: number | null) =>
    [
      slabs !== null && slabs !== undefined && `${slabs} plita`,
      areaM2 !== null && areaM2 !== undefined && `${m2Fmt.format(areaM2)} m²`,
    ]
      .filter(Boolean)
      .join(" · "),
  lines: (n: number) => `${n} qator`,

  status: {
    OPEN: "Jo‘natishga",
    PARTIAL: "Qisman jo‘natildi",
    DONE: "Jo‘natildi",
    CANCELLED: "Bekor qilindi",
  },

  unitBroken: "siniq",
  unitRemainder: "qoldiq",
  unitVolume: "hajm",
  unitVolumeSample: "hajm (namuna)",
  thicknessUnknown: "qalinlik ko‘rsatilmagan",
  location: (block: string, landmark: string) =>
    String(landmark).trim() ? `Blok ${block} · mo‘ljal ${landmark}` : `Blok ${block}`,

  errors: {
    confirmDenied: "Ruxsat yo‘q: jo‘natmani ombor tasdiqlaydi",
    noUser: "Foydalanuvchi topilmadi — qaytadan kiring",
    noShipment: "Jo‘natma ko‘rsatilmagan",
    confirmFailed: "Jo‘natmani tasdiqlab bo‘lmadi",
    inFlight: "Bu jo‘natma hozir yozilmoqda — bir necha soniyadan keyin sahifani yangilang",
    urgentDenied: "Shoshilinchlikni menejer belgilaydi",
    notFound: "Jo‘natma topilmadi",
    planDenied: "Jo‘natish sanasini menejer o‘zgartiradi",
    badDate: "Sana yoki vaqt noto‘g‘ri",
    returnDenied: "Ruxsat yo‘q: qaytarishni ombor qabul qiladi",
    noReturn: "Qaytarish ko‘rsatilmagan",
  },
  warn: {
    notImage: "Jo‘natma fotosi faqat rasm bo‘lishi kerak, jo‘natma fotosiz yozildi",
    tooBig: "Jo‘natma fotosi juda katta (maks. 15 MB), jo‘natma fotosiz yozildi",
    uploadFailed: "Fotoni yuklab bo‘lmadi, jo‘natma fotosiz yozildi",
    attachFailed: "Jo‘natma yozildi, lekin fotoni biriktirib bo‘lmadi",
  },
  domain: {
    userNotFound: "Foydalanuvchi topilmadi",
    confirmRole: "Jo‘natmani omborchi yoki egasi tasdiqlaydi",
    notFound: "Jo‘natma topilmadi",
    cancelled: "Jo‘natma bekor qilingan (sotuv yoki namuna qaytarilgan)",
    alreadyDone: "To‘liq jo‘natib bo‘lingan",
    noLines: "Jo‘natma qatorlari yo‘q",
    lineNotFound: "Jo‘natma qatori topilmadi",
    unitShipped: "Bu birlik allaqachon jo‘natilgan",
    qtyRequired: "Jo‘natiladigan miqdorni kiriting",
    badQty: "Miqdor noto‘g‘ri: plita — butun son, m² — noldan katta son",
    overQty: "Buyurtma qoldig‘idan ko‘p jo‘natib bo‘lmaydi",
    concurrent: "Jo‘natmani boshqa kishi o‘zgartirdi — sahifani yangilang",
    retUserOff: "Foydalanuvchi topilmadi yoki o‘chirilgan",
    retRole: "Qaytarish qabulini ombor yoki egasi tasdiqlaydi",
    retNotFound: "Qaytarish topilmadi",
    retAccepted: "Bu qaytarish allaqachon omborga qabul qilingan",
    retNothing: "Bu qaytarishda qabul qiladigan narsa yo‘q — tosh jo‘natilmagan",
    retNoBatch: "Sotuv partiyasi topilmadi",
    retConcurrent: "Qaytarish allaqachon qabul qilingan — sahifani yangilang",
  },
};

const otgruzki: Record<Locale, typeof ru> = { ru, uz };
export default otgruzki;

/**
 * Готовый текст доменной ошибки (как его отдал src/lib/shipments.ts /
 * sale-returns.ts) → на языке интерфейса. Незнакомый текст — как есть.
 */
export function otgruzkiMessage(message: string, locale: Locale): string {
  if (locale === "ru") return message;
  const keys = Object.keys(ru.domain) as (keyof typeof ru.domain)[];
  const k = keys.find((key) => ru.domain[key] === message);
  return k ? otgruzki[locale].domain[k] : message;
}
