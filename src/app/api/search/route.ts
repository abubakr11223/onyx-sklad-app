// Yagona qidiruv API (navbar'dagi «Qidiruv» oynasi). GET ?q= — JSON.
// Route handler (server action emas): har harf terilganda eski so'rov
// AbortController bilan bekor qilinadi, action'lar esa navbat bilan ketadi.
// Faqat xodimlar (QR_ROLES) — hamkor va sessiyasiz → 401/403. Huquqlar
// runGlobalSearch ichida (klientlar, sotuvlar, narx, aniq qoldiq).
import { db } from "@/lib/db";
import { runGlobalSearch } from "@/lib/global-search";
import { QR_ROLES } from "@/lib/hubs";
import { capabilitiesFor } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

const MAX_QUERY = 80;

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("unauthorized", { status: 401 });
  if (!QR_ROLES.includes(user.role)) return new Response("forbidden", { status: 403 });
  const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, MAX_QUERY);
  const caps = capabilitiesFor(user.role, { canSeePurchasePrice: user.canSeePurchasePrice });
  const result = await runGlobalSearch(db, q, caps, user.id, await getLocale());
  return Response.json(result, { headers: { "Cache-Control": "private, no-store" } });
}
