// Общие слова и тексты оболочки (кнопки, пустые состояния, ошибки, офлайн).
// Правила словаря — docs/i18n.md: `uz: typeof ru` (TypeScript требует те же
// ключи), строки с числом — функции, узбекский — латиница, апострофы ‘ и ’.

import type { Locale } from "@/lib/i18n/locale";
import { pluralRu } from "@/lib/list-summary";

const ru = {
  // Метаданные приложения (layout.tsx).
  appTitle: "Onyx — складская система",
  appDescription: "Учёт натурального камня: партии, плиты, остатки, брони",

  // Кнопки и действия.
  save: "Сохранить",
  saving: "Сохраняем…",
  cancel: "Отмена",
  back: "Назад",
  print: "Печать",
  delete: "Удалить",
  edit: "Изменить",
  add: "Добавить",
  close: "Закрыть",
  confirm: "Подтвердить",
  search: "Поиск",
  show: "Показать",
  reset: "Сбросить",
  showMore: "Показать ещё",
  retry: "Повторить",
  toHome: "На главную",
  yes: "Да",
  no: "Нет",
  all: "Все",

  // Частые подписи.
  date: "Дата",
  comment: "Комментарий",
  phone: "Телефон",
  name: "Имя",
  client: "Клиент",
  manager: "Менеджер",
  status: "Статус",
  quantity: "Количество",
  price: "Цена",
  sum: "Сумма",
  total: "Итого",
  stone: "Камень",
  stoneType: "Вид камня",
  pattern: "Узор",
  thickness: "Толщина",
  remainder: "Остаток",
  free: "Свободно",
  code: "Код",

  // Единицы.
  m2: "м²",
  cm: "см",
  mm: "мм",
  slabs: (n: number) => `${n} ${pluralRu(n, "плита", "плиты", "плит")}`,
  pieces: (n: number) => `${n} ${pluralRu(n, "кусок", "куска", "кусков")}`,
  batches: (n: number) => `${n} ${pluralRu(n, "партия", "партии", "партий")}`,

  // Состояния.
  forbidden: "Недостаточно прав.",
  noAccess: "Нет доступа",
  saveFailed: "Не удалось сохранить. Попробуйте ещё раз.",
  empty: "Пока пусто.",
  nothingFound: "Ничего не найдено.",
  loading: "Загрузка",
  tabs: "Вкладки",
  error: "Ошибка",

  // «Нет доступа» (NoAccess).
  noAccessBody: "Эта страница закрыта для вашей роли. Доступные разделы:",

  // Страница ошибки (error.tsx, global-error.tsx).
  errorTitle: "Что-то пошло не так",
  errorBody: "Не удалось загрузить страницу.",
  errorAppDown: "Приложение временно недоступно.",
  errorCode: "Код:",

  // Офлайн-полоса.
  offline: "Нет связи. Приёмка сохранится черновиком, продажа и бронь недоступны.",

  // Тосты после перехода (FlashToaster).
  flashPhotoSent: "Запрос на фото отправлен складчикам",
  // Новая версия сайта (VersionWatcher): мягкое предложение обновить.
  appUpdated: "Onyx обновился",
  appUpdate: "Обновить",
  flashPhotoNoDelivery: "Запрос создан, но не доставлен: ни у одного складчика нет Telegram.",
  flashLeadSent: "Запрос отправлен менеджеру",
  flashLeadStone: "Камень не найден.",
  flashPhotoErr: {
    denied: "Запросить фото может только менеджер или владелец",
    noBatch: "Партия не выбрана — откройте карточку камня заново",
    noUser: "Учётная запись не найдена — войдите снова",
    notFound: "Партия не найдена",
    badLocation: "Локация не относится к этой партии",
  },

  // «Клиенту» — отправить фото (SharePhotoButton).
  shareToClient: "Клиенту",
  shareCopied: "Ссылка скопирована",
  shareSent: "Отправлено",
  shareFailed: "Не удалось",
  shareTitle: "Поделиться фото с клиентом (ссылка)",
  shareAria: (title: string) => `Отправить клиенту фото: ${title}`,

  // Выбор места на складе (WarehouseLocationSelect).
  locBlock: "Блок",
  locGridEmpty: "Карта склада пуста — блоки заводит владелец или зав. складом.",
  locPickBlock: "— выберите блок —",
  locNotOnMap: "(нет в карте)",
  locLandmark: "Ориентир",
  locNoLandmark: "— без ориентира —",
  locBlockFirst: "— сначала блок —",
  /** Проверка локаций по карте склада (src/lib/warehouse-grid.ts). */
  locGridNoBlock: (block: string) =>
    `Блока «${block}» нет в карте склада. Выберите из списка — новый блок заводит владелец или зав. складом.`,
  locGridNoLandmark: (block: string, landmark: string) =>
    `В блоке «${block}» нет ориентира «${landmark}». Выберите из списка.`,
  /** Запасной текст ensureFormError (src/lib/form-errors.ts). */
  formCheck: "Проверьте поля формы",
};

