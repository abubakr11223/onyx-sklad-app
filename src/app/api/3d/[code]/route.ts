// Правка 8 (ИТОГ) — «Скачать для 3D»: ZIP <Камень>_D.jpg + <Камень>_G.jpg +
// info.txt с размерами плит (src/lib/stone-3d.ts). Код — любой: вид, партия,
// узор, плита, бой. Скачивают сотрудники и партнёр (canDownloadTexture), как и
// текстуру; клиент без входа — нет. В архиве нет остатков и цен.
//
// Скачивание ПАРТНЁРОМ — та же строка «Интерес: скачал текстуру» в «Заявках»,
// что у /api/texture (одна открытая на партнёра и код).
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { capabilitiesForUser } from "@/lib/permissions";
import { loadStone3dZip } from "@/lib/stone-3d";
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
  const caps = capabilitiesForUser(user);
  if (!caps.canDownloadTexture) return new Response("forbidden", { status: 403 });

  const partner = caps.requestsRouteToManager;
  const res = await loadStone3dZip(db, code, partner ? "partner" : "staff");
  if (!res.ok) {
    // Нет фото (или камень не найден): назад в карточку с понятной пометкой,
    // а не голый текст и не оборванное скачивание.
    return new Response(null, {
      status: 303,
      headers: {
        Location: `/k/${encodeURIComponent(code)}?tex=missing#texture`,
        "Cache-Control": "no-store",
      },
    });
  }
  const zip = res.zip;

  if (partner) {
    try {
      const lead = await recordTextureDownload(db, {
        createdById: user.id,
        stoneTypeId: zip.stoneTypeId,
        stoneCode: zip.code,
      });
      if (lead.created) await notifyPartnerLeadSafe(db, sendMessage, lead.id);
    } catch (err) {
      // Учёт интереса не должен ломать скачивание.
      console.error("[3d] lead:", err);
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
