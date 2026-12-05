// Карточка вида камня /kamen/[id]: сама страница, её server actions (ошибки
// правки мест и отметки «проверить»), загрузка текстур и фото «В интерьере»,
// лайтбокс фото, подписи кодов ONX (stone-code.ts) и ошибки текстур
// (textures.ts). Правила словаря — docs/i18n.md.
// Общие слова (Сохранить, Блок, Ориентир, м²) — в common.ts.

import type { Locale } from "@/lib/i18n/locale";
import { pluralRu } from "@/lib/list-summary";

const ru = {
  metaTitle: "Карточка камня — Onyx",

  // Не найден.
  notFound: "Камень не найден",
  notFoundBody: "Возможно, он в архиве или ссылка устарела.",
  backToSearch: "← Поиск",

  pieceKind: { BROKEN: "бой", OFFCUT: "остаток" } as Record<string, string>,
  needsCheck: "требует проверки",
  checkOff: "Снять отметку (проверено)",
  checkOn: "Отметить: требует проверки",

  // Инлайн-формы склада.
  saveSlabLocation: "Сохранить локацию плиты",
  moveTo: "Перенести в",
  pickLocation: "выберите локацию",
  slabsPh: "плит",
  move: "Переместить",
  notePh: "примечание",
  addLocation: "+ Добавить локацию",

  photoTaken: (date: string) => `Снято ${date}`,
  downloadTextureFile: "Скачать файл (текстура)",

  // Результаты действий (баннеры).
  photoSent: "Запрос на фото отправлен складчикам.",
  photoNoDelivery: "Запрос сохранён, но не доставлен: ни у одного складчика нет Telegram.",
  locOk: "Локация обновлена.",
  checkOk: "Отметка «проверить» обновлена.",
  leadOk: "Заявка принята — менеджер свяжется с вами.",
  leadStone: "Камень не найден.",
  cardOk: "Карточка обновлена.",
  cardErr: {
    denied: "Карточку правит только владелец.",
    name_taken: "Камень с таким названием уже есть — выберите другое.",
    name: "Укажите название.",
    rockType: "Укажите породу.",
    basePrice: "Укажите цену продажи числом, например 95.",
    purchasePrice: "Укажите закупочную цену числом, например 60.",
    failed: "Не удалось сохранить карточку — попробуйте ещё раз.",
  },

  // Правка карточки (владелец).
  editCard: "Редактировать карточку",
  fName: "Название",
  fRockType: "Порода",
  fColor: "Цвет",
  fBasePrice: "Цена продажи (за м²)",
  fPurchasePrice: "Закупочная цена (за м²)",
  fDescription: "Описание",
  fProperties: "Свойства — по строке «ключ: значение»",
  propertiesPh: "finish: полированный\norigin: Турция",
  saveCard: "Сохранить карточку",

  // QR шоу-рума.
  qrTitle: "QR для шоу-рума",
  qrBody: "Страница для клиента, без остатков и цен.",

  // ИИ-интерьеры.
  aiTitle: "Интерьеры (ИИ)",
  aiBody: "Клиент видит их на QR-странице.",
  aiCreated: (n: string) => `Создано интерьеров: ${n}.`,
  aiErrNoPhoto: "Сначала добавьте хотя бы одно фото камня.",
  aiErrDenied: "Интерьеры создают только владелец и менеджер.",
  aiErrFailedWith: (reason: string) => `Не удалось создать интерьеры: ${reason}`,
  aiErrFailed: "Не удалось создать интерьеры — попробуйте позже.",
  aiErrOther: "Не удалось создать интерьеры — попробуйте ещё раз.",
  interiorAlt: "Интерьер",
  noInteriors: "Интерьеров пока нет",
  regenerate: "Создать заново",
  generate: "Создать интерьеры",

  // «В интерьере» — фото готовых работ.
  inInterior: "В интерьере",
  inInteriorBody: (max: number) =>
    `Фото готовых работ, до ${max}. Видны клиенту в каталоге и по QR.`,
  photoDeleted: "Фото удалено.",
  intErrDenied: "Фото готовых работ загружают только владелец и менеджер.",
  intErrFailed: "Не удалось выполнить — попробуйте ещё раз.",
  deletePhoto: "Удалить фото",
  noOwnInteriors: "Фото готовых работ пока нет",

  // Текстуры для 3D.
  patternLabel: (d: string) => `Узор «${d}»`,
  batchFrom: (date: string) => `партия от ${date}`,
  batchFromCap: (date: string) => `Партия от ${date}`,
  texTitle: "Текстуры для 3D",
  showInInterior: "Показать в интерьере",
  texHint: "Фото плиты анфас, без бликов: JPG от 4000 px по длинной стороне.",
  texNoBatches: "Партий нет — текстуру не к чему привязать.",
  texSlabSize: (l: number, w: number) => `плита ${l} × ${w} см`,
  texSlabSizeUnknown: "размер плиты не указан",
  texAspect: "пропорции не совпадают с размером плиты",
  texNone: "Текстуры нет",
  downloadZip: "Скачать ZIP",

  // Признаки для ИИ-поиска.
  trTitle: "Признаки для ИИ-поиска",
  trBody: "ИИ ставит их по фото узора. Ручную правку ИИ не меняет.",
  trOk: "Признаки сохранены.",
  trDenied: "Недостаточно прав для правки признаков.",
  trFailed: "Не удалось сохранить признаки — попробуйте ещё раз.",
  trManual: "поправлено вручную",
  trAi: "ИИ",
  trPending: "ещё не определены",
  trColor: "Цвет",
  trTone: "Тон",
  trPattern: "Рисунок",
  trVeins: "Прожилки",
  trVeinsWith: (color: string) => `прожилки ${color}`,

  // Наличие.
  avTitle: "Наличие",
  inStock: "В наличии",
  outOfStock: "Нет в наличии",
  freeLabel: "Свободно:",
  outOfStockByVolume: "Нет в наличии (по объёму партий)",
  negative: "Свободный остаток ушёл в минус — сверьте партии.",
  slabsUnknown: "Количество плит неизвестно — партия учтена только в м².",
  separateSlabs: "Отдельные плиты",
  slabsCount: (n: number) => `${n} ${pluralRu(n, "плита", "плиты", "плит")}`,
  buy: (label: string) => `Купить (${label})`,
  photoOf: (label: string) => `Фото — ${label}`,
  noPhoto: "без фото",
  piecesTitle: "Бой и остатки",
  pcs: (n: number) => `${n} шт.`,
  gabarit: "Габарит",
  thicknessWord: "толщина",
  drawingAlt: "Чертёж (размеры)",

  // Минимальный остаток.
  minTitle: "Минимальный остаток",
  runningLow: "заканчивается",
  thresholdColon: "Порог:",
  slabsAbbr: " пл.",
  freeLower: "свободно",
  minNotSet: "Не задан. Ниже порога владелец получит сообщение в Telegram.",
  minOk: "Минимальный остаток сохранён.",
  minErr: {
    denied: "Порог задают только владелец и зав. складом.",
    unit: "Выберите единицу: плиты или м².",
    qtySlabs: "Укажите число плит целым числом больше нуля, например 10.",
    qtyArea: "Укажите площадь числом больше нуля, например 25,5.",
    failed: "Не удалось сохранить порог — попробуйте ещё раз.",
  },
  threshold: "Порог",
  notSetPh: "не задан",
  unit: "Единица",
  unitSlabs: "плиты",
  saveThreshold: "Сохранить порог",

  // Онлайн-каталог.
  catTitle: "Онлайн-каталог",
  catShown: "показывается",
  catHidden: "скрыт",
  catBodyPre: "В",
  catBodyLink: "каталоге",
  catBodyPost: "камень виден, только если у него есть фото.",
  catOk: "Настройка каталога сохранена.",
  catDenied: "Показ в каталоге меняет только владелец.",
  catFailed: "Не удалось сохранить настройку — попробуйте ещё раз.",
  catHide: "Скрыть из каталога",
  catShow: "Показывать в каталоге",

  // Ориентир цены.
  hintTitle: "Ориентир цены",
  notSet: "Не задан",
  hintBody: "Подсказка в продаже, цену менеджер вводит сам.",
  hintOk: "Ориентир цены сохранён.",
  hintErr: {
    denied: "Ориентир цены задаёт только владелец.",
    uzs: "Укажите сумму в сумах числом больше нуля, например 450 000.",
    usd: "Укажите сумму в долларах числом больше нуля, например 35,5.",
    failed: "Не удалось сохранить ориентир — попробуйте ещё раз.",
  },
  uzsPerM2: "сум за м²",
  usdPerM2: "$ за м²",
  saveHint: "Сохранить ориентир",

  // Цена.
  priceTitle: "Цена",
  priceSale: "Продажная:",
  pricePurchase: "Закупочная:",
  priceMargin: "Маржа:",
  perM2: "за м²",

  propsTitle: "Свойства",

  // Локации.
  locTitle: "Локации",
  noBatches: "Партий нет.",
  slabColon: "Плита:",
  thicknessMissingFix: "Толщина не указана — укажите её в правке партии",
  locMissing: "локация не указана",
  batchPhotos: "Фото партии",
  patternsInBatch: "Узоры в партии",
  qrAllPatterns: "QR для всех узоров",
  patternsMismatch: (n: number) =>
    `Остаток партии и сумма узоров расходятся на ${n} пл. — сверьте в правке партии.`,
  patternAlt: (d: string) => `Узор: ${d}`,
  maybeRetake: "возможно, переснять",
  photoExpected: "фото ожидается",
  thicknessNotSet: "толщина не указана",
  patternStatus: { AVAILABLE: "в наличии", PARTIAL: "частично продан", SOLD: "продан" },
  freeSlabs: (n: number) => `свободно ${n} ${pluralRu(n, "плита", "плиты", "плит")}`,
  soldOf: (sold: number, total: number) => `продано ${sold} из ${total}`,

  // Фото.
  photosTitle: "Фото",
  noPhotos: "Фото пока нет",
  requestPhoto: "Запросить фото",

  // «Запросить объём» (партнёр).
  reqVolTitle: "Запросить объём",
  reqVolBody: "Оставьте запрос — менеджер свяжется с вами и подберёт камень под проект.",
  slabsLabel: "Плиты",
  egSlabs: "напр. 10",
  egArea: "напр. 12,5",
  contactPh: "Ваш контакт (телефон / Telegram)",
  reqNotePh: "Комментарий (проект, сроки, пожелания)",
  sendRequest: "Отправить запрос",

  // Лайтбокс (клиентский компонент).
  lbOpen: "Открыть фото во весь экран",
  lbStoneAlt: "фото камня",
  lbDialog: "Просмотр фото",
  lbPrev: "Предыдущее фото",
  lbNext: "Следующее фото",

  // Загрузка текстуры (клиент).
  upNeedJpg: "Нужен файл JPG.",
  upSavedWarn: (size: string, warning: string) => `Сохранено (${size}). ${warning}`,
  upSaved: (size: string) => `Сохранено: ${size}.`,
  upFailed: "Не удалось загрузить файл — проверьте связь и попробуйте ещё раз.",
  uploading: "Загрузка…",
  texReplace: "Заменить текстуру",
  texUpload: "Загрузить текстуру",

  // Загрузка фото «В интерьере» (клиент).
  intCanAdd: (n: number) => `Можно добавить ещё ${n} фото (всего не больше 10).`,
  intAdded: (n: number) => `Добавлено фото: ${n}.`,
  intPrepFailed: "Не удалось подготовить фото — попробуйте другой файл.",
  intFull: "Уже 10 фото",
  intAdd: "Добавить фото",

  // Ошибки server action загрузки «В интерьере» (texture-actions.ts).
  intUpErr: {
    denied: "Фото загружают только владелец и менеджер.",
    nofile: "Выберите фото.",
    badfile: "Выберите фото JPG или PNG меньшего размера.",
    failed: "Не удалось сохранить фото — попробуйте ещё раз.",
  },
  intUpLimit: (max: number) => `Не больше ${max} фото «В интерьере» на камень.`,

  // Ошибки текстур (src/lib/textures.ts → textureErrorText).
  texErr: {
    notJpeg: "Нужен файл JPG.",
    tooBig: "Файл слишком большой (больше 60 МБ).",
    unreadable: "Не удалось прочитать фото — попробуйте другой файл.",
    noTarget: "Код не найден: текстура грузится на узор или на партию без узоров.",
    hasPatterns: "У партии есть узоры — загрузите текстуру на конкретный узор.",
    denied: "Недостаточно прав.",
    failed: "Не удалось сохранить текстуру — попробуйте ещё раз.",
  },
  texErrTooSmall: (px: number) =>
    `Фото слишком маленькое: нужно не меньше ${px} px по длинной стороне.`,
  texAspectWarning: "Пропорции фото не совпадают с размером плиты.",

  // Ошибки правки мест и отметки «проверить» (kamen/actions.ts → ?locErr / ?checkErr).
  actErr: {
    locOnlyWarehouse: "Локацию меняет только склад",
    locMissing: "Локация не указана",
    locNotFound: "Локация не найдена — обновите страницу",
    batchMissing: "Партия не указана",
    batchNotFound: "Партия не найдена — обновите страницу",
    pickDest: "Выберите, куда перенести",
    pickOtherDest: "Выберите другую локацию для переноса",
    sameBatchOnly: "Переносить можно только внутри одной партии",
    slabMissing: "Плита не указана",
    slabNotFound: "Плита не найдена — обновите страницу",
    checkOnlyWarehouse: "Отметку ставит только склад",
    stoneUnknown: "Не удалось определить камень — обновите страницу",
    stoneNotFound: "Камень не найден — обновите страницу",
  },

  // Что нашлось по коду ONX (stone-code.ts → stoneCodeKindLabel).
  codeKind: {
    STONE_TYPE: "Вид камня",
    BATCH: "Партия",
    PATTERN: "Узор",
    SLAB: "Плита",
    PIECE: "Бой / остаток",
  },

  // Служебные строки карточки по коду /k (src/lib/public-card.ts).
  card: {
    pattern: (desc: string) => `узор «${desc}»`,
    batchFrom: (date: string) => `партия от ${date}`,
    slab: "плита",
    piece: "кусок",
    slabsAbbr: (n: number) => `${n} пл.`,
    volume: "объём",
  },
};

