// ТЗ №20 J (§11.2) — «Скачать» текстуру для 3D: ZIP с texture.jpg (оригинал),
// texture_2048.jpg и info.txt, имя `ONX-7K3QD_Travertin-Klassik_280x160.zip`.
// Скачивают партнёр и сотрудники (canDownloadTexture); клиент без входа — нет.
// Скачивание ПАРТНЁРОМ — строка «Интерес: скачал текстуру» в «Заявках» (одна
// открытая на партнёра и архив; повтор лишь освежает её).
//
// На Vercel архив лежит в Blob и отдаётся редиректом на ссылку «скачать» (ответ
// функции ограничен 4,5 МБ, а оригинал больше). На своём сервере — байтами.
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { capabilitiesFor } from "@/lib/permissions";
import { loadTextureZip } from "@/lib/texture-store";
import { notifyPartnerLeadSafe } from "@/lib/partners";
import { recordTextureDownload } from "@/lib/leads";
import { sendMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ code: string }> },
) {
  const { code } = await params;
  const user = await getCurrentUser();
  if (!user) return new Response("login required", { status: 401 });
  const caps = capabilitiesFor(user.role, { canSeePurchasePrice: user.canSeePurchasePrice });
  if (!caps.canDownloadTexture) return new Response("forbidden", { status: 403 });

  const zip = await loadTextureZip(db, code);
  // Текстуры нет или файл пропал из хранилища: не «not found» голым текстом и
  // не оборванное скачивание — назад в карточку с понятной пометкой.
  if (!zip) {
    return new Response(null, {
      status: 303,
      headers: {
        Location: `/k/${encodeURIComponent(code)}?tex=missing#texture`,
        "Cache-Control": "no-store",
      },
    });
  }

  if (user.role === "PARTNER") {
    try {
      // Один открытый интерес на (партнёр, текстура): повторный клик не плодит
      // строки в «Заявках» и сообщения менеджеру.
      const lead = await recordTextureDownload(db, {
        createdById: user.id,
        stoneTypeId: zip.stoneTypeId,
        stoneCode: zip.textureCode,
      });
      // ТЗ №20 L — новый интерес уведомляет закреплённого менеджера партнёра.
      if (lead.created) await notifyPartnerLeadSafe(db, sendMessage, lead.id);
    } catch (err) {
      // Учёт интереса не должен ломать скачивание.
      console.error("[texture] lead:", err);
    }
  }

  if (zip.downloadUrl) {
    return new Response(null, {
      status: 302,
      headers: { Location: zip.downloadUrl, "Cache-Control": "no-store" },
    });
  }
  return new Response(new Uint8Array(zip.bytes!), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${zip.fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
