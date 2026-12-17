// ТЗ №20 L — кабинет партнёра (часть 3 договора).
//
//   • тип партнёра (дизайнер / прораб / подрядчик) и закреплённый менеджер;
//   • «Заявка на объём»: камень, объём (плиты или м²), объект текстом, срок,
//     комментарий → «Заявки» + Telegram закреплённому менеджеру (нет его или
//     нет у него Telegram — всем активным менеджерам и владельцу, как §9.2);
//   • интересы (просмотр карточки, скачивание текстуры) уведомляют того же
//     менеджера, без кнопки «взял»;
//   • «Мои заявки» партнёра;
//   • заявка → продажа: префилл формы продажи и закрытие заявки со ссылкой;
//   • блок «Партнёры» в «Сводке» владельца.

import type { LeadKind, LeadStatus, PartnerType, Prisma, PrismaClient } from "@prisma/client";
import type { SendMessageOptions, SendResult } from "./telegram";
import { leadClaimKeyboard } from "./public-lead";
import { parsePositiveDecimal, parsePositiveInt } from "./validators/intake";
import { netDecStr } from "./sale-net";
import { knownLeadTimeDays } from "./lead-time";
import { partnerLeadState, type PartnerLeadState } from "./partner-reserve";

import leadsDict from "@/i18n/leads";
import partnersDict from "@/i18n/partners";
export { PARTNER_TYPES, PARTNER_TYPE_RU, isPartnerType } from "./partner-labels";

// Telegram-уведомления — на языке получателя (src/i18n/telegram.ts).
import type { Locale } from "./i18n/locale";
import { userLocale } from "./i18n/locale";
import { partnerTypeLabel } from "./partner-labels";
import { tgMessages } from "./telegram-i18n";
import { notifyLeadSafe } from "./notify-events";
import { notifyUsers, type NotificationWriter } from "./notifications";
import { isLeadAnswer, leadAnswerText } from "./leads";

// Коды и тексты ошибок «Заявки на объём» — в чистом модуле (их показывает
// и FlashToaster в браузере).
import {
  PARTNER_NOTE_MAX,
  PARTNER_SITE_MAX,
  volumeRequestErrorText,
  type VolumeRequestError,
} from "./flash-errors";
export { PARTNER_NOTE_MAX, PARTNER_SITE_MAX, volumeRequestErrorText, type VolumeRequestError };

export const VOLUME_REQUEST_ERROR_RU: Record<VolumeRequestError, string> = {
  volume: volumeRequestErrorText("volume")!,
  slabs: volumeRequestErrorText("slabs")!,
  area: volumeRequestErrorText("area")!,
  due: volumeRequestErrorText("due")!,
  site: volumeRequestErrorText("site")!,
  note: volumeRequestErrorText("note")!,
};

export interface VolumeRequestInput {
  requestedSlabs: number | null;
  requestedAreaM2: number | null;
  siteText: string | null;
  dueDate: Date | null;
  note: string | null;
}

/** Дата «сегодня» по Ташкенту (YYYY-MM-DD) — нижняя граница срока. */
export function tashkentToday(now: Date): string {
  return new Date(now.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
}

/**
 * Разбор формы партнёра. Объём обязателен (плиты ИЛИ м²), остальное —
 * необязательно. Срок — дата (полдень по Ташкенту, чтобы день не «съезжал»).
 */
export function parseVolumeRequest(
  raw: {
    requestedSlabs?: string | null;
    requestedAreaM2?: string | null;
    siteText?: string | null;
    dueDate?: string | null;
    note?: string | null;
  },
  now: Date = new Date(),
): { ok: true; value: VolumeRequestInput } | { ok: false; error: VolumeRequestError } {
  const slabs = parsePositiveInt(String(raw.requestedSlabs ?? ""));
  if (slabs === undefined) return { ok: false, error: "slabs" };
  const area = parsePositiveDecimal(String(raw.requestedAreaM2 ?? ""));
  if (area === undefined) return { ok: false, error: "area" };
  if (slabs == null && area == null) return { ok: false, error: "volume" };

  const site = String(raw.siteText ?? "").trim();
  if (site.length > PARTNER_SITE_MAX) return { ok: false, error: "site" };
  const note = String(raw.note ?? "").trim();
  if (note.length > PARTNER_NOTE_MAX) return { ok: false, error: "note" };

  let dueDate: Date | null = null;
  const dueRaw = String(raw.dueDate ?? "").trim();
  if (dueRaw) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueRaw) || dueRaw < tashkentToday(now)) {
      return { ok: false, error: "due" };
    }
    dueDate = new Date(`${dueRaw}T12:00:00+05:00`);
    if (Number.isNaN(dueDate.getTime())) return { ok: false, error: "due" };
  }

  return {
    ok: true,
    value: {
      requestedSlabs: slabs ?? null,
      requestedAreaM2: area ?? null,
      siteText: site || null,
      dueDate,
      note: note || null,
    },
  };
}

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const dayFmt = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Asia/Tashkent",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/** «10 плит · 25 м²» / «объём не указан». */
export function volumeText(
  slabs: number | null,
  areaM2: number | null,
  locale: Locale = "ru",
): string {
  const t = leadsDict[locale] ?? leadsDict.ru;
  const parts: string[] = [];
  if (slabs != null) parts.push(t.volSlabs(slabs));
  if (areaM2 != null) parts.push(`${m2Fmt.format(areaM2)} ${locale === "uz" ? "m²" : "м²"}`);
  return parts.length > 0 ? parts.join(" · ") : t.volUnknown;
}

