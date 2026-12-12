// «Списать» партии — уменьшить остаток партии (или узора) с причиной.
// Поштучная партия (trackSlabs) списывается плитой на её карточке (T-17).
import type { Locale } from "@/lib/i18n/locale";
import { countRu } from "@/lib/list-summary";

export type WriteOffReasonCode = "SOLD" | "BROKEN" | "DEFECT" | "OTHER";

const ru = {
  open: "Списать",
  title: "Списать со склада",
  footer: "Остаток партии уменьшится. Кто, сколько и почему — видно в «Истории».",
  pattern: "Узор",
  patternPick: "Выберите узор",
  patternFree: (desc: string, slabs: number) => `${desc} · свободно ${slabs}`,
  unit: "Чем считать",
  unitSlabs: "Плиты",
  unitArea: "м²",
  qty: "Сколько",
  qtySlabsPh: "напр. 2",
  qtyAreaPh: "напр. 3,5",
  reason: "Причина",
  reasons: {
    SOLD: "Продано без учёта",
    BROKEN: "Раскололась",
    DEFECT: "Брак",
    OTHER: "Другое",
  } satisfies Record<WriteOffReasonCode, string>,
  comment: "Комментарий",
  commentHint: "Для «Другое» — обязательно",
  submit: "Списать",
  close: "Закрыть",
  confirm: (what: string) =>
    `Списать ${what}? Остаток партии уменьшится. Вернуть можно только правкой приёмки.`,
  slabs: (n: number) => countRu(n, "плита", "плиты", "плит"),
  area: (s: string) => `${s} м²`,
  done: (what: string) => `Списано: ${what}`,
  err: {
    denied:
      "Списывать может владелец или сотрудник, которому владелец включил «Может списывать со склада»",
    noActor: "Не удалось определить пользователя — войдите заново",
    notFound: "Партия не найдена — обновите страницу",
    patternNotFound: "Узор не найден — обновите страницу",
    reasonRequired: "Выберите причину",
    commentRequired: "Для «Другое» напишите, что случилось",
    commentTooLong: (n: number) => `Комментарий длиннее ${n} символов`,
    tracked: "Плиты этой партии учтены поштучно — списывайте плиту на её карточке (QR)",
    needsCheck: "Партия помечена «проверить» — списание после выяснения",
    pickPattern: "В партии несколько узоров — выберите узор",
    race: "Партию только что изменили — обновите страницу и повторите",
  },
};

const uz: typeof ru = {
  open: "Hisobdan chiqarish",
  title: "Ombordan hisobdan chiqarish",
  footer: "Partiya qoldig‘i kamayadi. Kim, qancha va nega — «Tarix»da ko‘rinadi.",
  pattern: "Naqsh",
  patternPick: "Naqshni tanlang",
  patternFree: (desc: string, slabs: number) => `${desc} · bo‘sh ${slabs}`,
  unit: "Nima bilan hisoblash",
  unitSlabs: "Plita",
  unitArea: "m²",
  qty: "Qancha",
  qtySlabsPh: "masalan 2",
  qtyAreaPh: "masalan 3,5",
  reason: "Sabab",
  reasons: {
    SOLD: "Hisobsiz sotilgan",
    BROKEN: "Singan",
    DEFECT: "Brak",
    OTHER: "Boshqa",
  },
  comment: "Izoh",
  commentHint: "«Boshqa» uchun — majburiy",
  submit: "Hisobdan chiqarish",
  close: "Yopish",
  confirm: (what: string) =>
    `${what} hisobdan chiqarilsinmi? Partiya qoldig‘i kamayadi. Qaytarish faqat qabulni tahrirlash orqali.`,
  slabs: (n: number) => `${n} ta plita`,
  area: (s: string) => `${s} m²`,
  done: (what: string) => `Hisobdan chiqarildi: ${what}`,
  err: {
    denied:
      "Hisobdan chiqarishni egasi yoki egasi «Ombordan hisobdan chiqara oladi»ni yoqib bergan xodim qiladi",
    noActor: "Foydalanuvchi aniqlanmadi — qayta kiring",
    notFound: "Partiya topilmadi — sahifani yangilang",
    patternNotFound: "Naqsh topilmadi — sahifani yangilang",
    reasonRequired: "Sababni tanlang",
    commentRequired: "«Boshqa» uchun nima bo‘lganini yozing",
    commentTooLong: (n: number) => `Izoh ${n} belgidan uzun`,
    tracked: "Bu partiya plitalari donalab hisoblanadi — plitani o‘z kartasida (QR) hisobdan chiqaring",
    needsCheck: "Partiya «tekshirish» deb belgilangan — hisobdan chiqarish aniqlangandan keyin",
    pickPattern: "Partiyada bir nechta naqsh bor — naqshni tanlang",
    race: "Partiya hozirgina o‘zgardi — sahifani yangilab, qayta urinib ko‘ring",
  },
};

const writeOff: Record<Locale, typeof ru> = { ru, uz };
export default writeOff;
