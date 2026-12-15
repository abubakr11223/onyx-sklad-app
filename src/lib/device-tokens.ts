// Телефоны с приложением Onyx: сохранить FCM-токен за вошедшим человеком и
// забыть его при выходе. Токен один на установку приложения: если на этом
// телефоне вошёл другой человек, строка переходит к нему (upsert по token).

import type { PrismaClient } from "@prisma/client";

/** Cookie с токеном этого телефона — выход из аккаунта по нему удаляет строку. */
export const PUSH_COOKIE = "onyx_push";
export const PUSH_COOKIE_MAX_AGE = 365 * 24 * 60 * 60;

export const DEVICE_PLATFORMS = ["android", "ios"] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

/** Тело запроса → токен и платформа, или null (мусор). */
export function parseDeviceTokenBody(raw: unknown): { token: string; platform: DevicePlatform } | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as { token?: unknown; platform?: unknown };
  const token = typeof o.token === "string" ? o.token.trim() : "";
  const platform = o.platform;
  // FCM/APNs-токены: буквы, цифры, «:_-.»; 20…4096 символов.
  if (token.length < 20 || token.length > 4096 || !/^[A-Za-z0-9:_\-.]+$/.test(token)) return null;
  if (platform !== "android" && platform !== "ios") return null;
  return { token, platform };
}

type Db = Pick<PrismaClient, "deviceToken">;

export async function saveDeviceToken(
  db: Db,
  args: { userId: string; token: string; platform: DevicePlatform; now?: Date },
): Promise<void> {
  const now = args.now ?? new Date();
  await db.deviceToken.upsert({
    where: { token: args.token },
    create: { userId: args.userId, token: args.token, platform: args.platform, lastSeenAt: now },
    update: { userId: args.userId, platform: args.platform, lastSeenAt: now },
  });
}

/** Забыть токен (выход). userId — только свой; без него — по токену (cookie этого телефона). */
export async function forgetDeviceToken(db: Db, token: string, userId?: string): Promise<number> {
  if (!token) return 0;
  const res = await db.deviceToken.deleteMany({ where: userId ? { token, userId } : { token } });
  return res.count;
}
