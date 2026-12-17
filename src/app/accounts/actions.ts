"use server";

// OWN-03 — Akkaunt boshqaruvi server-action'lari (FAQAT OWNER).
// Har bir action canManageAccounts'ni SERVERDA qayta tekshiradi (defense-in-depth:
// nav/sahifa gate'iga ISHONMAYMIZ). Yozuv + AuditLog bitta tranzaksiyada.
//
// ⚠️ XAVFSIZLIK:
//  • createAccount FAQAT MANAGER/WAREHOUSE yaratadi — OWNER/PARTNER emas.
//  • O'chirish — SOFT (isActive=false), hard-delete YO'Q (tarix/audit havolalari).
//  • OWNER'ni bu UI orqali o'chirib/rolini o'zgartirib bo'lmaydi (root himoyasi).
//  • O'zini o'zi o'chirib bo'lmaydi (self-lockout himoyasi).
//  • Parol hech qachon ochiq saqlanmaydi/loglanmaydi — faqat PBKDF2 xesh.
//
// AuditLog: yangi enum a'zosi qo'shmaslik uchun (migratsiya YO'Q) — mavjud
// `STATUS_CHANGE` action + entityType "User" + payload.kind bilan yoziladi.

import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireOwner as requireOwnerBase } from "@/lib/session";
import { hashUserPassword } from "@/lib/password";
import { sendMessage } from "@/lib/telegram";
import { LANG_PICKER_TEXT, languageKeyboard, tgText } from "@/lib/telegram-i18n";
import { roleLabel } from "@/lib/role-labels";
import type { Role } from "@/lib/permissions";
import { formError, type ActionFormState } from "@/lib/action-form-state";
import { isCustomBaseRole } from "@/lib/permissions";
import { TEMPLATE_DEF_PREFIX, applyEmployeeAccess } from "@/lib/role-editor";
import {
  canonicalPhone,
  isCreatableRole,
  isToggleableRole,
  isValidEmail,
  isValidPassword,
  isValidPhone,
  normalizeEmail,
  validateNewAccount,
} from "@/lib/accounts";

/**
 * OWNER gate + amaldagi foydalanuvchi id'si.
 *
 * ⚠️ XAVFSIZLIK: FAQAT haqiqiy sessiya (getRealSessionUser) — demo-shim EMAS.
 * Ilgari bu `canManageAccounts` capability'siga tayangan, u esa session yo'qligida
 * `onyx_demo_role` cookie'sidan kelib chiqardi; anonim tashrifchi cookie'ni OWNER
 * qilib qo'yib akkauntlarni egallab olishi mumkin edi. Endi har action DB'dagi
 * haqiqiy rolni qayta talab qiladi. Sessiya yo'q / rol ≠ OWNER → yozuvdan OLDIN rad.
 */
// Аудит ТЗ №7 #13 — общий OWNER-gate из lib/session.ts (был локальный дубль,
// расходившийся с karta-sklada по redirect-URL и return type).
async function requireOwner(): Promise<string> {
  return requireOwnerBase("/accounts?error=denied");
}

/**
 * U2-C — куда вернуться после действия. Формы карточки сотрудника
 * (/accounts/[id]) шлют `back=/accounts/<userId>`; принимается ТОЛЬКО этот
 * путь для того же userId (защита от open redirect), иначе — список /accounts.
 */
function backTo(formData: FormData): string {
  const userId = String(formData.get("userId") ?? "");
  const back = String(formData.get("back") ?? "");
  return userId && back === `/accounts/${encodeURIComponent(userId)}` ? back : "/accounts";
}

/** AuditLog yozuvi (STATUS_CHANGE + entityType "User" + payload.kind). */
async function logAccountAction(
  tx: Prisma.TransactionClient,
  actorId: string,
  targetId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await tx.auditLog.create({
    data: {
      userId: actorId || null,
      action: "STATUS_CHANGE",
      entityType: "User",
      entityId: targetId,
      payload: payload as Prisma.InputJsonValue,
    },
  });
}

