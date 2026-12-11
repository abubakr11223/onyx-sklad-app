// T-16 (тендер ТЗ §5.2) — двухфакторный вход: код из Telegram.
//
// Поток: пароль верен → у сотрудника включён код (User.twoFactorEnabled или
// обязательная настройка владельца) → создаём LoginCode (хеш, 5 минут, 5
// попыток, одноразовый) → бот присылает 6 цифр → экран «Код из Telegram» →
// только верный код выдаёт сессию (тем же путём, что вход по паролю).
//
// Чистые решения (политика, исход проверки) — без БД, тестируются отдельно.
// Работа с БД принимает `database` параметром (по умолчанию db) — как
// login-throttle.ts, чтобы тесты подменяли её без vi.mock всего модуля.

import { randomInt } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { hashLoginCode, loginCodeMatches } from "@/lib/auth";
import type { Role } from "@/lib/permissions";

/** Срок жизни кода. */
export const LOGIN_CODE_TTL_MS = 5 * 60 * 1000;
/** Попыток ввода на один код. */
export const LOGIN_CODE_MAX_ATTEMPTS = 5;
/** Не чаще одного нового кода в минуту (кнопка «Отправить ещё раз»). */
export const LOGIN_CODE_RESEND_COOLDOWN_MS = 60 * 1000;

// ───────────────────────── Политика владельца (AppConfig) ─────────────────────────

/** AppConfig.key настройки «обязателен ли код». */
export const TWO_FACTOR_POLICY_KEY = "auth.twoFactor.required";

export const TWO_FACTOR_POLICIES = ["off", "owner", "all"] as const;
export type TwoFactorPolicy = (typeof TWO_FACTOR_POLICIES)[number];

export function isTwoFactorPolicy(v: unknown): v is TwoFactorPolicy {
  return typeof v === "string" && (TWO_FACTOR_POLICIES as readonly string[]).includes(v);
}

/** Неизвестное/пустое значение → «off» (поведение до T-16). */
export function parseTwoFactorPolicy(v: string | null | undefined): TwoFactorPolicy {
  return isTwoFactorPolicy(v) ? v : "off";
}

/** Обязателен ли код этой роли по политике владельца. */
export function policyRequiresTwoFactor(policy: TwoFactorPolicy, role: Role | string): boolean {
  if (policy === "all") return true;
  if (policy === "owner") return role === "OWNER";
  return false;
}

/**
 * Что делать после верного пароля:
 *  • "session"      — выдать сессию сразу (кода нет);
 *  • "code"         — отправить код в Telegram, сессию после кода;
 *  • "no_telegram"  — код включён ЯВНО, но Telegram отвязан → вход закрыт
 *    (fail-closed: иначе отвязка Telegram тихо снимала бы защиту);
 *  • "unenforceable"— код обязателен только политикой, а Telegram нет → вход
 *    по паролю (иначе общая галочка заперла бы всех непривязанных), пишется в
 *    журнал; владелец видит таких сотрудников в «Сотрудниках».
 */
export type TwoFactorDecision = "session" | "code" | "no_telegram" | "unenforceable";

export function decideTwoFactor(args: {
  role: Role | string;
  twoFactorEnabled: boolean | null | undefined;
  telegramId: string | null | undefined;
  policy: TwoFactorPolicy;
}): TwoFactorDecision {
  const explicit = args.twoFactorEnabled === true;
  const byPolicy = policyRequiresTwoFactor(args.policy, args.role);
  if (!explicit && !byPolicy) return "session";
  if (args.telegramId) return "code";
  return explicit ? "no_telegram" : "unenforceable";
}

type ConfigDb = Pick<PrismaClient, "appConfig">;

/**
 * Политика из AppConfig. Сбой чтения → «off» с предупреждением: явный
 * User.twoFactorEnabled читается вместе с пользователем и от этой таблицы не
 * зависит, поэтому сбой снимает только «общую галочку», но не личную защиту.
 */
