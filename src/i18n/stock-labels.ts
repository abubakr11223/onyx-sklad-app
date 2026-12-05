// Подписи общих lib-хелперов склада: размеры (dimensions), сводки списков
// (list-summary), источник/локации узора (pattern-stock, locations), статус
// узора (pattern-status), этикетка QR (qr), выделение плиты (slab-separation).
// Функции lib принимают `locale` последним необязательным аргументом
// (по умолчанию "ru"), строки берут отсюда.
//
// pluralRu здесь свой: list-summary сам читает этот словарь, импорт обратно
// дал бы цикл модулей.

import { countRu } from "@/lib/list-summary";
import type { Locale } from "@/lib/i18n/locale";

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = Math.abs(n) % 10;
  const m100 = Math.abs(n) % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

const ru = {
  // dimensions.ts
  dimUnit: "см",
  m2: "м²",
  thicknessUnknown: "толщина не указана",

  // list-summary.ts
  thicknessCount: (n: number) => `${n} ${plural(n, "толщина", "толщины", "толщин")}`,
  thicknessList: (list: string) => `толщина ${list} см`,
  and: "и",
  slabsShort: (n: number | string) => `${n} пл.`,
  patterns: (n: number) => `${n} ${plural(n, "узор", "узора", "узоров")}`,
  places: (n: number) => `${n} ${plural(n, "место", "места", "мест")}`,
  blockOne: "блок",
  blockMany: "блоки",

  // pattern-stock.ts / locations.ts
  free: "свободно",
  noLocation: "локация не указана",
  block: (b: string) => `Блок ${b}`,
  blockLandmark: (b: string, lm: string) => `Блок ${b} · ориентир ${lm}`,
  patternShortSlabs: (n: number) =>
    `В узоре столько нет: свободно ${countRu(n, "плита", "плиты", "плит")}`,
  patternShortArea: (a: string) => `В узоре столько нет: свободно ≈${a} м²`,
  locBlockRequired: "Укажите блок",
  locSlabsInt: "Число плит — целое положительное число",
  locAreaPositive: "Площадь — положительное число, например 12,5",
  locMoveQty: "Укажите количество для переноса",
  locNotEnoughSlabs: "Недостаточно плит в источнике",
  locNotEnoughArea: "Недостаточно площади в источнике",

  // pattern-status.ts
  patternStatus: {
    AVAILABLE: "в наличии",
    PARTIAL: "частично продан",
    SOLD: "продан",
  },

  // qr.ts (этикетка)
  pieceBroken: "Бой",
  pieceOffcut: "Остаток",

  // slab-separation.ts
  sepBatchNotFound: "Партия не найдена",
  sepNoFreeSlabs: "В партии не осталось свободных плит — выделять нечего",
  sepAreaExhausted: "Площадь партии исчерпана — выделять плиту нельзя",
  sepPatternRequired: "В партии несколько узоров — выберите, из какого узора плита",
  sepPatternNotFound: "Узор не найден в этой партии",
  sepPatternNoFree: (desc: string) => `В узоре «${desc}» нет свободных плит`,
};

const uz: typeof ru = {
  dimUnit: "sm",
  m2: "m²",
  thicknessUnknown: "qalinlik ko‘rsatilmagan",

  thicknessCount: (n: number) => `${n} xil qalinlik`,
  thicknessList: (list: string) => `qalinlik ${list} sm`,
  and: "va",
  slabsShort: (n: number | string) => `${n} plita`,
  patterns: (n: number) => `${n} naqsh`,
  places: (n: number) => `${n} joy`,
  blockOne: "blok",
  blockMany: "bloklar",

  free: "bo‘sh",
  noLocation: "joy ko‘rsatilmagan",
  block: (b: string) => `Blok ${b}`,
  blockLandmark: (b: string, lm: string) => `Blok ${b} · mo‘ljal ${lm}`,
  patternShortSlabs: (n: number) => `Naqshda buncha yo‘q: bo‘sh ${n} plita`,
  patternShortArea: (a: string) => `Naqshda buncha yo‘q: bo‘sh ≈${a} m²`,
  locBlockRequired: "Blokni ko‘rsating",
  locSlabsInt: "Plitalar soni — musbat butun son",
  locAreaPositive: "Maydon — musbat son, masalan 12,5",
  locMoveQty: "Ko‘chiriladigan miqdorni ko‘rsating",
  locNotEnoughSlabs: "Manbada plita yetarli emas",
  locNotEnoughArea: "Manbada maydon yetarli emas",

  patternStatus: {
    AVAILABLE: "mavjud",
    PARTIAL: "qisman sotilgan",
    SOLD: "sotilgan",
  },

  pieceBroken: "Siniq",
  pieceOffcut: "Qoldiq",

  sepBatchNotFound: "Partiya topilmadi",
  sepNoFreeSlabs: "Partiyada bo‘sh plita qolmadi — ajratadigan narsa yo‘q",
  sepAreaExhausted: "Partiya maydoni tugagan — plita ajratib bo‘lmaydi",
  sepPatternRequired: "Partiyada bir nechta naqsh bor — plita qaysi naqshdan ekanini tanlang",
  sepPatternNotFound: "Bu partiyada naqsh topilmadi",
  sepPatternNoFree: (desc: string) => `«${desc}» naqshida bo‘sh plita yo‘q`,
};

const stockLabels: Record<Locale, typeof ru> = { ru, uz };
export default stockLabels;