const uz: typeof ru = {
  appTitle: "Onyx — ombor tizimi",
  appDescription: "Tabiiy tosh hisobi: partiyalar, plitalar, qoldiqlar, bronlar",

  save: "Saqlash",
  saving: "Saqlanmoqda…",
  cancel: "Bekor qilish",
  back: "Orqaga",
  print: "Chop etish",
  delete: "O‘chirish",
  edit: "Tahrirlash",
  add: "Qo‘shish",
  close: "Yopish",
  confirm: "Tasdiqlash",
  search: "Qidiruv",
  show: "Ko‘rsatish",
  reset: "Tozalash",
  showMore: "Yana ko‘rsatish",
  retry: "Qayta urinish",
  toHome: "Bosh sahifaga",
  yes: "Ha",
  no: "Yo‘q",
  all: "Barchasi",

  date: "Sana",
  comment: "Izoh",
  phone: "Telefon",
  name: "Ism",
  client: "Mijoz",
  manager: "Menejer",
  status: "Holat",
  quantity: "Miqdor",
  price: "Narx",
  sum: "Summa",
  total: "Jami",
  stone: "Tosh",
  stoneType: "Tosh turi",
  pattern: "Naqsh",
  thickness: "Qalinlik",
  remainder: "Qoldiq",
  free: "Bo‘sh",
  code: "Kod",

  m2: "m²",
  cm: "sm",
  mm: "mm",
  // По-узбекски существительное после числа не склоняется: «3 plita».
  slabs: (n: number) => `${n} plita`,
  pieces: (n: number) => `${n} bo‘lak`,
  batches: (n: number) => `${n} partiya`,

  forbidden: "Ruxsat yetarli emas.",
  noAccess: "Ruxsat yo‘q",
  saveFailed: "Saqlab bo‘lmadi. Qaytadan urinib ko‘ring.",
  empty: "Hozircha bo‘sh.",
  nothingFound: "Hech narsa topilmadi.",
  loading: "Yuklanmoqda",
  tabs: "Bo‘limlar",
  error: "Xato",

  noAccessBody: "Bu sahifa sizning rolingiz uchun yopiq. Ochiq bo‘limlar:",

  errorTitle: "Nimadir xato ketdi",
  errorBody: "Sahifani yuklab bo‘lmadi.",
  errorAppDown: "Ilova vaqtincha ishlamayapti.",
  errorCode: "Kod:",

  offline: "Aloqa yo‘q. Qabul qoralama sifatida saqlanadi, sotuv va bron ishlamaydi.",

  flashPhotoSent: "Foto so‘rov omborchilarga yuborildi",
  appUpdated: "Onyx yangilandi",
  appUpdate: "Yangilash",
  flashPhotoNoDelivery: "So‘rov yaratildi, lekin yetkazilmadi: birorta omborchida Telegram yo‘q.",
  flashLeadSent: "So‘rov menejerga yuborildi",
  flashLeadStone: "Tosh topilmadi.",
  flashPhotoErr: {
    denied: "Foto so‘rashni faqat menejer yoki egasi qila oladi",
    noBatch: "Partiya tanlanmagan — tosh kartochkasini qayta oching",
    noUser: "Hisob topilmadi — qaytadan kiring",
    notFound: "Partiya topilmadi",
    badLocation: "Bu joy ushbu partiyaga tegishli emas",
  },

  shareToClient: "Mijozga",
  shareCopied: "Havola nusxalandi",
  shareSent: "Yuborildi",
  shareFailed: "Bo‘lmadi",
  shareTitle: "Foto havolasini mijozga yuborish",
  shareAria: (title: string) => `Fotoni mijozga yuborish: ${title}`,

  locBlock: "Blok",
  locGridEmpty: "Ombor xaritasi bo‘sh — bloklarni egasi yoki ombor mudiri qo‘shadi.",
  locPickBlock: "— tanlang —",
  locNotOnMap: "(xaritada yo‘q)",
  locLandmark: "Mo‘ljal",
  locNoLandmark: "— mo‘ljalsiz —",
  locBlockFirst: "Avval blok",
  locGridNoBlock: (block: string) =>
    `«${block}» bloki ombor xaritasida yo‘q. Ro‘yxatdan tanlang — yangi blokni egasi yoki ombor mudiri qo‘shadi.`,
  locGridNoLandmark: (block: string, landmark: string) =>
    `«${block}» blokida «${landmark}» mo‘ljali yo‘q. Ro‘yxatdan tanlang.`,
  formCheck: "Forma maydonlarini tekshiring",
};

const common: Record<Locale, typeof ru> = { ru, uz };
export default common;