export async function readTwoFactorPolicy(database: ConfigDb = db): Promise<TwoFactorPolicy> {
  try {
    const row = await database.appConfig.findUnique({
      where: { key: TWO_FACTOR_POLICY_KEY },
      select: { value: true },
    });
    return parseTwoFactorPolicy(row?.value);
  } catch (e) {
    console.warn("[two-factor] политика не прочитана — считаем «off»:", e);
    return "off";
  }
}

// ───────────────────────── Код ─────────────────────────

/** 6 цифр из криптостойкого генератора (с ведущими нулями). */
export function generateLoginCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

/** Нормализует ввод: пробелы/дефисы убираются; ровно 6 цифр или null. */
export function normalizeCodeInput(raw: string): string | null {
  const s = raw.replace(/[\s-]/g, "");
  return /^\d{6}$/.test(s) ? s : null;
}

export interface LoginCodeRow {
  attempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
}

export type CodeRowState = "usable" | "expired" | "consumed" | "exhausted";

/** Чистое состояние строки до проверки (порядок: использован → срок → попытки). */
export function codeRowState(row: LoginCodeRow, now: Date): CodeRowState {
  if (row.consumedAt) return "consumed";
  if (now.getTime() >= row.expiresAt.getTime()) return "expired";
  if (row.attempts >= LOGIN_CODE_MAX_ATTEMPTS) return "exhausted";
  return "usable";
}

type CodeDb = Pick<PrismaClient, "loginCode">;

/**
 * Новый код: прежние неиспользованные коды пользователя гасятся (жив только
 * последний — иначе «Отправить ещё раз» удваивал бы окно перебора), строка
 * создаётся, затем хеш пишется с её id. Возвращает id и сам код (код уходит
 * только в Telegram, в БД — хеш).
 */
export async function createLoginCode(
  userId: string,
  now: Date = new Date(),
  database: CodeDb = db,
): Promise<{ id: string; code: string; expiresAt: Date } | null> {
  const code = generateLoginCode();
  const expiresAt = new Date(now.getTime() + LOGIN_CODE_TTL_MS);
  await database.loginCode.updateMany({
    where: { userId, consumedAt: null },
    data: { consumedAt: now },
  });
  const row = await database.loginCode.create({
    data: { userId, codeHash: "", expiresAt },
    select: { id: true },
  });
  const codeHash = await hashLoginCode(row.id, code);
  if (!codeHash) {
    // Секрета нет — код проверить будет нечем; гасим строку (fail-closed).
    await database.loginCode.updateMany({ where: { id: row.id }, data: { consumedAt: now } });
    return null;
  }
  await database.loginCode.update({ where: { id: row.id }, data: { codeHash } });
  return { id: row.id, code, expiresAt };
}

/** Можно ли уже прислать новый код (последний старше минуты). */
export async function canResendLoginCode(
  userId: string,
  now: Date = new Date(),
  database: CodeDb = db,
): Promise<boolean> {
  const last = await database.loginCode.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (!last) return true;
  return now.getTime() - last.createdAt.getTime() >= LOGIN_CODE_RESEND_COOLDOWN_MS;
}

export type CodeCheckResult = "ok" | "wrong" | "expired" | "exhausted" | "consumed" | "notfound";

/**
 * Проверка кода. Гонки закрыты условными UPDATE:
 *  1) попытка засчитывается ДО сравнения и только пока код жив
 *     (`attempts < MAX`, не истёк, не использован) — параллельные запросы не
 *     получат больше MAX сравнений;
 *  2) верный код гасится `consumedAt = now WHERE consumedAt IS NULL` — из двух
 *     одновременных верных вводов сессию получит один.
 */