export function formatDueDate(d: Date | null): string | null {
  return d ? dayFmt.format(d) : null;
}

// ───────────── §6.8 шаг 3–4: «Система проверяет наличие» ─────────────

/** Свободный остаток вида (тот же формат, что loadStockLevels в min-stock.ts). */
export interface FreeStock {
  slabs: number;
  areaM2: number;
}

export type VolumeAvailability = "enough" | "short";

/**
 * Хватает ли свободного остатка на запрос. Проверяется каждое указанное
 * поле (плиты и/или м²); не указанное не мешает. Остаток считают общие
 * помощники (min-stock.ts) — здесь только сравнение.
 */
export function volumeAvailability(
  req: { requestedSlabs: number | null; requestedAreaM2: number | null },
  free: FreeStock,
): VolumeAvailability {
  const EPS = 0.0005;
  if (req.requestedSlabs != null && req.requestedSlabs > Math.floor(free.slabs)) return "short";
  if (req.requestedAreaM2 != null && req.requestedAreaM2 > free.areaM2 + EPS) return "short";
  return "enough";
}

/** «12 плит · 60 м²» — свободно сейчас (для менеджера). */
export function freeStockText(free: FreeStock, locale: Locale = "ru"): string {
  const t = leadsDict[locale] ?? leadsDict.ru;
  const m2 = locale === "uz" ? "m²" : "м²";
  return `${t.volSlabs(Math.max(0, Math.floor(free.slabs)))} · ${m2Fmt.format(Math.max(0, free.areaM2))} ${m2}`;
}

/** Повторная отправка той же заявки в этом окне — та же заявка (двойной тап). */
export const VOLUME_REQUEST_DEDUPE_MS = 2 * 60_000;

type RequestDb = Pick<PrismaClient, "lead" | "auditLog">;

/**
 * «Заявка на объём» партнёра: Lead(REQUEST, NEW) + «История» (LEAD_CREATE).
 * Защита от двойного тапа на сервере: такая же заявка того же партнёра
 * (камень, объём, объект, срок, комментарий) за последние 2 минуты — не
 * создаётся второй раз, возвращается прежняя (`created: false`, без
 * повторного уведомления). Вызывать внутри транзакции.
 */
export async function createVolumeRequest(
  db: RequestDb,
  args: {
    partnerId: string;
    stoneTypeId: string | null;
    stoneCode: string | null;
    contact: string | null;
    value: VolumeRequestInput;
  },
  now: Date = new Date(),
): Promise<{ id: string; created: boolean }> {
  const v = args.value;
  const dup = await db.lead.findFirst({
    where: {
      createdById: args.partnerId,
      kind: "REQUEST",
      stoneTypeId: args.stoneTypeId,
      requestedSlabs: v.requestedSlabs,
      requestedAreaM2: v.requestedAreaM2,
      siteText: v.siteText,
      dueDate: v.dueDate,
      note: v.note,
      createdAt: { gte: new Date(now.getTime() - VOLUME_REQUEST_DEDUPE_MS) },
    },
    select: { id: true },
  });
  if (dup) return { id: dup.id, created: false };

  const created = await db.lead.create({
    data: {
      createdById: args.partnerId,
      stoneTypeId: args.stoneTypeId,
      kind: "REQUEST",
      requestedSlabs: v.requestedSlabs,
      requestedAreaM2: v.requestedAreaM2,
      contact: args.contact,
      note: v.note,
      siteText: v.siteText,
      dueDate: v.dueDate,
      stoneCode: args.stoneCode,
      status: "NEW",
    },
    select: { id: true },
  });
  // «История»: заявка партнёра (§15 «… и заявки — в Истории»).
  await db.auditLog.create({
    data: {
      userId: args.partnerId,
      action: "LEAD_CREATE",
      entityType: "Lead",
      entityId: created.id,
      payload: {
        stoneTypeId: args.stoneTypeId,
        stoneCode: args.stoneCode,
        requestedSlabs: v.requestedSlabs,
        requestedAreaM2: v.requestedAreaM2,
        siteText: v.siteText,
        dueDate: v.dueDate?.toISOString() ?? null,
      },
    },
  });
  return { id: created.id, created: true };
}

