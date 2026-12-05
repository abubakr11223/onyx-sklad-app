// Импорт из Excel — проверка и запись (БД). Две операции над одним файлом:
//
//   checkImport  — разобрать, проверить каждую строку, вернуть отчёт. Ничего
//                  не пишет.
//   commitImport — то же самое заново (превью не доверяем) ВНУТРИ одной
//                  транзакции и запись всех годных строк: всё или ничего.
//                  Ошибочные и «уже есть» строки пропускаются. Одна запись
//                  AuditLog(IMPORT) на файл: кто, вид, счётчики, sha256.
//
// Запись идёт теми же путями, что ручной ввод:
//   камни   — поля и qrSlug как у нового вида в приёмке;
//   остатки — createIntakeWithReceipt (партия + локация + AuditLog(INTAKE) +
//             MutationReceipt), т.е. коды, История и инварианты остатка те же;
//   клиенты — поля формы клиента, менеджер = импортирующий.
//
// Повтор того же файла остатков отклоняется по sha256 (AuditLog.entityId).
// Камни и клиенты повторно не создаются за счёт сверки названий/телефонов.

import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { Locale } from "@/lib/i18n/locale";
import importDict from "@/i18n/import";
import { formatTashkentDateTime } from "@/lib/datetime";
import { validateLocationsAgainstGrid } from "@/lib/warehouse-grid";
import { createIntakeWithReceipt } from "@/lib/intake-receipt";
import { normalizeClientPhone } from "@/lib/clients";
import {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS_BY_KIND,
  columnTitle,
  matchHeaders,
  toRecords,
  type ImportKind,
  type SheetRecord,
} from "@/lib/import/columns";
import { readSheetRows } from "@/lib/import/xlsx";
import {
  stoneNameKey,
  validateClientRows,
  validateStockRows,
  validateStoneRows,
  type RowReport,
  type StoneRef,
  type ValidClientRow,
  type ValidStockRow,
  type ValidStoneRow,
} from "@/lib/import/validate";

/** Клиент БД или транзакции (одни и те же чтения в проверке и в записи). */
type Db = Prisma.TransactionClient;

export interface ImportSummary {
  total: number;
  add: number;
  exists: number;
  error: number;
}

export interface ImportReport {
  kind: ImportKind;
  fileName: string;
  fileHash: string;
  /** Ошибка файла целиком (нет колонок, не .xlsx, повтор…); строки тогда пусты. */
  fileError: string | null;
  summary: ImportSummary;
  rows: RowReport[];
  /** Сколько строк записано (только commitImport; в проверке — 0). */
  written: number;
}

export interface ImportArgs {
  kind: ImportKind;
  fileName: string;
  bytes: Uint8Array;
  locale?: Locale;
}

export const IMPORT_ENTITY_TYPE = "Import";
/** Запись большого файла (10 000 партий) — минуты, не стандартные 5 секунд. */
const TX_TIMEOUT_MS = 10 * 60_000;
const CHUNK = 1000;

export function fileSha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Детерминированный mutationId строки остатков (UUID-вид из sha256 файла и
 * номера строки): одна и та же строка одного и того же файла — один и тот же
 * ключ квитанции приёмки, второй партии не будет даже в обход проверки файла.
 */
export function stockRowMutationId(fileHash: string, row: number): string {
  const h = createHash("sha256").update(`${fileHash}:${row}`).digest("hex");
  return [
    h.slice(0, 8),
    h.slice(8, 12),
    `4${h.slice(13, 16)}`,
    `8${h.slice(17, 20)}`,
    h.slice(20, 32),
  ].join("-");
}

// Транслитерация названия → qrSlug (как у нового вида в приёмке).
const TRANSLIT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh",
  з: "z", и: "i", й: "j", к: "k", л: "l", м: "m", н: "n", о: "o",
  п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c",
  ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e",
  ю: "yu", я: "ya",
};

export function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .split("")
    .map((ch) => TRANSLIT[ch] ?? ch)
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || "vid";
}

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 7);
}

function summarize(rows: readonly RowReport[]): ImportSummary {
  const s: ImportSummary = { total: rows.length, add: 0, exists: 0, error: 0 };
  for (const r of rows) s[r.status] += 1;
  return s;
}

function emptyReport(args: ImportArgs, fileHash: string, fileError: string): ImportReport {
  return {
    kind: args.kind,
    fileName: args.fileName,
    fileHash,
    fileError,
    summary: { total: 0, add: 0, exists: 0, error: 0 },
    rows: [],
    written: 0,
  };
}