export async function checkLoginCode(
  args: { loginCodeId: string; userId: string; code: string },
  now: Date = new Date(),
  database: CodeDb = db,
): Promise<CodeCheckResult> {
  const where = { id: args.loginCodeId, userId: args.userId };
  const counted = await database.loginCode.updateMany({
    where: {
      ...where,
      consumedAt: null,
      expiresAt: { gt: now },
      attempts: { lt: LOGIN_CODE_MAX_ATTEMPTS },
    },
    data: { attempts: { increment: 1 } },
  });
  const row = await database.loginCode.findFirst({
    where,
    select: { codeHash: true, attempts: true, expiresAt: true, consumedAt: true },
  });
  if (!row) return "notfound";
  if (counted.count === 0) {
    const st = codeRowState(row, now);
    return st === "usable" ? "exhausted" : st;
  }

  const code = normalizeCodeInput(args.code);
  const match = code !== null && (await loginCodeMatches(args.loginCodeId, code, row.codeHash));
  if (!match) return "wrong";

  const won = await database.loginCode.updateMany({
    where: { ...where, consumedAt: null },
    data: { consumedAt: now },
  });
  return won.count === 1 ? "ok" : "consumed";
}

// ───────────────────────── Включение/выключение ─────────────────────────

export type TwoFactorToggleError = "no_telegram" | "enforced" | "notfound";

/** Чистое правило переключателя: без Telegram не включить, обязательный не выключить. */
export function decideTwoFactorToggle(args: {
  enable: boolean;
  role: Role | string;
  telegramId: string | null | undefined;
  policy: TwoFactorPolicy;
}): { ok: true } | { ok: false; error: TwoFactorToggleError } {
  if (args.enable && !args.telegramId) return { ok: false, error: "no_telegram" };
  if (!args.enable && policyRequiresTwoFactor(args.policy, args.role)) {
    return { ok: false, error: "enforced" };
  }
  return { ok: true };
}

type ToggleDb = Pick<PrismaClient, "user" | "auditLog" | "appConfig" | "$transaction">;

/**
 * Записать User.twoFactorEnabled (+ AuditLog LOGIN_2FA одной транзакцией).
 * Права вызывающего проверяет action (сам себе / владелец) — здесь только
 * правила самого флага.
 */
export async function setTwoFactorEnabled(
  args: { actorId: string; userId: string; enable: boolean },
  database: ToggleDb = db,
): Promise<{ ok: true } | { ok: false; error: TwoFactorToggleError }> {
  const target = await database.user.findUnique({
    where: { id: args.userId },
    select: { id: true, role: true, telegramId: true, twoFactorEnabled: true },
  });
  if (!target) return { ok: false, error: "notfound" };
  const policy = await readTwoFactorPolicy(database);
  const d = decideTwoFactorToggle({
    enable: args.enable,
    role: target.role,
    telegramId: target.telegramId,
    policy,
  });
  if (!d.ok) return d;
  if (target.twoFactorEnabled === args.enable) return { ok: true }; // no-op
  await database.$transaction(async (tx) => {
    await tx.user.update({ where: { id: target.id }, data: { twoFactorEnabled: args.enable } });
    await tx.auditLog.create({
      data: {
        userId: args.actorId,
        action: "LOGIN_2FA",
        entityType: "User",
        entityId: target.id,
        payload: { kind: "toggle", enabled: args.enable, self: args.actorId === target.id },
      },
    });
  });
  return { ok: true };
}

/** Владелец меняет общую политику (AppConfig upsert + AuditLog). */
export async function setTwoFactorPolicy(
  args: { actorId: string; policy: TwoFactorPolicy },
  database: Pick<PrismaClient, "appConfig" | "auditLog" | "$transaction"> = db,
): Promise<void> {
  await database.$transaction(async (tx) => {
    const prev = await tx.appConfig.findUnique({
      where: { key: TWO_FACTOR_POLICY_KEY },
      select: { value: true },
    });
    await tx.appConfig.upsert({
      where: { key: TWO_FACTOR_POLICY_KEY },
      create: { key: TWO_FACTOR_POLICY_KEY, value: args.policy },
      update: { value: args.policy },
    });
    await tx.auditLog.create({
      data: {
        userId: args.actorId,
        action: "LOGIN_2FA",
        entityType: "AppConfig",
        entityId: TWO_FACTOR_POLICY_KEY,
        payload: { kind: "policy", from: parseTwoFactorPolicy(prev?.value), to: args.policy },
      },
    });
  });
}
