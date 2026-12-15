"use server";

// Login/logout server-action'lari (Part 1). Parol to'g'ri bo'lsa — imzolangan
// cookie o'rnatiladi va `next` ga qaytariladi (faqat ichki, same-site yo'l).
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  COOKIE_NAME,
  SESSION_COOKIE,
  TWO_FACTOR_COOKIE,
  signSessionToken,
  signToken,
  signTwoFactorToken,
  verifyPassword,
  verifyTwoFactorToken,
} from "@/lib/auth";
import { db } from "@/lib/db";
import { verifyUserPassword } from "@/lib/password";
import { normalizeEmail } from "@/lib/accounts";
import { LOCALE_COOKIE, LOCALE_COOKIE_OPTIONS, userLocale } from "@/lib/i18n/locale";
import {
  clearLoginFailures,
  isLoginBlocked,
  pruneOldLoginAttempts,
  recordLoginFailure,
} from "@/lib/login-throttle";
import { safeLocalPath } from "@/lib/safe-path";
import { PUSH_COOKIE, forgetDeviceToken } from "@/lib/device-tokens";
import { sendMessage } from "@/lib/telegram";
import {
  canResendLoginCode,
  checkLoginCode,
  createLoginCode,
  decideTwoFactor,
  readTwoFactorPolicy,
} from "@/lib/two-factor";
import twoFactorDict from "@/i18n/two-factor";
import type { Locale } from "@/lib/i18n/locale";

const THIRTY_DAYS = 60 * 60 * 24 * 30;

/**
 * Timing-oracle himoyasi: foydalanuvchi TOPILMAGANDA ham bitta PBKDF2 tekshiruvi
 * yuritiladi (bu doimiy hash ustida), shunda «login yo'q» yo'li «parol noto'g'ri»
 * yo'li bilan taxminan bir xil vaqt oladi — email mavjudligini vaqt orqali aniqlab
 * bo'lmaydi. Bu — real hisob EMAS, faqat throwaway satr xeshi (hech qachon mos
 * kelmaydi). Format: pbkdf2$100000$<saltB64>$<hashB64> (password.ts bilan bir xil).
 */
const DUMMY_PASSWORD_HASH =
  "pbkdf2$100000$jih/k+dr4aFCwtfkuR9zZg==$0+HV9lG7i0mmYKpsBnu1DeXOF8HkVMwKWyqhrfrO2pE=";

/**
 * `next`'ni faqat ichki (same-site) yo'lga cheklaydi — umumiy `safeLocalPath`
 * (`//evil.com`, `/\evil.com`, `%5C`, boshqaruv belgilari → `/`). /login
 * sahifasi (allaqachon kirgan foydalanuvchi) ham aynan shu funksiyani ishlatadi.
 */
function sanitizeNext(raw: string): string {
  return safeLocalPath(raw, "/");
}

/**
 * Аудит 2026-08-10 — адрес клиента для троттлинга. За прокси (Vercel/Caddy)
 * реальный адрес приходит в `x-forwarded-for`; берём ПЕРВЫЙ элемент — его
 * ставит прокси, остальные может подделать клиент. Адреса нет → "" (тогда
 * ip-область просто не применяется, email-область остаётся).
 *
 * ⚠️ В URL/лог адрес не попадает — только ключ строки в таблице троттлинга.
 */
async function clientIp(): Promise<string> {
  try {
    const h = await headers();
    const xff = h.get("x-forwarded-for") ?? "";
    const first = xff.split(",")[0]?.trim() ?? "";
    if (first) return first.slice(0, 64);
    return (h.get("x-real-ip") ?? "").trim().slice(0, 64);
  } catch {
    return "";
  }
}

export async function login(formData: FormData): Promise<void> {
  const password = String(formData.get("password") ?? "");
  const next = sanitizeNext(String(formData.get("next") ?? "/"));

  if (!verifyPassword(password)) {
    redirect(`/login?error=1&next=${encodeURIComponent(next)}`);
  }

  const token = await signToken();
  const store = await cookies();
  store.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: THIRTY_DAYS,
  });

  redirect(next);
}

export async function logout(): Promise<void> {
  const store = await cookies();
  await forgetThisDevice(store);
  store.delete(COOKIE_NAME);
  redirect("/");
}

// ───────────────────────── OWN-03: haqiqiy login (email + parol) ─────────────────────────