/**
 * Yangi akkaunt (MANAGER/WAREHOUSE). Validatsiya → hash → user.create + audit.
 * Email band bo'lsa (P2002) → «логин занят». Rol OWNER/PARTNER bo'lsa validator
 * rad etadi (isCreatableRole).
 */
export async function createAccount(formData: FormData): Promise<void> {
  const error = await createAccountCore(formData);
  if (error) redirect(`/accounts?error=${error}`);
  revalidatePath("/accounts");
  redirect("/accounts?ok=created");
}

/**
 * То же для формы на useActionState (NewAccountForm): ошибка возвращается
 * кодом — введённое остаётся в форме; успех — redirect, как раньше.
 */
export async function createAccountState(
  _prev: ActionFormState,
  formData: FormData,
): Promise<ActionFormState> {
  const error = await createAccountCore(formData);
  if (error) return formError(error);
  revalidatePath("/accounts");
  redirect("/accounts?ok=created");
}

/** Правка №41 — галочки «Тонкой настройки» из формы (null — блок не прислан). */
function tunedCaps(formData: FormData): string[] | null {
  return formData.get("tune") === "1" ? formData.getAll("cap").map(String) : null;
}

class AccessRollback extends Error {
  constructor(public code: string) {
    super(code);
  }
}

/** Создаёт аккаунт; возвращает код ошибки формы или null (создан). */
async function createAccountCore(formData: FormData): Promise<string | null> {
  const actorId = await requireOwner();

  // Правка №41 — «Роль»: базовая роль или своя роль-шаблон («def:<id>»).
  const template = String(formData.get("template") ?? formData.get("role") ?? "");
  let roleRaw = template;
  if (template.startsWith(TEMPLATE_DEF_PREFIX)) {
    const def = await db.roleDefinition.findFirst({
      where: { id: template.slice(TEMPLATE_DEF_PREFIX.length), isArchived: false, personalUserId: null },
      select: { baseRole: true },
    });
    if (!def) return "role";
    roleRaw = def.baseRole;
  }

  const parsed = validateNewAccount({
    name: String(formData.get("name") ?? ""),
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
    role: roleRaw,
    phone: String(formData.get("phone") ?? ""),
  });
  if (!parsed.ok) return parsed.error;

  const { name, email, password, role, phone } = parsed.value;
  const passwordHash = await hashUserPassword(password);

  try {
    await db.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          name,
          role,
          email,
          passwordHash,
          isActive: true,
          phone,
          // ТЗ №20 L (§13.1) — партнёр из «Сотрудников» — тип «дизайнер» по умолчанию
          // (тип и менеджера меняют в «Партнёрах»).
          ...(role === "PARTNER" ? { partnerType: "DESIGNER" as const } : {}),
        },
        select: { id: true },
      });
      await logAccountAction(tx, actorId, created.id, {
        kind: "account.create",
        name,
        email,
        role,
        phone,
      });
      // Правка №41 — шаблон + «Тонкая настройка» (партнёру — нет).
      if (isCustomBaseRole(role) && (template !== role || tunedCaps(formData) !== null)) {
        const res = await applyEmployeeAccess(tx, {
          actorId,
          userId: created.id,
          userName: name,
          template,
          caps: tunedCaps(formData),
        });
        if (!res.ok) throw new AccessRollback("role");
      }
    });
  } catch (e) {
    if (e instanceof AccessRollback) return e.code;
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      // email va phone — ikkalasi ham @unique; qaysi biri to'qnashganini ajratamiz.
      const target = e.meta?.target;
      const hitPhone = Array.isArray(target)
        ? target.includes("phone")
        : String(target ?? "").includes("phone");
      return hitPhone ? "phone_taken" : "email_taken";
    }
    throw e;
  }
  return null;
}

