// Накладная отгрузки (/otgruzki/[id]). Две части:
// - doc     — сам документ. Язык = язык КЛИЕНТА (Client.locale) или ?lang=,
//             не язык интерфейса сотрудника;
// - toolbar — панель над документом (на бумагу не попадает) — язык интерфейса.
// Правила словаря — docs/i18n.md. Номер листа «Лист N из M» — в waybill.css.

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  doc: {
    metaTitle: (number: string) => `Накладная № ${number} — Onyx`,
    company: "Onyx · склад",
    titlePrefix: "Накладная №",
    dated: (date: string) => `от ${date}`,
    kind: {
      SALE: "Продажа",
      SAMPLE: "Образец",
      SHOWROOM: "Шоу-рум",
    } as Record<string, string>,
    cancelled: "Отгрузка отменена",

    recipient: "Получатель",
    site: "Объект",
    receiving: "Получение",
    pickup: "Самовывоз",
    delivery: "Доставка на объект",
    shipDate: "Дата отгрузки",
    returnBy: "Вернуть до",
    manager: "Менеджер",
    issuedBy: "Выдано со склада",
    showroom: "Шоу-рум",

    colNo: "№",
    colName: "Наименование",
    colSize: "Размер",
    colQty: "Шт",
    colArea: "м²",
    colNote: "Примечание",
    total: "Итого",
    comment: "Комментарий:",

    released: "Отпустил",
    received: "Получил",
    signature: "подпись",
    fullName: "ФИО",
    date: "дата",

    // Строка накладной: что именно (lib/shipments.ts даёт русский текст).
    whatBroken: "бой",
    whatRemnant: "остаток",
    whatBatchVolume: "объём из партии",
    whatPattern: (description: string) => `узор «${description}»`,
    // «отгружено 2 пл., 3,50 м²» — только у частично выданной строки
    // объёма из партии (поштучные плиты/бой выдаются целиком).
    slabs: (n: number) => `${n} пл.`,
    area: (value: string) => `${value} м²`,
    shippedPartly: (parts: string) => `отгружено ${parts}`,
    // Размер «118×64×1,8 см» (+ «· толщина не указана»).
    cm: "см",
    thicknessUnknown: "толщина не указана",
  },
  toolbar: {
    back: "← Назад",
    language: "Язык накладной",
    status: {
      OPEN: "К отгрузке",
      PARTIAL: "Отгружено частично",
      DONE: "Отгружено",
      CANCELLED: "Отменено",
    },
  },
};

const uz: typeof ru = {
  doc: {
    metaTitle: (number: string) => `Yuk xati № ${number} — Onyx`,
    company: "Onyx · ombor",
    titlePrefix: "Yuk xati №",
    dated: (date: string) => `Sana: ${date}`,
    kind: {
      SALE: "Sotuv",
      SAMPLE: "Namuna",
      SHOWROOM: "Shourum",
    },
    cancelled: "Jo‘natma bekor qilingan",

    recipient: "Qabul qiluvchi",
    site: "Obyekt",
    receiving: "Olish usuli",
    pickup: "Olib ketish",
    delivery: "Obyektga yetkazib berish",
    shipDate: "Jo‘natish sanasi",
    returnBy: "Qaytarish muddati",
    manager: "Menejer",
    issuedBy: "Ombordan berdi",
    showroom: "Shourum",

    colNo: "№",
    colName: "Nomi",
    colSize: "O‘lcham",
    colQty: "Dona",
    colArea: "m²",
    colNote: "Izoh",
    total: "Jami",
    comment: "Izoh:",

    released: "Topshirdi",
    received: "Qabul qildi",
    signature: "imzo",
    fullName: "F.I.Sh.",
    date: "sana",

    whatBroken: "siniq",
    whatRemnant: "qoldiq",
    whatBatchVolume: "partiyadan hajm",
    whatPattern: (description: string) => `naqsh «${description}»`,
    slabs: (n: number) => `${n} plita`,
    area: (value: string) => `${value} m²`,
    shippedPartly: (parts: string) => `jo‘natildi: ${parts}`,
    cm: "sm",
    thicknessUnknown: "qalinlik ko‘rsatilmagan",
  },
  toolbar: {
    back: "← Orqaga",
    language: "Yuk xati tili",
    status: {
      OPEN: "Jo‘natishga",
      PARTIAL: "Qisman jo‘natildi",
      DONE: "Jo‘natildi",
      CANCELLED: "Bekor qilindi",
    },
  },
};

const waybill: Record<Locale, typeof ru> = { ru, uz };
export default waybill;
