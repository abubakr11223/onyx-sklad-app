// Карта склада: /karta-sklada (страница, коды ошибок/«ОК» из actions).

import type { Locale } from "@/lib/i18n/locale";
import { pluralRu } from "@/lib/list-summary";

const ru = {
  metaTitle: "Карта склада — Onyx",
  title: "Карта склада",
  done: "Готово",
  editMap: "Редактировать карту",
  empty: "Пусто",
  searchPlaceholder: "Камень или код ONX",
  find: "Найти",
  showAll: "Показать всю карту",
  freePlaces: (n: number) => `свободно ${n} ${pluralRu(n, "место", "места", "мест")}`,
  slabsApprox: (n: number) => `~${n} ${pluralRu(n, "плита", "плиты", "плит")}`,
  // W8-A — что лежит на месте: узор партии (номер как в правке партии).
  pattern: (n: number) => `Узор ${n}`,

  errors: {
    denied: "Редактировать карту может только владелец или зав. складом.",
    letter: "Укажите код блока (латиница, например A1).",
    area: "Укажите площадь числом, например 120.",
    number: "Укажите номер ориентира.",
    letter_not_latin: "Введите код блока латиницей и цифрами, например A1.",
    block_taken: "Этот код уже занят блоком или камнем — выберите другой.",
    landmark_taken: "Ориентир с таким номером уже есть в блоке.",
    block_has_stone: "В блоке есть камень — сначала переместите или спишите его.",
    landmark_has_stone: "На ориентире есть камень — сначала переместите его.",
    notfound: "Блок или ориентир не найден — обновите страницу.",
  } as Record<string, string>,
  errFallback: "Не удалось сохранить — попробуйте ещё раз.",
  ok: {
    block: "Блок добавлен.",
    renamed: "Блок переименован.",
    deleted: "Блок удалён.",
    meta: "Сохранено.",
    landmark: "Ориентир добавлен.",
    landmark_removed: "Ориентир убран.",
  } as Record<string, string>,

  addBlockTitle: "Добавить блок",
  codePlaceholder: "Код (A1)",
  codeAria: "Код блока",
  areaPlaceholder: "Площадь, м²",
  blockAreaAria: "Площадь блока",
  addBlock: "Добавить блок",
  codeHint: "Код блока — только латиницей и цифрами, например A1, D3.",

  emptyTitle: "Склад ещё не размечен",
  emptyEdit: "Добавьте первый блок выше.",
  emptyReadonly: "Блоки добавляет владелец или зав. складом.",

  blockWord: "блок",
  full: "заполнен",
  hasRoom: "есть место",
  fromIntake: "Блок из приёмки — после правки появится в сетке склада.",
  rename: "Переименовать",
  areaAria: "Площадь",
  notePlaceholder: "Заметка: у ворот, плохой заезд",
  noteAria: "Заметка",
  fullCheckbox: "Заполнен",
  deleteBlockConfirm: (letter: string, n: number) =>
    `Удалить блок ${letter}? Вместе с ним исчезнут его ориентиры (${n}). Отменить нельзя.`,
  deleteBlockBlocked: "Сначала переместите камень из блока",
  deleteBlock: "Удалить блок",
  blockHasStone: "В блоке есть камень — сначала переместите его.",
  noLandmark: "без ориентира",
  unknownPlace: "Место не указано",
  noLandmarks: "Ориентиров пока нет",
  removeLandmarkConfirm: (lm: string, letter: string) =>
    `Убрать ориентир ${lm} из блока ${letter}?`,
  removeLandmarkBlocked: "Сначала переместите камень с этого ориентира",
  remove: "Убрать",
  numberPlaceholder: "Номер",
  numberAria: "Номер ориентира",
  addLandmark: "+ Добавить ориентир",
};