const SESSION_COOKIE_OPTS = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  secure: process.env.NODE_ENV === "production",
  maxAge: THIRTY_DAYS,
};

/**
 * Email + parol bo'yicha haqiqiy login. Muvaffaqiyatda — imzolangan `onyx_session`
 * cookie'si (getCurrentUser demo-roldan ustun qo'yadi) va `next`ga qaytish.
 *
 * ⚠️ XAVFSIZLIK: xato DOIM generic (`error=login`) — qaysi biri (login/parol)
 * noto'g'ri ekani OSHKOR ETILMAYDI (user-enumeration'dan himoya). passwordHash
 * null bo'lgan (masalan, faqat Telegram) foydalanuvchi PAROL bilan kira olmaydi.
 */
export async function loginWithPassword(formData: FormData): Promise<void> {
  const email = normalizeEmail(String(formData.get("email") ?? ""));
  const password = String(formData.get("password") ?? "");
  const next = sanitizeNext(String(formData.get("next") ?? "/"));

  const ip = await clientIp();

  const fail = (): never =>
    redirect(`/login?error=login&next=${encodeURIComponent(next)}`);

  if (!email || !password) return fail();

  // ─── Аудит 2026-08-10: троттлинг ДО хеширования ───────────────────────────
  // Проверка стоит один индексный SELECT; PBKDF2 — 100k итераций. Порядок
  // важен: отклонив здесь, мы не даём перебору жечь CPU функции.
  const now = new Date();
  const [emailBlock, ipBlock] = await Promise.all([
    isLoginBlocked("email", email, now),
    ip ? isLoginBlocked("ip", ip, now) : Promise.resolve({ blocked: false, retryAfterMs: 0 }),
  ]);
  if (emailBlock.blocked || ipBlock.blocked) {
    // Отдельный код ошибки: пользователю нужно знать, что дело во времени, а не
    // в пароле — иначе он будет менять пароль, который на самом деле верен.
    redirect(`/login?error=throttled&next=${encodeURIComponent(next)}`);
  }

  // Таблица не должна расти вечно — ленивая чистка «в фоне» (как webhook receipt).
  void pruneOldLoginAttempts(now);

  const noteFailure = async (): Promise<never> => {
    await Promise.all([
      recordLoginFailure("email", email, now),
      ip ? recordLoginFailure("ip", ip, now) : Promise.resolve(),
    ]);
    return fail();
  };

  const user = await db.user.findFirst({
    where: { email, isActive: true },
    select: {
      id: true,
      passwordHash: true,
      tokenVersion: true,
      locale: true,
      role: true,
      twoFactorEnabled: true,
      telegramId: true,
    },
  });
  // Foydalanuvchi yo'q → DUMMY xesh ustida bitta verify yuritamiz (timing-oracle
  // himoyasi), so'ng generic xato. Bu «parol noto'g'ri» yo'li bilan vaqtni tenglashtiradi.
  if (!user) {
    await verifyUserPassword(password, DUMMY_PASSWORD_HASH);
    return noteFailure();
  }
  // Аудит ТЗ №7 #22 — passwordHash null (Telegram-only akkaunt) branch раньше
  // возвращал fail БЕЗ вызова verifyUserPassword — network-наблюдатель мог по
  // разнице времени (≈100k PBKDF2 vs мгновенно) распознать «есть Telegram-only
  // юзер с таким email». Теперь и здесь прогоняем один DUMMY_PASSWORD_HASH, чтобы
  // все три branch (not-found / password-account / null-hash) имели одинаковую
  // PBKDF2-стоимость.
  if (user.passwordHash === null) {
    await verifyUserPassword(password, DUMMY_PASSWORD_HASH);
    return noteFailure();
  }
  if (!(await verifyUserPassword(password, user.passwordHash))) {
    return noteFailure();
  }

  // ─── T-16: второй шаг — код из Telegram ──────────────────────────────────
  // Пароль верен. Если у сотрудника включён код (личная галочка или общая
  // настройка владельца) — сессию НЕ выдаём: шлём код, ставим «полувход»
  // onyx_2fa и ведём на экран «Код из Telegram». Счётчики троттлинга при этом
  // НЕ снимаем: их снимет только верный код (иначе знание пароля обнуляло бы
  // ограничение на перебор кода).
  const decision = decideTwoFactor({
    role: user.role,
    twoFactorEnabled: user.twoFactorEnabled,
    telegramId: user.telegramId,
    policy: await readTwoFactorPolicy(),
  });
  if (decision === "no_telegram") {
    await audit2fa(user.id, { result: "no_telegram" });
    redirect(`/login?error=no_telegram&next=${encodeURIComponent(next)}`);
  }
  if (decision === "code" && user.telegramId) {
    const sent = await sendLoginCode(user.id, user.telegramId, userLocale(user), now);
    if (!sent) {
      redirect(`/login?error=code_send&next=${encodeURIComponent(next)}`);
    }
    redirect(`/login?step=code&next=${encodeURIComponent(next)}`);
  }
  if (decision === "unenforceable") {
    await audit2fa(user.id, { result: "skipped_no_telegram" });
  }

  await issueSession(user, next, [
    clearLoginFailures("email", email),
    ip ? clearLoginFailures("ip", ip) : Promise.resolve(),
  ]);
}

