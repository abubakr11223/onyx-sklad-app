// ИИ-помощник директора в Telegram-боте (правка 33).
//
// Владелец пишет боту обычным текстом («сколько продали сегодня?», «кто должен
// больше всех?», «сколько осталось Calacatta?») — Claude (ANTHROPIC_API_KEY)
// вызывает инструменты ниже и отвечает коротко по-русски.
//
// Безопасность: инструменты только читают БД (findMany/aggregate/count).
// Ничего не создают, не меняют и не удаляют. Доступ — только роль OWNER
// (проверяет вызывающий код в telegram-webhook.ts).
// Изменения — только в боте директора: инструмент propose_change создаёт
// ЗАПРОС «было → станет» с кнопками (src/lib/bot-changes.ts); данные меняются
// лишь после подтверждения людьми. Без ctx.propose инструмента нет.
// Fail-closed: нет ключа / ошибка модели → null, бот отвечает обычной подсказкой.
import Anthropic from "@anthropic-ai/sdk";
import { generateText, jsonSchema, tool } from "ai";
import type { PrismaClient } from "@prisma/client";
import { loadStockLevels } from "./min-stock";

/** Модель — env'ом; по умолчанию сильная модель Claude через AI Gateway. */
export const DIRECTOR_AI_MODEL = process.env.DIRECTOR_AI_MODEL || "claude-opus-5-5";

const TZ_OFFSET_MS = 5 * 60 * 60 * 1000; // Ташкент, UTC+5, без перехода на летнее время

/** Начало дня по Ташкенту для даты YYYY-MM-DD (или сегодня). */
function tashkentDayStart(iso: string | undefined, now: Date): Date {
  if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso)) return new Date(`${iso}T00:00:00+05:00`);
  const local = new Date(now.getTime() + TZ_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - TZ_OFFSET_MS);
}

const num = (d: { toString(): string } | null | undefined): number => (d == null ? 0 : Number(d.toString()));

type Db = Pick<
  PrismaClient,
  "saleRecord" | "debt" | "stoneType" | "lead" | "reservation" | "client" | "user" | "auditLog" | "$transaction" | "$queryRawUnsafe"
>;

/** Таблицы и колонки с секретами — ИИ их не видит и не может запросить. */
const HIDDEN_TABLES = ["ConsumedMagicLinkToken", "LoginCode", "DeviceToken", "LoginAttempt", "MutationReceipt", "TelegramWebhookReceipt", "_prisma_migrations"];
const HIDDEN_COLUMN_RE = /hash|secret|token|password|otp/i;
const HIDDEN_IN_SQL_RE = new RegExp(`(${[...HIDDEN_TABLES, "passwordHash", "codeHash", "tokenVersion"].join("|")})|pg_|information_schema|\\bset\\b|\\bcopy\\b`, "i");

function redact(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (HIDDEN_COLUMN_RE.test(k)) continue;
    out[k] = typeof v === "bigint" ? Number(v) : v;
  }
  return out;
}

/** Любой SELECT — в транзакции READ ONLY, с таймаутом и лимитом строк. Изменить данные невозможно. */
export async function runReadOnlySql(db: Db, query: string): Promise<{ rows: Record<string, unknown>[]; truncated: boolean } | { error: string }> {
  const q = query.trim().replace(/;+\s*$/, "");
  if (!/^(select|with)\b/i.test(q) || q.includes(";")) return { error: "Только один запрос SELECT." };
  if (HIDDEN_IN_SQL_RE.test(q)) return { error: "Эти данные закрыты (секреты/служебные таблицы)." };
  const rows = await db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '10s'");
    return tx.$queryRawUnsafe<Record<string, unknown>[]>(`SELECT * FROM (${q}) AS _q LIMIT 201`);
  }, { timeout: 15_000 });
  return { rows: rows.slice(0, 200).map(redact), truncated: rows.length > 200 };
}

