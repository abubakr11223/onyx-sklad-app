// Kunlik zaxiraning O'Z OMBORIMIZDAGI nusxasi — Telegram'dan mustaqil.
//
// Nega: /api/cron/backup faylni egalarga Telegram'da yuboradi. Bot yo'qolsa,
// chat tozalansa yoki akkaunt qo'ldan ketsa — zaxira ham yo'qoladi. Shu modul
// o'sha faylni ALOHIDA, YOPIQ omborga yozadi va oxirgi BACKUP_RETENTION kunini
// saqlaydi. Ega uni /accounts/backups sahifasidan yuklab oladi.
//
// ⚠️ MAXFIYLIK: faylda hamma mijoz, telefon, sotuv va qarz bor. Shuning uchun
// u HECH QACHON ochiq URL'da turmasligi kerak:
//   • rasmlar ombori (BLOB_READ_WRITE_TOKEN) — OCHIQ (public) Blob store, unga
//     zaxira yozilmaydi;
//   • zaxira uchun ALOHIDA, PRIVATE Blob store kerak — uning tokeni
//     BACKUP_BLOB_READ_WRITE_TOKEN. Vercel Blob'da ochiq/yopiq — store
//     darajasidagi sozlama, bitta faylga emas;
//   • yozilgandan keyin URL `.private.blob.vercel-storage.com` ekanligi yana
//     tekshiriladi; bo'lmasa fayl darhol o'chiriladi va xato qaytadi.
//
// Drayverlar:
//   BACKUP_BLOB_READ_WRITE_TOKEN bor → "vercel-blob" (private store)
//   BACKUP_STORAGE_DIR bor           → "local" (o'z serveri: disk/Docker volume)
//   ikkalasi ham yo'q                → "none": hech narsa yozilmaydi
//
// Modul tashqariga HECH QACHON throw qilmaydi (saveBackupToStorage): ombor
// yiqilsa ham Telegram yuborilishi davom etadi.

import { mkdir, readFile, readdir, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

export type BackupStorageEnv = Record<string, string | undefined>;
export type BackupStorageDriver = "vercel-blob" | "local" | "none";

/** Ombor ichidagi papka — retention FAQAT shu prefiks ostida o'chiradi. */
export const BACKUP_PREFIX = "backups/daily/";

/** Nechta kunlik fayl saqlanadi (eng yangilari). */
export const BACKUP_RETENTION = 14;

/** `onyx-backup-2026-12-15.json.gz` yoki `.json.gz.enc` — backup-file.ts nomi. */
const BACKUP_NAME_RE = /^onyx-backup-\d{4}-\d{2}-\d{2}\.json\.gz(\.enc)?$/;

export function isBackupName(name: string): boolean {
  return BACKUP_NAME_RE.test(name);
}

export function resolveBackupDriver(env: BackupStorageEnv = process.env): BackupStorageDriver {
  if ((env.BACKUP_BLOB_READ_WRITE_TOKEN ?? "").trim()) return "vercel-blob";
  if ((env.BACKUP_STORAGE_DIR ?? "").trim()) return "local";
  return "none";
}

function blobToken(env: BackupStorageEnv): string {
  return (env.BACKUP_BLOB_READ_WRITE_TOKEN ?? "").trim();
}

function localDir(env: BackupStorageEnv): string {
  return (env.BACKUP_STORAGE_DIR ?? "").trim();
}

/** Private store URL'i? (public store'ga tushib qolgan faylni ushlash uchun) */
export function isPrivateBlobUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.endsWith(".private.blob.vercel-storage.com");
  } catch {
    return false;
  }
}

export type StoredBackup = { name: string; size: number; uploadedAt: string };

export type BackupStorageResult =
  | { ok: true; driver: Exclude<BackupStorageDriver, "none">; name: string; pruned: string[] }
  | { ok: false; driver: "none"; reason: "not_configured" }
  | { ok: false; driver: Exclude<BackupStorageDriver, "none">; reason: "failed"; error: string };

