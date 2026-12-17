// A1 / W8-A (TZ §6.8) — Лиды дизайнера/партнёра. Тонкий слой над Prisma +
// чистые хелперы. Партнёрский REQUEST и пассивный VIEW (§6.8.5 «даже если
// дизайнер просто посмотрел») становятся Lead(NEW) для менеджера.
//
// Уклад как у reservations.ts / photo-requests.ts: db передаётся ПАРАМЕТРОМ
// (dependency-injection), никакого top-level импорта "@/lib/db" — поэтому чистые
// хелперы (canTransitionLead, LEAD_STATUS_RU) импортируются в unit-тесты без
// инстанцирования Prisma. Типы из @prisma/client — только `import type`
// (стираются при сборке).

import type {
  Prisma,
  PrismaClient,
  LeadStatus,
  LeadKind,
  LeadSource,
  LeadAnswer,
  PartnerType,
} from "@prisma/client";

import type { Locale } from "@/lib/i18n/locale";
import leadsDict from "@/i18n/leads";
import { leadTimeAbout } from "@/lib/lead-time";

export type { LeadStatus, LeadKind, LeadSource, LeadAnswer };

/** Минимальный контракт клиента БД (реальный PrismaClient или tx). */
type Db = PrismaClient | Prisma.TransactionClient;

/** Все статусы лида по порядку (для UI и валидации «это вообще статус?»). */
export const LEAD_STATUSES: readonly LeadStatus[] = [
  "NEW",
  "CONTACTED",
  "CLOSED",
] as const;

/** RU-подписи статусов (только для отображения; код-статус остаётся EN). */
export const LEAD_STATUS_RU: Record<LeadStatus, string> = leadsDict.ru.status;

/** Подпись статуса на языке интерфейса (src/i18n/leads.ts). */
export function leadStatusLabel(s: LeadStatus, locale: Locale = "ru"): string {
  return (leadsDict[locale] ?? leadsDict.ru).status[s] ?? s;
}

/** W8-A — kind labels: manager must never confuse view with request. */
export const LEAD_KIND_RU: Record<LeadKind, string> = leadsDict.ru.kind;

export function leadKindLabel(k: LeadKind, locale: Locale = "ru"): string {
  return (leadsDict[locale] ?? leadsDict.ru).kind[k] ?? k;
}

export const LEAD_KINDS: readonly LeadKind[] = [
  "REQUEST",
  "VIEW",
  "TEXTURE_DOWNLOAD",
  "RESERVE",
  "LEAD_TIME",
] as const;

/** ТЗ №20 H (§9.2) — источник заявки в «Заявках». */
export const LEAD_SOURCE_RU: Record<LeadSource, string> = leadsDict.ru.source;

export function leadSourceLabel(s: LeadSource, locale: Locale = "ru"): string {
  return (leadsDict[locale] ?? leadsDict.ru).source[s] ?? s;
}

export function isLeadKind(v: string): v is LeadKind {
  return (LEAD_KINDS as readonly string[]).includes(v);
}

/**
 * Pure rule for passive VIEW (unit-tested, no DB).
 * Meaningful signal = identified PARTNER opened a stone card once.
 * Dedupe:
 *  - open REQUEST for same partner+stone → skip (request is stronger)
 *  - open VIEW for same pair → touch existing (no second row)
 *  - else → create one VIEW lead
 */
export function decidePassiveViewAction(input: {
  existingOpenRequest: boolean;
  existingOpenViewId: string | null;
}): "skip" | "create" | { touch: string } {
  if (input.existingOpenRequest) return "skip";
  if (input.existingOpenViewId) return { touch: input.existingOpenViewId };
  return "create";
}

/**
 * Разрешённые переходы статуса — только ВПЕРЁД (NEW → CONTACTED → CLOSED).
 * Назад/по кругу нельзя: заявка не «оживает» после закрытия (проще и честнее).
 */
export const LEAD_STATUS_FLOW: Record<LeadStatus, readonly LeadStatus[]> = {
  NEW: ["CONTACTED", "CLOSED"],
  CONTACTED: ["CLOSED"],
  CLOSED: [],
};

/** Строка — валидный статус лида? (форма шлёт свободный текст.) */
export function isLeadStatus(v: string): v is LeadStatus {
  return (LEAD_STATUSES as readonly string[]).includes(v);
}

