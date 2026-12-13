// Офлайн-запись: очередь действий, сделанных без интернета (outbox).
//
// Что ставится в очередь — любая запись приложения (виды — OUTBOX_KINDS).
// У каждой записи свой mutationId, сервер держит квитанцию MutationReceipt —
// поэтому повтор одной и той же записи (двойное касание, обрыв связи после
// записи, повторная отправка очереди) НЕ пишет второй раз.
//
// Поток:
//   1. Нет сети (navigator.onLine === false) или запрос упал на сети →
//      форма целиком (строки и фото) кладётся в IndexedDB под своим mutationId.
//   2. Связь вернулась (событие online, возврат в приложение, раз в 30 с) →
//      очередь по порядку уходит на POST /api/offline/replay, который зовёт
//      ТОТ ЖЕ server action, что и форма (все проверки остатка, брони, прав).
//   3. Итог: записано → строка удаляется; сервер отказал (камень уже продан,
//      не хватает остатка…) → строка остаётся со статусом «конфликт» и
//      текстом отказа — человек решает сам; запись ещё идёт → пробуем позже.
//
// Модуль без React. Хранилище и сеть передаются аргументами (KvStore,
// Transport), поэтому логика проверяется тестами без браузера.

/**
 * Виды, у которых server action САМ держит квитанцию по mutationId (продажа,
 * отгрузка, бой, разрез, приёмка) — форма шлёт mutationId всегда, в том числе
 * онлайн, и повтор узнаёт запись по нему.
 */
export const SELF_RECEIPT_KINDS = ["sale", "ship", "break", "cut", "intake"] as const;

/**
 * Остальные формы приложения (12-13 декабря: «всё приложение без интернета»).
 * Их action про mutationId не знает: квитанцию держит сам /api/offline/replay
 * (заявка → вызов action → отметка), а mutationId форме даёт перехват submit
 * (OfflineSubmitGuard) — новый на каждую офлайн-отправку. Онлайн эти формы
 * уходят как раньше, без квитанции.
 */
export const GUARD_KINDS = [
  // приёмка и партии
  "slabs",
  "slabsConvert",
  "batchEdit",
  "batchSupplier",
  "batchDocs",
  // камень, места, количество
  "loc",
  "locAdd",
  "move",
  "slabLoc",
  "check",
  "minStock",
  "priceHint",
  "traits",
  "batchPhoto",
  "batchPhotoDel",
  "writeOff",
  "defectAdd",
  "defectDel",
  "unitWriteOff",
  // шоу-рум
  "showroomSend",
  "showroomReturn",
  "showroomSample",
  "showroomSell",
  // фото-задания, запросы
  "photoShot",
  "photoClose",
  "photoRequest",
  "leadRequest",
  // отгрузки, брони, возвраты, образцы
  "shipReturn",
  "shipUrgent",
  "shipPlan",
  "reserve",
  "reserveExtend",
  "reserveCancel",
  "saleReturn",
  "saleReturnConfirm",
  "saleReturnPartial",
  "sampleReturn",
  "sampleExtend",
  "sampleSell",
  // деньги, задачи, объекты, заявки, подборки
  "debtPay",
  "clientPay",
  "taskToggle",
  "taskDelete",
  "siteDone",
  "leadAdvance",
  "leadDecline",
  "collAdd",
  "collRemove",
  "collCreate",
  "collClose",
] as const;

export type SelfReceiptKind = (typeof SELF_RECEIPT_KINDS)[number];
export type GuardKind = (typeof GUARD_KINDS)[number];
export type OutboxKind = SelfReceiptKind | GuardKind;

export const OUTBOX_KINDS: readonly OutboxKind[] = [...SELF_RECEIPT_KINDS, ...GUARD_KINDS];

export function isOutboxKind(v: unknown): v is OutboxKind {
  return typeof v === "string" && (OUTBOX_KINDS as readonly string[]).includes(v);
}

