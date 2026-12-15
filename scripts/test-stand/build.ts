// TEST STEND build (faqat `test/stend-100` branch'i).
//   1. Faqat onyx-sklad-app loyihasining PREVIEW build'ida ishlaydi.
//   2. Xuddi shu Postgres serverida alohida `onyx_test` bazasini ochadi
//      (prod `neondb` bazasiga ulanmaydi ham — admin ulanish `postgres` bazasiga).
//   3. prisma migrate deploy → onyx_test.
//   4. Baza bo'sh bo'lsa — 100 mijoz + 100 tosh seed.
//   5. next build.
import { execFileSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { TEST_DB_NAME, applyTestStandEnv, assertTestDbUrl } from "../../src/lib/test-stand";

const MAIN_PROJECT_ID = "prj_6VufM3ylxR0MAcUCeZhQZLMWm6Xc";

function run(cmd: string, args: string[]): void {
  execFileSync(cmd, args, { stdio: "inherit", env: process.env });
}

async function main(): Promise<void> {
  if (process.env.VERCEL_ENV === "production") {
    throw new Error("[test-stand] production build taqiqlangan");
  }
  if (process.env.VERCEL && process.env.VERCEL_PROJECT_ID !== MAIN_PROJECT_ID) {
    throw new Error("[test-stand] faqat onyx-sklad-app loyihasida quriladi — bu build ataylab to'xtatildi");
  }
  const original = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!original) throw new Error("[test-stand] DATABASE_URL yo'q");

  applyTestStandEnv();
  assertTestDbUrl(process.env.DATABASE_URL!);
  assertTestDbUrl(process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL!);

  // Admin ulanish: xizmat bazasi `postgres` (prod bazaga emas).
  const admin = new URL(original);
  admin.pathname = "/postgres";
  const adminDb = new PrismaClient({ datasources: { db: { url: admin.toString() } } });
  try {
    const rows = await adminDb.$queryRawUnsafe<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM pg_database WHERE datname = '${TEST_DB_NAME}'`,
    );
    if ((rows[0]?.n ?? 0) === 0) {
      console.log(`[test-stand] CREATE DATABASE ${TEST_DB_NAME}`);
      await adminDb.$executeRawUnsafe(`CREATE DATABASE ${TEST_DB_NAME}`);
    } else {
      console.log(`[test-stand] ${TEST_DB_NAME} bor`);
    }
  } finally {
    await adminDb.$disconnect();
  }

  console.log("[test-stand] prisma migrate deploy → onyx_test");
  run("npx", ["prisma", "migrate", "deploy"]);

  console.log("[test-stand] seed");
  run("npx", ["tsx", "scripts/test-stand/seed.ts"]);

  console.log("[test-stand] next build");
  run("npx", ["next", "build"]);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
