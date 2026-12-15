// Kunlik ma'lumot zaxirasi — bazadan tashqariga.
//
// Nima qiladi: hamma ish jadvalini bitta JSON'ga yig'adi (src/lib/db-snapshot)
// va uni Telegram orqali EGA (OWNER) akkauntlariga hujjat sifatida yuboradi.
// Telegram tanlangani — qo'shimcha hech qanday kalit/hisob kerak emas: bot
// tokeni allaqachon ishlayapti, fayl telefonda ham, kompyuterda ham qoladi.
//
// Nega umuman kerak: Neon PITR bazani tiklaydi, lekin u Neon akkauntining
// ichida. Bitta noto'g'ri purge, o'chirilgan proyekt yoki adashgan migratsiya
// — ma'lumot yo'qolishiga olib kelmasligi kerak. Zaxira ALOHIDA joyda tursin.
//
// W2-T2 — jim yiqilish tuzatildi: ilgari sendDocument muvaffaqiyatsiz bo'lsa
// ham route ok:true qaytarardi (Vercel cron logida yashil), hech kim bilmasdi.
// Endi HAR QANDAY xato (snapshot yiqildi / fayl 50 MB dan katta / hujjat
// yetkazilmadi) → HTTP 500 + ok:false (cron logi qizil) va egalarga
// sendMessage orqali ogohlantirish (best-effort — o'zi hech qachon throw
// qilmaydi, natijasi javob tanasida ko'rinadi).
//
// O'z ombori (src/lib/backup-storage): o'sha fayl Telegram'dan MUSTAQIL
// ravishda yopiq (private) omborga ham yoziladi, oxirgi 14 kun saqlanadi.
// Ikki yo'l bir-biridan mustaqil: ombor yiqilsa Telegram baribir yuboriladi
// va aksincha. Javobda ikkalasining natijasi bor (delivered/failed + storage).
// Ombor yiqilsa — egalarga ogohlantirish, javob 500 (reason: storage_failed).
// Ombor sozlanmagan bo'lsa (not_configured) — faqat javobda ko'rinadi.
//
// Jadval: vercel.json → crons, kuniga bir marta (Vercel Hobby cheklovi).
import { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import { isCronAuthorized } from "@/lib/cron-auth";
import { friendlyBackupFilename, packBackup, resolveBackupKey } from "@/lib/backup-file";
import { recordBackupOk } from "@/lib/backup-status";
import { saveBackupToStorage, type BackupStorageResult } from "@/lib/backup-storage";
import {
  buildSnapshot,
  snapshotCaption,
  snapshotDayLabel,
  snapshotToJson,
  snapshotTotalRows,
} from "@/lib/db-snapshot";
import { sendDocument, sendMessage } from "@/lib/telegram";
import { userLocale, type Locale } from "@/lib/i18n/locale";
import telegram from "@/i18n/telegram";

/**
 * Snapshot BITTA vaqt kesimida olinishi shart. Audit 2026-09-02: 26 jadval
 * ketma-ket, umumiy tranzaksiyasiz o'qilardi. Ro'yxat otadan bolaga boradi
 * (mijoz → obyekt → sotuv), demak o'qish orasida yangi mijoz ochilib darhol
 * unga sotuv yozilsa — faylga SOTUV tushib, MIJOZ tushmasdi. Bunday fayl
 * tiklashda tashqi kalit xatosi bilan yiqiladi, ya'ni zaxira «bor» ko'rinib,
 * aynan falokat kuni ishlamay qolardi.
 *
 * RepeatableRead — hamma o'qish bir xil kesimni ko'radi. timeout SHART:
 * standarti 5 soniya, 26 jadval undan uzoqroq o'qiladi.
 */
export const SNAPSHOT_TX_OPTIONS = {
  isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  timeout: 55_000,
  maxWait: 10_000,
} as const;

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Zaxira 26 ta jadvalni ketma-ket o'qiydi — standart 10s yetmasligi mumkin.
export const maxDuration = 60;

/**
 * Telegram Bot API hujjat chegarasi — 50 MB. Bundan katta faylga sendDocument
 * urinmaymiz (API baribir rad etadi); o'rniga egaga qo'lda yuklab olish yo'li
 * aytiladi.
 */
export const TELEGRAM_DOCUMENT_LIMIT_BYTES = 50 * 1024 * 1024;

/** Katta zaxirani qo'lda olish yo'li (Authorization: Bearer CRON_SECRET). */
export const EXPORT_SNAPSHOT_PATH = "/api/export/snapshot";

type OwnerChat = { id: string; telegramId: string | null; locale?: Locale | null };

type BackupTexts = (typeof telegram)["ru"]["backup"];

/** Egasining tilidagi matnlar (User.locale; yo'q bo'lsa — ruscha). */
function backupTexts(o: OwnerChat): BackupTexts {
  return telegram[userLocale(o)].backup;
}

/**
 * Egalarni Telegram sendMessage bilan ogohlantirish — best-effort: HECH QACHON
 * throw qilmaydi, natija javob tanasiga kiradi (notified / notifyFailed).
 * Matn har bir egaga o'z tilida (text(t) — t: egasining lug'ati).
 */
async function notifyOwners(
  owners: OwnerChat[],
  text: (t: BackupTexts) => string,
): Promise<{ notified: string[]; notifyFailed: { chatId: string; error: string }[] }> {
  const notified: string[] = [];
  const notifyFailed: { chatId: string; error: string }[] = [];
  for (const o of owners) {
    const chatId = o.telegramId as string;
    try {
      const r = await sendMessage(chatId, text(backupTexts(o)));
      if (r.ok) notified.push(chatId);
      else notifyFailed.push({ chatId, error: r.error });
    } catch (e) {
      // sendMessage shartnoma bo'yicha throw qilmaydi, lekin ogohlantirish
      // yo'li zaxira natijasini hech qachon yiqitmasligi kerak.
      notifyFailed.push({
        chatId,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return { notified, notifyFailed };
}

export async function GET(req: Request): Promise<Response> {
  if (!isCronAuthorized(req, "cron/backup")) {
    return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const takenAt = new Date().toISOString();
  const day = takenAt.slice(0, 10);

  // Kimga: egalar (OWNER) — Telegram'i ulanganlar. Menejer/skladchi zaxira
  // faylini olmaydi: unda hamma mijoz, narx va qarz ma'lumoti bor.
  // Snapshot'DAN OLDIN o'qiladi: snapshot yiqilsa ham kimni ogohlantirishni
  // bilishimiz kerak.
  let owners: OwnerChat[] = [];
  let ownersError: string | null = null;
  try {
    owners = await db.user.findMany({
      where: { role: "OWNER", telegramId: { not: null } },
      select: { id: true, telegramId: true, locale: true },
    });
  } catch (e) {
    ownersError = e instanceof Error ? e.message : String(e);
    console.error(`[cron/backup] OWNER ro'yxatini o'qib bo'lmadi: ${ownersError}`);
  }

  // (1) Snapshot yaratish — yiqilsa: 500 + egalarga xabar.
  let json: string;
  let total: number;
  let caption: (o: OwnerChat) => string;
  let counts: Record<string, number>;
  let packed: ReturnType<typeof packBackup>;
  try {
    const snapshot = await db.$transaction(
      (tx) => buildSnapshot(tx, takenAt),
      SNAPSHOT_TX_OPTIONS,
    );
    total = snapshotTotalRows(snapshot);
    caption = (o) => snapshotCaption(snapshot, userLocale(o));
    counts = snapshot.counts;
    // Qadoqlash: gzip + (kalit bo'lsa) shifr. Kalit yo'q bo'lsa parol
    // xeshlari faylga tushmaydi — tafsilot src/lib/backup-file.ts da.
    packed = packBackup(snapshot, snapshotToJson, resolveBackupKey());
    json = "";
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error(`[cron/backup] snapshot yiqildi: ${error}`);
    const notify = await notifyOwners(owners, (t) =>
      [t.notCreated(day), t.error(error).slice(0, 500), t.checkLogs].join("\n"),
    );
    return Response.json(
      { ok: false, reason: "snapshot_failed", error, takenAt, ...notify },
      { status: 500 },
    );
  }

  void json;
  const bytes = packed.bytes;
  // Jurnal uchun texnik nom. Egaga esa o'z tilida oddiy nom ketadi
  // (pastda, sendDocument'da). Shifrsiz rejimda qaysi maydonlar olib
  // tashlangani xabarga YOZILMAYDI — faylni oddiy ishchilar ham ko'radi;
  // bu ma'lumot jurnalda (payload.redacted) va fayl ichida bor.
  const filename = packed.filename;
  const dayLabel = snapshotDayLabel(takenAt);

  // (1b) O'z omborimizga — Telegram'dan OLDIN va undan mustaqil: egalar yo'q
  // bo'lsa yoki fayl Telegram uchun katta bo'lsa ham nusxa saqlanib qoladi.
  // saveBackupToStorage shartnoma bo'yicha throw qilmaydi — catch faqat ehtiyot.
  const storage: BackupStorageResult = await saveBackupToStorage(filename, bytes).catch(
    (e: unknown): BackupStorageResult => ({
      ok: false,
      driver: "vercel-blob",
      reason: "failed",
      error: e instanceof Error ? e.message : String(e),
    }),
  );
  if (!storage.ok && storage.reason === "failed") {
    console.error(`[cron/backup] omborga saqlanmadi: ${storage.error}`);
  }
  const storageFailed = !storage.ok && storage.reason === "failed";
  /** Ombor yiqilgan bo'lsa — ogohlantirishga qo'shiladigan qatorlar. */
  const storageLines = (t: BackupTexts): string[] =>
    !storage.ok && storage.reason === "failed"
      ? [t.storageFailed(day), t.error(storage.error).slice(0, 300)]
      : [];

  if (ownersError !== null || owners.length === 0) {
    // Yuboradigan hech kim yo'q — zaxira hech kimga ketmadi, bu ham jim
    // qolmasin: cron logi qizil bo'lsin (egani ogohlantira olmaymiz — chat yo'q).
    const reason = ownersError !== null ? "owners_query_failed" : "no_owners";
    console.warn(
      `[cron/backup] Telegram'i ulangan OWNER yo'q (${reason}) — zaxira hech kimga ketmadi.`,
    );
    return Response.json(
      {
        ok: false,
        reason,
        ...(ownersError !== null ? { error: ownersError } : {}),
        takenAt,
        bytes: bytes.length,
        totalRows: total,
        counts,
        storage,
      },
      { status: 500 },
    );
  }

  // (2) Hajm darvozasi — 50 MB dan katta faylga sendDocument urinmaymiz:
  // Telegram baribir rad etadi. Egaga qo'lda olish yo'lini aytamiz; snapshot
  // o'zi baribir /api/export/snapshot orqali mavjud.
  if (bytes.length > TELEGRAM_DOCUMENT_LIMIT_BYTES) {
    const mb = (bytes.length / (1024 * 1024)).toFixed(1);
    console.error(
      `[cron/backup] zaxira ${bytes.length} bayt (${mb} MB) — Telegram 50 MB chegarasidan katta, yuborilmadi.`,
    );
    const notify = await notifyOwners(owners, (t) =>
      [
        t.oversize(day, mb),
        t.downloadManually(EXPORT_SNAPSHOT_PATH),
        t.needAuthHeader,
        ...storageLines(t),
      ].join("\n"),
    );
    return Response.json(
      {
        ok: false,
        reason: "oversize",
        takenAt,
        bytes: bytes.length,
        limit: TELEGRAM_DOCUMENT_LIMIT_BYTES,
        totalRows: total,
        counts,
        storage,
        ...notify,
      },
      { status: 500 },
    );
  }

  // (3) Yuborish. Idempotent: qayta chaqirilsa shunchaki yana bir nusxa ketadi.
  const delivered: string[] = [];
  const failed: { chatId: string; error: string }[] = [];
  for (const o of owners) {
    const chatId = o.telegramId as string;
    const name = friendlyBackupFilename(backupTexts(o).fileName(dayLabel));
    const r = await sendDocument(chatId, name, bytes, caption(o));
    if (r.ok) delivered.push(chatId);
    else failed.push({ chatId, error: r.error });
  }

  console.info(
    `[cron/backup] ${total} yozuv, ${bytes.length} bayt; yuborildi: ${delivered.length}, xato: ${failed.length}`,
  );

  // (4) Birorta hujjat yetkazilmagan bo'lsa — 500 + egalarga xabar (matnli
  // xabar kichik, hujjat o'tmagan joyda ham o'tib qolishi mumkin).
  if (failed.length > 0) {
    const notify = await notifyOwners(owners, (t) =>
      [
        t.notDelivered(day, failed.length, owners.length),
        t.downloadManually(EXPORT_SNAPSHOT_PATH),
        t.detailsInLogs,
        ...storageLines(t),
      ].join("\n"),
    );
    return Response.json(
      {
        ok: false,
        reason: "send_failed",
        takenAt,
        bytes: bytes.length,
        totalRows: total,
        counts,
        delivered: delivered.length,
        failed,
        storage,
        ...notify,
      },
      { status: 500 },
    );
  }

  // (5) Zaxira YETIB BORDI. Ikkita iz qoldiramiz:
  //   • AppConfig.lastBackupOkAt — ikkinchi cron shu sanani tekshirib,
  //     zaxira kelmay qolsa egani ogohlantiradi (o'lik odam tugmasi);
  //   • AuditLog — «zaxira kelmayapti» degan savolga javob jurnaldan chiqadi.
  // Ikkalasi ham best-effort: yozilmasa ham tayyor zaxira bekor bo'lmaydi.
  const heartbeat = await recordBackupOk(db, takenAt);
  try {
    await db.auditLog.create({
      data: {
        userId: null,
        action: "BACKUP",
        entityType: "Backup",
        entityId: filename,
        payload: {
          bytes: bytes.length,
          totalRows: total,
          encrypted: packed.encrypted,
          redacted: packed.redacted,
          delivered: delivered.length,
          storage: storage.ok ? storage.driver : storage.reason,
        },
      },
    });
  } catch (e) {
    console.warn(
      `[cron/backup] jurnal yozuvi qo'shilmadi: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  // (6) Telegram yetkazildi, lekin ombor yiqildi — cron logi qizil, egalarga xabar.
  if (storageFailed) {
    const notify = await notifyOwners(owners, (t) =>
      [...storageLines(t), t.checkLogs].join("\n"),
    );
    return Response.json(
      {
        ok: false,
        reason: "storage_failed",
        takenAt,
        bytes: bytes.length,
        totalRows: total,
        counts,
        encrypted: packed.encrypted,
        redacted: packed.redacted,
        heartbeat,
        delivered: delivered.length,
        failed,
        storage,
        ...notify,
      },
      { status: 500 },
    );
  }

  return Response.json({
    ok: true,
    takenAt,
    bytes: bytes.length,
    totalRows: total,
    counts,
    encrypted: packed.encrypted,
    redacted: packed.redacted,
    heartbeat,
    delivered: delivered.length,
    failed,
    storage,
  });
}