export function isGuardKind(v: unknown): v is GuardKind {
  return typeof v === "string" && (GUARD_KINDS as readonly string[]).includes(v);
}

export type OutboxField =
  | { name: string; value: string }
  | { name: string; file: Blob; fileName: string; type: string };

export type OutboxStatus =
  /** Ждёт сети. */
  | "pending"
  /** Сервер отказал — показать человеку (конфликт остатка, ошибка данных). */
  | "rejected"
  /** Много раз «ещё пишется» — исход неизвестен, проверить вручную. */
  | "unknown";

export interface OutboxItem {
  /** mutationId формы — он же ключ квитанции на сервере. */
  id: string;
  kind: OutboxKind;
  /** Пользователь, который сделал запись (body[data-onyx-uid]). */
  uid: string;
  /** Короткая подпись для списка: «Оникс Вайт · Тимур · 1 500 000 сум». */
  label: string;
  createdAt: number;
  fields: OutboxField[];
  status: OutboxStatus;
  message: string | null;
  attempts: number;
  lastTryAt: number | null;
}

/** Сколько раз подряд «ещё пишется», прежде чем сказать «проверьте вручную». */
export const MAX_IN_FLIGHT_TRIES = 12;

// ───────────────────────── форма ⇄ записи ─────────────────────────

/**
 * Подпись записи в очереди («что, кому, сколько») — скрытое поле формы.
 * На сервер из очереди не уходит (serializeFormData его пропускает).
 */
export const OFFLINE_LABEL_FIELD = "__offlineLabel";

export function labelOf(fd: FormData): string {
  const v = fd.get(OFFLINE_LABEL_FIELD);
  return typeof v === "string" ? v.trim().slice(0, 200) : "";
}

/** FormData → поля для IndexedDB (файл хранится как Blob). Пустые файлы — мимо. */
export function serializeFormData(fd: FormData): OutboxField[] {
  const out: OutboxField[] = [];
  fd.forEach((value, name) => {
    if (name.startsWith("__offline")) return;
    if (typeof value === "string") {
      out.push({ name, value });
    } else if (value.size > 0) {
      out.push({ name, file: value, fileName: value.name || "photo.jpg", type: value.type || "application/octet-stream" });
    }
  });
  return out;
}

/** Служебные поля запроса повтора (сервер вынимает их до вызова action). */
export const REPLAY_KIND_FIELD = "__offlineKind";
export const REPLAY_UID_FIELD = "__offlineUid";

export function replayFormData(item: OutboxItem): FormData {
  const fd = new FormData();
  fd.set(REPLAY_KIND_FIELD, item.kind);
  fd.set(REPLAY_UID_FIELD, item.uid);
  for (const f of item.fields) {
    if ("value" in f) fd.append(f.name, f.value);
    else fd.append(f.name, f.file, f.fileName);
  }
  return fd;
}

export function mutationIdOf(fields: OutboxField[] | FormData): string {
  if (fields instanceof FormData) {
    const v = fields.get("mutationId");
    return typeof v === "string" ? v.trim() : "";
  }
  const f = fields.find((x) => x.name === "mutationId");
  return f && "value" in f ? f.value.trim() : "";
}

// ───────────────────────── ответ сервера ─────────────────────────

export type ReplayResult =
  | { result: "ok"; url: string | null }
  | { result: "rejected"; message: string }
  | { result: "retry" }
  /** Сессии нет — нужен вход; очередь ждёт. */
  | { result: "auth" }
  /** Запись другого пользователя (общий телефон) — не трогаем. */
  | { result: "other-user" };