/** Разбор файла: записи строк или текст ошибки файла. */
export async function parseImportFile(
  kind: ImportKind,
  bytes: Uint8Array,
  locale: Locale = "ru",
): Promise<{ ok: true; records: SheetRecord[] } | { ok: false; error: string }> {
  const e = importDict[locale].fileErr;
  if (bytes.byteLength === 0) return { ok: false, error: e.noFile };
  if (bytes.byteLength > MAX_IMPORT_BYTES) return { ok: false, error: e.tooBig };

  let sheet;
  try {
    sheet = await readSheetRows(bytes);
  } catch {
    return { ok: false, error: e.unreadable };
  }
  if (sheet.headers.length === 0) return { ok: false, error: e.empty };

  const match = matchHeaders(kind, sheet.headers);
  if (match.missing.length > 0) {
    return {
      ok: false,
      error: e.missingColumns(match.missing.map((k) => `«${columnTitle(kind, k)}»`).join(", ")),
    };
  }
  // Пустая строка = пусто во всех колонках шаблона (текст в чужих колонках не в счёт).
  const records = toRecords(match, sheet.rows).filter((r) =>
    Object.values(r.values).some((x) => x !== ""),
  );
  if (records.length === 0) return { ok: false, error: e.empty };
  const maxRows = MAX_IMPORT_ROWS_BY_KIND[kind];
  if (records.length > maxRows) {
    return { ok: false, error: e.tooManyRows(records.length, maxRows) };
  }
  return { ok: true, records };
}

/** Когда этот же файл остатков уже загружали (null — не загружали). */
export async function findPriorStockImport(db: Db, fileHash: string): Promise<Date | null> {
  const prior = await db.auditLog.findMany({
    where: { action: "IMPORT", entityType: IMPORT_ENTITY_TYPE, entityId: fileHash },
    select: { createdAt: true, payload: true },
    orderBy: { createdAt: "asc" },
  });
  const hit = prior.find(
    (p) => (p.payload as { kind?: unknown } | null)?.kind === "stock",
  );
  return hit ? hit.createdAt : null;
}

type Validation =
  | { kind: "stones"; reports: RowReport[]; valid: (ValidStoneRow & { row: number })[] }
  | { kind: "stock"; reports: RowReport[]; valid: (ValidStockRow & { row: number })[] }
  | { kind: "clients"; reports: RowReport[]; valid: (ValidClientRow & { row: number })[] };

/** Контекст из БД + проверка строк. Одинаково для превью и для записи. */
async function validateRecords(
  db: Db,
  kind: ImportKind,
  records: SheetRecord[],
  locale: Locale,
): Promise<Validation> {
  if (kind === "stones") {
    const existing = await db.stoneType.findMany({ select: { name: true } });
    const existingKeys = new Set(existing.map((s) => stoneNameKey(s.name)));
    return { kind, ...validateStoneRows(records, { existingKeys }, locale) };
  }
  if (kind === "stock") {
    const all = await db.stoneType.findMany({
      select: { id: true, name: true, isArchived: true },
      orderBy: { createdAt: "asc" },
    });
    const stones = new Map<string, StoneRef>();
    for (const s of all) {
      const key = stoneNameKey(s.name);
      const prev = stones.get(key);
      // Два названия, различающихся только регистром: берём действующий вид.
      if (!prev || (prev.isArchived && !s.isArchived)) stones.set(key, s);
    }
    // Сетка склада — одна проверка на весь файл (индекс = индекс записи).
    const gridErrors = await validateLocationsAgainstGrid(
      records.map((r) => ({ block: r.values.block ?? "", landmark: r.values.landmark ?? "" })),
      locale,
    );
    return { kind, ...validateStockRows(records, { stones, gridErrors }, locale) };
  }
  const existing = await db.client.findMany({
    select: { name: true, phone: true },
    orderBy: { createdAt: "asc" },
  });
  const existingPhones = new Map<string, string>();
  for (const c of existing) {
    const key = normalizeClientPhone(c.phone);
    if (key && !existingPhones.has(key)) existingPhones.set(key, c.name);
  }
  return { kind, ...validateClientRows(records, { existingPhones }, locale) };
}

