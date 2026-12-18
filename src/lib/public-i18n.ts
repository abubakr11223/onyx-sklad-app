// ТЗ №20 H (§9.3) — язык публичных страниц: русский и узбекский (латиница).
//
// Публичные страницы: карточка по QR /k/<код>, каталог /katalog и подборка
// /podborka/<код> (часть I). Интерфейс сотрудников переводится отдельно
// (src/lib/i18n + src/i18n, docs/i18n.md); тип языка и cookie — общие, отсюда
// они реэкспортируются. Названия камней не переводятся — «как в системе».
//
// Выбор языка: cookie (переключатель вверху страницы) → Accept-Language
// браузера → русский. Модуль чистый: без next/headers, без БД — страница сама
// передаёт сюда заголовок и cookie, а тесты проверяют правила без сервера.

import {
  DEFAULT_LOCALE,
  LOCALES,
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_LABEL,
  isLocale,
  type Locale,
} from "@/lib/i18n/locale";

export type PublicLocale = Locale;

export const PUBLIC_LOCALES: readonly PublicLocale[] = LOCALES;
export const DEFAULT_PUBLIC_LOCALE: PublicLocale = DEFAULT_LOCALE;

/** Cookie с выбором языка — одна на всё приложение (src/lib/i18n/locale.ts). */
export const PUBLIC_LOCALE_COOKIE = LOCALE_COOKIE;
export const PUBLIC_LOCALE_COOKIE_MAX_AGE = LOCALE_COOKIE_MAX_AGE;

/** Подпись кнопки переключателя — на «своём» языке. */
export const PUBLIC_LOCALE_LABEL: Record<PublicLocale, string> = LOCALE_LABEL;

export const isPublicLocale: (v: unknown) => v is PublicLocale = isLocale;

/**
 * Язык браузера из Accept-Language. Учитывает q-веса; из списка берётся
 * самый приоритетный ru* или uz* (uz, uz-Latn, uz-UZ — узбекский). Ничего
 * подходящего (en, пустой заголовок) — русский: основная аудитория шоу-рума.
 */
export function localeFromAcceptLanguage(
  header: string | null | undefined,
): PublicLocale {
  if (!header) return DEFAULT_PUBLIC_LOCALE;
  let best: { locale: PublicLocale; q: number; idx: number } | null = null;
  const parts = header.split(",");
  for (let idx = 0; idx < parts.length; idx++) {
    const [tagRaw, ...params] = parts[idx].trim().split(";");
    const tag = tagRaw.trim().toLowerCase();
    let locale: PublicLocale | null = null;
    if (tag === "uz" || tag.startsWith("uz-")) locale = "uz";
    else if (tag === "ru" || tag.startsWith("ru-")) locale = "ru";
    if (!locale) continue;
    let q = 1;
    for (const p of params) {
      const m = /^\s*q\s*=\s*([0-9.]+)\s*$/.exec(p);
      if (m) q = Number(m[1]);
    }
    if (!Number.isFinite(q) || q <= 0) continue;
    // Равный вес — побеждает тот, что раньше в списке (порядок браузера).
    if (!best || q > best.q) best = { locale, q, idx };
  }
  return best?.locale ?? DEFAULT_PUBLIC_LOCALE;
}

/** Итоговый язык страницы: явный выбор (cookie) сильнее браузера. */
export function resolvePublicLocale(args: {
  cookie: string | null | undefined;
  acceptLanguage: string | null | undefined;
}): PublicLocale {
  if (isPublicLocale(args.cookie)) return args.cookie;
  return localeFromAcceptLanguage(args.acceptLanguage);
}

// ───────────────────────── Словарь ─────────────────────────