// ───────────────────────── Telegram ─────────────────────────

export interface PartnerLeadFacts {
  kind: LeadKind;
  partnerName: string;
  partnerType: PartnerType | null;
  stoneName: string | null;
  stoneCode: string | null;
  requestedSlabs: number | null;
  requestedAreaM2: number | null;
  siteText: string | null;
  dueDate: Date | null;
  note: string | null;
  contact: string | null;
  /** Телефон партнёра из «Партнёров» — менеджеру перезвонить (§6.8 шаг 6). */
  partnerPhone?: string | null;
  /** Свободно сейчас по виду — для заявки (§6.8 шаг 3). */
  free?: FreeStock | null;
}

function who(f: Pick<PartnerLeadFacts, "partnerName" | "partnerType">, locale: Locale): string {
  return f.partnerType
    ? `${f.partnerName} (${partnerTypeLabel(f.partnerType, locale).toLowerCase()})`
    : f.partnerName;
}

/**
 * Текст уведомления менеджеру о заявке или интересе партнёра — на языке
 * получателя (по умолчанию русский, как было).
 */
export function formatPartnerLeadNotification(
  f: PartnerLeadFacts,
  locale: Locale = "ru",
): string {
  const m = tgMessages(locale);
  const volume = (slabs: number | null, areaM2: number | null): string => {
    const parts: string[] = [];
    if (slabs != null) parts.push(m.volumeSlabs(slabs));
    if (areaM2 != null) parts.push(m.volumeArea(m2Fmt.format(areaM2)));
    return parts.length > 0 ? parts.join(" · ") : m.volumeNone;
  };
  const stone = [f.stoneName ?? m.partnerNoStone, f.stoneCode].filter(Boolean).join(" ");
  const phone = f.partnerPhone ? `\n${m.phone(f.partnerPhone)}` : "";
  if (f.kind === "VIEW") return `${m.partnerViewing(who(f, locale), stone)}${phone}`;
  if (f.kind === "TEXTURE_DOWNLOAD") return `${m.partnerTexture(who(f, locale), stone)}${phone}`;
  if (f.kind === "LEAD_TIME") return `${m.partnerLeadTime(who(f, locale), stone)}${phone}`;
  if (f.kind === "RESERVE") {
    // Плита / кусок — без объёма («объём не указан» тут сбивает с толку).
    const what =
      f.requestedSlabs != null || f.requestedAreaM2 != null
        ? `${stone}, ${volume(f.requestedSlabs, f.requestedAreaM2)}`
        : stone;
    const out = [m.partnerReserve(what), m.partnerWho(who(f, locale))];
    if (f.partnerPhone) out.push(m.phone(f.partnerPhone));
    if (f.contact) out.push(m.partnerClient(f.contact));
    if (f.note) out.push(m.comment(f.note));
    out.push(m.partnerReserveFooter);
    return out.join("\n");
  }
  const lines = [
    m.partnerRequest(stone, volume(f.requestedSlabs, f.requestedAreaM2)),
    m.partnerWho(who(f, locale)),
  ];
  if (f.partnerPhone) lines.push(m.phone(f.partnerPhone));
  if (f.free) {
    const short = volumeAvailability(f, f.free) === "short";
    const free = volume(Math.max(0, Math.floor(f.free.slabs)), Math.max(0, f.free.areaM2));
    lines.push(`${m.partnerFree(free)}${short ? m.partnerFreeShort : ""}`);
  }
  if (f.siteText) lines.push(m.partnerSite(f.siteText));
  const due = formatDueDate(f.dueDate);
  if (due) lines.push(m.partnerDue(due));
  if (f.contact) lines.push(m.partnerContact(f.contact));
  if (f.note) lines.push(m.comment(f.note));
  return lines.join("\n");
}

type RecipientDb = Pick<PrismaClient, "user">;

/**
 * Кому слать: закреплённый менеджер партнёра, если он активен и с Telegram.
 * Правка 29: закреплённый активный менеджер БЕЗ Telegram получает заявку в
 * приложении (notify-events), а в Telegram — только владельцу с пометкой
 * «у менеджера не привязан Telegram» (не всем менеджерам). Менеджер не задан
 * или отключён — всем активным менеджерам и владельцу с Telegram (как §9.2).
 */