/**
 * Akkauntni o'chirish — SOFT (isActive=false). Idempotent (allaqachon nofaol →
 * ok). OWNER va o'zini o'chirib bo'lmaydi.
 *
 * W3-T3: qaytarib bo'lmas amal — SERVERDA `confirm=yes` talab qilinadi
 * (UI'dagi ikki bosqichli tasdiq aylanib o'tilsa ham action rad etadi).
 */
export async function deleteAccount(formData: FormData): Promise<void> {
  const back = backTo(formData);
  const actorId = await requireOwner();
  const userId = String(formData.get("userId") ?? "");
  if (!userId) redirect(`${back}?error=notfound`);
  // Tasdiqsiz deaktivatsiya YO'Q (bir bosingda o'chib ketmasin).
  if (String(formData.get("confirm") ?? "") !== "yes") {
    redirect(`${back}?error=confirm`);
  }

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, isActive: true },
  });
  if (!target) redirect(`${back}?error=notfound`);
  if (target.role === "OWNER") redirect(`${back}?error=owner_protected`);
  if (target.id === actorId) redirect(`${back}?error=self`);
  if (!target.isActive) redirect(`${back}?ok=deleted`); // idempotent

  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { isActive: false } });
    await logAccountAction(tx, actorId, userId, { kind: "account.deactivate" });
  });

  revalidatePath("/accounts");
  redirect(`${back}?ok=deleted`);
}

/**
 * W3-T3 — akkauntni QAYTA faollashtirish (isActive=true). deleteAccount'ning
 * simmetrik tesкarisi: xuddi shu OWNER-gate, deny-by-default. tokenVersion'ga
 * TEGILMAYDI — deaktivatsiya ham uni oshirmaydi (sessiya `isActive: true`
 * sharti bilan o'ladi); reaktivatsiya login imkonini shunchaki qaytaradi.
 * Idempotent (allaqachon faol → ok). OWNER nishoni bu yerga kelmaydi
 * (uni deaktivatsiya qilib bo'lmaydi), lekin baribir rad etamiz.
 */
export async function reactivateAccount(formData: FormData): Promise<void> {
  const back = backTo(formData);
  const actorId = await requireOwner();
  const userId = String(formData.get("userId") ?? "");
  if (!userId) redirect(`${back}?error=notfound`);

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, isActive: true },
  });
  if (!target) redirect(`${back}?error=notfound`);
  if (target.role === "OWNER") redirect(`${back}?error=owner_protected`);
  if (target.isActive) redirect(`${back}?ok=reactivated`); // idempotent

  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { isActive: true } });
    await logAccountAction(tx, actorId, userId, { kind: "account.reactivate" });
  });

  revalidatePath("/accounts");
  redirect(`${back}?ok=reactivated`);
}

/**
 * Rolni almashtirish (faqat MANAGER ↔ WAREHOUSE). OWNER/PARTNER'ga tegilmaydi:
 * nishon roli ham, yangi rol ham creatable bo'lishi shart.
 */
export async function changeRole(formData: FormData): Promise<void> {
  const back = backTo(formData);
  const actorId = await requireOwner();
  const userId = String(formData.get("userId") ?? "");
  const role = String(formData.get("role") ?? "");
  if (!userId) redirect(`${back}?error=notfound`);
  // N2: faqat MANAGER↔WAREHOUSE. PARTNER endi CREATABLE (A1), lekin uni bu yerda
  // ko'tarib/tushirib bo'lmasligi kerak (partnyor→menejer = ruxsat oshirish).
  if (!isToggleableRole(role)) redirect(`${back}?error=role`);

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });
  if (!target) redirect(`${back}?error=notfound`);
  // OWNER/PARTNER'ni bu UI orqali o'zgartirib bo'lmaydi.
  if (!isToggleableRole(target.role)) redirect(`${back}?error=owner_protected`);
  if (target.role === role) redirect(`${back}?ok=role`); // no-op

  await db.$transaction(async (tx) => {
    // T-14: ручная смена базовой роли снимает настраиваемую (иначе роль
    // и её baseRole разошлись бы — переопределения всё равно отбросились бы).
    await tx.user.update({ where: { id: userId }, data: { role, roleDefinitionId: null } });
    await logAccountAction(tx, actorId, userId, {
      kind: "account.role",
      from: target.role,
      to: role,
    });
  });

  revalidatePath("/accounts");
  redirect(`${back}?ok=role`);
}