/** Разрешён ли переход from → to (только вперёд по потоку). */
export function canTransitionLead(from: LeadStatus, to: LeadStatus): boolean {
  return LEAD_STATUS_FLOW[from]?.includes(to) ?? false;
}

/** Типизированная ошибка домена лидов (маршрутизируется в UI по .code). */
export class LeadError extends Error {
  constructor(public code: "notfound" | "status" | "transition") {
    super(code);
    this.name = "LeadError";
  }
}

export interface CreateLeadInput {
  createdById: string;
  stoneTypeId: string | null;
  requestedSlabs: number | null;
  requestedAreaM2: number | null;
  contact: string | null;
  note: string | null;
  /** Default REQUEST (explicit form). VIEW only via recordPassiveView. */
  kind?: LeadKind;
  /** ТЗ №20 L — объект текстом, срок, код камня с карточки. */
  siteText?: string | null;
  dueDate?: Date | null;
  stoneCode?: string | null;
}

/**
 * Создать лид (status = NEW). Никакой авторизации/парсинга здесь — их делает
 * вызывающий action (requestLead): сюда приходят уже разобранные значения.
 */
export async function createLead(
  db: Db,
  input: CreateLeadInput,
): Promise<{ id: string }> {
  return db.lead.create({
    data: {
      createdById: input.createdById,
      stoneTypeId: input.stoneTypeId,
      kind: input.kind ?? "REQUEST",
      requestedSlabs: input.requestedSlabs,
      requestedAreaM2: input.requestedAreaM2,
      contact: input.contact,
      note: input.note,
      siteText: input.siteText ?? null,
      dueDate: input.dueDate ?? null,
      stoneCode: input.stoneCode ?? null,
      status: "NEW",
    },
    select: { id: true },
  });
}

/**
 * W8-A / §6.8.5 — passive interest: identified PARTNER opened a stone card.
 * Not called on anonymous / non-PARTNER. Not on every list render — only stone
 * detail open (caller: kamen/[id] page once per navigation).
 *
 * Dedupe: at most one open (NEW|CONTACTED) VIEW per (partner, stoneType).
 * If an open REQUEST already exists for the pair, skip VIEW (request wins).
 * Returns { id, created } for tests.
 */
export async function recordPassiveView(
  db: Db,
  input: { createdById: string; stoneTypeId: string },
): Promise<{ id: string; created: boolean }> {
  const stoneTypeId = input.stoneTypeId.trim();
  if (!stoneTypeId) {
    return { id: "", created: false };
  }

  const open = await db.lead.findMany({
    where: {
      createdById: input.createdById,
      stoneTypeId,
      status: { in: ["NEW", "CONTACTED"] },
      kind: { in: ["VIEW", "REQUEST"] },
    },
    select: { id: true, kind: true },
    // Bound: partner rarely has > a few open leads on one stone.
    take: 10,
    orderBy: { createdAt: "desc" },
  });

  const existingOpenRequest = open.some((l) => l.kind === "REQUEST");
  const existingOpenViewId =
    open.find((l) => l.kind === "VIEW")?.id ?? null;

  const decision = decidePassiveViewAction({
    existingOpenRequest,
    existingOpenViewId,
  });

  if (decision === "skip") {
    // Stronger signal already exists — return that request id for tracing.
    const req = open.find((l) => l.kind === "REQUEST")!;
    return { id: req.id, created: false };
  }
  if (typeof decision === "object" && "touch" in decision) {
    // Touch updatedAt so manager sees recent interest without a new row.
    await db.lead.update({
      where: { id: decision.touch },
      data: { updatedAt: new Date() },
      select: { id: true },
    });
    return { id: decision.touch, created: false };
  }

  const created = await db.lead.create({
    data: {
      createdById: input.createdById,
      stoneTypeId,
      kind: "VIEW",
      requestedSlabs: null,
      requestedAreaM2: null,
      contact: null,
      note: null,
      status: "NEW",
    },
    select: { id: true },
  });
  return { id: created.id, created: true };
}

/**
 * ТЗ №20 J (§11.2) — партнёр скачал текстуру → «Интерес: скачал текстуру».
 * Как и просмотр: не больше одного ОТКРЫТОГО интереса на (партнёр, код
 * текстуры). Повторное скачивание того же архива лишь освежает строку —
 * иначе каждый клик давал новую строку в «Заявках» и новое сообщение
 * менеджеру. Уведомлять — только при `created: true`.
 */