/** Hammasi — yangidan eskiga (nomdagi sana bo'yicha). */
export async function listBackups(env: BackupStorageEnv = process.env): Promise<StoredBackup[]> {
  const driver = resolveBackupDriver(env);
  const items: StoredBackup[] = [];
  if (driver === "vercel-blob") {
    const { list } = await import("@vercel/blob");
    let cursor: string | undefined;
    do {
      const page = await list({ prefix: BACKUP_PREFIX, cursor, token: blobToken(env) });
      for (const b of page.blobs) {
        const name = b.pathname.slice(BACKUP_PREFIX.length);
        if (!isBackupName(name)) continue;
        items.push({ name, size: b.size, uploadedAt: new Date(b.uploadedAt).toISOString() });
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  } else if (driver === "local") {
    let names: string[] = [];
    try {
      names = await readdir(localDir(env));
    } catch {
      names = [];
    }
    for (const name of names.filter(isBackupName)) {
      const s = await stat(join(localDir(env), name));
      items.push({ name, size: s.size, uploadedAt: s.mtime.toISOString() });
    }
  }
  return items.sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0));
}

/** Faylni o'qish. Yo'q / nom yaroqsiz / ombor sozlanmagan → null. */
export async function readBackup(
  name: string,
  env: BackupStorageEnv = process.env,
): Promise<{ body: ReadableStream<Uint8Array> | Uint8Array; size: number | null } | null> {
  if (!isBackupName(name)) return null;
  const driver = resolveBackupDriver(env);
  if (driver === "vercel-blob") {
    const { get } = await import("@vercel/blob");
    const r = await get(BACKUP_PREFIX + name, {
      access: "private",
      token: blobToken(env),
      useCache: false,
    });
    if (!r || r.statusCode !== 200) return null;
    return { body: r.stream, size: r.blob.size };
  }
  if (driver === "local") {
    try {
      const buf = await readFile(join(localDir(env), name));
      return { body: new Uint8Array(buf), size: buf.length };
    } catch {
      return null;
    }
  }
  return null;
}

/** Eng yangi `keep` tadan boshqasini o'chiradi (faqat BACKUP_PREFIX ostida). */
export async function pruneBackups(
  keep: number = BACKUP_RETENTION,
  env: BackupStorageEnv = process.env,
): Promise<string[]> {
  const all = await listBackups(env);
  const old = all.slice(Math.max(keep, 1)).map((b) => b.name);
  if (old.length === 0) return [];
  const driver = resolveBackupDriver(env);
  if (driver === "vercel-blob") {
    const { del } = await import("@vercel/blob");
    await del(
      old.map((n) => BACKUP_PREFIX + n),
      { token: blobToken(env) },
    );
  } else if (driver === "local") {
    for (const n of old) await unlink(join(localDir(env), n));
  }
  return old;
}

async function writeBackup(
  driver: Exclude<BackupStorageDriver, "none">,
  name: string,
  bytes: Buffer,
  env: BackupStorageEnv,
): Promise<void> {
  if (driver === "local") {
    await mkdir(localDir(env), { recursive: true });
    await writeFile(join(localDir(env), name), bytes, { mode: 0o600 });
    return;
  }
  const { put, del } = await import("@vercel/blob");
  const blob = await put(BACKUP_PREFIX + name, bytes, {
    access: "private",
    token: blobToken(env),
    contentType: "application/octet-stream",
    addRandomSuffix: false,
    allowOverwrite: true,
  });
  if (!isPrivateBlobUrl(blob.url)) {
    // Ochiq store tokeni berib qo'yilgan bo'lsa — faylni darhol olib tashlaymiz.
    try {
      await del(blob.url, { token: blobToken(env) });
    } catch {
      // o'chirish ham yiqilsa — xato baribir pastda qaytadi
    }
    throw new Error("backup store is not private");
  }
}

/**
 * Zaxirani omborga yozadi va eskilarini tozalaydi. HECH QACHON throw qilmaydi.
 * Retention yiqilsa — yozilgan fayl baribir hisoblanadi (pruned bo'sh qoladi).
 */
export async function saveBackupToStorage(
  name: string,
  bytes: Buffer,
  env: BackupStorageEnv = process.env,
): Promise<BackupStorageResult> {
  const driver = resolveBackupDriver(env);
  if (driver === "none") return { ok: false, driver, reason: "not_configured" };
  if (!isBackupName(name)) {
    return { ok: false, driver, reason: "failed", error: `bad backup name: ${name}` };
  }
  try {
    await writeBackup(driver, name, bytes, env);
  } catch (e) {
    return { ok: false, driver, reason: "failed", error: e instanceof Error ? e.message : String(e) };
  }
  let pruned: string[] = [];
  try {
    pruned = await pruneBackups(BACKUP_RETENTION, env);
  } catch (e) {
    console.warn(
      `[backup-storage] eski fayllar o'chirilmadi: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  return { ok: true, driver, name, pruned };
}
