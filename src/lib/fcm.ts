// Push на телефоны через Firebase Cloud Messaging (HTTP v1) — Android и iOS.
//
// Ключи — ТОЛЬКО из переменных окружения, в коде и репозитории их нет:
//   • FCM_SERVICE_ACCOUNT_JSON — JSON сервисного аккаунта Firebase целиком, или
//   • FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY.
// Нет ключей — push тихо пропускается (одна строка в лог за процесс).
//
// Без зависимостей: JWT сервисного аккаунта (RS256) подписывает node:crypto,
// токен доступа живёт час и кешируется в памяти процесса.

import { createSign } from "node:crypto";

export interface FcmConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

type Env = Record<string, string | undefined>;

/** «\n» из однострочной переменной окружения → настоящие переносы. */
function pem(raw: string): string {
  return raw.includes("\\n") ? raw.replace(/\\n/g, "\n") : raw;
}

/** Ключи FCM из окружения или null (push выключен). Мусор — тоже null. */
export function fcmConfigFromEnv(env: Env = process.env): FcmConfig | null {
  const json = env.FCM_SERVICE_ACCOUNT_JSON?.trim();
  if (json) {
    try {
      const o = JSON.parse(json) as { project_id?: unknown; client_email?: unknown; private_key?: unknown };
      if (typeof o.project_id === "string" && typeof o.client_email === "string" && typeof o.private_key === "string") {
        return { projectId: o.project_id, clientEmail: o.client_email, privateKey: pem(o.private_key) };
      }
    } catch {
      // ниже — запасной вариант из трёх переменных
    }
  }
  const projectId = env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = env.FIREBASE_PRIVATE_KEY?.trim();
  if (projectId && clientEmail && privateKey) return { projectId, clientEmail, privateKey: pem(privateKey) };
  return null;
}

const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

/** JWT сервисного аккаунта для обмена на токен доступа (RS256). */
export function signServiceJwt(cfg: FcmConfig, nowSec: number): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({ iss: cfg.clientEmail, scope: SCOPE, aud: TOKEN_URL, iat: nowSec, exp: nowSec + 3600 }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${b64url(signer.sign(cfg.privateKey))}`;
}

export interface FcmDeps {
  fetch?: typeof fetch;
  /** Миллисекунды «сейчас» (тесты). */
  now?: () => number;
}

let cached: { key: string; token: string; expiresAt: number } | null = null;

/** Сбросить кеш токена (тесты). */
export function resetFcmTokenCache(): void {
  cached = null;
}

/** Токен доступа OAuth2 (кеш до истечения минус минута). */
export async function fcmAccessToken(cfg: FcmConfig, deps: FcmDeps = {}): Promise<string> {
  const doFetch = deps.fetch ?? fetch;
  const now = (deps.now ?? Date.now)();
  const key = `${cfg.projectId}|${cfg.clientEmail}`;
  if (cached && cached.key === key && cached.expiresAt - 60_000 > now) return cached.token;
  const res = await doFetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: signServiceJwt(cfg, Math.floor(now / 1000)),
    }).toString(),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!res.ok || !body.access_token) throw new Error(`FCM OAuth: HTTP ${res.status}`);
  cached = { key, token: body.access_token, expiresAt: now + (body.expires_in ?? 3600) * 1000 };
  return body.access_token;
}

/**
 * «Сырой» токен APNs (64 hex) — его выдаёт iOS-сборка без Firebase. FCM такой
 * токен не принимает: пропускаем, не удаляя (после сборки с Firebase телефон
 * пришлёт настоящий FCM-токен).
 */
export function isRawApnsToken(token: string): boolean {
  return /^[0-9A-Fa-f]{64}$/.test(token);
}

export interface PushMessage {
  token: string;
  title: string;
  body: string;
  /** Только строки (ограничение FCM): href, id уведомления… */
  data: Record<string, string>;
}

export type FcmSendResult = { ok: true } | { ok: false; invalidToken: boolean; error: string };

interface FcmError {
  error?: { status?: string; message?: string; details?: { errorCode?: string }[] };
}

/** Ответ FCM означает «этого токена больше нет / он не наш»? */
export function isInvalidTokenError(httpStatus: number, e: FcmError): boolean {
  const codes = (e.error?.details ?? []).map((d) => d.errorCode);
  if (codes.includes("UNREGISTERED") || codes.includes("SENDER_ID_MISMATCH")) return true;
  if (httpStatus === 404 || e.error?.status === "NOT_FOUND") return true;
  // Сообщение у нас одно и то же — INVALID_ARGUMENT про токен значит битый токен.
  return e.error?.status === "INVALID_ARGUMENT" && /registration token/i.test(e.error?.message ?? "");
}

/** Отправить одно сообщение. Сеть/HTTP-ошибка — результат, не исключение. */
export async function sendFcmMessage(cfg: FcmConfig, msg: PushMessage, deps: FcmDeps = {}): Promise<FcmSendResult> {
  const doFetch = deps.fetch ?? fetch;
  try {
    const access = await fcmAccessToken(cfg, deps);
    const res = await doFetch(
      `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/messages:send`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            token: msg.token,
            notification: { title: msg.title, body: msg.body },
            data: msg.data,
            android: { priority: "HIGH", notification: { sound: "default" } },
            apns: { payload: { aps: { sound: "default" } } },
          },
        }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (res.ok) return { ok: true };
    const e = (await res.json().catch(() => ({}))) as FcmError;
    return {
      ok: false,
      invalidToken: isInvalidTokenError(res.status, e),
      error: `HTTP ${res.status} ${e.error?.status ?? ""}`.trim(),
    };
  } catch (e) {
    return { ok: false, invalidToken: false, error: e instanceof Error ? e.message : String(e) };
  }
}