/**
 * Выдать сессию (общая часть пароля и кода). `clear` — снятие счётчиков
 * троттлинга: успех снимает их, иначе сотрудник, вспомнивший пароль с 9-й
 * попытки, остался бы заблокированным до конца окна.
 */
async function issueSession(
  user: { id: string; tokenVersion: number; locale?: Locale | null },
  next: string,
  clear: Promise<void>[],
): Promise<never> {
  // Аудит ТЗ №7 #9 — session-токен несёт actual tokenVersion, чтобы «logout everywhere»
  // (инкремент версии) отсекал старые cookie'и в session.ts (сверка с DB).
  const token = await signSessionToken(user.id, user.tokenVersion);
  if (!token) redirect(`/login?error=login&next=${encodeURIComponent(next)}`); // fail-closed

  await Promise.all(clear);

  const store = await cookies();
  store.set(SESSION_COOKIE, token, SESSION_COOKIE_OPTS);
  // Язык из профиля: новое устройство сразу открывается на языке сотрудника.
  store.set(LOCALE_COOKIE, userLocale(user), LOCALE_COOKIE_OPTIONS);
  redirect(next);
}

/** AuditLog LOGIN_2FA — best-effort: сбой журнала не ломает вход. */
async function audit2fa(
  userId: string,
  payload: Record<string, string | number | boolean | null>,
): Promise<void> {
  try {
    await db.auditLog.create({
      data: { userId, action: "LOGIN_2FA", entityType: "User", entityId: userId, payload },
    });
  } catch (e) {
    console.warn("[login] журнал LOGIN_2FA не записан:", e);
  }
}

/**
 * Создаёт код, отправляет его ботом и ставит cookie «полувхода». false — код
 * не ушёл (бот недоступен / нет секрета): вход не продолжается (fail-closed —
 * пропустить второй шаг из-за сбоя бота значило бы отключить защиту).
 */
async function sendLoginCode(
  userId: string,
  telegramId: string,
  locale: Locale,
  now: Date,
): Promise<boolean> {
  let created: Awaited<ReturnType<typeof createLoginCode>>;
  try {
    created = await createLoginCode(userId, now);
  } catch (e) {
    console.error("[login] LoginCode не создан:", e);
    return false;
  }
  if (!created) return false;
  const res = await sendMessage(telegramId, twoFactorDict[locale].tgMessage(created.code));
  if (!res.ok) {
    await audit2fa(userId, { result: "send_failed", loginCodeId: created.id });
    return false;
  }
  const token = await signTwoFactorToken(userId, created.id, created.expiresAt.getTime());
  if (!token) return false;
  const store = await cookies();
  store.set(TWO_FACTOR_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: Math.ceil((created.expiresAt.getTime() - now.getTime()) / 1000),
  });
  await audit2fa(userId, { result: "sent", loginCodeId: created.id });
  return true;
}

/** Полувход из cookie + сотрудник (активный). null — шага нет/устарел. */
async function pendingTwoFactor(now: Date) {
  const store = await cookies();
  const raw = store.get(TWO_FACTOR_COOKIE)?.value ?? "";
  const res = await verifyTwoFactorToken(raw, now.getTime());
  if (!res.ok) return null;
  const user = await db.user.findFirst({
    where: { id: res.userId, isActive: true },
    select: { id: true, email: true, tokenVersion: true, locale: true, telegramId: true },
  });
  if (!user) return null;
  return { ...res, user };
}