/**
 * Правка №41 — карточка сотрудника: роль-шаблон + «Тонкая настройка» одной
 * формой (заменяет на экране «Роль» и «Своя роль»; changeRole/assignRole
 * остаются). Только менеджер / склад / зав. складом, только владелец.
 */
export async function saveEmployeeAccess(formData: FormData): Promise<void> {
  const back = backTo(formData);
  const actorId = await requireOwner();
  const userId = String(formData.get("userId") ?? "");
  if (!userId) redirect(`${back}?error=notfound`);
  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, role: true, isActive: true },
  });
  if (!target) redirect(`${back}?error=notfound`);
  if (!isToggleableRole(target.role)) redirect(`${back}?error=owner_protected`);
  let error: string | null = null;
  try {
    await db.$transaction(async (tx) => {
      const res = await applyEmployeeAccess(tx, {
        actorId,
        userId,
        userName: target.name,
        template: String(formData.get("template") ?? ""),
        caps: tunedCaps(formData),
      });
      if (!res.ok) throw new AccessRollback(res.error === "role" ? "role" : `customrole_${res.error}`);
    });
  } catch (e) {
    if (!(e instanceof AccessRollback)) throw e;
    error = e.code;
  }
  if (error) redirect(`${back}?error=${error}`);
  revalidatePath("/accounts");
  revalidatePath("/accounts/roles");
  redirect(`${back}?ok=role`);
}

/**
 * Parolni tiklash (yangi parol). Nishon — creatable rol YOKI o'z-o'zi (OWNER
 * o'z parolini almashtira oladi: seed default'dan keyin). Boshqa OWNER'ga yo'q.
 */
export async function resetPassword(formData: FormData): Promise<void> {
  const back = backTo(formData);
  const actorId = await requireOwner();
  const userId = String(formData.get("userId") ?? "");
  const password = String(formData.get("password") ?? "");
  if (!userId) redirect(`${back}?error=notfound`);
  if (!isValidPassword(password)) redirect(`${back}?error=password`);

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });
  if (!target) redirect(`${back}?error=notfound`);
  // Boshqa OWNER'ning parolini tiklab bo'lmaydi; o'ziniki mumkin.
  if (target.role === "OWNER" && target.id !== actorId) {
    redirect(`${back}?error=owner_protected`);
  }

  const passwordHash = await hashUserPassword(password);
  await db.$transaction(async (tx) => {
    // Аудит ТЗ №7 #9 — смена пароля инкрементит tokenVersion → все ранее выпущенные
    // session-токены пользователя становятся невалидными («log out everywhere»).
    // getRealSessionUser/getCurrentUser сверяют cookie.tokenVersion с DB.
    await tx.user.update({
      where: { id: userId },
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });
    await logAccountAction(tx, actorId, userId, { kind: "account.reset_password" });
  });

  revalidatePath("/accounts");
  redirect(`${back}?ok=password`);
}

/**
 * Login (email) o'zgartirish. Nishon — creatable rol YOKI o'z-o'zi (OWNER o'z
 * gmailини almashtira oladi — topshirishдан keyin dasturchisiz). Boshqa OWNER'ga
 * yo'q. Email band bo'lsa (P2002) → «логин занят». Normallashtirilib (trim+lower)
 * saqlanadi — loginWithPassword ham normalizeEmail bilan solishtiradi (mos).
 */