export async function partnerLeadRecipients(
  db: RecipientDb,
  partnerId: string,
): Promise<string[]> {
  return (await partnerLeadRecipientChats(db, partnerId)).map((r) => r.telegramId);
}

/** То же, что partnerLeadRecipients, плюс язык каждого получателя (User.locale). */
export async function partnerLeadRecipientChats(
  db: RecipientDb,
  partnerId: string,
): Promise<{ telegramId: string; locale: Locale; managerNoTelegram?: string }[]> {
  const partner = await db.user.findUnique({
    where: { id: partnerId },
    select: {
      partnerManager: {
        select: { name: true, telegramId: true, isActive: true, role: true, locale: true },
      },
    },
  });
  const m = partner?.partnerManager;
  if (m && m.isActive && (m.role === "MANAGER" || m.role === "OWNER")) {
    if (m.telegramId) return [{ telegramId: m.telegramId, locale: userLocale(m) }];
    const owners = await db.user.findMany({
      where: { isActive: true, role: "OWNER", telegramId: { not: null } },
      select: { telegramId: true, locale: true },
    });
    return owners.map((u) => ({
      telegramId: u.telegramId!,
      locale: userLocale(u),
      managerNoTelegram: m.name,
    }));
  }
  const all = await db.user.findMany({
    where: { isActive: true, role: { in: ["OWNER", "MANAGER"] }, telegramId: { not: null } },
    select: { telegramId: true, locale: true },
  });
  return all.map((u) => ({ telegramId: u.telegramId!, locale: userLocale(u) }));
}

export type SendFn = (chatId: string, text: string, opts?: SendMessageOptions) => Promise<SendResult>;

type NotifyDb = Pick<PrismaClient, "user" | "lead" | "notification">;

/**
 * Уведомить о заявке/интересе партнёра (после коммита). Заявка — с кнопкой
 * «Менеджер связался» (первый нажавший — ответственный), интерес — просто
 * текст. Ошибки только в лог: заявка уже сохранена.
 */
export async function notifyPartnerLeadSafe(
  db: NotifyDb,
  send: SendFn,
  leadId: string,
  extra: { free?: FreeStock | null } = {},
): Promise<number> {
  try {
    const lead = await db.lead.findUnique({
      where: { id: leadId },
      select: {
        id: true,
        kind: true,
        createdById: true,
        requestedSlabs: true,
        requestedAreaM2: true,
        siteText: true,
        dueDate: true,
        note: true,
        contact: true,
        stoneCode: true,
        createdBy: { select: { name: true, role: true, partnerType: true, phone: true } },
        stoneType: { select: { name: true, code: true } },
      },
    });
    if (!lead || !lead.createdById || lead.createdBy?.role !== "PARTNER") return 0;
    // В приложение — закреплённому менеджеру (или всем офисным), с Telegram или без.
    await notifyLeadSafe(db, lead.id);
    const facts: PartnerLeadFacts = {
      partnerPhone: lead.createdBy.phone ?? null,
      free: lead.kind === "REQUEST" ? (extra.free ?? null) : null,
      kind: lead.kind,
      partnerName: lead.createdBy.name,
      partnerType: lead.createdBy.partnerType,
      stoneName: lead.stoneType?.name ?? null,
      stoneCode: lead.stoneCode ?? lead.stoneType?.code ?? null,
      requestedSlabs: lead.requestedSlabs,
      requestedAreaM2: lead.requestedAreaM2 == null ? null : Number(lead.requestedAreaM2),
      siteText: lead.siteText,
      dueDate: lead.dueDate,
      note: lead.note,
      contact: lead.contact,
    };
    // Каждому получателю — на его языке (текст и кнопка «Менеджер связался»).
    const to = await partnerLeadRecipientChats(db, lead.createdById);
    const results = await Promise.allSettled(
      to.map((r) =>
        send(
          r.telegramId,
          r.managerNoTelegram
            ? `${formatPartnerLeadNotification(facts, r.locale)}\n\n${tgMessages(r.locale).managerNoTelegram(r.managerNoTelegram)}`
            : formatPartnerLeadNotification(facts, r.locale),
          lead.kind === "REQUEST" || lead.kind === "RESERVE" || lead.kind === "LEAD_TIME"
            ? { reply_markup: leadClaimKeyboard(lead.id, r.locale) }
            : undefined,
        ),
      ),
    );
    return results.filter((r) => r.status === "fulfilled" && r.value.ok).length;
  } catch (e) {
    console.warn("[partners] уведомление не отправлено:", e);
    return 0;
  }
}