const RU = {
  brand: "Onyx · натуральный камень",
  language: "Язык",
  notFoundTitle: "Камень не найден",
  notFoundBody:
    "Проверьте код на этикетке (формат ONX-XXXXX) или спросите менеджера в шоу-руме.",
  rockType: "Порода",
  color: "Цвет",
  slabSize: "Размер плиты",
  thickness: "Толщина",
  /** Правка 6 — дизайнеру диапазон размеров плит вида (без количества). */
  slabSizeRange: "Размер плит",
  /** «от 210 × 125 до 290 × 170 см» (min–max по плитам вида). */
  sizeFromTo: "от {min} до {max} {cm}",
  code: "Код",
  availability: "Наличие",
  inStock: "В наличии",
  outOfStock: "Нет в наличии",
  inShowroom: "В шоу-руме",
  showroomHint: "Этот камень выставлен в шоу-руме — его можно посмотреть вживую.",
  noPhotos: "Фото камня скоро появятся",
  photoAlt: "Фото камня",
  kindPattern: "Узор",
  kindSlab: "Плита",
  kindBatch: "Партия",
  kindPiece: "Бой / остаток",
  freeNow: "Свободно",
  slabsShort: "пл.",
  m2: "м²",
  leaveRequest: "Оставить заявку",
  leaveRequestHint: "Менеджер перезвонит и расскажет о камне, наличии и цене.",
  volumeRequest: "Заявка на объём",
  volumeRequestHint: "Укажите объём — менеджер подберёт камень под проект.",
  name: "Ваше имя",
  phone: "Телефон",
  comment: "Комментарий",
  commentPlaceholder: "Размер, количество, сроки",
  submit: "Отправить заявку",
  sending: "Отправляем…",
  leadOk: "Заявка отправлена. Менеджер свяжется с вами в ближайшее время.",
  errName: "Укажите имя.",
  errPhone: "Укажите телефон, например +998 90 123 45 67.",
  errPhoneInvalid: "Телефон выглядит неполным — проверьте номер.",
  errDuplicate:
    "Вы уже оставили заявку на этот камень сегодня — менеджер свяжется с вами.",
  errRate: "Слишком много заявок с этого устройства. Попробуйте через час.",
  errFailed: "Не удалось отправить заявку. Попробуйте ещё раз.",
  // ── ТЗ №20 I — каталог, похожие камни, подборка ──
  catalogTitle: "Каталог камня",
  catalogSubtitle: "Натуральный камень от Onyx.",
  showMore: "Показать ещё",
  catalogLink: "Весь каталог",
  searchLabel: "Название или код",
  searchPlaceholder: "Например, оникс или ONX-7K3QD",
  filterAny: "Все",
  filterSize: "Нужный размер, см",
  lengthPlaceholder: "Длина",
  widthPlaceholder: "Ширина",
  sizeNeedBoth: "Для подбора по размеру укажите и длину, и ширину.",
  applyFilters: "Показать",
  resetFilters: "Сбросить",
  catalogFound: "Найдено камней",
  catalogEmpty: "По этим условиям камня нет. Измените фильтры или оставьте заявку — подберём.",
  // Сотруднику заявку оставлять некому — только фильтры.
  catalogEmptyStaff: "По этим условиям камня нет. Измените фильтры.",
  catalogTruncated: "Показаны первые камни — уточните фильтры.",
  slabSizes: "Размеры плит, см",
  /** Плитка каталога при многих форматах: «210–290 × 125–170 · 47 форматов». */
  sizesMany: "{range} · всего {n}",
  thicknesses: "Толщина, см",
  cm: "см",
  openCard: "Подробнее",
  similarTitle: "Похожие камни",
  collectionEyebrow: "Подборка камней",
  collectionNotFoundTitle: "Подборка не найдена",
  collectionNotFoundBody: "Проверьте ссылку или спросите менеджера.",
  collectionClosedTitle: "Подборка закрыта",
  collectionClosedBody: "Подборка закрыта, свяжитесь с менеджером.",
  collectionEmpty: "В подборке пока нет камней.",
  managerComment: "Комментарий менеджера",
  like: "Нравится",
  liked: "Вам нравится",
  likeUndo: "Снять отметку",
  requestThis: "Оставить заявку на этот камень",
  copyLink: "Скопировать ссылку",
  linkCopied: "Ссылка скопирована",
  share: "Поделиться",
  // ТЗ №20 J — интерьеры и 3D.
  interiorTitle: "В интерьере",
  show3d: "Показать в интерьере",
  scene3dKitchen: "Кухня",
  scene3dBath: "Ванная",
  scene3dHall: "Холл",
  scene3dLoading: "Загружаем 3D…",
  scene3dNoWebgl: "Этот браузер не умеет показывать 3D. Откройте ссылку в Chrome или Safari.",
  scene3dStones: "Камни",
  scene3dEmpty: "Для этих камней ещё нет текстуры для 3D.",
  scene3dSlab: "Плита",
  // п.26 — ИИ-интерьеры вместо 3D.
  sceneKitchen: "Кухня",
  sceneBathroom: "Ванная",
  sceneLiving: "Гостиная",
  sceneReception: "Ресепшен",
  interiorsEmpty: "Интерьеры с этим камнем ещё не готовы.",
  interiorsOther: "Другие камни в интерьере",
  back: "Назад",
  showroom3dTitle: "Шоу-рум: камни в интерьере",
  fullscreen: "Во весь экран",
  // ТЗ №20 L — кабинет партнёра.
  siteLabel: "Объект",
  sitePlaceholder: "Название, адрес",
  dueLabel: "Срок",
  myLeads: "Мои заявки",
  volumeRequired: "Укажите объём: плиты или м².",
  partnerLeadErr: "Не удалось отправить заявку — проверьте поля.",
  // ТЗ №20 K — поиск по описанию (U2-C: слова как на /poisk, без «ИИ»).
  aiTitle: "Поиск по описанию",
  aiPlaceholder: "светлый оникс на столешницу 3 на 1,6",
  aiSubmit: "Найти",
  aiThinking: "Ищем…",
  aiPhoto: "Найти по фото",
  aiSearching: "Ищем",
  aiChipHint: "Нажмите на фильтр, чтобы убрать его. Остальное можно поменять в фильтрах выше.",
  aiFallback: "Описание не разобрали — показан обычный поиск по словам.",
  aiPhotoFail: "Не удалось разобрать фото — показан каталог по наличию.",
  aiPhotoBad: "Нужна картинка (JPG, PNG) до 10 МБ.",
  aiByPhoto: "Ищем по фото",
  aiMatch: "по признакам",
  chipRock: "порода",
  chipColor: "цвет",
  chipTone: "тон",
  chipPattern: "рисунок",
  chipVein: "прожилки",
  chipSize: "размер",
  chipThickness: "толщина",
  // Заголовки вкладки.
  collectionMetaTitle: "Подборка камней — Onyx",
  showroom3dMetaTitle: "Шоу-рум — Onyx",
  // Видит только сотрудник (вошёл и открыл публичную страницу).
  staffPieces: "бой/остатки",
  // Короткая метка на плитке (влезает в компактную плитку на 390 px) +
  // полное пояснение — во всплывающей подсказке (title) той же метки.
  staffHiddenFlagOff: "Скрыт из каталога",
  staffHiddenNoPhoto: "Нет фото · скрыт",
  staffHiddenFlagOffHint: "Скрыт из каталога — клиенты этот камень не видят",
  staffHiddenNoPhotoHint: "Нет фото — клиенты этот камень не видят",
  // F2-A — iOS-каталог: поиск в одну строку, чипы, «Фильтры» в листе.
  filters: "Фильтры",
  searchShort: "Камень, код или цвет",
  aiOpen: "Найти по описанию или фото",
  stonesCount: "Камней",
  // Премиальная витрина (шапка, герой каталога, подвал) — только для гостей.
  navCollection: "Коллекция",
  navShowroom3d: "3D-шоурум",
  staffLogin: "Вход",
  heroEyebrow: "Натуральный камень",
  heroTitle: "Камень, который остаётся навсегда",
  heroLead: "Оникс, мрамор, травертин и гранит — отобранные плиты для интерьеров, где важна каждая деталь.",
  heroCta: "Смотреть коллекцию",
  collectionTitle: "Коллекция",
  footerTagline: "Натуральный камень для архитектуры и интерьера.",
  footerApp: "Приложение",
  footerPrivacy: "Конфиденциальность",
  cardEyebrowStone: "Натуральный камень",
  detailsTitle: "Характеристики",
} as const;

