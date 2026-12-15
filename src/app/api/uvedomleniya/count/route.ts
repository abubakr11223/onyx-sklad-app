// Числа оболочки: непрочитанные уведомления (колокольчик) и бейджи меню
// («ждущая работа»). GET → JSON ShellCounts. Только вошедший пользователь;
// бейджи — по его правам (те же where-хелперы, что у списков).
// Оболочка спрашивает это после загрузки и смены экрана — SSR страниц не
// ждёт этих count() (src/components/shell/useShellCounts.ts).
import { db } from "@/lib/db";
import { capabilitiesForUser } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { loadShellCounts } from "@/lib/nav-badges";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return new Response("unauthorized", { status: 401 });
  const counts = await loadShellCounts(db, { caps: capabilitiesForUser(user), actorId: user.id });
  return Response.json(counts, { headers: { "Cache-Control": "private, no-store" } });
}
