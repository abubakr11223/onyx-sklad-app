// Push на телефоны для уведомлений приложения (src/lib/notifications.ts).
//
// Кому: тем, кому только что записано уведомление (повтор по dedupeKey строк
// не создаёт — значит, и push не уходит повторно). Куда: все телефоны
// человека (DeviceToken). Текст — тот же, что в колокольчике, на языке
// человека; нажатие открывает href уведомления.
//
// Никогда не бросает. Нет ключей FCM — тихо пропускает (лог один раз).
// Ответ FCM «токен недействителен» — токен удаляется.

import type { Locale } from "@/lib/i18n/locale";
import { userLocale } from "@/lib/i18n/locale";
import {
  fcmConfigFromEnv,
  isRawApnsToken,
  sendFcmMessage,
  type FcmConfig,
  type FcmDeps,
  type FcmSendResult,
  type PushMessage,
} from "@/lib/fcm";
import { renderNotification, type CreatedNotification, type NotifyInput } from "@/lib/notifications";

export const PUSH_TITLE = "Onyx";

export interface PushTokenRow {
  token: string;
  platform: string;
  userId: string;
  user: { locale: string | null };
}

export interface PushDb {
  deviceToken: {
    findMany(args: {
      where: { userId: { in: string[] } };
      select: { token: true; platform: true; userId: true; user: { select: { locale: true } } };
    }): Promise<PushTokenRow[]>;
    deleteMany(args: { where: { token: { in: string[] } } }): Promise<{ count: number }>;
  };
}

export interface PushDeps extends FcmDeps {
  /** Ключи FCM; по умолчанию — из окружения. null — push выключен. */
  config?: FcmConfig | null;
  send?: (cfg: FcmConfig, msg: PushMessage) => Promise<FcmSendResult>;
}

export interface PushStats {
  sent: number;
  failed: number;
  removed: number;
  skipped: number;
}

const logged = new Set<string>();
function logOnce(key: string, msg: string): void {
  if (logged.has(key)) return;
  logged.add(key);
  console.info(`[push] ${msg}`);
}

/** Сбросить «уже писали в лог» (тесты). */
export function resetPushLog(): void {
  logged.clear();
}

/** Ключи FCM заданы? (без них push не планируется вовсе) */
export function pushConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return fcmConfigFromEnv(env) != null;
}

/** Push для только что записанных уведомлений. */
export async function pushNotifications(
  db: PushDb,
  created: readonly CreatedNotification[],
  input: NotifyInput,
  deps: PushDeps = {},
): Promise<PushStats> {
  const stats: PushStats = { sent: 0, failed: 0, removed: 0, skipped: 0 };
  if (created.length === 0) return stats;
  const cfg = deps.config === undefined ? fcmConfigFromEnv() : deps.config;
  if (!cfg) {
    logOnce("unconfigured", "FCM не настроен (FCM_SERVICE_ACCOUNT_JSON / FIREBASE_*) — push пропущен");
    return stats;
  }
  try {
    const idByUser = new Map(created.map((c) => [c.userId, c.id]));
    const rows = await db.deviceToken.findMany({
      where: { userId: { in: [...idByUser.keys()] } },
      select: { token: true, platform: true, userId: true, user: { select: { locale: true } } },
    });
    const send = deps.send ?? ((c: FcmConfig, m: PushMessage) => sendFcmMessage(c, m, deps));
    const texts = new Map<Locale, string>();
    const textFor = (locale: Locale) => {
      let t = texts.get(locale);
      if (t == null) {
        t = renderNotification({ kind: input.kind, params: input.params }, locale);
        texts.set(locale, t);
      }
      return t;
    };
    const invalid: string[] = [];
    await Promise.all(
      rows.map(async (r) => {
        if (isRawApnsToken(r.token)) {
          stats.skipped += 1;
          logOnce("apns", "iOS-токен без Firebase (сборка без GoogleService-Info.plist) — пропущен");
          return;
        }
        const res = await send(cfg, {
          token: r.token,
          title: PUSH_TITLE,
          body: textFor(userLocale({ locale: r.user.locale as Locale | null })),
          data: { href: input.href ?? "/uvedomleniya", notificationId: idByUser.get(r.userId) ?? "" },
        });
        if (res.ok) stats.sent += 1;
        else {
          stats.failed += 1;
          if (res.invalidToken) invalid.push(r.token);
          else console.warn(`[push] ${input.kind}: ${res.error}`);
        }
      }),
    );
    if (invalid.length > 0) {
      stats.removed = (await db.deviceToken.deleteMany({ where: { token: { in: invalid } } })).count;
    }
  } catch (e) {
    console.warn(`[push] ${input.kind} не отправлено:`, e);
  }
  return stats;
}
