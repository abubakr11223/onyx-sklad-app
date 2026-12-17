// Kunlik ma'lumot zaxirasi (snapshot) — bazadagi HAMMA ish jadvalini bitta
// JSON'ga yig'adi.
//
// Nega kerak: baza xizmatining o'z tiklashi bazani TIKLAYDI, lekin u o'sha
// akkauntning ichida yashaydi va o'z serverga ko'chgan kuni yo'qoladi. Bu
// yerdagi snapshot esa bazadan TASHQARIDA saqlanadi. Bitta noto'g'ri purge
// yoki o'chirilgan proyekt — ma'lumot yo'qolishiga olib kelmasin.
//
// ⚠️ ROSTI (audit 2026-09-02). Bu izohda ilgari «Cowork jadvalli vazifasi
// nusxani Google Drive/Sheets'ga ko'chiradi» deb yozilgan edi. Bunday vazifa
// HECH QACHON bo'lmagan — izoh yo'q himoyani bor deb ko'rsatib turgan. Hozir
// avtomatik manzillar — Telegram va yopiq o'z ombori (src/lib/backup-storage,
// sozlansa). Tafsilot — docs/zaxira.md §2a va §2.
//
// Nima kirmaydi: LoginAttempt, ConsumedMagicLinkToken, TelegramWebhookReceipt,
// MutationReceipt — bular xavfsizlik/idempotentlik izlari, tiklashda keraksiz
// va tez o'sadi.
//
// Photo — faqat METADATA: rasm baytlari bu faylda YO'Q. Ya'ni bazani tiklab
// rasmlarni tiklamasangiz, hamma surat ochilmaydigan havolaga aylanadi.
// Rasmlar alohida ko'chiriladi: `npm run backup:photos` (docs/zaxira.md §3).
// Bu ataylab shunday: rasmlar bilan birga fayl gigabaytlarga chiqib, kunlik
// zaxira umuman ishlamay qolardi.
//
// Fayl SHAKLI (siqish, shifrlash, parol xeshlarini olib tashlash) shu modulda
// EMAS — u src/lib/backup-file.ts da. Bu modul faqat MA'LUMOTNI yig'adi.
//
// Modul sof: PrismaClient interfeysining faqat findMany qismini kutadi, shuning
// uchun unit-testda soxta (fake) client bilan tekshiriladi — DATABASE_URL kerak
// emas (purge.ts bilan bir xil uslub).

import type { Locale } from "@/lib/i18n/locale";
import telegram from "@/i18n/telegram";

/** Snapshot'ga kiradigan jadvallar — Prisma delegate nomlari (camelCase). */
export const SNAPSHOT_TABLES = [
  "appConfig",
  "user",
  "warehouseBlock",
  "warehouseLandmark",
  "kartaCell",
  "stoneType",
  "tag", // тендер T-03 — теги видов камня
  "stoneTypeTag",
  "supplier", // тендер T-21 — справочник поставщиков (до batch: FK)
  "batch",
  "batchDocument", // тендер T-21 — документы поставки (файлы — в хранилище фото)
  "batchPattern",
  "batchLocation",
  "slab",
  "piece",
  "sample",
  "client",
  "site",
  "reservation",
  "showroomPlacement",
  "saleRecord",
  "shipment",
  "shipmentLine",
  "debt",
  "payment", // ТЗ №20 A
  "saleReturn", // ТЗ №20 F
  "lead",
  "stoneCodeScan", // ТЗ №20 H — счётчик сканирований QR
  "collection", // ТЗ №20 I — подборки для клиента
  "collectionItem",
  "stoneTexture", // ТЗ №20 J — текстуры для 3D (файлы — в хранилище фото)
  "stoneTraits", // ТЗ №20 K — признаки камня (цвет, тон, рисунок)
  "aiSearchLog", // ТЗ №20 K — журнал ИИ-запросов
  "photoRequest",
  "photoDispatch",
  "photo",
  "telegramAccessRequest",
  // Тендер ТЗ — роли, поставщики, теги, документы поставки, задачи, дефекты.
  "roleDefinition",
  "managerTask",
  "slabDefect",
  "auditLog",
] as const;

export type SnapshotTable = (typeof SNAPSHOT_TABLES)[number];

/** Snapshot'ga ATAYLAB kirmaydigan jadvallar (test shu ro'yxatga qaraydi). */
export const SNAPSHOT_EXCLUDED = [
  "LoginAttempt",
  "ConsumedMagicLinkToken",
  "TelegramWebhookReceipt",
  "MutationReceipt",
  // Одноразовые коды входа живут 5 минут — в копии они бессмысленны.
  "LoginCode",
  // Лента уведомлений — производная от событий, восстанавливать её не нужно.
  "Notification",
  // Токены push привязаны к телефонам — после восстановления телефон пришлёт свой.
  "DeviceToken",
  // Запросы бота директора живут 2 часа; итог (кто запросил и подтвердил) — в AuditLog.
  "BotChange",
] as const;