/** Проверка файла: отчёт по каждой строке, без записи. */
export async function checkImport(db: Db, args: ImportArgs): Promise<ImportReport> {
  const locale = args.locale ?? "ru";
  const fileHash = fileSha256(args.bytes);
  const parsed = await parseImportFile(args.kind, args.bytes, locale);
  if (!parsed.ok) return emptyReport(args, fileHash, parsed.error);

  if (args.kind === "stock") {
    const prior = await findPriorStockImport(db, fileHash);
    if (prior) {
      return emptyReport(
        args,
        fileHash,
        importDict[locale].fileErr.sameFile(formatTashkentDateTime(prior)),
      );
    }
  }
  const v = await validateRecords(db, args.kind, parsed.records, locale);
  return {
    kind: args.kind,
    fileName: args.fileName,
    fileHash,
    fileError: null,
    summary: summarize(v.reports),
    rows: v.reports,
    written: 0,
  };
}

class SameFileError extends Error {
  constructor(public readonly at: Date) {
    super("IMPORT_SAME_FILE");
  }
}

export interface CommitArgs extends ImportArgs {
  actorId: string | null;
}

/**
 * Запись: заново проверить и записать годные строки ОДНОЙ транзакцией.
 * Импорты одного вида идут по очереди (advisory lock) — два одновременных
 * файла клиентов не создадут один телефон дважды.
 */
export async function commitImport(
  db: PrismaClient,
  args: CommitArgs,
): Promise<ImportReport & { stoneTypeIds: string[] }> {
  const locale = args.locale ?? "ru";
  const e = importDict[locale].fileErr;
  const fileHash = fileSha256(args.bytes);
  const fail = (msg: string) => ({ ...emptyReport(args, fileHash, msg), stoneTypeIds: [] });

  if (!args.actorId) return fail(e.noActor);
  const actorId = args.actorId;

  const parsed = await parseImportFile(args.kind, args.bytes, locale);
  if (!parsed.ok) return fail(parsed.error);

  try {
    return await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`onyx-import:${args.kind}`}))`;
        if (args.kind === "stock") {
          const prior = await findPriorStockImport(tx, fileHash);
          if (prior) throw new SameFileError(prior);
        }

        const v = await validateRecords(tx, args.kind, parsed.records, locale);
        const summary = summarize(v.reports);
        const stoneTypeIds = new Set<string>();
        let written = 0;
        const result = () => ({
          kind: args.kind,
          fileName: args.fileName,
          fileHash,
          fileError: null,
          summary,
          rows: v.reports,
          written,
          stoneTypeIds: [...stoneTypeIds],
        });
        // Нечего записывать — это не импорт: ни строк, ни записи в Истории.
        if (v.valid.length === 0) return result();

        if (v.kind === "stones") {
          for (let i = 0; i < v.valid.length; i += CHUNK) {
            const res = await tx.stoneType.createMany({
              data: v.valid.slice(i, i + CHUNK).map((s) => ({
                name: s.name,
                rockType: s.rockType,
                color: s.color,
                description: s.description,
                basePrice: s.basePrice === null ? null : s.basePrice.toFixed(2),
                qrSlug: `${slugify(s.name)}-${randomSuffix()}`,
              })),
            });
            written += res.count;
          }
        } else if (v.kind === "clients") {
          for (let i = 0; i < v.valid.length; i += CHUNK) {
            const res = await tx.client.createMany({
              data: v.valid.slice(i, i + CHUNK).map((c) => ({
                name: c.name,
                type: c.type,
                phone: c.phone,
                comment: c.comment,
                locale: c.locale,
                managerId: actorId,
              })),
            });
            written += res.count;
          }
        } else {
          for (const s of v.valid) {
            const res = await createIntakeWithReceipt(tx, {
              mutationId: stockRowMutationId(fileHash, s.row),
              actorId,
              data: s.data,
              canSeePrices: true,
              slugify,
              randomSuffix,
              locale,
            });
            if (!res.replay) written += 1;
            stoneTypeIds.add(s.stoneTypeId);
          }
        }

        await tx.auditLog.create({
          data: {
            userId: actorId,
            action: "IMPORT",
            entityType: IMPORT_ENTITY_TYPE,
            entityId: fileHash,
            payload: {
              kind: args.kind,
              fileName: args.fileName,
              fileHash,
              rows: summary.total,
              added: written,
              exists: summary.exists,
              errors: summary.error,
            },
          },
        });

        return result();
      },
      { timeout: TX_TIMEOUT_MS, maxWait: 30_000 },
    );
  } catch (err) {
    if (err instanceof SameFileError) return fail(e.sameFile(formatTashkentDateTime(err.at)));
    console.error("[import] запись не удалась, транзакция откатилась:", err);
    return fail(e.saveFailed);
  }
}
