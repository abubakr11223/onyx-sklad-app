// Omborda saqlangan kunlik zaxirani yuklab olish — FAQAT egaga (OWNER).
//
// Fayl yopiq (private) omborda turadi, to'g'ridan-to'g'ri havolasi yo'q:
// baytlar shu route orqali, sessiya tekshirilgandan keyin oqib o'tadi.
// Har bir yuklab olish jurnalga tushadi (butun baza — iz qolsin).
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { isBackupName, readBackup } from "@/lib/backup-storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ name: string }> },
): Promise<Response> {
  const me = await getRealSessionUser();
  if (!me || me.role !== "OWNER") {
    return new Response("forbidden", { status: 403 });
  }
  const { name } = await params;
  if (!isBackupName(name)) return new Response("not found", { status: 404 });

  let file: Awaited<ReturnType<typeof readBackup>>;
  try {
    file = await readBackup(name);
  } catch (e) {
    console.error(
      `[backups] o'qib bo'lmadi: ${e instanceof Error ? e.message : String(e)}`,
    );
    return new Response("storage error", { status: 502 });
  }
  if (!file) return new Response("not found", { status: 404 });

  try {
    await db.auditLog.create({
      data: {
        userId: me.id,
        action: "EXPORT",
        entityType: "Backup",
        entityId: name,
        payload: { source: "storage", bytes: file.size },
      },
    });
  } catch (e) {
    console.warn(
      `[backups] jurnal yozuvi qo'shilmadi: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/octet-stream",
    "Content-Disposition": `attachment; filename="${name}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (file.size !== null) headers["Content-Length"] = String(file.size);
  return new Response(file.body as BodyInit, { status: 200, headers });
}