let schemaCache: string | null = null;
/** Схема БД кратко: Таблица(колонка тип, …) + значения enum'ов. Кэш на процесс. */
async function dbSchema(db: Db): Promise<string> {
  if (schemaCache) return schemaCache;
  const cols = await db.$queryRawUnsafe<{ t: string; c: string; ty: string }[]>(
    `SELECT table_name AS t, column_name AS c, CASE WHEN data_type='USER-DEFINED' THEN udt_name ELSE data_type END AS ty
     FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name, ordinal_position`,
  );
  const enums = await db.$queryRawUnsafe<{ n: string; v: string }[]>(
    `SELECT t.typname AS n, string_agg(e.enumlabel, '|' ORDER BY e.enumsortorder) AS v
     FROM pg_type t JOIN pg_enum e ON e.enumtypid=t.oid GROUP BY t.typname ORDER BY 1`,
  );
  const byTable = new Map<string, string[]>();
  for (const r of cols) {
    if (HIDDEN_TABLES.includes(r.t) || HIDDEN_COLUMN_RE.test(r.c)) continue;
    const ty = r.ty.replace("timestamp without time zone", "ts").replace("character varying", "text").replace("double precision", "float");
    byTable.set(r.t, [...(byTable.get(r.t) ?? []), `${r.c} ${ty}`]);
  }
  schemaCache =
    [...byTable].map(([t, c]) => `"${t}"(${c.join(", ")})`).join("\n") +
    "\nENUM: " +
    enums.map((e) => `${e.n}=${e.v}`).join("; ");
  return schemaCache;
}

