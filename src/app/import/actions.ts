"use server";

// Импорт из Excel — server actions страницы /import. Только владелец
// (canImportData) — проверка здесь, а не только скрытием пункта меню.
//
// Файл приходит дважды: на проверку и на запись. Запись проверяет его
// заново внутри транзакции (превью не доверяем) — см. src/lib/import/run.ts.

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import importDict from "@/i18n/import";
import { checkMinStockSafe } from "@/lib/min-stock-hook";
import { MAX_IMPORT_BYTES, isImportKind, type ImportKind } from "@/lib/import/columns";
import { checkImport, commitImport, type ImportReport } from "@/lib/import/run";

function fileErrorReport(kind: ImportKind, fileName: string, error: string): ImportReport {
  return {
    kind,
    fileName,
    fileHash: "",
    fileError: error,
    summary: { total: 0, add: 0, exists: 0, error: 0 },
    rows: [],
    written: 0,
  };
}

type Input =
  | { ok: true; kind: ImportKind; fileName: string; bytes: Uint8Array; locale: Locale }
  | { ok: false; report: ImportReport };

/** Права + вид + файл из формы. */
async function readInput(formData: FormData): Promise<Input> {
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const e = importDict[locale].fileErr;
  const rawKind = formData.get("kind");
  const kind: ImportKind = isImportKind(rawKind) ? rawKind : "stones";
  if (!caps.canImportData) return { ok: false, report: fileErrorReport(kind, "", e.denied) };
  if (!isImportKind(rawKind)) return { ok: false, report: fileErrorReport(kind, "", e.badKind) };

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, report: fileErrorReport(kind, "", e.noFile) };
  }
  const fileName = file.name.slice(0, 200);
  if (file.size > MAX_IMPORT_BYTES) {
    return { ok: false, report: fileErrorReport(kind, fileName, e.tooBig) };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { ok: true, kind, fileName, bytes, locale };
}

/** Проверка: отчёт по каждой строке, ничего не пишет. */
export async function checkImportAction(formData: FormData): Promise<ImportReport> {
  const input = await readInput(formData);
  if (!input.ok) return input.report;
  return checkImport(db, input);
}

/** Запись годных строк одной транзакцией + запись в Истории. */
export async function commitImportAction(formData: FormData): Promise<ImportReport> {
  revalidatePath("/", "layout"); // tez o'tish keshi: o'zgarishdan keyin hamma sahifa yangilansin
  const input = await readInput(formData);
  if (!input.ok) return input.report;
  const actorId = await currentActorId();
  const { stoneTypeIds, ...report } = await commitImport(db, { ...input, actorId });
  // Остатки выросли → снять пометку «мало» (как после приёмки). После коммита.
  if (input.kind === "stock" && report.written > 0) {
    await checkMinStockSafe({ stoneTypeIds });
  }
  return report;
}
