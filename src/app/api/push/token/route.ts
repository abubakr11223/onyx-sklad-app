// Push: телефон с приложением Onyx сообщает свой FCM-токен (POST) или
// просит забыть его (DELETE). Только вошедший человек, только со своей
// страницы (как server actions). Токен запоминается и в httpOnly-cookie —
// выход из аккаунта по ней удаляет строку (src/app/login/actions.ts).
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import {
  PUSH_COOKIE,
  PUSH_COOKIE_MAX_AGE,
  forgetDeviceToken,
  parseDeviceTokenBody,
  saveDeviceToken,
} from "@/lib/device-tokens";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // WebView не всегда шлёт Origin на same-origin fetch
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

async function readJson(req: Request): Promise<unknown> {
  if (!(req.headers.get("content-type") ?? "").includes("application/json")) return null;
  return req.json().catch(() => null);
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ ok: false }, 403);
  const user = await getCurrentUser();
  if (!user) return json({ ok: false }, 401);
  const body = parseDeviceTokenBody(await readJson(req));
  if (!body) return json({ ok: false }, 400);
  await saveDeviceToken(db, { userId: user.id, token: body.token, platform: body.platform });
  (await cookies()).set(PUSH_COOKIE, body.token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: PUSH_COOKIE_MAX_AGE,
  });
  return json({ ok: true });
}

export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return json({ ok: false }, 403);
  const user = await getCurrentUser();
  if (!user) return json({ ok: false }, 401);
  const store = await cookies();
  const raw = (await readJson(req)) as { token?: unknown } | null;
  const token = typeof raw?.token === "string" ? raw.token : (store.get(PUSH_COOKIE)?.value ?? "");
  await forgetDeviceToken(db, token, user.id);
  store.delete(PUSH_COOKIE);
  return json({ ok: true });
}