export function directorTools(db: Db, now: Date = new Date()) {
  return {
    sql: tool({
      description:
        "Универсальный доступ ко ВСЕЙ базе приложения (только чтение). Один SELECT на PostgreSQL по схеме из системного сообщения; имена таблиц и колонок в двойных кавычках (\"SaleRecord\".\"createdAt\"). Максимум 200 строк — агрегируй (count/sum/group by). Время в UTC, Ташкент = +5 ч. Используй, когда готовых инструментов не хватает.",
      inputSchema: jsonSchema<{ query: string }>({
        type: "object",
        properties: { query: { type: "string", description: "SELECT … (без ;)" } },
        required: ["query"],
      }),
      execute: async ({ query }) => runReadOnlySql(db, query),
    }),
    sales: tool({
      description:
        "Продажи за период (по дате продажи, время Ташкента). Возвращает число продаж и сумму по валютам, а также по менеджерам. Даты включительно.",
      inputSchema: jsonSchema<{ from?: string; to?: string }>({
        type: "object",
        properties: {
          from: { type: "string", description: "YYYY-MM-DD, по умолчанию сегодня" },
          to: { type: "string", description: "YYYY-MM-DD, по умолчанию = from" },
        },
        additionalProperties: false,
      }),
      execute: async ({ from, to }) => {
        const start = tashkentDayStart(from, now);
        const end = new Date(tashkentDayStart(to ?? from, now).getTime() + 86_400_000);
        const rows = await db.saleRecord.findMany({
          where: { soldAt: { gte: start, lt: end } },
          select: { price: true, currency: true, returnedAmount: true, manager: { select: { name: true } } },
          take: 5000,
        });
        const totals: Record<string, number> = {};
        const byManager: Record<string, { count: number; totals: Record<string, number> }> = {};
        for (const r of rows) {
          const cur = r.currency ?? "?";
          const v = num(r.price) - num(r.returnedAmount);
          totals[cur] = (totals[cur] ?? 0) + v;
          const m = (byManager[r.manager.name] ??= { count: 0, totals: {} });
          m.count += 1;
          m.totals[cur] = (m.totals[cur] ?? 0) + v;
        }
        return { period: { from: start.toISOString(), toExclusive: end.toISOString() }, count: rows.length, totals, byManager };
      },
    }),
    debts: tool({
      description: "Активные долги клиентов: общая сумма по валютам, просроченные и крупнейшие должники.",
      inputSchema: jsonSchema<{ limit?: number }>({
        type: "object",
        properties: { limit: { type: "number", description: "сколько должников показать, по умолчанию 10" } },
        additionalProperties: false,
      }),
      execute: async ({ limit }) => {
        const rows = await db.debt.findMany({
          where: { status: "ACTIVE" },
          select: {
            amount: true,
            repaidAmount: true,
            currency: true,
            dueDate: true,
            saleRecord: { select: { customerName: true, manager: { select: { name: true } } } },
            client: { select: { name: true } },
          },
          take: 5000,
        });
        const totals: Record<string, number> = {};
        const overdue: Record<string, number> = {};
        const list = rows.map((d) => {
          const left = num(d.amount) - num(d.repaidAmount);
          totals[d.currency] = (totals[d.currency] ?? 0) + left;
          const isOverdue = d.dueDate !== null && d.dueDate < now;
          if (isOverdue) overdue[d.currency] = (overdue[d.currency] ?? 0) + left;
          return {
            client: d.client?.name ?? d.saleRecord.customerName,
            manager: d.saleRecord.manager.name,
            left,
            currency: d.currency,
            dueDate: d.dueDate?.toISOString().slice(0, 10) ?? null,
            overdue: isOverdue,
          };
        });
        list.sort((a, b) => b.left - a.left);
        return { count: rows.length, totals, overdue, top: list.slice(0, Math.min(Math.max(limit ?? 10, 1), 30)) };
      },
    }),
    stock: tool({
      description: "Остаток камня на складе по названию (или части названия): свободные плиты и м².",
      inputSchema: jsonSchema<{ name: string }>({
        type: "object",
        properties: { name: { type: "string", description: "название камня или его часть" } },
        required: ["name"],
        additionalProperties: false,
      }),
      execute: async ({ name }) => {
        const types = await db.stoneType.findMany({
          where: { name: { contains: name.trim(), mode: "insensitive" } },
          select: { id: true, name: true },
          take: 15,
        });
        const levels = await loadStockLevels(db as PrismaClient, types.map((t) => t.id), now);
        return types.map((t) => ({ stone: t.name, freeSlabs: levels.get(t.id)?.slabs ?? 0, freeM2: levels.get(t.id)?.areaM2 ?? 0 }));
      },
    }),
    leads: tool({
      description: "Заявки от дизайнеров/партнёров: сколько новых и ждут ответа, последние заявки. Просмотры камней не считаются.",
      inputSchema: jsonSchema<Record<string, never>>({ type: "object", properties: {}, additionalProperties: false }),
      execute: async () => {
        const where = { kind: { notIn: ["VIEW" as const, "TEXTURE_DOWNLOAD" as const] } };
        const [fresh, contacted, latest] = await Promise.all([
          db.lead.count({ where: { ...where, status: "NEW" } }),
          db.lead.count({ where: { ...where, status: "CONTACTED" } }),
          db.lead.findMany({
            where: { ...where, status: { not: "CLOSED" } },
            orderBy: { createdAt: "desc" },
            take: 10,
            select: {
              kind: true,
              status: true,
              createdAt: true,
              clientName: true,
              stoneType: { select: { name: true } },
              createdBy: { select: { name: true } },
            },
          }),
        ]);
        return {
          newCount: fresh,
          contactedCount: contacted,
          latest: latest.map((l) => ({
            kind: l.kind,
            status: l.status,
            date: l.createdAt.toISOString().slice(0, 10),
            from: l.createdBy?.name ?? null,
            client: l.clientName,
            stone: l.stoneType?.name ?? null,
          })),
        };
      },
    }),
    employees: tool({
      description:
        "Сотрудники с доступом к системе: имя, роль, активен ли аккаунт, привязан ли Telegram, когда последний раз что-то делал в системе.",
      inputSchema: jsonSchema<Record<string, never>>({ type: "object", properties: {}, additionalProperties: false }),
      execute: async () => {
        const ROLE: Record<string, string> = {
          OWNER: "владелец",
          MANAGER: "менеджер",
          WAREHOUSE: "кладовщик",
          WAREHOUSE_LEAD: "зав. складом",
          PARTNER: "партнёр/дизайнер",
        };
        const users = await db.user.findMany({
          where: { isActive: true },
          orderBy: [{ role: "asc" }, { name: "asc" }],
          select: { id: true, name: true, role: true, telegramId: true, createdAt: true },
          take: 500,
        });
        const last = await db.auditLog.groupBy({
          by: ["userId"],
          where: { userId: { in: users.map((u) => u.id) } },
          _max: { createdAt: true },
        });
        const lastBy = new Map(last.map((l) => [l.userId, l._max.createdAt]));
        return users.map((u) => ({
          name: u.name,
          role: ROLE[u.role] ?? u.role,
          telegram: Boolean(u.telegramId),
          addedAt: u.createdAt.toISOString().slice(0, 10),
          lastAction: lastBy.get(u.id)?.toISOString().slice(0, 10) ?? null,
        }));
      },
    }),
    reservations: tool({
      description: "Активные брони: сколько всего и какие истекают в ближайшие 2 дня.",
      inputSchema: jsonSchema<Record<string, never>>({ type: "object", properties: {}, additionalProperties: false }),
      execute: async () => {
        const soon = new Date(now.getTime() + 2 * 86_400_000);
        const [active, expiring] = await Promise.all([
          db.reservation.count({ where: { status: "ACTIVE" } }),
          db.reservation.count({ where: { status: "ACTIVE", expiresAt: { gt: now, lte: soon } } }),
        ]);
        return { active, expiringIn2Days: expiring };
      },
    }),
  };
}