export interface Snapshot {
  /** Format versiyasi — tiklash skripti shunga qarab o'qiydi. */
  version: 1;
  /** ISO vaqt (chaqiruvchi beradi — modul ichida new Date() yo'q). */
  takenAt: string;
  /** Jadval → yozuvlar soni (tez ko'z tashlash uchun). */
  counts: Record<string, number>;
  /** Jadval → yozuvlar. */
  rows: Record<string, unknown[]>;
}

/** findMany qila oladigan minimal delegate (unit-testda soxta bilan almashadi). */
export interface SnapshotDelegate {
  findMany: (args?: unknown) => Promise<unknown[]>;
}

/**
 * Client `unknown` deb olinadi va ichkarida nomma-nom tekshiriladi. Sabab:
 * PrismaClient'ning generic `findMany` imzosi index-signature'li tipga
 * to'g'ridan-to'g'ri tushmaydi, testdagi soxta client esa tushadi. Zaxira
 * modulini Prisma tiplariga bog'lab qo'ymaslik uchun chegarani shu yerda
 * yumshatamiz — evaziga har jadval mavjudligi ish paytida tekshiriladi.
 */
export type SnapshotClient = unknown;

/**
 * Hamma jadvalni ketma-ket o'qiydi (parallel emas: Neon'ning pooler'ida
 * bir vaqtning o'zida 26 ta og'ir so'rov ochish — keraksiz zarba, zaxira esa
 * shoshilmaydi). Jadval client'da topilmasa — bo'sh massiv va 0, chunki
 * snapshot yarim yo'lda yiqilgandan ko'ra to'liqmas bo'lgani yaxshi.
 */
export async function buildSnapshot(
  client: SnapshotClient,
  takenAt: string,
): Promise<Snapshot> {
  const counts: Record<string, number> = {};
  const rows: Record<string, unknown[]> = {};

  const c = client as Record<string, Partial<SnapshotDelegate> | undefined>;
  for (const table of SNAPSHOT_TABLES) {
    const delegate = c[table];
    if (!delegate || typeof delegate.findMany !== "function") {
      counts[table] = 0;
      rows[table] = [];
      continue;
    }
    const data = await delegate.findMany();
    rows[table] = data;
    counts[table] = data.length;
  }

  return { version: 1, takenAt, counts, rows };
}

/**
 * JSON matn. Prisma Decimal `toJSON` orqali satrga aylanadi, Date — ISO'ga;
 * BigInt esa JSON.stringify'ni yiqitadi, shuning uchun uni qo'lda satrga
 * o'giramiz (hozir bunday ustun yo'q, lekin sxema o'sganda zaxira jim
 * yiqilmasligi kerak).
 */
export function snapshotToJson(snapshot: Snapshot): string {
  return JSON.stringify(snapshot, (_k, v) =>
    typeof v === "bigint" ? v.toString() : v,
  );
}

/** `onyx-backup-2026-08-24.json` — sana bo'yicha saralanadigan nom. */
export function snapshotFilename(takenAtIso: string): string {
  const day = takenAtIso.slice(0, 10);
  return `onyx-backup-${day}.json`;
}

/**
 * Zaxira kuni oddiy ko'rinishda: «13.12.2026».
 *
 * UTC sanasi olinadi: cron 21:00 UTC da (Toshkentda 02:00) ishlaydi, ya'ni
 * UTC sanasi — hozirgina tugagan ish kuni. Kunduzi qo'lda chaqirilsa ham
 * UTC va Toshkent sanasi bir xil.
 */
export function snapshotDayLabel(takenAtIso: string): string {
  const [y, m, d] = takenAtIso.slice(0, 10).split("-");
  return `${d}.${m}.${y}`;
}

/** Jami yozuvlar soni — bo'sh zaxira ketib qolmaganini tekshirish uchun. */
export function snapshotTotalRows(snapshot: Snapshot): number {
  return Object.values(snapshot.counts).reduce((a, b) => a + b, 0);
}

/**
 * Telegram'ga ketadigan izoh: eng muhim jadvallar sanoq bilan. Hammasini
 * sanab ketmaymiz — nol bo'lganlari shovqin, ular JSON ichida bor.
 */
export function snapshotCaption(snapshot: Snapshot, locale: Locale = "ru"): string {
  const t = (telegram[locale] ?? telegram.ru).backup;
  const keys = Object.keys(t.tables) as (keyof typeof t.tables)[];
  const lines = keys
    .filter((k) => (snapshot.counts[k] ?? 0) > 0)
    .map((k) => `${t.tables[k]}: ${snapshot.counts[k]}`);
  return [
    t.captionTitle(snapshotDayLabel(snapshot.takenAt)),
    ...lines,
    t.captionTotal(snapshotTotalRows(snapshot)),
  ].join("\n");
}
