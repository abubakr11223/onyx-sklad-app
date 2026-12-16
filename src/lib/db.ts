// Prisma klient singletoni. Next.js dev rejimida hot-reload har safar modulni
// qayta yuklaydi — globalThis'da saqlash ulanishlar ko'payib ketishining oldini oladi.
import { PrismaClient } from "@prisma/client";
import { testDatabaseUrl } from "./test-stand";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db = globalForPrisma.prisma ??
  // TEST STEND: har doim alohida `onyx_test` bazasi (prod emas).
  // Server-only: client bundle'ga tushib qolsa brauzerda env yo'q — throw qilmaslik kerak.
  new PrismaClient(
    typeof window === "undefined"
      ? { datasources: { db: { url: testDatabaseUrl() } } }
      : undefined,
  );

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}