/**
 * Правка 36 — ответ менеджера ушёл дизайнеру: в приложение (колокольчик +
 * push через notifyUsers) и в Telegram, если партнёр привязал бота. Только
 * слова ответа — без остатков. Звать после коммита; не бросает. Ключ
 * повтора — ответ целиком: тот же ответ второй раз не уведомляет.
 */
export async function notifyLeadAnswerSafe(
  db: Pick<PrismaClient, "lead"> & NotificationWriter,
  send: SendFn | null,
  leadId: string,
): Promise<{ inApp: number; telegram: boolean }> {
  try {
    const lead = await db.lead.findUnique({
      where: { id: leadId },
      select: {
        id: true,
        answer: true,
        answerDays: true,
        answeredAt: true,
        stoneCode: true,
        stoneType: { select: { name: true, code: true } },
        answerStoneType: { select: { name: true } },
        createdById: true,
        createdBy: { select: { role: true, isActive: true, telegramId: true, locale: true } },
      },
    });
    if (!lead?.answer || !isLeadAnswer(lead.answer) || !lead.createdById) return { inApp: 0, telegram: false };
    const partner = lead.createdBy;
    if (!partner || partner.role !== "PARTNER" || !partner.isActive) return { inApp: 0, telegram: false };
    const stone = lead.stoneType?.name ?? lead.stoneCode ?? lead.stoneType?.code ?? null;
    const alt = lead.answer === "ALTERNATIVE" ? (lead.answerStoneType?.name ?? null) : null;
    const days = lead.answer === "LEAD_TIME" ? lead.answerDays : null;
    const created = await notifyUsers(db, [lead.createdById], {
      kind: "LEAD_ANSWER",
      params: { stone, answer: lead.answer, days, alt },
      href: "/moi-zayavki",
      dedupeKey: `lead-answer:${lead.id}:${lead.answer}:${days ?? ""}:${alt ?? ""}`,
    });
    let telegram = false;
    // Telegram — только если это новый ответ (повтор ключа = уже уведомили).
    if (send && created.length > 0 && partner.telegramId) {
      const loc = userLocale(partner);
      const m = tgMessages(loc);
      const text = [
        m.leadAnswer(
          stone ?? leadsDict[loc].stoneUnknown,
          leadAnswerText({ answer: lead.answer, days, altName: alt }, loc),
        ),
        m.leadAnswerFooter,
      ].join("\n");
      const r = await send(partner.telegramId, text).catch(() => ({ ok: false }) as SendResult);
      telegram = r.ok;
    }
    return { inApp: created.length, telegram };
  } catch (e) {
    console.warn("[partners] ответ дизайнеру не уведомлён:", e);
    return { inApp: 0, telegram: false };
  }
}

// ───────────────────────── «Мои заявки» ─────────────────────────

export interface MyLeadRow {
  id: string;
  kind: LeadKind;
  /** Статус глазами партнёра (запрос брони: бронь до … / отклонена / уже занят). */
  state: PartnerLeadState;
  /** «Для кого» запроса брони. */
  clientText: string | null;
  /** Просил объём, а в бронь встала конкретная плита: «Плита №5 · ONX-T8J66». */
  reservedUnit: string | null;
  /** Ответ на «Узнать срок»: срок вида, когда владелец его указал. */
  leadTimeDays: number | null;
  status: LeadStatus;
  createdAt: Date;
  stoneName: string | null;
  stoneCode: string | null;
  /** «10 плит · 25 м²»; null — объём к этой заявке не относится (плита, срок). */
  volume: string | null;
  siteText: string | null;
  due: string | null;
  note: string | null;
  managerName: string | null;
  /** Правка 36 — ответ менеджера словами (без остатков) и предложенный похожий. */
  answerText: string | null;
  similar: { name: string; code: string } | null;
}

export const MY_LEADS_LIMIT = 100;

/**
 * Закреплённый менеджер партнёра — партнёру в «Мои заявки» (кому звонить).
 * Отключённый или сменивший роль менеджер не показывается (заявки тогда идут
 * всем менеджерам — см. partnerLeadRecipients).
 */
export async function loadMyManager(
  db: Pick<PrismaClient, "user">,
  partnerId: string,
): Promise<{ name: string; phone: string | null } | null> {
  const p = await db.user.findUnique({
    where: { id: partnerId },
    select: { partnerManager: { select: { name: true, phone: true, isActive: true, role: true } } },
  });
  const m = p?.partnerManager;
  if (!m || !m.isActive || (m.role !== "MANAGER" && m.role !== "OWNER")) return null;
  return { name: m.name, phone: m.phone };
}

/** Виды заявок, которые партнёр видит у себя (интересы — служебное). */
export const MY_LEAD_KINDS: LeadKind[] = ["REQUEST", "RESERVE", "LEAD_TIME"];

