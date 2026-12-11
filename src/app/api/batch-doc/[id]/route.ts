// Тендер ТЗ §4.3.1 (T-21) — скачать документ поставки партии.
// ТОЛЬКО те, кто работает с партией: склад (canManageWarehouse — он же их
// прикладывает) и роли с ценой закупки (canSeePurchasePrice: владелец,
// менеджер с допуском). В накладных и инвойсах — цены закупки, поэтому
// менеджер без допуска, партнёр и гость документ не получают даже по прямой
// ссылке. Байты отдаём сами (Blob-URL наружу не
// светим): файл — из того же хранилища, что и фото (Vercel Blob или диск).
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { readStorageBytes } from "@/lib/storage/photo-storage";
import { contentDisposition } from "@/lib/batch-documents";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const caps = await getCapabilities();
  if (!caps.canManageWarehouse && !caps.canSeePurchasePrice) {
    return new Response("forbidden", { status: 403 });
  }
  const { id } = await params;
  const doc = await db.batchDocument.findUnique({
    where: { id },
    select: { url: true, fileName: true, mimeType: true },
  });
  if (!doc) return new Response("not found", { status: 404 });

  let bytes: Buffer | null = null;
  try {
    bytes = await readStorageBytes(doc.url);
  } catch (err) {
    console.error("[batch-doc] read:", err);
    return new Response("upstream error", { status: 502 });
  }
  if (!bytes) return new Response("not found", { status: 404 });

  const mime = doc.mimeType || "application/octet-stream";
  // PDF и фото открываются в браузере; остальное — скачиванием.
  const inline = mime === "application/pdf" || mime.startsWith("image/");
  return new Response(new Uint8Array(bytes) as unknown as BodyInit, {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": contentDisposition(doc.fileName, inline),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