export async function changeEmail(formData: FormData): Promise<void> {
  const back = backTo(formData);
  const actorId = await requireOwner();
  const userId = String(formData.get("userId") ?? "");
  if (!userId) redirect(`${back}?error=notfound`);

  const email = normalizeEmail(String(formData.get("email") ?? ""));
  if (!isValidEmail(email)) redirect(`${back}?error=email`);

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, email: true },
  });
  if (!target) redirect(`${back}?error=notfound`);
  // Boshqa OWNER'ning loginini o'zgartirib bo'lmaydi; o'ziniki mumkin.
  if (target.role === "OWNER" && target.id !== actorId) {
    redirect(`${back}?error=owner_protected`);
  }
  if (target.email === email) redirect(`${back}?ok=email`); // no-op

  try {
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { email } });
      await logAccountAction(tx, actorId, userId, { kind: "account.email", email });
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      redirect(`${back}?error=email_taken`);
    }
    throw e;
  }

  revalidatePath("/accounts");
  redirect(`${back}?ok=email`);
}

/**
 * Telefon o'rnatish/o'zgartirish (skladchi Telegram bog'lanishi uchun). Bo'sh
 * yuborilsa — telefon TOZALANADI (null). Boshqa OWNER'niki emas. Kanonik
 * `+<raqamlar>` shaklда saqlanadi (handleContact normalizePhone bilan mos).
 */
export async function changePhone(formData: FormData): Promise<void> {
  const back = backTo(formData);
  const actorId = await requireOwner();
  const userId = String(formData.get("userId") ?? "");
  const rawPhone = String(formData.get("phone") ?? "").trim();
  if (!userId) redirect(`${back}?error=notfound`);

  let phone: string | null = null;
  if (rawPhone) {
    if (!isValidPhone(rawPhone)) redirect(`${back}?error=phone`);
    phone = canonicalPhone(rawPhone);
  }

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });
  if (!target) redirect(`${back}?error=notfound`);
  if (target.role === "OWNER" && target.id !== actorId) {
    redirect(`${back}?error=owner_protected`);
  }

  try {
    await db.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { phone } });
      await logAccountAction(tx, actorId, userId, { kind: "account.phone", phone });
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      redirect(`${back}?error=phone_taken`);
    }
    throw e;
  }

  revalidatePath("/accounts");
  redirect(`${back}?ok=phone`);
}

/**
 * Ручное управление Telegram ID для существующего аккаунта. Только OWNER.
 *
 * Ввод: `userId` (обязательно), `telegramId` (пусто = отвязать; иначе — только
 * цифры, 1..20 символов; Telegram user_id — целое число ≤ 2⁶³). Перед записью
 * ЕСЛИ значение занято другим User'ом (уникальность), у того User'а
 * telegramId ОЧИЩАЕТСЯ (одна привязка — один аккаунт). Это ровно то, чего
 * хочет владелец: перекинуть уже привязанный TG на нужный account без
 * повторного /start-цикла.
 *
 * OWNER-корень защищён только от кросс-owner изменений (сам владелец может
 * править СВОЙ telegramId — это полезно, если он привязал свой TG для тестов
 * и хочет снять привязку).
 */