/** Строгая схема propose_change: kind + поля этого вида (проверка — parseChangeInput). */
const PROPOSE_SCHEMA = {
  type: "object",
  properties: {
    kind: {
      type: "string",
      enum: [
        "price.set",
        "stock.adjust",
        "stock.write_off_batch",
        "stock.write_off_unit",
        "stock.move_slab",
        "stock.move_qty",
        "money.debt_payment",
        "money.debt_write_off",
        "money.sale_cancel",
        "task.create",
        "staff.set_active",
      ],
    },
    stoneTypeId: { type: "string", description: "price.set — id вида камня (StoneType.id)" },
    uzsM2: { type: ["number", "null"], description: "price.set — ориентир сум/м²; null — убрать; не передавать — не менять" },
    usdM2: { type: ["number", "null"], description: "price.set — ориентир $/м²; null — убрать; не передавать — не менять" },
    batchId: { type: "string", description: "stock.adjust / stock.write_off_batch — Batch.id" },
    freeSlabs: { type: "integer", description: "stock.adjust — сколько СВОБОДНЫХ плит должно стать" },
    freeAreaM2: { type: "number", description: "stock.adjust — сколько свободных м² должно стать" },
    patternId: { type: "string", description: "stock.write_off_batch — BatchPattern.id (обязателен у партии с узорами)" },
    qtySlabs: { type: "integer", description: "stock.write_off_batch / stock.move_qty — плит" },
    qtyAreaM2: { type: "number", description: "stock.write_off_batch / stock.move_qty — м²" },
    reason: {
      type: "string",
      description:
        "stock.write_off_batch: SOLD|BROKEN|DEFECT|OTHER; stock.write_off_unit, money.debt_write_off, money.sale_cancel: причина словами",
    },
    comment: { type: "string", description: "stock.write_off_batch (обязателен при OTHER), task.create" },
    code: { type: "string", description: "stock.write_off_unit / stock.move_slab — код плиты или куска ONX-XXXXX" },
    block: { type: "string", description: "stock.move_slab — блок на карте склада" },
    landmark: { type: "string", description: "stock.move_slab — ориентир в блоке" },
    fromLocationId: { type: "string", description: "stock.move_qty — BatchLocation.id откуда" },
    toLocationId: { type: "string", description: "stock.move_qty — BatchLocation.id куда (та же партия)" },
    debtId: { type: "string", description: "money.debt_payment / money.debt_write_off — Debt.id" },
    amount: { type: "number", description: "money.debt_payment — сумма в валюте долга" },
    method: { type: "string", description: "money.debt_payment — CASH|CARD|TRANSFER" },
    paidAt: { type: "string", description: "money.debt_payment — YYYY-MM-DD, по умолчанию сегодня" },
    saleRecordId: { type: "string", description: "money.sale_cancel — SaleRecord.id" },
    refundMethod: { type: "string", description: "money.sale_cancel — как вернуть деньги: CASH|CARD|TRANSFER" },
    assigneeId: { type: "string", description: "task.create — User.id исполнителя (активный менеджер или владелец)" },
    title: { type: "string", description: "task.create — что сделать" },
    dueDate: { type: "string", description: "task.create — YYYY-MM-DD" },
    dueTime: { type: "string", description: "task.create — HH:MM, по умолчанию 18:00" },
    clientId: { type: "string", description: "task.create — Client.id (необязательно)" },
    userId: { type: "string", description: "staff.set_active — User.id сотрудника" },
    active: { type: "boolean", description: "staff.set_active — true вернуть доступ, false отключить" },
  },
  required: ["kind"],
  additionalProperties: false,
} as const;

export type DirectorAiCtx = {
  /** Создать запрос на изменение (кнопки уходят директору сразу). Нет — только чтение. */
  propose?: (input: unknown) => Promise<{ ok: true; preview: string; level: string } | { ok: false; error: string }>;
};

const SYSTEM = [
  "Ты — помощник директора компании Onyx (склад и продажа натурального камня, Ташкент).",
  "Отвечай по-русски, коротко и по делу: цифры, имена, без воды. Формат Telegram: обычный текст, списки через «•».",
  "Данные бери ТОЛЬКО из инструментов. У тебя есть доступ на чтение ко всей базе (инструмент sql) — отвечай на ЛЮБОЙ вопрос о компании: склад, партии, плиты, куски, продажи, оплаты, долги, клиенты, заявки, брони, отгрузки, образцы, сотрудники, история действий (AuditLog). Не говори «нет доступа» — сначала посмотри в базе. Если запрос упал — исправь и повтори.",
  "Суммы пиши с разделителем тысяч и валютой ($ для USD, «сум» для UZS). Валюты не складывай между собой.",
  "На вопросы «как сделать в приложении» отвечай по инструкции ниже, по шагам, коротко. Не выдумывай кнопок, которых в ней нет; если шага нет в инструкции — скажи, в каком разделе искать.",
].join(" ");

