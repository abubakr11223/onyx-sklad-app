// «Поиск камня» /poisk, его server action (запрос фото), подписи выдачи
// (poisk-search.ts, poisk-query.ts) и служебные места каталога /katalog для
// сотрудника. Строки остатка вида (всего / свободно / в брони) общие с
// карточкой камня /kamen. Правила словаря — docs/i18n.md.

import type { Locale } from "@/lib/i18n/locale";
import { pluralRu } from "@/lib/list-summary";

const ru = {
  metaTitle: "Поиск камня — Onyx",
  title: "Поиск камня",

  pieceKind: { BROKEN: "бой", OFFCUT: "остаток" } as Record<string, string>,
  andMore: (n: number) => `и ещё ${n}`,

  // Разбор размеров из адреса.
  dimLength: "Длина",
  dimWidth: "Ширина",
  dimBad: (label: string, raw: string) => `${label} «${raw}»: укажите целое число сантиметров.`,
  dimCoerced: (label: string, raw: string, cm: number) => `${label} «${raw}» принята как ${cm} см.`,
  dimNeedBoth: "Для подбора по размеру укажите и длину, и ширину.",

  // Поиск по описанию и по фото (AiSearchBox → ответ здесь же, на /poisk).
  ai: {
    title: "Поиск по описанию",
    placeholder: "светлый оникс на столешницу 3 на 1,6",
    submit: "Найти",
    thinking: "Ищем…",
    photo: "Найти по фото",
    photoHint: "Фото интерьера или образца, до 10 МБ",
    photoBad: "Выберите фото JPG или PNG до 10 МБ.",
  },
  describe: {
    searching: (q: string) => `Ищем: «${q}»`,
    searchingByPhoto: "Ищем по фото",
    photoFail: "Фото не разобрали — показаны камни в наличии.",
    found: (n: number) => `Найдено: ${n}`,
    firstN: (shown: number, total: number) =>
      `Показаны первые ${shown} из ${total} — уточните запрос.`,
    removeFilter: (label: string) => `Убрать фильтр: ${label}`,
    free: (slabs: number, area: string) => `свободно ${slabs} пл. · ${area} м²`,
    pieces: (n: number) => `боя и остатков: ${n}`,
    inShowroom: "В шоу-руме",
    reset: "Сбросить",
  },
  check: {
    title: "Требует проверки",
    intro: "Проверьте на месте и снимите пометку в карточке камня.",
    batches: "Партии",
    slabs: "Плиты",
    pieces: "Бой и остатки",
    empty: "Пометок «требует проверки» нет.",
    firstN: (shown: number, total: number) => `Показаны ${shown} из ${total}.`,
    batchFrom: (date: string) => `партия от ${date}`,
    allSearch: "Весь поиск",
  },

  // Форма.
  qLabel: "Название / порода / цвет / код ONX",
  qPlaceholder: "травертин или ONX-7K3QD",
  aiOpen: "Найти по описанию или фото",
  sizeLegend: "Размер, см",
  marginHint: (cm: number) => `С запасом на рез ${cm} см, с учётом поворота.`,
  find: "Найти",

  // Находка по коду ONX.
  foundByCode: "Найдено по коду",
  stoneFallback: "Камень",
  openCard: "Открыть карточку",
  codeNotFound: (code: string) => `Код ${code} не найден. Проверьте символы на этикетке.`,

  dimsRefined: "Размеры уточнены",
  dimsNotApplied: "Подбор по размеру не выполнен",

  // Шоу-рум.
  inShowroomTitle: "В шоу-руме",
  showroomBody: "Подходит по размеру — продаётся через «Шоу-рум».",
  inShowroomBadge: "в шоу-руме",
  openShowroom: "Открыть шоу-рум →",
  gabarit: "Габарит",

  // Бой и остатки под размер.
  piecesTitle: "Бой и остатки под размер",
  withMargin: (l: number, w: number) => `${l}×${w} см с запасом на рез`,
  shownOf: (shown: number, total: number) => `показано ${shown} из ${total}`,
  noPieces: "Подходящих боя и остатков нет.",
  needsCheck: "требует проверки",
  thicknessWord: "толщина",
  morePieces: "Показать ещё бой и остатки →",
  firstN: (n: number) => `Показаны первые ${n} — уточните размер или материал.`,

  // Целые плиты под размер.
  slabsTitle: "Целые плиты под размер",
  slabsSub: (l: number, w: number) => `Отдельные плиты ${l}×${w} см с запасом на рез`,
  shown: (n: string) => `показано ${n}`,
  noSlabs: "Отдельных плит под размер нет.",
  firstNSlabs: (n: number) => `Показаны первые ${n} ${pluralRu(n, "плита", "плиты", "плит")} — уточните размер или материал.`,

  // Партии под размер.
  batchesTitle: "Партии под размер",
  batchesSub: "Партии и узоры с подходящим форматом плиты",
  firstNBatches: (n: number) => `Показаны первые ${n} ${pluralRu(n, "партия", "партии", "партий")}.`,

  // Список видов.
  plateAndBatches: "Целые плиты и партии",
  inStockTitle: "В наличии",
  labelFormat: "Формат этикетки",
  fmtA4: "Лист A4 · 12 шт.",
  fmtLabel: "Этикетка 60×40",
  printChecked: "Печать QR отмеченных",
  searchContinues: "Поиск продолжается",
  firstScanned: (n: number) =>
    `Первые ${n} ${pluralRu(n, "вид", "вида", "видов")} не в наличии — нажмите «Показать ещё» или уточните запрос.`,
  noPlatesForSize: "Целых плит и партий под этот размер нет.",
  nothingFound: "Ничего не найдено. Измените запрос.",
  volumeUnknown: "объём не указан",
  inStock: "В наличии",
  outOfStock: "Нет в наличии",
  no: "Нет",
  markForQr: (name: string) => `Отметить ${name} для печати QR`,
  belowMin: (s: string) => `Ниже минимального остатка: ${s}`,
  low: "мало",
  separateSlabs: (n: number) => `отдельных плит: ${n}`,
  piecesCount: (n: number) => `боя и остатков: ${n}`,
  patternsCount: (n: number) => `узоров: ${n}`,
  locMissing: "локация не указана",
  unlocatedBatches: (n: number) => ` (партий: ${n})`,
  notAll: "Показаны не все подходящие — нажмите «Показать ещё» или уточните запрос.",
  showMore: "Показать ещё →",

  // Остаток вида — общий с карточкой камня.
  slabsTotalHeld: (total: number, plus: string, free: number, held: number) =>
    `плит: всего ~${total}${plus}, свободно ${free}, в брони ${held}`,
  slabsFree: (n: number, plus: string) => `плит ~${n}${plus}`,
  areaTotalHeld: (total: string, plus: string, free: string, held: string) =>
    `≈${total} м² всего${plus}, свободно ${free}, в брони ${held}`,
  areaFree: (area: string, plus: string) => `≈${area} м²${plus}`,

  // Подписи выдачи (src/lib/poisk-search.ts, poisk-query.ts).
  hitSlabs: (n: number) => `${n} ${pluralRu(n, "плита", "плиты", "плит")}`,
  noFree: "нет свободных",
  formatUnknown: "формат не указан",
  slabsAbbr: (n: number) => `${n} пл.`,
  /** Стрелка под строкой вида: раскрыть все форматы. */
  allSizes: (n: number) => `Все размеры (${n})`,
  /** Сводка форматов вида: «Размеры 210–290 × 125–170 см · 47 форматов». */
  formatsRange: (range: string | null, n: number) => {
    const m10 = n % 10;
    const m100 = n % 100;
    const word =
      m10 === 1 && m100 !== 11
        ? "формат"
        : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)
          ? "формата"
          : "форматов";
    return range ? `Размеры ${range} см · ${n} ${word}` : `${n} ${word}`;
  },
  thicknessUnknown: "толщина не указана",
  // F1 — плиты смешанной партии вне узоров (строка в карточке вида).
  unassignedPatterns: (qty: string) => `не разнесено по узорам — ${qty}`,
  areaM2: (area: string) => `${area} м²`,


  // /katalog — только сотруднику.
  myCollections: "Мои подборки",
  staffCatalogSubtitle: "Так его видят клиенты; виды без фото и скрытые отмечены.",
  addToCollection: "В подборку",
};