export async function changeTelegramId(formData: FormData): Promise<void> {
  const back = backTo(formData);
  const actorId = await requireOwner();
  const userId = String(formData.get("userId") ?? "");
  const raw = String(formData.get("telegramId") ?? "").trim();
  if (!userId) redirect(`${back}?error=notfound`);

  // Пусто → отвязать. Иначе — 1..20 цифр, лидирующие нули убираем.
  let telegramId: string | null = null;
  if (raw) {
    const digits = raw.replace(/[^0-9]/g, "");
    if (!digits || digits.length > 20) redirect(`${back}?error=tg_format`);
    telegramId = digits.replace(/^0+(?=\d)/, "");
  }

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });
  if (!target) redirect(`${back}?error=notfound`);
  if (target.role === "OWNER" && target.id !== actorId) {
    redirect(`${back}?error=owner_protected`);
  }

  try {
    await db.$transaction(async (tx) => {
      // Bir telegram = bir account garantiyasi. Agar berilgan telegramId
      // boshqa userga bog'langan bo'lsa — oldin uni tozalaymiz (P2002 unique
      // constraint xatosini oldini olamiz), keyin yangi userga biriktiramiz.
      if (telegramId) {
        const existing = await tx.user.findUnique({
          where: { telegramId },
          select: { id: true },
        });
        if (existing && existing.id !== userId) {
          await tx.user.update({
            where: { id: existing.id },
            // T-16: без Telegram код входа не доставить — защита снимается вместе с ним.
            data: { telegramId: null, twoFactorEnabled: false },
          });
          await logAccountAction(tx, actorId, existing.id, {
            kind: "account.telegram_moved",
            from: existing.id,
            to: userId,
            telegramId,
          });
        }
      }
      await tx.user.update({
        where: { id: userId },
        // T-16: отвязка (пусто) снимает и код входа — иначе сотрудник заперт.
        data: telegramId ? { telegramId } : { telegramId: null, twoFactorEnabled: false },
      });
      await logAccountAction(tx, actorId, userId, {
        kind: "account.telegram",
        telegramId,
      });
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      redirect(`${back}?error=tg_taken`);
    }
    throw e;
  }

  revalidatePath("/accounts");
  revalidatePath("/fotozapros");
  redirect(`${back}?ok=telegram`);
}

/**
 * W11-A — one-click unlink: clear telegramId on a user (usually a wrong
 * WAREHOUSE chat that is still receiving photo tasks). Same owner gate as
 * changeTelegramId; empty-field form is still supported, this is the explicit
 * «Отвязать» button path for /accounts and /fotozapros.
 */
export async function unlinkTelegram(formData: FormData): Promise<void> {
  const back = backTo(formData);
  const actorId = await requireOwner();
  const userId = String(formData.get("userId") ?? "");
  const nextRaw = String(formData.get("next") ?? "").trim();
  // Only allow return to known owner-facing pages (open redirect guard).
  const next =
    nextRaw === "/fotozapros" || nextRaw.startsWith("/fotozapros?")
      ? nextRaw.split("?")[0]
      : back;

  if (!userId) {
    redirect(
      next === "/fotozapros"
        ? "/fotozapros?tgErr=notfound"
        : `${back}?error=notfound`,
    );
  }

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, telegramId: true },
  });
  if (!target) {
    redirect(
      next === "/fotozapros"
        ? "/fotozapros?tgErr=notfound"
        : `${back}?error=notfound`,
    );
  }
  if (target.role === "OWNER" && target.id !== actorId) {
    redirect(
      next === "/fotozapros"
        ? "/fotozapros?tgErr=denied"
        : `${back}?error=owner_protected`,
    );
  }

  if (target.telegramId == null) {
    redirect(
      next === "/fotozapros"
        ? "/fotozapros?tgUnlink=ok"
        : `${back}?ok=telegram`,
    );
  }

  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: { telegramId: null, twoFactorEnabled: false }, // T-16: без Telegram кода нет
    });
    await logAccountAction(tx, actorId, userId, {
      kind: "account.telegram_unlink",
      previousTelegramId: target.telegramId,
    });
  });

  revalidatePath("/accounts");
  revalidatePath("/fotozapros");
  redirect(
    next === "/fotozapros"
      ? "/fotozapros?tgUnlink=ok"
      : `${back}?ok=telegram`,
  );
}

/**
 * §5.8 / audit 3.3 — User.canSeePurchasePrice bayrog'i (zakup/marja ko'rinishi).
 * FAQAT OWNER. MANAGER uchun ma'noli (capabilitiesFor opts); WAREHOUSE/PARTNER
 * da capability baribir false, lekin bayroq saqlanadi. Boshqa OWNER'ga tegilmaydi.
 * OWNER o'zi uchun UI yo'q (doim ko'radi, opts e'tiborga olinmaydi).
 *
 * Form: `userId`, `value` — "true" | "false" (checkbox: checked=true, yoki
 * yashirin false + checkbox true juftligi).
 */