export type PublicDict = { [K in keyof typeof RU]: string };

const UZ: PublicDict = {
  brand: "Onyx · tabiiy tosh",
  language: "Til",
  notFoundTitle: "Tosh topilmadi",
  notFoundBody:
    "Yorliqdagi kodni tekshiring (ONX-XXXXX ko‘rinishida) yoki shou-rumdagi menejerdan so‘rang.",
  rockType: "Tosh turi",
  color: "Rangi",
  slabSize: "Plita o‘lchami",
  thickness: "Qalinligi",
  slabSizeRange: "Plitalar o‘lchami",
  sizeFromTo: "{min} dan {max} gacha {cm}",
  code: "Kod",
  availability: "Mavjudligi",
  inStock: "Mavjud",
  outOfStock: "Mavjud emas",
  inShowroom: "Shou-rumda",
  showroomHint: "Bu tosh shou-rumda turibdi — uni jonli ko‘rish mumkin.",
  noPhotos: "Tosh suratlari tez orada qo‘shiladi",
  photoAlt: "Tosh surati",
  kindPattern: "Naqsh",
  kindSlab: "Plita",
  kindBatch: "Partiya",
  kindPiece: "Singan / qoldiq",
  freeNow: "Bo‘sh",
  slabsShort: "plita",
  m2: "m²",
  leaveRequest: "Ariza qoldirish",
  leaveRequestHint: "Menejer qo‘ng‘iroq qilib, tosh, mavjudligi va narxi haqida aytib beradi.",
  volumeRequest: "Hajmga ariza",
  volumeRequestHint: "Hajmni kiriting — menejer loyihaga mos tosh tanlab beradi.",
  name: "Ismingiz",
  phone: "Telefon",
  comment: "Izoh",
  commentPlaceholder: "O‘lcham, miqdor, muddat",
  submit: "Arizani yuborish",
  sending: "Yuborilmoqda…",
  leadOk: "Ariza yuborildi. Menejer tez orada siz bilan bog‘lanadi.",
  errName: "Ismingizni kiriting.",
  errPhone: "Telefon raqamini kiriting, masalan +998 90 123 45 67.",
  errPhoneInvalid: "Telefon raqami to‘liq emas — tekshirib ko‘ring.",
  errDuplicate:
    "Bugun bu tosh uchun ariza qoldirgansiz — menejer siz bilan bog‘lanadi.",
  errRate: "Bu qurilmadan arizalar juda ko‘p. Bir soatdan keyin urinib ko‘ring.",
  errFailed: "Arizani yuborib bo‘lmadi. Qaytadan urinib ko‘ring.",
  catalogTitle: "Tosh katalogi",
  catalogSubtitle: "Onyx tabiiy toshlari.",
  showMore: "Yana ko‘rsatish",
  catalogLink: "Butun katalog",
  searchLabel: "Nomi yoki kodi",
  searchPlaceholder: "Masalan, oniks yoki ONX-7K3QD",
  filterAny: "Barchasi",
  filterSize: "Kerakli o‘lcham, sm",
  lengthPlaceholder: "Uzunligi",
  widthPlaceholder: "Eni",
  sizeNeedBoth: "O‘lcham bo‘yicha tanlash uchun uzunlik va enini kiriting.",
  applyFilters: "Ko‘rsatish",
  resetFilters: "Tozalash",
  catalogFound: "Topilgan toshlar",
  catalogEmpty: "Bu shartlar bo‘yicha tosh yo‘q. Filtrlarni o‘zgartiring yoki ariza qoldiring — tanlab beramiz.",
  catalogEmptyStaff: "Bu shartlar bo‘yicha tosh yo‘q. Filtrlarni o‘zgartiring.",
  catalogTruncated: "Birinchi toshlar ko‘rsatildi — filtrlarni aniqlashtiring.",
  slabSizes: "Plita o‘lchamlari, sm",
  sizesMany: "{range} · jami {n} ta",
  thicknesses: "Qalinligi, sm",
  cm: "sm",
  openCard: "Batafsil",
  similarTitle: "O‘xshash toshlar",
  collectionEyebrow: "Toshlar to‘plami",
  collectionNotFoundTitle: "To‘plam topilmadi",
  collectionNotFoundBody: "Havolani tekshiring yoki menejerdan so‘rang.",
  collectionClosedTitle: "To‘plam yopilgan",
  collectionClosedBody: "To‘plam yopilgan, menejer bilan bog‘laning.",
  collectionEmpty: "To‘plamda hozircha tosh yo‘q.",
  managerComment: "Menejer izohi",
  like: "Yoqdi",
  liked: "Sizga yoqdi",
  likeUndo: "Belgini olib tashlash",
  requestThis: "Shu tosh uchun ariza qoldirish",
  copyLink: "Havolani nusxalash",
  linkCopied: "Havola nusxalandi",
  share: "Ulashish",
  interiorTitle: "Interyerda",
  show3d: "Interyerda ko‘rsatish",
  scene3dKitchen: "Oshxona",
  scene3dBath: "Vannaxona",
  scene3dHall: "Xoll",
  scene3dLoading: "3D yuklanmoqda…",
  scene3dNoWebgl: "Bu brauzer 3D ko‘rsata olmaydi. Havolani Chrome yoki Safari’da oching.",
  scene3dStones: "Toshlar",
  scene3dEmpty: "Bu toshlar uchun hali 3D tekstura yo‘q.",
  scene3dSlab: "Plita",
  sceneKitchen: "Oshxona",
  sceneBathroom: "Vannaxona",
  sceneLiving: "Mehmonxona",
  sceneReception: "Resepshn",
  interiorsEmpty: "Bu tosh bilan interyerlar hali tayyor emas.",
  interiorsOther: "Interyerdagi boshqa toshlar",
  back: "Orqaga",
  showroom3dTitle: "Shou-rum: toshlar interyerda",
  fullscreen: "To‘liq ekran",
  siteLabel: "Obyekt",
  sitePlaceholder: "Nomi, manzili",
  dueLabel: "Muddat",
  myLeads: "Mening arizalarim",
  volumeRequired: "Hajmni kiriting: plita yoki m².",
  partnerLeadErr: "Arizani yuborib bo‘lmadi — maydonlarni tekshiring.",
  aiTitle: "Tavsif bo‘yicha qidiruv",
  aiPlaceholder: "stol usti uchun och oniks 3 ga 1,6",
  aiSubmit: "Topish",
  aiThinking: "Qidirilmoqda…",
  aiPhoto: "Foto bo‘yicha topish",
  aiSearching: "Qidirilmoqda",
  aiChipHint: "Filtrni olib tashlash uchun ustiga bosing. Qolganini yuqoridagi filtrlarda o‘zgartirish mumkin.",
  aiFallback: "Tavsifni aniqlab bo‘lmadi — so‘zlar bo‘yicha oddiy qidiruv ko‘rsatildi.",
  aiPhotoFail: "Rasmni tahlil qilib bo‘lmadi — katalog mavjudligi bo‘yicha ko‘rsatildi.",
  aiPhotoBad: "10 MB gacha rasm kerak (JPG, PNG).",
  aiByPhoto: "Foto bo‘yicha qidirilmoqda",
  aiMatch: "belgilar bo‘yicha",
  chipRock: "tosh turi",
  chipColor: "rang",
  chipTone: "ton",
  chipPattern: "naqsh",
  chipVein: "tomirlar",
  chipSize: "o‘lcham",
  chipThickness: "qalinlik",
  collectionMetaTitle: "Toshlar to‘plami — Onyx",
  showroom3dMetaTitle: "Shou-rum — Onyx",
  staffPieces: "siniq/qoldiq",
  staffHiddenFlagOff: "Katalogda yashirin",
  staffHiddenNoPhoto: "Rasm yo‘q · yashirin",
  staffHiddenFlagOffHint: "Katalogda yashirin — mijozlar bu toshni ko‘rmaydi",
  staffHiddenNoPhotoHint: "Rasm yo‘q — mijozlar bu toshni ko‘rmaydi",
  filters: "Filtrlar",
  searchShort: "Tosh, kod yoki rang",
  aiOpen: "Tavsif yoki surat bo‘yicha topish",
  stonesCount: "Toshlar",
  navCollection: "Kolleksiya",
  navShowroom3d: "3D-shourum",
  staffLogin: "Kirish",
  heroEyebrow: "Tabiiy tosh",
  heroTitle: "Abadiy qoladigan tosh",
  heroLead: "Oniks, marmar, travertin va granit — har bir detal muhim bo‘lgan interyerlar uchun tanlangan plitalar.",
  heroCta: "Kolleksiyani ko‘rish",
  collectionTitle: "Kolleksiya",
  footerTagline: "Arxitektura va interyer uchun tabiiy tosh.",
  footerApp: "Ilova",
  footerPrivacy: "Maxfiylik",
  cardEyebrowStone: "Tabiiy tosh",
  detailsTitle: "Xususiyatlari",
};

const DICTS: Record<PublicLocale, PublicDict> = { ru: RU, uz: UZ };

/** Словарь языка (неизвестный — русский). */
export function publicDict(locale: PublicLocale): PublicDict {
  return DICTS[locale] ?? RU;
}

/** Атрибут <html lang> / hreflang. uz — латиница. */
export function htmlLangOf(locale: PublicLocale): string {
  return locale === "uz" ? "uz-Latn" : "ru";
}