/**
 * Только свои явные заявки (интересы партнёру не показываем — это служебное):
 * заявки на объём, запросы брони и вопросы о сроке.
 */
export async function loadMyLeads(
  db: Pick<PrismaClient, "lead" | "slab" | "piece">,
  partnerId: string,
  locale: Locale = "ru",
): Promise<MyLeadRow[]> {
  const rows = await db.lead.findMany({
    where: { createdById: partnerId, kind: { in: MY_LEAD_KINDS } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MY_LEADS_LIMIT,
    select: {
      id: true,
      kind: true,
      status: true,
      createdAt: true,
      requestedSlabs: true,
      requestedAreaM2: true,
      siteText: true,
      dueDate: true,
      note: true,
      contact: true,
      stoneCode: true,
      closeReason: true,
      reservation: { select: { status: true, expiresAt: true, slab: { select: { label: true, code: true } } } },
      stoneType: { select: { name: true, code: true, leadTimeDays: true } },
      assignedManager: { select: { name: true } },
      answer: true,
      answerDays: true,
      answerStoneType: { select: { name: true, code: true } },
    },
  });
  // Открытый запрос брони на конкретную плиту / кусок: свободна ли она ещё
  // (то же, что партнёр видит в карточке словом «В наличии» / «Нет в наличии»).
  const openCodes = [
    ...new Set(
      rows
        .filter((r) => r.kind === "RESERVE" && r.status !== "CLOSED" && r.stoneCode)
        .map((r) => r.stoneCode!),
    ),
  ];
  const unitFree = new Map<string, boolean>();
  if (openCodes.length > 0) {
    const sel = { code: true, status: true, needsCheck: true } as const;
    const [slabs, pieces] = await Promise.all([
      db.slab.findMany({ where: { code: { in: openCodes } }, select: sel }),
      db.piece.findMany({ where: { code: { in: openCodes } }, select: sel }),
    ]);
    for (const u of [...slabs, ...pieces]) {
      unitFree.set(u.code, u.status === "AVAILABLE" && !u.needsCheck);
    }
  }
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    state: partnerLeadState({
      kind: r.kind,
      status: r.status,
      closeReason: r.closeReason,
      reservation: r.reservation,
      unitFree: r.stoneCode ? (unitFree.get(r.stoneCode) ?? null) : null,
      answer: r.answer,
      answerDays: r.answerDays,
    }),
    clientText: r.kind === "RESERVE" ? r.contact : null,
    reservedUnit:
      r.reservation?.status === "ACTIVE" && r.reservation.slab && r.reservation.slab.code !== r.stoneCode
        ? `${r.reservation.slab.label} · ${r.reservation.slab.code}`
        : null,
    leadTimeDays: r.kind === "LEAD_TIME" ? knownLeadTimeDays(r.stoneType?.leadTimeDays) : null,
    status: r.status,
    createdAt: r.createdAt,
    stoneName: r.stoneType?.name ?? null,
    stoneCode: r.stoneCode ?? r.stoneType?.code ?? null,
    volume:
      r.kind !== "REQUEST" && r.requestedSlabs == null && r.requestedAreaM2 == null
        ? null
        : volumeText(
            r.requestedSlabs,
            r.requestedAreaM2 == null ? null : Number(r.requestedAreaM2),
            locale,
          ),
    siteText: r.siteText,
    due: formatDueDate(r.dueDate),
    note: r.note,
    managerName: r.assignedManager?.name ?? null,
    answerText: r.answer
      ? leadAnswerText(
          {
            answer: r.answer,
            days: r.answer === "LEAD_TIME" ? r.answerDays : null,
            altName: r.answer === "ALTERNATIVE" ? (r.answerStoneType?.name ?? null) : null,
          },
          locale,
        )
      : null,
    similar: r.answer === "ALTERNATIVE" && r.answerStoneType ? r.answerStoneType : null,
  }));
}

// ───────────────────────── Заявка → продажа ─────────────────────────

export interface LeadSalePrefill {
  leadId: string;
  stoneTypeId: string;
  stoneName: string;
  qtySlabs: string;
  qtyAreaM2: string;
  siteText: string | null;
  due: string | null;
  partnerName: string;
  partnerType: PartnerType | null;
}

/**
 * Префилл формы продажи из заявки партнёра. Только открытая явная заявка
 * партнёра с камнем и ещё без продажи; иначе null (форма как обычно).
 */