const READ_ONLY = "Ты ничего не можешь менять в системе — только смотреть.";

const CHANGES = [
  "ИЗМЕНЕНИЯ. Сам ты ничего не меняешь. Если директор просит изменить данные, вызови propose_change — он создаст запрос «было → станет», директор получит его с кнопками «Подтвердить/Отклонить».",
  "Можно: цена-ориентир за м² вида камня (price.set; скидок как настройки в системе нет — скидка вводится в продаже); склад — свободный остаток партии (stock.adjust), списание объёма партии (stock.write_off_batch), списание плиты/куска по коду (stock.write_off_unit), место плиты (stock.move_slab), перенос количества между местами партии (stock.move_qty); деньги — платёж по долгу (money.debt_payment), списать долг (money.debt_write_off), отменить продажу полностью (money.sale_cancel); задача сотруднику (task.create); отключить/вернуть доступ сотруднику (staff.set_active). Другое менять нельзя — так и скажи.",
  "Перед propose_change ОБЯЗАТЕЛЬНО найди точные записи через sql (id, код, название, текущие значения). Если подходит несколько — спроси, какую, не угадывай. Не придумывай id.",
  "Склад подтверждают двое: директор и зав. складом. Деньги — двое разных директоров. Цены, задачи, сотрудники — сам директор.",
  "НИКОГДА не пиши, что изменение сделано: оно выполнится только после подтверждения кнопкой. После успешного propose_change ответь одной короткой фразой (превью с кнопками уже отправлено, не повторяй его). Если propose_change вернул ошибку — объясни её коротко.",
].join(" ");

/** Как пользоваться приложением Onyx (onyxstone.uz и приложение) — для вопросов «как…». */
const APP_GUIDE = `
ИНСТРУКЦИЯ ПО ПРИЛОЖЕНИЮ ONYX (вкладки внизу экрана на телефоне, слева — на компьютере).

Менеджер (вкладки: Сегодня · Клиенты · Продажи · Камни):
• Утро: «Сегодня» — сверху новые заявки, ниже просроченные задачи и брони, у которых истекает срок.
• Заявки от дизайнеров/партнёров: «Клиенты» → «Заявки». Позвонить клиенту → «Связался»; клиент готов купить → «Оформить продажу».
• Новый клиент: «Клиенты» → «Добавить клиента» (имя, телефон). В карточке клиента — покупки, брони, долг.
• Продажа: «Продажи» → «Продажа» (или «+ Новая продажа» на «Сегодня»): 1) выбрать камень; 2) указать количество (плиты или м²); 3) выбрать клиента; 4) цена и способ оплаты; если оплачено не всё — остаток становится долгом с датой; 5) подтвердить.
• Бронь: «Продажи» → «Бронь» — камень держится за клиентом до выбранной даты.
• Отгрузки: «Продажи» → «Отгрузки» — что склад собрал и отгрузил.

Кладовщик (вкладки: Сегодня · Приёмка · Отгрузка · Камни):
• «Сегодня» — что отгрузить сегодня, фотозапросы, что проверить.
• Пришла машина: «Приёмка» → вид камня, размер плит, количество, место на складе (блок, ориентир) → сохранить.
• Отгрузка: «Отгрузка» — список на сегодня и где взять камень; собрал → «Отгрузить».
• Плита треснула: «Разбить» — фото кусков и их размеры, остаток снова в учёте.
• «Карта склада» — где что лежит.

Зав. складом: всё как у кладовщика + правка принятых партий и справочник «Поставщики».

Владелец/директор:
• «Сегодня» — продажи за день, долги, что пора заказывать. «Сводка» и «Отчёты» — деньги и склад за период. «Должники» — кто должен и сколько.
• Сотрудники: аватар вверху → «Управление» → «Сотрудники» → «Добавить»: имя, телефон, роль, логин (email), пароль. Там же отключить доступ.
• Сотрудник входит по email и паролю; для уведомлений — в Telegram-боте компании «Старт» → «Поделиться номером» (номер должен совпадать с указанным в системе).

Дизайнер/партнёр: «Каталог» → карточка камня (фото, размеры, «в наличии»/«под заказ») → заявка или бронь; статус — во вкладке «Мои заявки». Количество плит на складе партнёрам не показывается.
`;