export async function recordTextureDownload(
  db: Db,
  input: { createdById: string; stoneTypeId: string; stoneCode: string },
): Promise<{ id: string; created: boolean }> {
  const open = await db.lead.findFirst({
    where: {
      createdById: input.createdById,
      kind: "TEXTURE_DOWNLOAD",
      stoneCode: input.stoneCode,
      status: { in: ["NEW", "CONTACTED"] },
    },
    select: { id: true },
    orderBy: { createdAt: "desc" },
  });
  if (open) {
    await db.lead.update({
      where: { id: open.id },
      data: { updatedAt: new Date() },
      select: { id: true },
    });
    return { id: open.id, created: false };
  }
  const created = await db.lead.create({
    data: {
      createdById: input.createdById,
      source: "PARTNER",
      kind: "TEXTURE_DOWNLOAD",
      stoneTypeId: input.stoneTypeId,
      stoneCode: input.stoneCode,
      status: "NEW",
    },
    select: { id: true },
  });
  return { id: created.id, created: true };
}

/** Строка лида для страницы /zayavki (имена связей — плоско, только нужное). */
export interface LeadListItem {
  id: string;
  status: LeadStatus;
  kind: LeadKind;
  requestedSlabs: number | null;
  requestedAreaM2: Prisma.Decimal | null;
  contact: string | null;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
  /** null — заявка клиента без входа (source = QR_CATALOG). */
  createdBy: {
    name: string;
    role: string;
    partnerType: PartnerType | null;
    /** Телефон партнёра — менеджеру перезвонить (§6.8 шаг 6). */
    phone: string | null;
    /** Закреплённый менеджер партнёра (ему уходят уведомления). */
    partnerManager: { id: string; name: string } | null;
  } | null;
  stoneType: { id: string; name: string; leadTimeDays?: number | null } | null;
  assignedManager: { name: string } | null;
  // ТЗ №20 H — заявка с карточки по QR.
  source: LeadSource;
  clientName: string | null;
  clientPhone: string | null;
  stoneCode: string | null;
  client: { id: string; name: string } | null;
  // ТЗ №20 L — заявка партнёра: объект, срок, продажа по заявке.
  siteText: string | null;
  dueDate: Date | null;
  saleRecordId: string | null;
  createdById: string | null;
  saleRecord: { customerName: string | null; soldAt: Date } | null;
  // Запрос брони партнёра: поставленная бронь или причина отказа.
  closeReason: string | null;
  reservation: { id: string; status: string; expiresAt: Date } | null;
  // Правка 36 — ответ менеджера дизайнеру.
  answer: LeadAnswer | null;
  answerDays: number | null;
  answeredAt: Date | null;
  answerStoneType: { id: string; name: string; code: string } | null;
}

/** Hard cap for manager queue — avoids unbounded scan. */
export const LEAD_LIST_LIMIT = 200;

/** Общий select строки заявки — один набор полей для списка и для страниц. */
const leadListSelect = {
  id: true,
  status: true,
  kind: true,
  requestedSlabs: true,
  requestedAreaM2: true,
  contact: true,
  note: true,
  createdAt: true,
  updatedAt: true,
  createdBy: {
    select: {
      name: true,
      role: true,
      partnerType: true,
      phone: true,
      partnerManager: { select: { id: true, name: true } },
    },
  },
  stoneType: { select: { id: true, name: true, leadTimeDays: true } },
  assignedManager: { select: { name: true } },
  source: true,
  clientName: true,
  clientPhone: true,
  stoneCode: true,
  client: { select: { id: true, name: true } },
  // ТЗ №20 L — тип партнёра, объект, срок, продажа по заявке.
  siteText: true,
  dueDate: true,
  saleRecordId: true,
  createdById: true,
  saleRecord: { select: { customerName: true, soldAt: true } },
  closeReason: true,
  reservation: { select: { id: true, status: true, expiresAt: true } },
  answer: true,
  answerDays: true,
  answeredAt: true,
  answerStoneType: { select: { id: true, name: true, code: true } },
} satisfies Prisma.LeadSelect;

/**
 * Порядок списка: сначала новые (status ASC = NEW → CONTACTED → CLOSED),
 * внутри статуса — свежие сверху. `id` — тай-брейк для keyset-страниц.
 */
const LEADS_ORDER_BY: Prisma.LeadOrderByWithRelationInput[] = [
  { status: "asc" },
  { createdAt: "desc" },
  { id: "desc" },
];