export async function setCanSeePurchasePrice(formData: FormData): Promise<void> {
  const back = backTo(formData);
  const actorId = await requireOwner();
  const userId = String(formData.get("userId") ?? "");
  if (!userId) redirect(`${back}?error=notfound`);

  // Checkbox + yashirin juftlik: checked bo'lsa getAll ichida "true" bor;
  // unchecked — faqat "false". getAll ishonchli (tartib mustaqil).
  const raws = formData.getAll("value").map((v) => String(v).toLowerCase());
  if (raws.length === 0) redirect(`${back}?error=flag`);
  if (raws.some((r) => r !== "true" && r !== "false")) {
    redirect(`${back}?error=flag`);
  }
  const value = raws.includes("true");

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, canSeePurchasePrice: true },
  });
  if (!target) redirect(`${back}?error=notfound`);
  // Boshqa OWNER himoyalangan; o'zini ham bu action orqali o'zgartirmaymiz
  // (OWNER.canSeePurchasePrice capability'da baribir e'tiborga olinmaydi).
  if (target.role === "OWNER") redirect(`${back}?error=owner_protected`);
  if (target.canSeePurchasePrice === value) {
    redirect(`${back}?ok=purchase_price`); // no-op
  }

  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: { canSeePurchasePrice: value },
    });
    await logAccountAction(tx, actorId, userId, {
      kind: "account.can_see_purchase_price",
      from: target.canSeePurchasePrice,
      to: value,
    });
  });

  revalidatePath("/accounts");
  redirect(`${back}?ok=purchase_price`);
}

/**
 * «Списать» — User.canWriteOff bayrog'i: xodim partiya qoldig'ini sababi bilan
 * hisobdan chiqara oladi (capability `canWriteOffStock`). FAQAT OWNER yoqadi;
 * OWNER o'zi doim mumkin, PARTNER — hech qachon (bayroq ma'nosiz → rad).
 *
 * Form: `userId`, `value` — checkbox true + yashirin false juftligi.
 */
export async function setCanWriteOff(formData: FormData): Promise<void> {
  const back = backTo(formData);
  const actorId = await requireOwner();
  const userId = String(formData.get("userId") ?? "");
  if (!userId) redirect(`${back}?error=notfound`);

  const raws = formData.getAll("value").map((v) => String(v).toLowerCase());
  if (raws.length === 0) redirect(`${back}?error=flag`);
  if (raws.some((r) => r !== "true" && r !== "false")) {
    redirect(`${back}?error=flag`);
  }
  const value = raws.includes("true");

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, canWriteOff: true },
  });
  if (!target) redirect(`${back}?error=notfound`);
  if (target.role === "OWNER") redirect(`${back}?error=owner_protected`);
  if (target.role === "PARTNER") redirect(`${back}?error=flag`);
  if (target.canWriteOff === value) {
    redirect(`${back}?ok=write_off`); // no-op
  }

  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: { canWriteOff: value },
    });
    await logAccountAction(tx, actorId, userId, {
      kind: "account.can_write_off",
      from: target.canWriteOff,
      to: value,
    });
  });

  revalidatePath("/accounts");
  redirect(`${back}?ok=write_off`);
}

/**
 * Onboarding — ОДОБРИТЬ заявку на доступ через Telegram. FAQAT OWNER. Владелец
 * выбирает роль (createable; по умолчанию WAREHOUSE) → создаётся User с
 * telegramId+phone из заявки, isActive. Заявка → APPROVED. Пользователю уходит
 * Telegram-уведомление «доступ открыт» (best-effort — сбой TG не ломает одобрение).
 * Доступ НИКОГДА не выдаётся автоматически — только этим действием владельца.
 */