/** HTTP-ответ /api/offline/replay → итог. Непонятное — «повторить позже». */
export function interpretReplay(status: number, body: unknown): ReplayResult {
  if (status === 401) return { result: "auth" };
  if (status === 409) return { result: "other-user" };
  const b = (body ?? {}) as { result?: unknown; url?: unknown; message?: unknown };
  if (status >= 200 && status < 300) {
    if (b.result === "ok") return { result: "ok", url: typeof b.url === "string" ? b.url : null };
    if (b.result === "rejected") {
      return { result: "rejected", message: typeof b.message === "string" && b.message ? b.message : "—" };
    }
  }
  if (status === 422 && b.result === "rejected") {
    return { result: "rejected", message: typeof b.message === "string" && b.message ? b.message : "—" };
  }
  return { result: "retry" };
}

/** Ошибка именно сети (а не сервера/кода): fetch не дошёл. */
export function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  if (!(e instanceof Error)) return false;
  const msg = `${e.name} ${e.message}`.toLowerCase();
  return (
    e instanceof TypeError &&
    (msg.includes("failed to fetch") ||
      msg.includes("load failed") ||
      msg.includes("networkerror") ||
      msg.includes("network request failed") ||
      msg.includes("network error"))
  );
}

// ───────────────────────── очередь ─────────────────────────

/** Хранилище очереди (IndexedDB в браузере, Map в тестах). */
export interface KvStore {
  all(): Promise<OutboxItem[]>;
  put(item: OutboxItem): Promise<void>;
  delete(id: string): Promise<void>;
}

/** Отправка одной записи. Сеть не дошла — бросает (как fetch). */
export type Transport = (item: OutboxItem) => Promise<ReplayResult>;

export function newOutboxItem(args: {
  kind: OutboxKind;
  uid: string;
  label: string;
  fields: OutboxField[];
  now?: number;
}): OutboxItem | null {
  const id = mutationIdOf(args.fields);
  if (!id) return null;
  return {
    id,
    kind: args.kind,
    uid: args.uid,
    label: args.label.slice(0, 200),
    createdAt: args.now ?? Date.now(),
    fields: args.fields,
    status: "pending",
    message: null,
    attempts: 0,
    lastTryAt: null,
  };
}

export interface FlushReport {
  sent: OutboxItem[];
  rejected: OutboxItem[];
  /** Сеть не дошла — дальше не пробовали. */
  offline: boolean;
  /** Нужен вход в систему. */
  needsLogin: boolean;
}

/**
 * Отправить очередь текущего пользователя — по одной записи, в порядке
 * создания (продажа раньше её отгрузки). Сеть пропала — остановка, остальное
 * ждёт. Записи другого пользователя не трогаются.
 */
export async function flushQueue(
  store: KvStore,
  send: Transport,
  uid: string,
  now: () => number = Date.now,
): Promise<FlushReport> {
  const report: FlushReport = { sent: [], rejected: [], offline: false, needsLogin: false };
  if (!uid) return report;
  const items = (await store.all())
    .filter((i) => i.uid === uid && i.status === "pending")
    .sort((a, b) => a.createdAt - b.createdAt);
  for (const item of items) {
    let res: ReplayResult;
    try {
      res = await send(item);
    } catch {
      report.offline = true;
      break;
    }
    const tried = { ...item, attempts: item.attempts + 1, lastTryAt: now() };
    if (res.result === "ok") {
      await store.delete(item.id);
      report.sent.push(item);
    } else if (res.result === "rejected") {
      const next = { ...tried, status: "rejected" as const, message: res.message };
      await store.put(next);
      report.rejected.push(next);
    } else if (res.result === "auth") {
      report.needsLogin = true;
      break;
    } else if (res.result === "other-user") {
      continue;
    } else {
      // «Ещё пишется» / сбой сервера: попробуем позже; слишком долго — вручную.
      const stuck = tried.attempts >= MAX_IN_FLIGHT_TRIES;
      await store.put(stuck ? { ...tried, status: "unknown", message: null } : tried);
    }
  }
  return report;
}

/** «Отправить ещё раз» для конфликтной строки: снова в ожидание. */
export function resetForRetry(item: OutboxItem): OutboxItem {
  return { ...item, status: "pending", message: null, attempts: 0 };
}
