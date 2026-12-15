// TEST STEND (faqat `test/stend-100` branch'i, main'ga HECH QACHON qo'shilmaydi).
//
// Vercel preview muhitida DATABASE_URL va boshqa kalitlar PROD qiymatda keladi.
// Bu modul ularni shu jarayon ichida qayta yozadi:
//   • barcha Postgres URL'lar → xuddi shu serverdagi ALOHIDA `onyx_test` bazasi
//     (prod `neondb` bazasiga yozish imkoni yo'q);
//   • Telegram bot, AI, push, backup, rasm ombori kalitlari o'chiriladi —
//     test stend tashqariga hech narsa yubormaydi, prod rasm omboriga yozmaydi;
//   • production'da ishga tushsa — darhol xato (himoya).

export const TEST_DB_NAME = "onyx_test";

const DB_URL_KEYS = [
  "DATABASE_URL",
  "DATABASE_URL_UNPOOLED",
  "POSTGRES_URL",
  "POSTGRES_PRISMA_URL",
  "POSTGRES_URL_NON_POOLING",
  "POSTGRES_URL_NO_SSL",
] as const;

const BLANK_KEYS = [
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_BOT_USERNAME",
  "NEXT_PUBLIC_TELEGRAM_BOT_USERNAME",
  "ANTHROPIC_API_KEY",
  "BLOB_READ_WRITE_TOKEN",
  "BACKUP_BLOB_READ_WRITE_TOKEN",
  "BACKUP_ENCRYPTION_KEY",
  "FCM_SERVICE_ACCOUNT_JSON",
  "CRON_SECRET",
] as const;

export function toTestDbUrl(url: string): string {
  const u = new URL(url);
  u.pathname = "/" + TEST_DB_NAME;
  return u.toString();
}

export function assertTestDbUrl(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (name !== TEST_DB_NAME) {
    throw new Error(`[test-stand] baza nomi ${TEST_DB_NAME} emas (${name}) — to'xtatildi`);
  }
}

let applied = false;

/** Jarayon env'ini test stendga o'tkazadi. Idempotent. */
export function applyTestStandEnv(env: NodeJS.ProcessEnv = process.env): void {
  if (env.VERCEL_ENV === "production") {
    throw new Error("[test-stand] production'da ishga tushirish taqiqlangan");
  }
  if (applied && env === process.env) return;
  for (const k of DB_URL_KEYS) {
    const v = env[k];
    if (v && v.trim()) {
      const next = toTestDbUrl(v.trim());
      assertTestDbUrl(next);
      env[k] = next;
    }
  }
  for (const k of ["PGDATABASE", "POSTGRES_DATABASE"]) {
    if (env[k]) env[k] = TEST_DB_NAME;
  }
  for (const k of BLANK_KEYS) delete env[k];
  env.PHOTO_STORAGE = "local";
  if (!env.PHOTO_STORAGE_DIR) env.PHOTO_STORAGE_DIR = "/tmp/onyx-test-photos";
  if (env === process.env) applied = true;
}

/** Prisma uchun majburiy test URL (env'da bo'lmasa — xato). */
export function testDatabaseUrl(): string {
  applyTestStandEnv();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("[test-stand] DATABASE_URL yo'q");
  assertTestDbUrl(url);
  return url;
}