/**
 * T-16 — второй шаг: проверка кода. Троттлинг общий с паролем (те же ключи
 * email/ip): неверный код — такая же неудача входа, как неверный пароль.
 */
export async function verifyLoginCode(formData: FormData): Promise<void> {
  const next = sanitizeNext(String(formData.get("next") ?? "/"));
  const code = String(formData.get("code") ?? "");
  const now = new Date();
  const ip = await clientIp();
  const q = `next=${encodeURIComponent(next)}`;

  const pending = await pendingTwoFactor(now);
  if (!pending) {
    (await cookies()).delete(TWO_FACTOR_COOKIE);
    redirect(`/login?error=code_expired&${q}`);
  }
  const email = pending.user.email ?? `id:${pending.user.id}`;

  const [emailBlock, ipBlock] = await Promise.all([
    isLoginBlocked("email", email, now),
    ip ? isLoginBlocked("ip", ip, now) : Promise.resolve({ blocked: false, retryAfterMs: 0 }),
  ]);
  if (emailBlock.blocked || ipBlock.blocked) {
    (await cookies()).delete(TWO_FACTOR_COOKIE);
    redirect(`/login?error=throttled&${q}`);
  }

  const result = await checkLoginCode(
    { loginCodeId: pending.loginCodeId, userId: pending.user.id, code },
    now,
  );
  if (result === "ok") {
    await audit2fa(pending.user.id, { result: "ok", loginCodeId: pending.loginCodeId });
    (await cookies()).delete(TWO_FACTOR_COOKIE);
    await issueSession(pending.user, next, [
      clearLoginFailures("email", email),
      ip ? clearLoginFailures("ip", ip) : Promise.resolve(),
    ]);
  }

  await Promise.all([
    recordLoginFailure("email", email, now),
    ip ? recordLoginFailure("ip", ip, now) : Promise.resolve(),
  ]);
  await audit2fa(pending.user.id, { result, loginCodeId: pending.loginCodeId });
  if (result === "wrong") redirect(`/login?step=code&error=code&${q}`);
  (await cookies()).delete(TWO_FACTOR_COOKIE);
  redirect(`/login?error=code_expired&${q}`);
}

/** «Отправить код ещё раз» — не чаще раза в минуту; прежний код гаснет. */
export async function resendLoginCode(formData: FormData): Promise<void> {
  const next = sanitizeNext(String(formData.get("next") ?? "/"));
  const q = `next=${encodeURIComponent(next)}`;
  const now = new Date();
  const pending = await pendingTwoFactor(now);
  if (!pending || !pending.user.telegramId) {
    (await cookies()).delete(TWO_FACTOR_COOKIE);
    redirect(`/login?error=code_expired&${q}`);
  }
  if (!(await canResendLoginCode(pending.user.id, now))) {
    redirect(`/login?step=code&error=resend_wait&${q}`);
  }
  const sent = await sendLoginCode(
    pending.user.id,
    pending.user.telegramId,
    userLocale(pending.user),
    now,
  );
  if (!sent) redirect(`/login?step=code&error=code_send&${q}`);
  redirect(`/login?step=code&ok=resent&${q}`);
}

/** «Войти с другим логином» — сбросить полувход. */
export async function cancelLoginCode(): Promise<void> {
  (await cookies()).delete(TWO_FACTOR_COOKIE);
  redirect("/login");
}

/** Haqiqiy sessiyadan chiqish — `onyx_session` cookie'sini tozalaydi. */
export async function logoutSession(): Promise<void> {
  const store = await cookies();
  await forgetThisDevice(store);
  store.delete(SESSION_COOKIE);
  redirect("/login");
}

/**
 * Выход: push на этот телефон больше не идёт — токен из cookie забывается.
 * Сбой базы выход не ломает.
 */
async function forgetThisDevice(store: Awaited<ReturnType<typeof cookies>>): Promise<void> {
  const token = store.get(PUSH_COOKIE)?.value;
  if (!token) return;
  try {
    await forgetDeviceToken(db, token);
  } catch (e) {
    console.warn("[logout] токен push не удалён:", e);
  }
  store.delete(PUSH_COOKIE);
}