/**
 * Список лидов для менеджера/владельца. По умолчанию — все, новые сверху
 * (индекс status, createdAt). Опционально фильтр по статусу. Always bounded.
 */
export async function listLeads(
  db: Db,
  opts: { status?: LeadStatus; take?: number } = {},
): Promise<LeadListItem[]> {
  const take = Math.min(
    Math.max(opts.take ?? LEAD_LIST_LIMIT, 1),
    LEAD_LIST_LIMIT,
  );
  return db.lead.findMany({
    where: opts.status ? { status: opts.status } : undefined,
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take,
    select: leadListSelect,
  });
}

// ───────────── W3-T5: keyset-страницы для /zayavki ─────────────
// Очередь заявок росла молча: после 200-й строки заявка просто исчезала со
// страницы — «ни один интерес не теряется» переставало быть правдой.
//
// Составной курсор по ПОЛНОМУ порядку (status, createdAt, id), как в
// debts.ts / sale-history.ts. Курсор только по id поверх многоколоночного
// порядка пропускает и дублирует строки на совпадающих createdAt.

export const LEADS_PAGE_SIZE = 50;

export type LeadsListCursor = {
  status: LeadStatus;
  createdAt: Date;
  id: string;
};

/** Курсор: `${status}_${createdAt.toISOString()}_${id}`. */
export function encodeLeadsCursor(c: LeadsListCursor): string {
  return `${c.status}_${c.createdAt.toISOString()}_${c.id}`;
}

/** Мусор / легаси-курсор «только id» → null (пустая страница, не рестарт). */
export function parseLeadsCursor(
  raw: string | null | undefined,
): LeadsListCursor | null {
  if (!raw) return null;
  const s = raw.trim();
  const i1 = s.indexOf("_");
  if (i1 <= 0) return null;
  const status = s.slice(0, i1);
  if (!isLeadStatus(status)) return null;
  const i2 = s.indexOf("_", i1 + 1);
  if (i2 <= i1 + 1) return null;
  const id = s.slice(i2 + 1);
  if (!id) return null;
  const createdAt = new Date(s.slice(i1 + 1, i2));
  if (Number.isNaN(createdAt.getTime())) return null;
  return { status, createdAt, id };
}

/** Статусы, идущие СТРОГО после данного в порядке LEAD_STATUSES (status ASC). */
export function leadStatusesAfter(status: LeadStatus): LeadStatus[] {
  const i = LEAD_STATUSES.indexOf(status);
  return i < 0 ? [] : [...LEAD_STATUSES].slice(i + 1);
}

/**
 * Keyset-хвост для порядка status ASC, createdAt DESC, id DESC.
 *
 * Enum-фильтр в Prisma не умеет `gt`, поэтому шаг «статус ниже курсора» —
 * это явный `in` по оставшимся статусам, а не сравнение.
 */