export async function approveTelegramRequest(formData: FormData): Promise<void> {
  const actorId = await requireOwner();
  const requestId = String(formData.get("requestId") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const role = String(formData.get("role") ?? "");
  if (!requestId) redirect("/accounts?error=notfound");
  if (!name) redirect("/accounts?error=name");
  if (!isCreatableRole(role)) redirect("/accounts?error=role");

  const req = await db.telegramAccessRequest.findUnique({
    where: { id: requestId },
    select: { id: true, telegramId: true, phone: true, status: true },
  });
  if (!req) redirect("/accounts?error=notfound");
  if (req.status !== "PENDING") redirect("/accounts?ok=tg_approved"); // idempotent

  try {
    await db.$transaction(async (tx) => {
      // Bir telegram = bir account garantiyasi. Yangi user yaratishdan oldin
      // shu telegramId'ga bog'langan oldingi userlar (masalan owner'ning o'zi
      // test uchun /start bosgan bo'lsa) telegramId'sini tozalaymiz. Aks holda
      // P2002 unique xatosi + eski akkaunt yangi tasklarni tortib qolar edi.
      const stale = await tx.user.findMany({
        where: { telegramId: req.telegramId },
        select: { id: true },
      });
      for (const s of stale) {
        await tx.user.update({
          where: { id: s.id },
          data: { telegramId: null, twoFactorEnabled: false }, // T-16
        });
        await logAccountAction(tx, actorId, s.id, {
          kind: "tg.approve_stole",
          telegramId: req.telegramId,
        });
      }
      const created = await tx.user.create({
        data: {
          name,
          role,
          telegramId: req.telegramId,
          phone: req.phone,
          isActive: true,
        },
        select: { id: true },
      });
      await tx.telegramAccessRequest.update({
        where: { id: requestId },
        data: { status: "APPROVED" },
      });
      await logAccountAction(tx, actorId, created.id, {
        kind: "tg.approve",
        name,
        role,
        telegramId: req.telegramId,
      });
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const target = e.meta?.target;
      const hitPhone = Array.isArray(target)
        ? target.includes("phone")
        : String(target ?? "").includes("phone");
      redirect(`/accounts?error=${hitPhone ? "phone_taken" : "tg_taken"}`);
    }
    throw e;
  }

  // Уведомляем пользователя (best-effort): доступ открыт. Язык он ещё не
  // выбирал — текст на обоих языках, следом кнопки выбора языка бота.
  try {
    await sendMessage(
      req.telegramId,
      tgText(null, (m, l) => m.accessApproved(roleLabel(role as Role, l))),
    );
    await sendMessage(req.telegramId, LANG_PICKER_TEXT, { reply_markup: languageKeyboard() });
  } catch (err) {
    console.error("[accounts] tg approve notify xatosi:", err);
  }

  revalidatePath("/accounts");
  redirect("/accounts?ok=tg_approved");
}

/**
 * Onboarding — ОТКЛОНИТЬ заявку на доступ. FAQAT OWNER. Заявка → REJECTED,
 * аккаунт НЕ создаётся. Пользователю — вежливое уведомление (best-effort).
 */
export async function rejectTelegramRequest(formData: FormData): Promise<void> {
  const actorId = await requireOwner();
  const requestId = String(formData.get("requestId") ?? "");
  if (!requestId) redirect("/accounts?error=notfound");

  const req = await db.telegramAccessRequest.findUnique({
    where: { id: requestId },
    select: { id: true, telegramId: true, status: true },
  });
  if (!req) redirect("/accounts?error=notfound");

  await db.$transaction(async (tx) => {
    await tx.telegramAccessRequest.update({
      where: { id: requestId },
      data: { status: "REJECTED" },
    });
    await logAccountAction(tx, actorId, req.id, {
      kind: "tg.reject",
      telegramId: req.telegramId,
    });
  });

  try {
    await sendMessage(req.telegramId, tgText(null, (m) => m.accessRejected));
  } catch (err) {
    console.error("[accounts] tg reject notify xatosi:", err);
  }

  revalidatePath("/accounts");
  redirect("/accounts?ok=tg_rejected");
}