const uz: typeof ru = {
  metaTitle: "Ombor xaritasi — Onyx",
  title: "Ombor xaritasi",
  done: "Tayyor",
  editMap: "Xaritani tahrirlash",
  empty: "Bo‘sh",
  searchPlaceholder: "Tosh yoki ONX kodi",
  find: "Topish",
  showAll: "Butun xaritani ko‘rsatish",
  freePlaces: (n: number) => `${n} ta bo‘sh joy`,
  slabsApprox: (n: number) => `~${n} plita`,
  pattern: (n: number) => `${n}-naqsh`,

  errors: {
    denied: "Xaritani faqat egasi yoki ombor mudiri tahrirlaydi.",
    letter: "Blok kodini kiriting (lotincha, masalan A1).",
    area: "Maydonni son bilan kiriting, masalan 120.",
    number: "Mo‘ljal raqamini kiriting.",
    letter_not_latin: "Blok kodini lotin harflari va raqamlar bilan kiriting, masalan A1.",
    block_taken: "Bu kod blok yoki tosh bilan band — boshqasini tanlang.",
    landmark_taken: "Blokda bunday raqamli mo‘ljal bor.",
    block_has_stone: "Blokda tosh bor — avval uni ko‘chiring yoki hisobdan chiqaring.",
    landmark_has_stone: "Mo‘ljalda tosh bor — avval uni ko‘chiring.",
    notfound: "Blok yoki mo‘ljal topilmadi — sahifani yangilang.",
  },
  errFallback: "Saqlab bo‘lmadi — qaytadan urinib ko‘ring.",
  ok: {
    block: "Blok qo‘shildi.",
    renamed: "Blok nomi o‘zgartirildi.",
    deleted: "Blok o‘chirildi.",
    meta: "Saqlandi.",
    landmark: "Mo‘ljal qo‘shildi.",
    landmark_removed: "Mo‘ljal olib tashlandi.",
  },

  addBlockTitle: "Blok qo‘shish",
  codePlaceholder: "Kod (A1)",
  codeAria: "Blok kodi",
  areaPlaceholder: "Maydon, m²",
  blockAreaAria: "Blok maydoni",
  addBlock: "Blok qo‘shish",
  codeHint: "Blok kodi — faqat lotin harflari va raqamlar, masalan A1, D3.",

  emptyTitle: "Ombor hali belgilanmagan",
  emptyEdit: "Birinchi blokni yuqorida qo‘shing.",
  emptyReadonly: "Bloklarni egasi yoki ombor mudiri qo‘shadi.",

  blockWord: "blok",
  full: "to‘la",
  hasRoom: "joy bor",
  fromIntake: "Qabuldan kelgan blok — tahrirdan keyin ombor jadvalida chiqadi.",
  rename: "Nomini o‘zgartirish",
  areaAria: "Maydon",
  notePlaceholder: "Eslatma: darvoza oldida",
  noteAria: "Eslatma",
  fullCheckbox: "To‘la",
  deleteBlockConfirm: (letter: string, n: number) =>
    `${letter} blok o‘chirilsinmi? U bilan birga mo‘ljallari (${n}) ham o‘chadi. Qaytarib bo‘lmaydi.`,
  deleteBlockBlocked: "Avval toshni blokdan ko‘chiring",
  deleteBlock: "Blokni o‘chirish",
  blockHasStone: "Blokda tosh bor — avval uni ko‘chiring.",
  noLandmark: "mo‘ljalsiz",
  unknownPlace: "Joyi ko‘rsatilmagan",
  noLandmarks: "Hozircha mo‘ljal yo‘q",
  removeLandmarkConfirm: (lm: string, letter: string) =>
    `${lm} mo‘ljal ${letter} blokdan olib tashlansinmi?`,
  removeLandmarkBlocked: "Avval toshni bu mo‘ljaldan ko‘chiring",
  remove: "Olib tashlash",
  numberPlaceholder: "Raqam",
  numberAria: "Mo‘ljal raqami",
  addLandmark: "+ Mo‘ljal qo‘shish",
};

const karta: Record<Locale, typeof ru> = { ru, uz };
export default karta;
