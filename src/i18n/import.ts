// Импорт из Excel (/import): страница, шаблоны и сообщения проверки строк.
// Заголовки колонок шаблона — ru (шаблон всегда русский: его заполняет
// персонал на русском); uz-заголовки тоже принимаются при загрузке.

import type { Locale } from "@/lib/i18n/locale";
import { pluralRu } from "@/lib/list-summary";

const ru = {
  metaTitle: "Импорт из Excel — Onyx",
  title: "Импорт из Excel",
  intro: "Загрузите готовые данные из таблицы вместо ручного ввода.",

  kindLabel: "Что загружаем",
  kinds: {
    stones: "Камни",
    stock: "Остатки",
    clients: "Клиенты",
  },
  kindHint: {
    stones: "Виды камня для каталога. Уже существующие пропускаются.",
    stock: "Партии на складе. Вид камня должен уже быть в каталоге.",
    clients: "Клиенты. Если телефон уже есть — строка пропускается.",
  },

  step1: "1. Скачайте шаблон и заполните его",
  downloadTemplate: "Скачать шаблон",
  step2: "2. Загрузите заполненный файл",
  fileLabel: "Файл .xlsx",
  chooseFile: "Выбрать файл",
  noFileChosen: "Файл не выбран",
  fileHint: (rows: number) => `До 4 МБ и ${rows.toLocaleString("ru-RU")} строк.`,
  check: "Проверить",
  checking: "Проверяем…",
  load: (n: number) => `Загрузить ${n} ${pluralRu(n, "строку", "строки", "строк")}`,
  loading: "Загружаем…",
  again: "Загрузить другой файл",
  checkNote: "Проверка ничего не записывает.",

  // Итоги проверки / загрузки.
  sumAdd: "Будет добавлено",
  sumExists: "Уже есть",
  sumError: "Ошибки",
  sumTotal: "Строк в файле",
  sumAdded: "Добавлено",
  nothingToLoad: "Нет строк для загрузки — исправьте ошибки в файле и проверьте снова.",
  resultOk: (n: number) => `Загружено: ${n} ${pluralRu(n, "строка", "строки", "строк")}.`,
  resultSkipped: (exists: number, errors: number) =>
    `Пропущено: уже есть — ${exists}, с ошибками — ${errors}.`,
  openSection: {
    stones: "Открыть поиск",
    stock: "Открыть поиск",
    clients: "Открыть клиентов",
  },
  notLoadedTitle: "Не загружены",

  // Таблица строк.
  filterAll: "Все",
  filterProblems: "Ошибки и пропуски",
  colRow: "Строка",
  colStatus: "Статус",
  colData: "Данные",
  colReason: "Причина",
  status: {
    add: "Будет добавлен",
    exists: "Уже есть",
    error: "Ошибка",
  },
  shownFirst: (n: number, total: number) => `Показаны первые ${n} из ${total}.`,
  noProblemRows: "Ошибок нет — все строки можно загрузить.",

  // Ошибки файла.
  fileErr: {
    denied: "Импорт доступен только владельцу.",
    noFile: "Выберите файл .xlsx.",
    tooBig: "Файл больше 4 МБ.",
    unreadable: "Не удалось прочитать файл. Нужен Excel-файл .xlsx (сохраните как «Книга Excel»).",
    empty: "В файле нет строк с данными.",
    tooManyRows: (n: number, max: number) =>
      `В файле ${n} ${pluralRu(n, "строка", "строки", "строк")} — больше ${max.toLocaleString("ru-RU")}. Разделите файл на части.`,
    missingColumns: (cols: string) => `Нет колонок: ${cols}. Скачайте шаблон и заполните его.`,
    sameFile: (when: string) => `Этот файл уже загружен (${when}). Повторная загрузка создала бы партии ещё раз.`,
    noActor: "Не удалось определить пользователя — войдите снова.",
    saveFailed: "Не удалось сохранить — ничего не записано. Попробуйте ещё раз.",
    badKind: "Выберите, что загружаем.",
  },

  // Причины по строкам.
  row: {
    stoneExists: "Такой камень уже есть в каталоге",
    clientExists: (name: string) => `Телефон уже есть у клиента «${name}»`,
    duplicateRow: (n: number) => `Повтор строки ${n}`,
    stoneRequired: "Укажите вид камня",
    stoneNotFound: (name: string) => `Камня «${name}» нет в каталоге — сначала загрузите камни`,
    stoneArchived: (name: string) => `Камень «${name}» в архиве`,
    clientType: "Тип: «Частный» или «Компания»",
    clientLocale: "Язык документов: RU или UZ",
    arrivedFormat: "Дата прихода: нужна дата вида 05.12.2026",
    arrivedFuture: "Дата прихода позже сегодняшней",
    arrivedTooOld: "Дата прихода раньше 01.01.2000",
  },

  // Шаблон: колонки (ru — в файле; uz — тоже принимается при загрузке).
  columns: {
    stones: {
      name: "Название *",
      rockType: "Порода *",
      color: "Цвет",
      description: "Описание",
      basePrice: "Цена, $/м²",
    },
    stock: {
      stone: "Вид камня *",
      thickness: "Толщина, см *",
      slabs: "Плит, шт",
      area: "Площадь, м²",
      length: "Длина плиты, см *",
      width: "Ширина плиты, см *",
      block: "Блок *",
      landmark: "Ориентир",
      note: "Примечание",
      arrivedAt: "Дата прихода",
    },
    clients: {
      name: "Имя или компания *",
      phone: "Телефон *",
      type: "Тип",
      locale: "Язык документов",
      note: "Примечание",
    },
  },
  // Значения «Тип» и «Язык документов» в шаблоне.
  typeB2C: "Частный",
  typeB2B: "Компания",

  // Лист «Пример».
  exampleSheet: "Пример",
  notesTitle: "Как заполнять",
  notes: {
    common: "Звёздочка * — обязательная колонка. Заголовки не меняйте. Пустые строки пропускаются.",
    numbers: "Числа — с запятой или точкой: 1,8 или 1.8.",
    stones: "Камень с таким же названием (без учёта регистра) не загружается повторно.",
    stock: "Укажите плиты, площадь или оба. Площадь пустая — посчитается из плит и размера. Блок и ориентир — как на карте склада.",
    arrivedAt: "Дата прихода — ДД.ММ.ГГГГ, пусто — сегодня.",
    clients: "Тип: Частный или Компания (пусто — Частный). Язык документов: RU или UZ (пусто — RU). Телефон, который уже есть, не загружается.",
  },
};

