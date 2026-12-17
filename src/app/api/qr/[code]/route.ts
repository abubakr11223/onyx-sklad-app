// Правка 45 — «обычный QR»: чистая картинка QR (PNG) кода камня, без этикетки.
// Тот же адрес, что на этикетке (https://<домен>/k/ONX-…), — сотрудник сам
// решает, куда её поставить (печать, макет, сообщение). Доступ — как у печати QR.
import QRCode from "qrcode";
import { getCapabilities } from "@/lib/session";
import { normalizeStoneCode } from "@/lib/stone-code";
import { QR_QUIET_ZONE_MODULES, stoneCodeUrl } from "@/lib/qr";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ code: string }> }) {
  const caps = await getCapabilities();
  if (!caps.canPrintQr) return new Response("forbidden", { status: 403 });
  const { code: raw } = await params;
  const code = normalizeStoneCode(decodeURIComponent(raw), { requirePrefix: true });
  if (!code) return new Response("bad code", { status: 400 });
  const png = await QRCode.toBuffer(stoneCodeUrl(code), {
    type: "png",
    errorCorrectionLevel: "M",
    margin: QR_QUIET_ZONE_MODULES,
    width: 1024,
    color: { dark: "#000000", light: "#ffffff" },
  });
  return new Response(new Uint8Array(png) as unknown as BodyInit, {
    headers: {
      "Content-Type": "image/png",
      "Content-Disposition": `attachment; filename="${code}.png"`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
