// п.25/26 — состояние фоновых ИИ-задач (текстура узора/партии, интерьеры вида).
//
// Генерация идёт минуту и дольше, поэтому кнопка только ставит задачу, а
// страница опрашивает статус. Хранится в AppConfig (ключ → JSON), без новой
// таблицы. Повторное нажатие, пока задача идёт, НЕ запускает вторую (это
// деньги): захват — create по уникальному ключу или условный update по
// updatedAt (оптимистичная блокировка). Задача, «идущая» дольше AI_JOB_STALE_MS
// (функцию убили по таймауту), считается упавшей.
import type { PrismaClient } from "@prisma/client";

export type AiJobKind = "texture" | "interiors";
export type AiJobStatus = "running" | "done" | "failed";

export interface AiJobState {
  status: AiJobStatus;
  startedAt: string;
  finishedAt?: string;
  error?: string;
  /** Сколько картинок сохранено (интерьеры). */
  count?: number;
}

export const AI_JOB_STALE_MS = 10 * 60 * 1000;

export function aiJobKey(kind: AiJobKind, target: string): string {
  return `ai-job:${kind}:${target}`;
}

export function parseAiJob(value: string | null | undefined): AiJobState | null {
  if (!value) return null;
  try {
    const v = JSON.parse(value) as Partial<AiJobState>;
    if (v.status !== "running" && v.status !== "done" && v.status !== "failed") return null;
    if (typeof v.startedAt !== "string") return null;
    return {
      status: v.status,
      startedAt: v.startedAt,
      ...(typeof v.finishedAt === "string" ? { finishedAt: v.finishedAt } : {}),
      ...(typeof v.error === "string" ? { error: v.error } : {}),
      ...(typeof v.count === "number" ? { count: v.count } : {}),
    };
  } catch {
    return null;
  }
}

/** Статус с учётом зависших задач: running старше AI_JOB_STALE_MS → failed. */
export function effectiveAiJob(state: AiJobState | null, now: Date = new Date()): AiJobState | null {
  if (!state || state.status !== "running") return state;
  const started = Date.parse(state.startedAt);
  if (Number.isFinite(started) && now.getTime() - started > AI_JOB_STALE_MS) {
    return { ...state, status: "failed", error: "timeout" };
  }
  return state;
}

type JobDb = Pick<PrismaClient, "appConfig">;

export async function readAiJob(
  db: JobDb,
  kind: AiJobKind,
  target: string,
  now: Date = new Date(),
): Promise<AiJobState | null> {
  const row = await db.appConfig.findUnique({ where: { key: aiJobKey(kind, target) }, select: { value: true } });
  return effectiveAiJob(parseAiJob(row?.value), now);
}

/** Захватить задачу. false — такая уже идёт (вторую не запускаем). */
export async function claimAiJob(
  db: JobDb,
  kind: AiJobKind,
  target: string,
  now: Date = new Date(),
): Promise<boolean> {
  const key = aiJobKey(kind, target);
  const value = JSON.stringify({ status: "running", startedAt: now.toISOString() } satisfies AiJobState);
  const row = await db.appConfig.findUnique({ where: { key }, select: { value: true, updatedAt: true } });
  if (!row) {
    try {
      await db.appConfig.create({ data: { key, value } });
      return true;
    } catch {
      return false; // параллельный create (P2002) — задачу взял другой запрос
    }
  }
  if (effectiveAiJob(parseAiJob(row.value), now)?.status === "running") return false;
  const res = await db.appConfig.updateMany({
    where: { key, updatedAt: row.updatedAt },
    data: { value },
  });
  return res.count === 1;
}

export async function finishAiJob(
  db: JobDb,
  kind: AiJobKind,
  target: string,
  result: { ok: true; count?: number } | { ok: false; error: string },
  startedAt: Date,
  now: Date = new Date(),
): Promise<void> {
  const state: AiJobState = result.ok
    ? {
        status: "done",
        startedAt: startedAt.toISOString(),
        finishedAt: now.toISOString(),
        ...(result.count !== undefined ? { count: result.count } : {}),
      }
    : {
        status: "failed",
        startedAt: startedAt.toISOString(),
        finishedAt: now.toISOString(),
        error: result.error.slice(0, 300),
      };
  await db.appConfig.upsert({
    where: { key: aiJobKey(kind, target) },
    create: { key: aiJobKey(kind, target), value: JSON.stringify(state) },
    update: { value: JSON.stringify(state) },
  });
}