export function leadsKeysetWhere(
  cursor: LeadsListCursor,
): Prisma.LeadWhereInput {
  const sameStatus: Prisma.LeadWhereInput = {
    AND: [
      { status: cursor.status },
      {
        OR: [
          { createdAt: { lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, id: { lt: cursor.id } },
        ],
      },
    ],
  };
  const after = leadStatusesAfter(cursor.status);
  return after.length > 0
    ? { OR: [sameStatus, { status: { in: after } }] }
    : sameStatus;
}

/** Пассивные отметки интереса — история партнёра, а не заявки в очередь. */
export const PASSIVE_LEAD_KINDS = ["VIEW", "TEXTURE_DOWNLOAD"] as const satisfies readonly LeadKind[];

/**
 * Правка 29 — «Мои партнёры» с запасом: скрыть только заявки партнёров,
 * закреплённых за ДРУГИМ действующим менеджером/владельцем. Без менеджера,
 * с отключённым менеджером и заявки без партнёра (QR) — видны всем.
 */
export function mineScopeWhere(managerId: string): Prisma.LeadWhereInput {
  return {
    NOT: {
      createdBy: {
        role: "PARTNER",
        partnerManagerId: { not: managerId },
        partnerManager: { isActive: true, role: { in: ["MANAGER", "OWNER"] } },
      },
    },
  };
}

/** «Ждут ответа»: заявка партнёра в работе (связался), ответа ещё нет. */
export const AWAITING_ANSWER_WHERE: Prisma.LeadWhereInput = {
  status: "CONTACTED",
  answeredAt: null,
  createdBy: { role: "PARTNER" },
};

/** Полный where страницы: фильтры + keyset (отдельной веткой AND). */
export function leadsPageWhere(args: {
  status?: LeadStatus;
  cursor: LeadsListCursor | null;
  /** ТЗ №20 L (§13.1) — фильтр «Тип партнёра» в «Заявках». */
  partnerType?: PartnerType;
  /** ТЗ №20 L — заявки одного партнёра (ссылка из «Партнёров»). */
  partnerId?: string;
  /**
   * «Мои партнёры»: заявки партнёров, закреплённых за этим менеджером
   * (partnerManagerId) — те же, что приходят ему в Telegram.
   */
  partnerManagerId?: string;
  /**
   * Правка 29 — вид менеджера по умолчанию «Мои партнёры»: заявки его
   * партнёров ПЛЮС всё, что не закреплено ни за кем из действующих менеджеров
   * (партнёр без менеджера, менеджер отключён, заявка клиента по QR) — чтобы
   * ничего не потерялось. Чужие партнёры (с действующим менеджером) — скрыты.
   */
  mineScopeManagerId?: string;
  /** Правка 29 — «Ждут ответа»: менеджер связался, ответа дизайнеру ещё нет. */
  awaiting?: boolean;
}): Prisma.LeadWhereInput | undefined {
  // Правка 30: просмотр камня и скачивание текстуры — не заявки (звонить не нужно).
  // В очереди, счётчике и на «Сегодня» — только то, что партнёр отправил сам.
  const parts: Prisma.LeadWhereInput[] = [{ kind: { notIn: [...PASSIVE_LEAD_KINDS] } }];
  if (args.status) parts.push({ status: args.status });
  if (args.partnerId) parts.push({ createdById: args.partnerId });
  if (args.partnerManagerId) {
    parts.push({ createdBy: { role: "PARTNER", partnerManagerId: args.partnerManagerId } });
  }
  if (args.partnerType) parts.push({ createdBy: { role: "PARTNER", partnerType: args.partnerType } });
  if (args.mineScopeManagerId) parts.push(mineScopeWhere(args.mineScopeManagerId));
  if (args.awaiting) parts.push(AWAITING_ANSWER_WHERE);
  const base: Prisma.LeadWhereInput | undefined =
    parts.length === 0 ? undefined : parts.length === 1 ? parts[0] : { AND: parts };
  if (!args.cursor) return base;
  const keyset = leadsKeysetWhere(args.cursor);
  return base ? { AND: [base, keyset] } : keyset;
}

/**
 * Страница очереди заявок. `nextCursor !== null` ⟺ есть ещё строки
 * (инвариант /poisk): «Показать ещё» рисуется ровно тогда, когда курсор задан.
 */
export async function listLeadsPage(
  db: Db,
  opts: {
    status?: LeadStatus;
    cursor?: string | null;
    pageSize?: number;
    partnerType?: PartnerType;
    partnerId?: string;
    partnerManagerId?: string;
    mineScopeManagerId?: string;
    awaiting?: boolean;
  } = {},
): Promise<{ items: LeadListItem[]; nextCursor: string | null }> {
  const pageSize = Math.min(
    LEAD_LIST_LIMIT,
    Math.max(1, opts.pageSize ?? LEADS_PAGE_SIZE),
  );

  // Непустой, но неразбираемый курсор → пустая страница, без тихого рестарта.
  if (opts.cursor != null && String(opts.cursor).trim() !== "") {
    if (!parseLeadsCursor(opts.cursor)) {
      return { items: [], nextCursor: null };
    }
  }
  const cursor = parseLeadsCursor(opts.cursor);

  const rows = await db.lead.findMany({
    where: leadsPageWhere({
      status: opts.status,
      cursor,
      partnerType: opts.partnerType,
      partnerId: opts.partnerId,
      partnerManagerId: opts.partnerManagerId,
      mineScopeManagerId: opts.mineScopeManagerId,
      awaiting: opts.awaiting,
    }),
    orderBy: LEADS_ORDER_BY,
    take: pageSize + 1,
    select: leadListSelect,
  });

  const page = rows.slice(0, pageSize);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > pageSize && last
      ? encodeLeadsCursor({
          status: last.status,
          createdAt: last.createdAt,
          id: last.id,
        })
      : null;

  return { items: page, nextCursor };
}

/**
 * Сменить статус лида (NEW → CONTACTED → CLOSED) и закрепить менеджера,
 * взявшего заявку. Валидирует: статус существует, лид найден, переход разрешён.
 * Пишет AuditLog(STATUS_CHANGE, entityType "Lead") — БЕЗ нового enum-значения
 * (тот же приём, что accounts/actions.ts для User). Всё в одной транзакции.
 */
export async function updateLeadStatus(
  db: PrismaClient,
  params: { id: string; status: string; managerId: string },
): Promise<{ id: string; status: LeadStatus }> {
  if (!isLeadStatus(params.status)) throw new LeadError("status");
  const next = params.status;

  return db.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({
      where: { id: params.id },
      select: { id: true, status: true, kind: true, createdById: true },
    });
    if (!lead) throw new LeadError("notfound");
    if (!canTransitionLead(lead.status, next)) throw new LeadError("transition");

    // Запрос брони / вопрос о сроке партнёра держит dedupeKey, пока открыт
    // («один открытый на камень»): закрыли — партнёр может спросить снова.
    const freeKey =
      next === "CLOSED" && lead.createdById !== null && (lead.kind === "RESERVE" || lead.kind === "LEAD_TIME");
    const updated = await tx.lead.update({
      where: { id: params.id },
      data: {
        status: next,
        assignedManagerId: params.managerId,
        ...(freeKey ? { dedupeKey: null } : {}),
      },
      select: { id: true, status: true },
    });
    await tx.auditLog.create({
      data: {
        userId: params.managerId,
        action: "STATUS_CHANGE",
        entityType: "Lead",
        entityId: params.id,
        payload: {
          kind: "lead.status",
          from: lead.status,
          to: next,
        } as Prisma.InputJsonValue,
      },
    });
    return updated;
  });
}

