// Id сборки, которая сейчас отвечает на запросы (src/lib/app-version.ts).
// Тот же id вшит в клиент при build — сравнение показывает, устарел ли клиент.
import { CLIENT_BUILD_ID } from "@/lib/app-version";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { id: CLIENT_BUILD_ID },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}
