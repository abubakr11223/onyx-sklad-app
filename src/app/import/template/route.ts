// Импорт из Excel — шаблон .xlsx для вида импорта (/import/template?type=…).
// Только владелец. Шаблон всегда русский (решение владельца).
// Путь без расширения: login-gate (src/proxy.ts) пропускает пути с точкой.

import type { NextRequest } from "next/server";
import { getCapabilities } from "@/lib/session";
import { isImportKind } from "@/lib/import/columns";
import { buildTemplate, templateFileName } from "@/lib/import/xlsx";

export const dynamic = "force-dynamic";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function GET(req: NextRequest): Promise<Response> {
  const caps = await getCapabilities();
  if (!caps.canImportData) return new Response("Forbidden", { status: 403 });

  const kind = req.nextUrl.searchParams.get("type");
  if (!isImportKind(kind)) return new Response("Bad Request", { status: 400 });

  const bytes = await buildTemplate(kind);
  return new Response(new Blob([bytes as BlobPart], { type: XLSX_MIME }), {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="${templateFileName(kind)}"`,
      "Cache-Control": "no-store",
    },
  });
}