// ───────────── Правка 36: ответ дизайнеру одним нажатием ─────────────
// «Есть — забронировать» / «Нет — предложить похожий» / «Срок…». Ответ
// пишется в заявку, заявка уходит в работу (NEW → CONTACTED) за этим
// менеджером. Партнёр видит ТОЛЬКО ответ — без остатков и количеств.

export const LEAD_ANSWERS: readonly LeadAnswer[] = ["AVAILABLE", "ALTERNATIVE", "LEAD_TIME"] as const;

/** Заявки, на которые отвечают дизайнеру (интересы — нет, их не отправляли). */
export const ANSWERABLE_LEAD_KINDS: readonly LeadKind[] = ["REQUEST", "RESERVE", "LEAD_TIME"] as const;

export function isLeadAnswer(v: string): v is LeadAnswer {
  return (LEAD_ANSWERS as readonly string[]).includes(v);
}

/** Быстрые сроки для «Срок…» (дни). */
export const LEAD_ANSWER_DAY_PRESETS = [7, 14, 30, 60] as const;

/** Ответ можно дать: заявка партнёра нужного вида и ещё не закрыта. */
export function canAnswerLead(l: {
  kind: LeadKind;
  status: LeadStatus;
  createdBy: { role: string } | null;
}): boolean {
  return l.createdBy?.role === "PARTNER" && ANSWERABLE_LEAD_KINDS.includes(l.kind) && l.status !== "CLOSED";
}

export type LeadAnswerErrorCode = "notfound" | "closed" | "answer" | "days" | "stone";

export class LeadAnswerError extends Error {
  constructor(public code: LeadAnswerErrorCode) {
    super(code);
    this.name = "LeadAnswerError";
  }
}

export interface LeadAnswerInput {
  answer: LeadAnswer;
  /** ALTERNATIVE: предложенный вид (может быть null — «просто нет»). */
  stoneTypeId: string | null;
  /** LEAD_TIME: срок в днях 1–365. */
  days: number | null;
}

/**
 * Разбор формы ответа (чисто): ответ, срок (целое 1–365), похожий камень.
 * Лишние поля для другого ответа отбрасываются.
 */