export async function loadLeadSalePrefill(
  db: Pick<PrismaClient, "lead">,
  leadId: string | null | undefined,
): Promise<LeadSalePrefill | null> {
  if (!leadId) return null;
  const l = await db.lead.findUnique({
    where: { id: leadId },
    select: {
      id: true,
      kind: true,
      status: true,
      saleRecordId: true,
      requestedSlabs: true,
      requestedAreaM2: true,
      siteText: true,
      dueDate: true,
      stoneType: { select: { id: true, name: true } },
      createdBy: { select: { name: true, role: true, partnerType: true } },
    },
  });
  if (!l || !l.stoneType || !l.createdBy || l.createdBy.role !== "PARTNER") return null;
  if (l.kind !== "REQUEST" || l.status === "CLOSED" || l.saleRecordId) return null;
  return {
    leadId: l.id,
    stoneTypeId: l.stoneType.id,
    stoneName: l.stoneType.name,
    qtySlabs: l.requestedSlabs != null ? String(l.requestedSlabs) : "",
    qtyAreaM2: l.requestedAreaM2 != null ? String(Number(l.requestedAreaM2)).replace(".", ",") : "",
    siteText: l.siteText,
    due: formatDueDate(l.dueDate),
    partnerName: l.createdBy.name,
    partnerType: l.createdBy.partnerType,
  };
}

/**
 * После продажи: закрыть заявку со ссылкой на продажу. Условие в UPDATE
 * (открыта, без продажи, камень тот же) — повторная или чужая отправка ничего
 * не ломает. «История» — STATUS_CHANGE по заявке. Возвращает, закрыли ли.
 */
export async function closeLeadWithSale(
  db: Pick<PrismaClient, "$transaction">,
  args: { leadId: string; saleId: string; managerId: string; stoneTypeId: string },
): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const res = await tx.lead.updateMany({
      where: {
        id: args.leadId,
        kind: "REQUEST",
        status: { not: "CLOSED" },
        saleRecordId: null,
        stoneTypeId: args.stoneTypeId,
      },
      data: { status: "CLOSED", saleRecordId: args.saleId, assignedManagerId: args.managerId },
    });
    if (res.count !== 1) return false;
    await tx.auditLog.create({
      data: {
        userId: args.managerId,
        action: "STATUS_CHANGE",
        entityType: "Lead",
        entityId: args.leadId,
        payload: { kind: "lead.sale", to: "CLOSED", saleRecordId: args.saleId } as Prisma.InputJsonValue,
      },
    });
    return true;
  });
}

// ───────────────────────── «Сводка» → «Партнёры» ─────────────────────────

export interface PartnerSummaryRow {
  partnerId: string;
  name: string;
  type: PartnerType | null;
  managerName: string | null;
  requests: number;
  interests: number;
  sales: number;
  amountUzs: number;
  amountUsd: number;
}

type SummaryDb = Pick<PrismaClient, "user" | "lead">;

/**
 * По каждому партнёру за период: заявки, интересы (просмотр + текстура),
 * продажи по его заявкам и их сумма (сум и $ раздельно, за вычетом возвратов).
 * Период — по дате заявки (для продаж — по дате продажи).
 */
export async function loadPartnerSummary(
  db: SummaryDb,
  range: { from: Date | null; to: Date | null },
  locale: Locale = "ru",
): Promise<PartnerSummaryRow[]> {
  const disabled = (partnersDict[locale] ?? partnersDict.ru).disabledSuffix;
  const created: Prisma.DateTimeFilter = {};
  if (range.from) created.gte = range.from;
  if (range.to) created.lt = range.to;
  const hasRange = range.from !== null || range.to !== null;

  const [partners, counts, sold] = await Promise.all([
    db.user.findMany({
      where: { role: "PARTNER" },
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        isActive: true,
        partnerType: true,
        partnerManager: { select: { name: true } },
      },
    }),
    db.lead.groupBy({
      by: ["createdById", "kind"],
      where: {
        createdBy: { role: "PARTNER" },
        ...(hasRange ? { createdAt: created } : {}),
      },
      _count: { _all: true },
    }),
    db.lead.findMany({
      where: {
        createdBy: { role: "PARTNER" },
        saleRecordId: { not: null },
        ...(hasRange ? { saleRecord: { soldAt: created } } : {}),
      },
      select: {
        createdById: true,
        saleRecord: { select: { price: true, returnedAmount: true, currency: true, returnedAt: true } },
      },
    }),
  ]);

  const rows = new Map<string, PartnerSummaryRow>(
    partners.map((p) => [
      p.id,
      {
        partnerId: p.id,
        name: p.isActive ? p.name : `${p.name} ${disabled}`,
        type: p.partnerType,
        managerName: p.partnerManager?.name ?? null,
        requests: 0,
        interests: 0,
        sales: 0,
        amountUzs: 0,
        amountUsd: 0,
      },
    ]),
  );
  for (const c of counts) {
    const r = c.createdById ? rows.get(c.createdById) : undefined;
    if (!r) continue;
    if (c.kind === "REQUEST" || c.kind === "RESERVE" || c.kind === "LEAD_TIME") r.requests += c._count._all;
    else r.interests += c._count._all;
  }
  for (const s of sold) {
    const r = s.createdById ? rows.get(s.createdById) : undefined;
    const sr = s.saleRecord;
    // Полностью возвращённая продажа не считается (как в «Сводке»).
    if (!r || !sr || sr.returnedAt) continue;
    r.sales += 1;
    // Чистая сумма — за вычетом частичных возвратов (sale-net, целые копейки).
    const net = Number(netDecStr(sr.price, sr.returnedAmount, 2) ?? 0);
    if (sr.currency === "USD") r.amountUsd = round2(r.amountUsd + net);
    else r.amountUzs = round2(r.amountUzs + net);
  }
  return [...rows.values()];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Вид камня продажи (через плиту / кусок / партию / узор). */