const uz: typeof ru = {
  metaTitle: "Tosh qidiruvi — Onyx",
  title: "Tosh qidiruvi",

  pieceKind: { BROKEN: "siniq", OFFCUT: "qoldiq" },
  andMore: (n: number) => `yana ${n} ta`,

  dimLength: "Uzunlik",
  dimWidth: "Eni",
  dimBad: (label: string, raw: string) => `${label} «${raw}»: santimetrda butun son kiriting.`,
  dimCoerced: (label: string, raw: string, cm: number) => `${label} «${raw}» ${cm} sm deb olindi.`,
  dimNeedBoth: "O‘lcham bo‘yicha tanlash uchun uzunlik va enini kiriting.",

  ai: {
    title: "Tavsif bo‘yicha qidiruv",
    placeholder: "stol usti uchun och oniks 3 ga 1,6",
    submit: "Topish",
    thinking: "Qidirilmoqda…",
    photo: "Foto bo‘yicha topish",
    photoHint: "Interyer yoki namuna fotosi, 10 MB gacha",
    photoBad: "10 MB gacha JPG yoki PNG foto tanlang.",
  },
  describe: {
    searching: (q: string) => `Qidirilmoqda: «${q}»`,
    searchingByPhoto: "Foto bo‘yicha qidirilmoqda",
    photoFail: "Fotoni aniqlab bo‘lmadi — mavjud toshlar ko‘rsatildi.",
    found: (n: number) => `Topildi: ${n}`,
    firstN: (shown: number, total: number) =>
      `${total} tadan dastlabki ${shown} tasi ko‘rsatildi — so‘rovni aniqlashtiring.`,
    removeFilter: (label: string) => `Filtrni olib tashlash: ${label}`,
    free: (slabs: number, area: string) => `bo‘sh ${slabs} plita · ${area} m²`,
    pieces: (n: number) => `siniq va qoldiqlar: ${n}`,
    inShowroom: "Shourumda",
    reset: "Tozalash",
  },
  check: {
    title: "Tekshirish kerak",
    intro: "Joyida tekshiring va tosh kartochkasida belgini olib tashlang.",
    batches: "Partiyalar",
    slabs: "Plitalar",
    pieces: "Siniq va qoldiqlar",
    empty: "«Tekshirish kerak» belgilari yo‘q.",
    firstN: (shown: number, total: number) => `${total} tadan ${shown} tasi ko‘rsatildi.`,
    batchFrom: (date: string) => `${date} partiyasi`,
    allSearch: "Butun qidiruv",
  },

  qLabel: "Nomi / jinsi / rangi / ONX kodi",
  qPlaceholder: "travertin yoki ONX-7K3QD",
  aiOpen: "Tavsif yoki surat bo‘yicha topish",
  sizeLegend: "O‘lcham, sm",
  marginHint: (cm: number) => `Kesish uchun ${cm} sm zaxira bilan, burishni hisobga olib.`,
  find: "Topish",

  foundByCode: "Kod bo‘yicha topildi",
  stoneFallback: "Tosh",
  openCard: "Kartochkani ochish",
  codeNotFound: (code: string) => `${code} kodi topilmadi. Yorliqdagi belgilarni tekshiring.`,

  dimsRefined: "O‘lchamlar aniqlashtirildi",
  dimsNotApplied: "O‘lcham bo‘yicha tanlanmadi",

  inShowroomTitle: "Shourumda",
  showroomBody: "O‘lchamga mos — «Shourum» orqali sotiladi.",
  inShowroomBadge: "shourumda",
  openShowroom: "Shourumni ochish →",
  gabarit: "Gabarit",

  piecesTitle: "O‘lchamga mos siniq va qoldiqlar",
  withMargin: (l: number, w: number) => `${l}×${w} sm, kesish zaxirasi bilan`,
  shownOf: (shown: number, total: number) => `ko‘rsatildi: ${shown} / ${total}`,
  noPieces: "Mos siniq va qoldiqlar yo‘q.",
  needsCheck: "tekshirish kerak",
  thicknessWord: "qalinlik",
  morePieces: "Yana siniq va qoldiqlarni ko‘rsatish →",
  firstN: (n: number) => `Dastlabki ${n} tasi ko‘rsatildi — o‘lcham yoki materialni aniqlashtiring.`,

  slabsTitle: "O‘lchamga mos butun plitalar",
  slabsSub: (l: number, w: number) => `Alohida plitalar ${l}×${w} sm, kesish zaxirasi bilan`,
  shown: (n: string) => `ko‘rsatildi: ${n}`,
  noSlabs: "O‘lchamga mos alohida plitalar yo‘q.",
  firstNSlabs: (n: number) => `Dastlabki ${n} plita ko‘rsatildi — o‘lcham yoki materialni aniqlashtiring.`,

  batchesTitle: "O‘lchamga mos partiyalar",
  batchesSub: "Plita formati mos partiya va naqshlar",
  firstNBatches: (n: number) => `Dastlabki ${n} partiya ko‘rsatildi.`,

  plateAndBatches: "Butun plitalar va partiyalar",
  inStockTitle: "Mavjud",
  labelFormat: "Yorliq formati",
  fmtA4: "A4 varaq · 12 ta",
  fmtLabel: "Yorliq 60×40",
  printChecked: "Belgilanganlarga QR chop etish",
  searchContinues: "Qidiruv davom etmoqda",
  firstScanned: (n: number) =>
    `Dastlabki ${n} tur mavjud emas — «Yana ko‘rsatish»ni bosing yoki so‘rovni aniqlashtiring.`,
  noPlatesForSize: "Bu o‘lchamga mos butun plitalar va partiyalar yo‘q.",
  nothingFound: "Hech narsa topilmadi. So‘rovni o‘zgartiring.",
  volumeUnknown: "hajm ko‘rsatilmagan",
  inStock: "Mavjud",
  outOfStock: "Mavjud emas",
  no: "Yo‘q",
  markForQr: (name: string) => `${name} — QR chop etish uchun belgilash`,
  belowMin: (s: string) => `Minimal qoldiqdan kam: ${s}`,
  low: "kam",
  separateSlabs: (n: number) => `alohida plitalar: ${n}`,
  piecesCount: (n: number) => `siniq va qoldiqlar: ${n}`,
  patternsCount: (n: number) => `naqshlar: ${n}`,
  locMissing: "joyi ko‘rsatilmagan",
  unlocatedBatches: (n: number) => ` (partiyalar: ${n})`,
  notAll: "Mos keladiganlarning hammasi ko‘rsatilmadi — «Yana ko‘rsatish»ni bosing yoki so‘rovni aniqlashtiring.",
  showMore: "Yana ko‘rsatish →",

  slabsTotalHeld: (total: number, plus: string, free: number, held: number) =>
    `plita: jami ~${total}${plus}, bo‘sh ${free}, bronda ${held}`,
  slabsFree: (n: number, plus: string) => `~${n}${plus} plita`,
  areaTotalHeld: (total: string, plus: string, free: string, held: string) =>
    `≈${total} m² jami${plus}, bo‘sh ${free}, bronda ${held}`,
  areaFree: (area: string, plus: string) => `≈${area} m²${plus}`,

  hitSlabs: (n: number) => `${n} plita`,
  noFree: "bo‘sh yo‘q",
  formatUnknown: "format ko‘rsatilmagan",
  slabsAbbr: (n: number) => `${n} plita`,
  allSizes: (n: number) => `Barcha o‘lchamlar (${n})`,
  formatsRange: (range: string | null, n: number) =>
    range ? `O‘lchamlar ${range} sm · ${n} ta format` : `${n} ta format`,
  thicknessUnknown: "qalinlik ko‘rsatilmagan",
  unassignedPatterns: (qty: string) => `naqshlarga taqsimlanmagan — ${qty}`,
  areaM2: (area: string) => `${area} m²`,


  myCollections: "Mening to‘plamlarim",
  staffCatalogSubtitle: "Mijozlar uni shunday ko‘radi; fotosiz va yashirin turlar belgilangan.",
  addToCollection: "To‘plamga",
};

const poisk: Record<Locale, typeof ru> = { ru, uz };
export default poisk;