/** Ответ директору: Claude напрямую (ANTHROPIC_API_KEY). Читает сам; менять — только запросом с подтверждением (ctx.propose). */
export async function askDirectorAi(
  db: Db,
  question: string,
  now: Date = new Date(),
  ctx: DirectorAiCtx = {},
): Promise<string | null> {
  try {
    const today = new Date(now.getTime() + TZ_OFFSET_MS).toISOString().slice(0, 10);
    const tools = directorTools(db, now) as unknown as Record<
      string,
      { description: string; inputSchema: { jsonSchema: Record<string, unknown> }; execute: (a: unknown, o: unknown) => Promise<unknown> }
    >;
    const propose = ctx.propose;
    if (propose) {
      tools.propose_change = {
        description:
          "Предложить изменение данных. НЕ меняет данные: создаёт запрос «было → станет» и отправляет директору кнопки подтверждения. Поля — только для выбранного kind. Сначала найди точные id через sql.",
        inputSchema: { jsonSchema: PROPOSE_SCHEMA as unknown as Record<string, unknown> },
        execute: async (a) => propose(a),
      };
    }
    const schema = await dbSchema(db).catch(() => "(схема недоступна)");
    const client = new Anthropic();
    const messages: Anthropic.MessageParam[] = [{ role: "user", content: question.slice(0, 2000) }];
    for (let step = 0; step < 10; step++) {
      const res = await client.messages.create(
        {
          model: DIRECTOR_AI_MODEL,
          max_tokens: 4096,
          system: [
            {
              type: "text",
              text: `${SYSTEM} ${propose ? CHANGES : READ_ONLY}\n${APP_GUIDE}\nСХЕМА БАЗЫ:\n${schema}`,
              cache_control: { type: "ephemeral" },
            },
            { type: "text", text: `Сегодня ${today} (Ташкент).` },
          ],
          tools: Object.entries(tools).map(([name, t]) => ({
            name,
            description: t.description,
            input_schema: t.inputSchema.jsonSchema as Anthropic.Tool.InputSchema,
          })),
          messages,
        },
        { timeout: 45_000 },
      );
      messages.push({ role: "assistant", content: res.content });
      const calls = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      if (res.stop_reason !== "tool_use" || calls.length === 0) {
        const text = res.content
          .filter((b): b is Anthropic.TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim();
        return text ? text.slice(0, 3900) : null;
      }
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const c of calls) {
        const t = tools[c.name];
        let out: unknown;
        try {
          out = t ? await t.execute(c.input ?? {}, { toolCallId: c.id, messages: [] }) : { error: "нет такого инструмента" };
        } catch (e) {
          out = { error: e instanceof Error ? e.message : String(e) };
        }
        results.push({ type: "tool_result", tool_use_id: c.id, content: JSON.stringify(out).slice(0, 20000) });
      }
      messages.push({ role: "user", content: results });
    }
    return "Не успел посчитать — спросите проще, пожалуйста.";
  } catch (e) {
    console.warn("[director-ai] ошибка:", e);
    // Причина — коротко (бот только для директора): чтобы сразу было видно, что чинить.
    const msg = e instanceof Error ? e.message : String(e);
    return `ИИ сейчас недоступен (${msg.slice(0, 200)}).`;
  }
}

/** Модель для расшифровки голосовых (принимает аудио). */
const VOICE_MODEL = process.env.DIRECTOR_VOICE_MODEL || "google/gemini-2.5-flash";

/** Голосовое → текст (как сказано, по-русски/узбекски). null — не вышло. */
export async function transcribeVoice(bytes: Uint8Array, mediaType: string): Promise<string | null> {
  try {
    const result = await generateText({
      model: VOICE_MODEL,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Дословно расшифруй это голосовое сообщение. Верни ТОЛЬКО текст сказанного, без пояснений. Если ничего не слышно — верни пустую строку.",
            },
            { type: "file", data: bytes, mediaType },
          ],
        },
      ],
      abortSignal: AbortSignal.timeout(30_000),
    });
    const text = result.text.trim().replace(/^«|»$/g, "");
    return text ? text.slice(0, 1500) : null;
  } catch (e) {
    console.warn("[director-ai] transcribe:", e);
    return null;
  }
}
