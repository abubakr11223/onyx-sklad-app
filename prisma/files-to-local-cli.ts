// Rasmlarni O'Z DISKIMIZGA ko'chirish — Vercel/Telegram'dan to'liq mustaqillik.
//
// NEGA. Vercel davrida rasmlar Vercel Blob'da (`https://…`) yoki Telegram
// serverida (bot file_id) yotadi. Serverga ko'chgandan keyin ular hali o'sha
// joydan ochiladi, lekin Vercel akkaunti o'chsa yoki bloklansa — rasmlar
// bir yo'la yo'qoladi (docs/migratsiya.md, 4-bo'lim). Bu skript har birini
// yuklab olib `local:` omboriga yozadi va bazadagi kalitni yangilaydi.
//
//   npm run files:to-local              — reja: nima ko'chadi (hech narsa yozmaydi)
//   npm run files:to-local -- --execute — ko'chirish
//
// Serverda (scripts/server-install.sh o'zi chaqiradi):
//   docker compose -f docker-compose.prod.yml --profile tools run --rm tools \
//     npm run files:to-local -- --execute
//
// XAVFSIZ: kalit faqat fayl diskka MUVAFFAQIYATLI yozilgandan keyin almashadi.
// Yuklab bo'lmagan rasm o'z joyida qoladi (o'chmaydi) va ro'yxatda ko'rsatiladi.
// Takror yurgizish arzon: `local:` kalitlar o'tkazib yuboriladi.
//
// Qaysi ustunlar: Photo.storageKey (Blob URL yoki Telegram file_id),
// StoneTexture.originalKey / previewKey (Blob URL). StoneType.textureFileUrl —
// foydalanuvchi qo'ygan tashqi havola (to'g'ridan-to'g'ri <a href>), tegilmaydi.

import { PrismaClient } from "@prisma/client";

import { downloadFile, getFile } from "../src/lib/telegram";
import {
  contentTypeFromPath,
  isLocalKey,
  isRemoteUrl,
  putLocalObject,
  resolveDriver,
} from "../src/lib/storage/photo-storage";

interface Fetched {
  bytes: Uint8Array;
  contentType: string;
}

async function fetchRemote(url: string): Promise<Fetched | null> {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length === 0) return null;
    return { bytes, contentType: res.headers.get("content-type") ?? contentTypeFromPath(url) };
  } catch {
    return null;
  }
}

async function fetchTelegram(fileId: string): Promise<Fetched | null> {
  try {
    const file = await getFile(fileId);
    if (!file?.file_path) return null;
    const bytes = await downloadFile(file.file_path);
    if (!bytes || bytes.length === 0) return null;
    return { bytes, contentType: contentTypeFromPath(file.file_path) };
  } catch {
    return null;
  }
}

/** Kalit qayerdan o'qiladi: null — allaqachon o'zimizda (yoki bo'sh). */
export function sourceOf(key: string | null): "url" | "telegram" | null {
  if (!key || isLocalKey(key)) return null;
  if (isRemoteUrl(key)) return "url";
  if (key.startsWith("data:")) return null;
  return "telegram";
}

interface Job {
  table: "Photo" | "StoneTexture";
  column: "storageKey" | "originalKey" | "previewKey";
  id: string;
  key: string;
  telegramAllowed: boolean;
}

async function main(): Promise<void> {
  const execute = process.argv.includes("--execute");
  if (execute && resolveDriver() !== "local") {
    console.error("⛔ PHOTO_STORAGE=local emas — rasmlarni diskka yozib bo'lmaydi.");
    console.error("   .env.production'da PHOTO_STORAGE=local va PHOTO_STORAGE_DIR bo'lsin.");
    process.exitCode = 1;
    return;
  }

  const db = new PrismaClient();
  const jobs: Job[] = [];
  try {
    const photos = await db.photo.findMany({
      where: { NOT: { storageKey: { startsWith: "local:" } } },
      select: { id: true, storageKey: true },
      orderBy: { createdAt: "asc" },
    });
    for (const p of photos) {
      if (sourceOf(p.storageKey)) {
        jobs.push({ table: "Photo", column: "storageKey", id: p.id, key: p.storageKey, telegramAllowed: true });
      }
    }
    const textures = await db.stoneTexture.findMany({
      select: { id: true, originalKey: true, previewKey: true },
    });
    for (const t of textures) {
      for (const column of ["originalKey", "previewKey"] as const) {
        if (sourceOf(t[column]) === "url") {
          jobs.push({ table: "StoneTexture", column, id: t.id, key: t[column], telegramAllowed: false });
        }
      }
    }

    const byUrl = jobs.filter((j) => sourceOf(j.key) === "url").length;
    console.log(`Ko'chiriladigan fayllar: ${jobs.length} (Blob/URL: ${byUrl}, Telegram: ${jobs.length - byUrl})`);
    if (!execute) {
      console.log("Bu — reja. Ko'chirish uchun: npm run files:to-local -- --execute");
      return;
    }

    let done = 0;
    const failed: Job[] = [];
    for (const j of jobs) {
      const src = sourceOf(j.key);
      const got =
        src === "url" ? await fetchRemote(j.key) : j.telegramAllowed ? await fetchTelegram(j.key) : null;
      if (!got) {
        failed.push(j);
        continue;
      }
      const stored = await putLocalObject({
        pathPrefix: `migrated/${j.table.toLowerCase()}/${j.id}-${j.column}`,
        mediaType: got.contentType,
        bytes: Buffer.from(got.bytes),
      });
      if (j.table === "Photo") {
        await db.photo.update({ where: { id: j.id }, data: { storageKey: stored.storageKey } });
      } else {
        await db.stoneTexture.update({ where: { id: j.id }, data: { [j.column]: stored.storageKey } });
      }
      done += 1;
      if (done % 50 === 0) console.log(`  … ${done}/${jobs.length}`);
    }

    console.log(`✅ Ko'chirildi: ${done}`);
    if (failed.length > 0) {
      console.log(`⚠️  Yuklab bo'lmadi: ${failed.length} (o'z joyida qoldi, o'chmadi):`);
      for (const f of failed.slice(0, 20)) console.log(`   ${f.table}.${f.column} ${f.id}  ${f.key.slice(0, 80)}`);
      if (failed.length > 20) console.log(`   … yana ${failed.length - 20} ta`);
      process.exitCode = 2;
    }
  } finally {
    await db.$disconnect();
  }
}

void main();