export async function saleStoneTypeId(
  db: Pick<PrismaClient, "saleRecord">,
  saleId: string,
): Promise<string | null> {
  const s = await db.saleRecord.findUnique({
    where: { id: saleId },
    select: {
      slab: { select: { stoneTypeId: true } },
      piece: { select: { stoneTypeId: true } },
      batch: { select: { stoneTypeId: true } },
      batchPattern: { select: { batch: { select: { stoneTypeId: true } } } },
    },
  });
  if (!s) return null;
  return (
    s.slab?.stoneTypeId ??
    s.piece?.stoneTypeId ??
    s.batch?.stoneTypeId ??
    s.batchPattern?.batch.stoneTypeId ??
    null
  );
}

// ─────────────── Правка 30: «Интерес» — история партнёра, не заявка ───────────────
// Просмотр камня (VIEW) и скачивание текстуры (TEXTURE_DOWNLOAD) не попадают ни
// в очередь «Заявок», ни в счётчики. Сотрудник видит их тихой строкой в карточке
// партнёра: «Смотрел: … · скачал текстуру: …» — без статусов и кнопок.

/** Сколько камней показывать в истории интереса одного партнёра. */
export const PARTNER_INTEREST_LIMIT = 20;

export interface PartnerInterestItem {
  stone: string;
  at: Date;
}

export interface PartnerInterestHistory {
  viewed: PartnerInterestItem[];
  textures: PartnerInterestItem[];
}

export interface PartnerInterestRow {
  createdById: string | null;
  kind: LeadKind;
  updatedAt: Date;
  stoneCode: string | null;
  stoneType: { name: string } | null;
}

/**
 * Чистая свёртка: строки уже отсортированы «свежие сверху». Повтор того же
 * камня (тот же вид интереса) отбрасывается, на партнёра — не больше `limit`.
 */
export function buildPartnerInterestHistory(
  rows: readonly PartnerInterestRow[],
  limit: number = PARTNER_INTEREST_LIMIT,
): Map<string, PartnerInterestHistory> {
  const out = new Map<string, PartnerInterestHistory>();
  const seen = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!r.createdById) continue;
    if (r.kind !== "VIEW" && r.kind !== "TEXTURE_DOWNLOAD") continue;
    const stone = r.stoneType?.name ?? r.stoneCode;
    if (!stone) continue;
    let h = out.get(r.createdById);
    let keys = seen.get(r.createdById);
    if (!h || !keys) {
      h = { viewed: [], textures: [] };
      keys = new Set();
      out.set(r.createdById, h);
      seen.set(r.createdById, keys);
    }
    if (keys.size >= limit) continue;
    const key = `${r.kind}:${stone}`;
    if (keys.has(key)) continue;
    keys.add(key);
    (r.kind === "VIEW" ? h.viewed : h.textures).push({ stone, at: r.updatedAt });
  }
  return out;
}

/** История интереса для списка партнёров (один запрос, ограничен). */
export async function loadPartnerInterestHistory(
  db: Pick<PrismaClient, "lead">,
  partnerIds: readonly string[],
): Promise<Map<string, PartnerInterestHistory>> {
  if (partnerIds.length === 0) return new Map();
  const rows = await db.lead.findMany({
    where: { createdById: { in: [...partnerIds] }, kind: { in: ["VIEW", "TEXTURE_DOWNLOAD"] } },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: 5000,
    select: {
      createdById: true,
      kind: true,
      updatedAt: true,
      stoneCode: true,
      stoneType: { select: { name: true } },
    },
  });
  return buildPartnerInterestHistory(rows);
}