const uz: typeof ru = {
  metaTitle: "Excel’dan import — Onyx",
  title: "Excel’dan import",
  intro: "Ma’lumotlarni qo‘lda kiritish o‘rniga jadvaldan yuklang.",

  kindLabel: "Nimani yuklaymiz",
  kinds: {
    stones: "Toshlar",
    stock: "Qoldiqlar",
    clients: "Mijozlar",
  },
  kindHint: {
    stones: "Katalog uchun tosh turlari. Mavjudlari o‘tkazib yuboriladi.",
    stock: "Ombordagi partiyalar. Tosh turi katalogda bo‘lishi kerak.",
    clients: "Mijozlar. Telefon allaqachon bo‘lsa — qator o‘tkazib yuboriladi.",
  },

  step1: "1. Shablonni yuklab oling va to‘ldiring",
  downloadTemplate: "Shablonni yuklab olish",
  step2: "2. To‘ldirilgan faylni yuklang",
  fileLabel: ".xlsx fayl",
  chooseFile: "Faylni tanlash",
  noFileChosen: "Fayl tanlanmagan",
  fileHint: (rows: number) => `4 MB va ${rows.toLocaleString("ru-RU")} qatorgacha.`,
  check: "Tekshirish",
  checking: "Tekshirilmoqda…",
  load: (n: number) => `${n} qatorni yuklash`,
  loading: "Yuklanmoqda…",
  again: "Boshqa fayl yuklash",
  checkNote: "Tekshiruv hech narsa yozmaydi.",

  sumAdd: "Qo‘shiladi",
  sumExists: "Allaqachon bor",
  sumError: "Xatolar",
  sumTotal: "Fayldagi qatorlar",
  sumAdded: "Qo‘shildi",
  nothingToLoad: "Yuklash uchun qator yo‘q — fayldagi xatolarni tuzating va qayta tekshiring.",
  resultOk: (n: number) => `Yuklandi: ${n} qator.`,
  resultSkipped: (exists: number, errors: number) =>
    `O‘tkazib yuborildi: allaqachon bor — ${exists}, xatoli — ${errors}.`,
  openSection: {
    stones: "Qidiruvni ochish",
    stock: "Qidiruvni ochish",
    clients: "Mijozlarni ochish",
  },
  notLoadedTitle: "Yuklanmadi",

  filterAll: "Hammasi",
  filterProblems: "Xatolar va o‘tkazilganlar",
  colRow: "Qator",
  colStatus: "Holat",
  colData: "Ma’lumot",
  colReason: "Sabab",
  status: {
    add: "Qo‘shiladi",
    exists: "Allaqachon bor",
    error: "Xato",
  },
  shownFirst: (n: number, total: number) => `${total} tadan birinchi ${n} tasi ko‘rsatilgan.`,
  noProblemRows: "Xato yo‘q — barcha qatorlarni yuklash mumkin.",

  fileErr: {
    denied: "Import faqat egasi uchun.",
    noFile: ".xlsx faylni tanlang.",
    tooBig: "Fayl 4 MB dan katta.",
    unreadable: "Faylni o‘qib bo‘lmadi. Excel .xlsx fayli kerak («Excel kitobi» sifatida saqlang).",
    empty: "Faylda ma’lumotli qator yo‘q.",
    tooManyRows: (n: number, max: number) =>
      `Faylda ${n} qator — ${max.toLocaleString("ru-RU")} dan ko‘p. Faylni qismlarga bo‘ling.`,
    missingColumns: (cols: string) => `Ustunlar yo‘q: ${cols}. Shablonni yuklab oling va to‘ldiring.`,
    sameFile: (when: string) => `Bu fayl allaqachon yuklangan (${when}). Qayta yuklash partiyalarni yana yaratardi.`,
    noActor: "Foydalanuvchini aniqlab bo‘lmadi — qaytadan kiring.",
    saveFailed: "Saqlab bo‘lmadi — hech narsa yozilmadi. Qaytadan urinib ko‘ring.",
    badKind: "Nimani yuklashni tanlang.",
  },

  row: {
    stoneExists: "Bunday tosh katalogda allaqachon bor",
    clientExists: (name: string) => `Telefon «${name}» mijozida allaqachon bor`,
    duplicateRow: (n: number) => `${n}-qator takrori`,
    stoneRequired: "Tosh turini kiriting",
    stoneNotFound: (name: string) => `«${name}» toshi katalogda yo‘q — avval toshlarni yuklang`,
    stoneArchived: (name: string) => `«${name}» toshi arxivda`,
    clientType: "Turi: «Xususiy» yoki «Kompaniya»",
    clientLocale: "Hujjatlar tili: RU yoki UZ",
    arrivedFormat: "Kelgan sana: 05.12.2026 ko‘rinishidagi sana kerak",
    arrivedFuture: "Kelgan sana bugundan keyin",
    arrivedTooOld: "Kelgan sana 01.01.2000 dan oldin",
  },

  columns: {
    stones: {
      name: "Nomi *",
      rockType: "Jinsi *",
      color: "Rangi",
      description: "Tavsif",
      basePrice: "Narx, $/m²",
    },
    stock: {
      stone: "Tosh turi *",
      thickness: "Qalinlik, sm *",
      slabs: "Plitalar soni",
      area: "Maydon, m²",
      length: "Plita uzunligi, sm *",
      width: "Plita eni, sm *",
      block: "Blok *",
      landmark: "Mo‘ljal",
      note: "Izoh",
      arrivedAt: "Kelgan sana",
    },
    clients: {
      name: "Ism yoki kompaniya *",
      phone: "Telefon *",
      type: "Turi",
      locale: "Hujjatlar tili",
      note: "Izoh",
    },
  },
  typeB2C: "Xususiy",
  typeB2B: "Kompaniya",

  exampleSheet: "Namuna",
  notesTitle: "Qanday to‘ldirish kerak",
  notes: {
    common: "Yulduzcha * — majburiy ustun. Sarlavhalarni o‘zgartirmang. Bo‘sh qatorlar o‘tkazib yuboriladi.",
    numbers: "Sonlar — vergul yoki nuqta bilan: 1,8 yoki 1.8.",
    stones: "Xuddi shu nomdagi tosh (registrdan qat’i nazar) qayta yuklanmaydi.",
    stock: "Plitalar, maydon yoki ikkalasini kiriting. Maydon bo‘sh bo‘lsa — plitalar va o‘lchamdan hisoblanadi. Blok va mo‘ljal — ombor xaritasidagidek.",
    arrivedAt: "Kelgan sana — KK.OO.YYYY, bo‘sh — bugun.",
    clients: "Turi: Xususiy yoki Kompaniya (bo‘sh — Xususiy). Hujjatlar tili: RU yoki UZ (bo‘sh — RU). Mavjud telefon yuklanmaydi.",
  },
};

const importDict: Record<Locale, typeof ru> = { ru, uz };
export default importDict;

export type ImportDict = typeof ru;
