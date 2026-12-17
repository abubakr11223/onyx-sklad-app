// п.25/26 — фоновые ИИ-задачи по кнопке сотрудника.
//
//   POST { kind: "texture", target: <код узора/партии> }   — очищенная текстура
//   POST { kind: "interiors", target: <stoneTypeId> }      — ИИ-интерьеры вида
//   GET  ?kind=…&target=…                                  — статус задачи
//
// POST отвечает сразу (202), генерация идёт в after() — страница не ждёт
// модель. Вторая задача, пока идёт первая, не запускается (claimAiJob).
// Права: текстура — canUploadTexture, интерьеры — canUploadInterior (реальная
// сессия, как у серверных действий карточки камня).
import { after } from "next/server";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { capabilitiesForUser } from "@/lib/permissions";
import { claimAiJob, finishAiJob, readAiJob, type AiJobKind } from "@/lib/ai-jobs";

export const dynamic = "force-dynamic";
/** Gemini 3 Pro Image в 4K — до пары минут; after() живёт в пределах maxDuration. */
export const maxDuration = 300;

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

function parseKind(v: unknown): AiJobKind | null {
  return v === "texture" || v === "interiors" ? v : null;
}

async function authorize(kind: AiJobKind): Promise<{ id: string } | Response> {
  const me = await getRealSessionUser();
  if (!me) return json({ error: "login" }, 401);
  const caps = capabilitiesForUser(me);
  const allowed = kind === "texture" ? caps.canUploadTexture : caps.canUploadInterior;
  if (!allowed) return json({ error: "denied" }, 403);
  return { id: me.id };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const kind = parseKind(url.searchParams.get("kind"));
  const target = url.searchParams.get("target")?.trim() ?? "";
  if (!kind || !target) return json({ error: "bad" }, 400);
  const me = await authorize(kind);
  if (me instanceof Response) return me;
  return json({ job: await readAiJob(db, kind, target) });
}

export async function POST(req: Request) {
  let body: { kind?: unknown; target?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad" }, 400);
  }
  const kind = parseKind(body.kind);
  const target = typeof body.target === "string" ? body.target.trim() : "";
  if (!kind || !target || target.length > 64) return json({ error: "bad" }, 400);
  const me = await authorize(kind);
  if (me instanceof Response) return me;

  // Цель должна существовать до того, как тратим деньги.
  if (kind === "interiors") {
    const n = await db.stoneTexture.count({ where: { stoneTypeId: target } });
    if (n === 0) return json({ error: "notexture" }, 409);
  } else {
    const { resolveTextureTarget } = await import("@/lib/texture-store");
    try {
      await resolveTextureTarget(db, target);
    } catch {
      return json({ error: "noTarget" }, 404);
    }
  }

  const startedAt = new Date();
  if (!(await claimAiJob(db, kind, target, startedAt))) {
    return json({ job: await readAiJob(db, kind, target), busy: true }, 409);
  }

  after(async () => {
    const { runTextureJob, runInteriorsJob } = await import("@/lib/ai-runners");
    let result: Awaited<ReturnType<typeof runTextureJob>>;
    try {
      result =
        kind === "texture"
          ? await runTextureJob(db, { code: target, actorId: me.id })
          : await runInteriorsJob(db, { stoneTypeId: target });
    } catch (err) {
      console.error(`[api/ai/job] ${kind} ${target}:`, err);
      result = { ok: false, error: err instanceof Error ? err.message : "failed" };
    }
    await finishAiJob(db, kind, target, result, startedAt).catch((err) =>
      console.error("[api/ai/job] finish:", err),
    );
  });

  return json({ job: await readAiJob(db, kind, target) }, 202);
}