export function parseLeadAnswer(raw: {
  answer?: unknown;
  days?: unknown;
  stoneTypeId?: unknown;
}): { ok: true; value: LeadAnswerInput } | { ok: false; error: LeadAnswerErrorCode } {
  const answer = String(raw.answer ?? "").trim();
  if (!isLeadAnswer(answer)) return { ok: false, error: "answer" };
  if (answer === "LEAD_TIME") {
    const s = String(raw.days ?? "").trim();
    if (!/^\d{1,3}$/.test(s)) return { ok: false, error: "days" };
    const n = Number(s);
    if (n < 1 || n > 365) return { ok: false, error: "days" };
    return { ok: true, value: { answer, days: n, stoneTypeId: null } };
  }
  if (answer === "ALTERNATIVE") {
    const id = String(raw.stoneTypeId ?? "").trim();
    if (id && !/^[A-Za-z0-9_-]{1,60}$/.test(id)) return { ok: false, error: "stone" };
    return { ok: true, value: { answer, days: null, stoneTypeId: id || null } };
  }
  return { ok: true, value: { answer, days: null, stoneTypeId: null } };
}

/**
 * Записать ответ менеджера. `changed: false` — тот же ответ уже стоит (двойной
 * тап / вторая вкладка): ничего не пишем и партнёра второй раз не уведомляем.
 * Условный UPDATE (status ≠ CLOSED) — закрытая параллельно заявка не оживает.
 */
export async function answerLead(
  db: PrismaClient,
  params: { id: string; managerId: string; input: LeadAnswerInput; now?: Date },
): Promise<{ id: string; partnerId: string; changed: boolean }> {
  const { input } = params;
  return db.$transaction(async (tx) => {
    const lead = await tx.lead.findUnique({
      where: { id: params.id },
      select: {
        id: true,
        kind: true,
        status: true,
        stoneTypeId: true,
        createdById: true,
        answer: true,
        answerDays: true,
        answerStoneTypeId: true,
        createdBy: { select: { role: true } },
      },
    });
    if (!lead || !lead.createdById || lead.createdBy?.role !== "PARTNER" || !ANSWERABLE_LEAD_KINDS.includes(lead.kind)) {
      throw new LeadAnswerError("notfound");
    }
    if (lead.status === "CLOSED") throw new LeadAnswerError("closed");
    if (input.stoneTypeId) {
      if (input.stoneTypeId === lead.stoneTypeId) throw new LeadAnswerError("stone");
      const alt = await tx.stoneType.findUnique({
        where: { id: input.stoneTypeId },
        select: { id: true, isArchived: true },
      });
      if (!alt || alt.isArchived) throw new LeadAnswerError("stone");
    }
    if (
      lead.answer === input.answer &&
      (lead.answerDays ?? null) === input.days &&
      (lead.answerStoneTypeId ?? null) === input.stoneTypeId
    ) {
      return { id: lead.id, partnerId: lead.createdById, changed: false };
    }
    const res = await tx.lead.updateMany({
      where: { id: lead.id, status: { not: "CLOSED" } },
      data: {
        answer: input.answer,
        answerDays: input.days,
        answerStoneTypeId: input.stoneTypeId,
        answeredAt: params.now ?? new Date(),
        assignedManagerId: params.managerId,
        ...(lead.status === "NEW" ? { status: "CONTACTED" as const } : {}),
      },
    });
    if (res.count !== 1) throw new LeadAnswerError("closed");
    await tx.auditLog.create({
      data: {
        userId: params.managerId,
        action: "STATUS_CHANGE",
        entityType: "Lead",
        entityId: lead.id,
        payload: {
          kind: "lead.answer",
          answer: input.answer,
          days: input.days,
          stoneTypeId: input.stoneTypeId,
          from: lead.status,
          to: lead.status === "NEW" ? "CONTACTED" : lead.status,
        } as Prisma.InputJsonValue,
      },
    });
    return { id: lead.id, partnerId: lead.createdById, changed: true };
  });
}

/**
 * Текст ответа для дизайнера (Мои заявки, уведомление, Telegram): только
 * слова менеджера — «есть» / «нет, похожий: …» / «срок около N дней».
 * Никаких количеств на складе.
 */
export function leadAnswerText(
  a: { answer: LeadAnswer; days?: number | null; altName?: string | null },
  locale: Locale = "ru",
): string {
  const t = (leadsDict[locale] ?? leadsDict.ru).answerText;
  switch (a.answer) {
    case "AVAILABLE":
      return t.available;
    case "ALTERNATIVE":
      return a.altName ? t.alternative(a.altName) : t.notAvailable;
    case "LEAD_TIME": {
      const about = leadTimeAbout(a.days ?? null, locale);
      return about ? t.leadTime(about) : t.leadTimeUnknown;
    }
  }
}
