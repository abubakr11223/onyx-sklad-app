// Тендер ТЗ T-09 — экспорт отчёта: GET /api/report/<name>?format=xlsx|pdf&from=&to=&g=
//
// - xlsx — файл Excel (exceljs) с теми же цифрами, что на странице;
// - pdf  — запись в журнал и переход на печатную страницу
//   /otchety/pechat/<name> (печать → «Сохранить как PDF»): PDF-библиотеки нет.
//
// Доступ — canSeeReport (deny by default). Закупка/прибыль вырезаются для
// пользователя без canSeePurchasePrice дважды: в загрузчике и gateReport.
// Каждая выгрузка пишется в журнал действий (AuditLog REPORT_EXPORT).

import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { capabilitiesFor } from "@/lib/permissions";
import otchety from "@/i18n/otchety";
import { canSeeReport, isReportName, loadReportDoc } from "@/lib/report-export/registry";
import { exportFileName, gateReport } from "@/lib/report-export/types";
import { reportToXlsx } from "@/lib/report-export/xlsx";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function GET(req: NextRequest, ctx: { params: Promise<{ name: string }> }): Promise<Response> {
  const { name } = await ctx.params;
  if (!isReportName(name)) return new Response("Not Found", { status: 404 });

  const user = await getCurrentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const caps = capabilitiesFor(user.role, { canSeePurchasePrice: user.canSeePurchasePrice });
  if (!canSeeReport(name, caps)) return new Response("Forbidden", { status: 403 });

  const q = req.nextUrl.searchParams;
  const format = q.get("format") === "pdf" ? "pdf" : "xlsx";
  const sp = Object.fromEntries(
    (["p", "from", "to", "g", "cur", "tab", "sort", "dir"] as const).map((k) => [k, q.get(k)]),
  ) as Record<"p" | "from" | "to" | "g" | "cur" | "tab" | "sort" | "dir", string | null>;

  const audit = async (payload: Record<string, unknown>) => {
    try {
      await db.auditLog.create({
        data: {
          userId: user.id,
          action: "REPORT_EXPORT",
          entityType: "Report",
          entityId: name,
          payload: { format, ...payload, withPurchase: caps.canSeePurchasePrice },
        },
      });
    } catch (e) {
      console.warn(`[report-export] audit failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  if (format === "pdf") {
    const back = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (v) back.set(k, v);
    await audit({ filters: sp });
    const qs = back.toString();
    return Response.redirect(new URL(`/otchety/pechat/${name}${qs ? `?${qs}` : ""}`, req.nextUrl.origin), 303);
  }

  const locale = await getLocale();
  const doc = gateReport(await loadReportDoc(db, name, sp, caps, locale), caps);
  const bytes = await reportToXlsx(doc, { filters: otchety[locale].sheetFilters, total: otchety[locale].total });
  await audit({ filters: doc.filters, tables: doc.tables.map((t) => t.rows.length) });

  return new Response(new Blob([new Uint8Array(bytes)], { type: XLSX_MIME }), {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="${exportFileName(name, doc.range?.fromISO ?? null, doc.range?.toISO ?? null, "xlsx")}"`,
      "Cache-Control": "no-store",
    },
  });
}