const uz: typeof ru = {
  metaTitle: "Tosh kartochkasi — Onyx",

  notFound: "Tosh topilmadi",
  notFoundBody: "Ehtimol, u arxivda yoki havola eskirgan.",
  backToSearch: "← Qidiruv",

  pieceKind: { BROKEN: "siniq", OFFCUT: "qoldiq" },
  needsCheck: "tekshirish kerak",
  checkOff: "Belgini olish (tekshirildi)",
  checkOn: "Belgilash: tekshirish kerak",

  saveSlabLocation: "Plita joyini saqlash",
  moveTo: "Ko‘chirish:",
  pickLocation: "joyni tanlang",
  slabsPh: "plita",
  move: "Ko‘chirish",
  notePh: "izoh",
  addLocation: "+ Joy qo‘shish",

  photoTaken: (date: string) => `Suratga olingan: ${date}`,
  downloadTextureFile: "Faylni yuklab olish (tekstura)",

  photoSent: "Foto so‘rov omborchilarga yuborildi.",
  photoNoDelivery: "So‘rov saqlandi, lekin yetkazilmadi: birorta omborchida Telegram yo‘q.",
  locOk: "Joy yangilandi.",
  checkOk: "«Tekshirish» belgisi yangilandi.",
  leadOk: "Ariza qabul qilindi — menejer siz bilan bog‘lanadi.",
  leadStone: "Tosh topilmadi.",
  cardOk: "Kartochka yangilandi.",
  cardErr: {
    denied: "Kartochkani faqat egasi tahrirlaydi.",
    name_taken: "Bunday nomli tosh bor — boshqa nom tanlang.",
    name: "Nomini kiriting.",
    rockType: "Tosh jinsini kiriting.",
    basePrice: "Sotuv narxini son bilan kiriting, masalan 95.",
    purchasePrice: "Xarid narxini son bilan kiriting, masalan 60.",
    failed: "Kartochkani saqlab bo‘lmadi — qaytadan urinib ko‘ring.",
  },

  editCard: "Kartochkani tahrirlash",
  fName: "Nomi",
  fRockType: "Tosh jinsi",
  fColor: "Rangi",
  fBasePrice: "Sotuv narxi (m² uchun)",
  fPurchasePrice: "Xarid narxi (m² uchun)",
  fDescription: "Tavsif",
  fProperties: "Xususiyatlar — har qatorda «kalit: qiymat»",
  propertiesPh: "finish: silliqlangan\norigin: Turkiya",
  saveCard: "Kartochkani saqlash",

  qrTitle: "Shourum uchun QR",
  qrBody: "Mijoz uchun sahifa, qoldiq va narxlarsiz.",

  aiTitle: "Interyerlar (sun’iy intellekt)",
  aiBody: "Mijoz ularni QR sahifada ko‘radi.",
  aiCreated: (n: string) => `Yaratilgan interyerlar: ${n}.`,
  aiErrNoPhoto: "Avval toshning kamida bitta fotosini qo‘shing.",
  aiErrDenied: "Interyerlarni faqat egasi va menejer yaratadi.",
  aiErrFailedWith: (reason: string) => `Interyerlarni yaratib bo‘lmadi: ${reason}`,
  aiErrFailed: "Interyerlarni yaratib bo‘lmadi — keyinroq urinib ko‘ring.",
  aiErrOther: "Interyerlarni yaratib bo‘lmadi — qaytadan urinib ko‘ring.",
  interiorAlt: "Interyer",
  noInteriors: "Interyerlar hozircha yo‘q",
  regenerate: "Qayta yaratish",
  generate: "Interyerlar yaratish",

  inInterior: "Interyerda",
  inInteriorBody: (max: number) =>
    `Tayyor ishlar fotosi, ${max} tagacha. Mijoz ularni katalogda va QR orqali ko‘radi.`,
  photoDeleted: "Foto o‘chirildi.",
  intErrDenied: "Tayyor ishlar fotosini faqat egasi va menejer yuklaydi.",
  intErrFailed: "Bajarib bo‘lmadi — qaytadan urinib ko‘ring.",
  deletePhoto: "Fotoni o‘chirish",
  noOwnInteriors: "Tayyor ishlar fotosi hozircha yo‘q",

  patternLabel: (d: string) => `Naqsh «${d}»`,
  batchFrom: (date: string) => `${date} partiyasi`,
  batchFromCap: (date: string) => `${date} partiyasi`,
  texTitle: "3D uchun teksturalar",
  showInInterior: "Interyerda ko‘rsatish",
  texHint: "Plita fotosi ro‘paradan, yaltirashsiz: uzun tomoni 4000 px dan JPG.",
  texNoBatches: "Partiyalar yo‘q — teksturani bog‘laydigan joy yo‘q.",
  texSlabSize: (l: number, w: number) => `plita ${l} × ${w} sm`,
  texSlabSizeUnknown: "plita o‘lchami ko‘rsatilmagan",
  texAspect: "proporsiyalar plita o‘lchamiga mos emas",
  texNone: "Tekstura yo‘q",
  downloadZip: "ZIP yuklab olish",

  trTitle: "Sun’iy intellekt qidiruvi uchun belgilar",
  trBody: "Sun’iy intellekt ularni naqsh fotosi bo‘yicha qo‘yadi. Qo‘lda tuzatilganini o‘zgartirmaydi.",
  trOk: "Belgilar saqlandi.",
  trDenied: "Belgilarni tahrirlashga ruxsat yetarli emas.",
  trFailed: "Belgilarni saqlab bo‘lmadi — qaytadan urinib ko‘ring.",
  trManual: "qo‘lda tuzatilgan",
  trAi: "SI",
  trPending: "hali aniqlanmagan",
  trColor: "Rang",
  trTone: "Ton",
  trPattern: "Naqsh turi",
  trVeins: "Tomirlar",
  trVeinsWith: (color: string) => `tomirlar: ${color}`,

  avTitle: "Mavjudlik",
  inStock: "Mavjud",
  outOfStock: "Mavjud emas",
  freeLabel: "Bo‘sh:",
  outOfStockByVolume: "Mavjud emas (partiyalar hajmi bo‘yicha)",
  negative: "Bo‘sh qoldiq minusga tushdi — partiyalarni solishtiring.",
  slabsUnknown: "Plitalar soni noma’lum — partiya faqat m² da hisoblangan.",
  separateSlabs: "Alohida plitalar",
  slabsCount: (n: number) => `${n} plita`,
  buy: (label: string) => `Sotish (${label})`,
  photoOf: (label: string) => `Foto — ${label}`,
  noPhoto: "fotosiz",
  piecesTitle: "Siniq va qoldiqlar",
  pcs: (n: number) => `${n} dona`,
  gabarit: "Gabarit",
  thicknessWord: "qalinlik",
  drawingAlt: "Chizma (o‘lchamlar)",

  minTitle: "Minimal qoldiq",
  runningLow: "tugayapti",
  thresholdColon: "Chegara:",
  slabsAbbr: " plita",
  freeLower: "bo‘sh",
  minNotSet: "Belgilanmagan. Qoldiq chegaradan tushsa, egasi Telegram’da xabar oladi.",
  minOk: "Minimal qoldiq saqlandi.",
  minErr: {
    denied: "Chegarani faqat egasi va ombor mudiri belgilaydi.",
    unit: "Birlikni tanlang: plita yoki m².",
    qtySlabs: "Plitalar sonini noldan katta butun son bilan kiriting, masalan 10.",
    qtyArea: "Maydonni noldan katta son bilan kiriting, masalan 25,5.",
    failed: "Chegarani saqlab bo‘lmadi — qaytadan urinib ko‘ring.",
  },
  threshold: "Chegara",
  notSetPh: "belgilanmagan",
  unit: "Birlik",
  unitSlabs: "plita",
  saveThreshold: "Chegarani saqlash",

  catTitle: "Onlayn katalog",
  catShown: "ko‘rsatiladi",
  catHidden: "yashirin",
  catBodyPre: "Tosh",
  catBodyLink: "katalogda",
  catBodyPost: "faqat fotosi bo‘lsa ko‘rinadi.",
  catOk: "Katalog sozlamasi saqlandi.",
  catDenied: "Katalogda ko‘rsatishni faqat egasi o‘zgartiradi.",
  catFailed: "Sozlamani saqlab bo‘lmadi — qaytadan urinib ko‘ring.",
  catHide: "Katalogdan yashirish",
  catShow: "Katalogda ko‘rsatish",

  hintTitle: "Taxminiy narx",
  notSet: "Belgilanmagan",
  hintBody: "Sotuvda maslahat sifatida chiqadi, narxni menejer o‘zi kiritadi.",
  hintOk: "Taxminiy narx saqlandi.",
  hintErr: {
    denied: "Taxminiy narxni faqat egasi belgilaydi.",
    uzs: "So‘mdagi summani noldan katta son bilan kiriting, masalan 450 000.",
    usd: "Dollardagi summani noldan katta son bilan kiriting, masalan 35,5.",
    failed: "Taxminiy narxni saqlab bo‘lmadi — qaytadan urinib ko‘ring.",
  },
  uzsPerM2: "so‘m / m²",
  usdPerM2: "$ / m²",
  saveHint: "Narxni saqlash",

  priceTitle: "Narx",
  priceSale: "Sotuv:",
  pricePurchase: "Xarid:",
  priceMargin: "Marja:",
  perM2: "m² uchun",

  propsTitle: "Xususiyatlar",

  locTitle: "Joylar",
  noBatches: "Partiyalar yo‘q.",
  slabColon: "Plita:",
  thicknessMissingFix: "Qalinlik ko‘rsatilmagan — uni partiyani tahrirlashda kiriting",
  locMissing: "joyi ko‘rsatilmagan",
  batchPhotos: "Partiya fotosi",
  patternsInBatch: "Partiyadagi naqshlar",
  qrAllPatterns: "Barcha naqshlarga QR",
  patternsMismatch: (n: number) =>
    `Partiya qoldig‘i va naqshlar yig‘indisi ${n} plitaga farq qiladi — partiyani tahrirlashda solishtiring.`,
  patternAlt: (d: string) => `Naqsh: ${d}`,
  maybeRetake: "foto eskirgan bo‘lishi mumkin",
  photoExpected: "foto kutilmoqda",
  thicknessNotSet: "qalinlik ko‘rsatilmagan",
  patternStatus: { AVAILABLE: "mavjud", PARTIAL: "qisman sotilgan", SOLD: "sotilgan" },
  freeSlabs: (n: number) => `bo‘sh ${n} plita`,
  soldOf: (sold: number, total: number) => `sotilgan: ${sold} / ${total}`,

  photosTitle: "Foto",
  noPhotos: "Foto hozircha yo‘q",
  requestPhoto: "Foto so‘rash",

  reqVolTitle: "Hajm so‘rash",
  reqVolBody: "So‘rov qoldiring — menejer siz bilan bog‘lanib, loyihaga tosh tanlab beradi.",
  slabsLabel: "Plitalar",
  egSlabs: "masalan, 10",
  egArea: "masalan, 12,5",
  contactPh: "Kontaktingiz (telefon / Telegram)",
  reqNotePh: "Izoh (loyiha, muddat, istaklar)",
  sendRequest: "So‘rov yuborish",

  lbOpen: "Fotoni to‘liq ekranda ochish",
  lbStoneAlt: "tosh fotosi",
  lbDialog: "Fotoni ko‘rish",
  lbPrev: "Oldingi foto",
  lbNext: "Keyingi foto",

  upNeedJpg: "JPG fayl kerak.",
  upSavedWarn: (size: string, warning: string) => `Saqlandi (${size}). ${warning}`,
  upSaved: (size: string) => `Saqlandi: ${size}.`,
  upFailed: "Faylni yuklab bo‘lmadi — aloqani tekshirib, qaytadan urinib ko‘ring.",
  uploading: "Yuklanmoqda…",
  texReplace: "Teksturani almashtirish",
  texUpload: "Tekstura yuklash",

  intCanAdd: (n: number) => `Yana ${n} ta foto qo‘shish mumkin (jami 10 tadan oshmasin).`,
  intAdded: (n: number) => `Qo‘shilgan foto: ${n}.`,
  intPrepFailed: "Fotoni tayyorlab bo‘lmadi — boshqa fayl tanlang.",
  intFull: "10 ta foto bor",
  intAdd: "Foto qo‘shish",

  intUpErr: {
    denied: "Fotoni faqat egasi va menejer yuklaydi.",
    nofile: "Foto tanlang.",
    badfile: "Kichikroq JPG yoki PNG foto tanlang.",
    failed: "Fotoni saqlab bo‘lmadi — qaytadan urinib ko‘ring.",
  },
  intUpLimit: (max: number) => `Bir toshga «Interyerda» fotolari ${max} tadan oshmaydi.`,

  texErr: {
    notJpeg: "JPG fayl kerak.",
    tooBig: "Fayl juda katta (60 MB dan ortiq).",
    unreadable: "Fotoni o‘qib bo‘lmadi — boshqa fayl tanlang.",
    noTarget: "Kod topilmadi: tekstura naqshga yoki naqshsiz partiyaga yuklanadi.",
    hasPatterns: "Partiyada naqshlar bor — teksturani aniq bir naqshga yuklang.",
    denied: "Ruxsat yetarli emas.",
    failed: "Teksturani saqlab bo‘lmadi — qaytadan urinib ko‘ring.",
  },
  texErrTooSmall: (px: number) =>
    `Foto juda kichik: uzun tomoni kamida ${px} px bo‘lishi kerak.`,
  texAspectWarning: "Foto proporsiyalari plita o‘lchamiga mos emas.",

  actErr: {
    locOnlyWarehouse: "Joyni faqat ombor o‘zgartiradi",
    locMissing: "Joy ko‘rsatilmagan",
    locNotFound: "Joy topilmadi — sahifani yangilang",
    batchMissing: "Partiya ko‘rsatilmagan",
    batchNotFound: "Partiya topilmadi — sahifani yangilang",
    pickDest: "Qayerga ko‘chirishni tanlang",
    pickOtherDest: "Ko‘chirish uchun boshqa joyni tanlang",
    sameBatchOnly: "Faqat bitta partiya ichida ko‘chirish mumkin",
    slabMissing: "Plita ko‘rsatilmagan",
    slabNotFound: "Plita topilmadi — sahifani yangilang",
    checkOnlyWarehouse: "Belgini faqat ombor qo‘yadi",
    stoneUnknown: "Toshni aniqlab bo‘lmadi — sahifani yangilang",
    stoneNotFound: "Tosh topilmadi — sahifani yangilang",
  },

  codeKind: {
    STONE_TYPE: "Tosh turi",
    BATCH: "Partiya",
    PATTERN: "Naqsh",
    SLAB: "Plita",
    PIECE: "Siniq / qoldiq",
  },

  card: {
    pattern: (desc: string) => `naqsh «${desc}»`,
    batchFrom: (date: string) => `${date} sanali partiya`,
    slab: "plita",
    piece: "bo‘lak",
    slabsAbbr: (n: number) => `${n} plita`,
    volume: "hajm",
  },
};

const kamen: Record<Locale, typeof ru> = { ru, uz };
export default kamen;
export type KamenMessages = typeof ru;
