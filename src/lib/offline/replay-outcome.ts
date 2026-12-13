// Офлайн-очередь — как понять, чем кончился повтор записи на сервере.
//
// /api/offline/replay зовёт тот же server action, что и форма. Action
// заканчивается одним из двух способов:
//  • redirect(url) — Next бросает ошибку с digest «NEXT_REDIRECT;…;url;…»;
//    адрес с ?err= / ?retErr= — отказ, остальное — запись сделана;
//  • return state — ошибки полей / конфликт (форма показала бы их на экране).
// Чистые функции — покрыты тестами (src/tests/offline-outbox.test.ts).

export type ReplayOutcome = { result: "ok"; url: string | null } | { result: "rejected"; message: string };

/** Адрес из ошибки redirect() Next (или null, если это не redirect). */
export function redirectUrlOf(e: unknown): string | null {
  if (typeof e !== "object" || e === null) return null;
  const digest = (e as { digest?: unknown }).digest;
  if (typeof digest !== "string" || !digest.startsWith("NEXT_REDIRECT;")) return null;
  // NEXT_REDIRECT;<push|replace>;<url>;<status>;  — в адресе может быть «;».
  const parts = digest.split(";");
  if (parts.length < 4) return null;
  const url = parts.slice(2, -2).join(";");
  return url || null;
}

/** Ошибка notFound()/forbidden() Next — не повторять, это отказ. */
export function isNextHttpFallback(e: unknown): boolean {
  if (typeof e !== "object" || e === null) return false;
  const digest = (e as { digest?: unknown }).digest;
  return typeof digest === "string" && digest.startsWith("NEXT_HTTP_ERROR_FALLBACK;");
}

/** Параметр адреса — отказ: err, error, retErr, locErr, shotErr, defErr… */
export function isErrorParam(name: string): boolean {
  return name === "err" || name === "error" || /^[a-z][A-Za-z0-9]*Err$/.test(name);
}

export function outcomeFromRedirect(url: string): ReplayOutcome {
  const noHash = url.split("#")[0];
  const q = noHash.includes("?") ? noHash.slice(noHash.indexOf("?") + 1) : "";
  const sp = new URLSearchParams(q);
  for (const [name, value] of sp) {
    if (isErrorParam(name) && value) return { result: "rejected", message: value };
  }
  return { result: "ok", url };
}

function firstMessage(v: unknown): string | null {
  if (typeof v === "string") return v || null;
  if (Array.isArray(v)) {
    for (const x of v) {
      const m = firstMessage(x);
      if (m) return m;
    }
    return null;
  }
  if (v && typeof v === "object") {
    for (const x of Object.values(v)) {
      const m = firstMessage(x);
      if (m) return m;
    }
  }
  return null;
}

/**
 * Итог action любой формы приложения (общий перехват submit). Формы
 * возвращают очень разное: ничего (redirect уже обработан), { error },
 * { errors: {поле: текст} }, { fieldErrors }, { conflict }, { ok, okSeq }.
 * Нашли текст ошибки — отказ; не нашли — записано.
 */
export function outcomeFromAnyState(state: unknown): ReplayOutcome {
  if (state === null || state === undefined || typeof state !== "object") return { result: "ok", url: null };
  const s = state as Record<string, unknown>;
  for (const key of ["conflict", "error", "formError", "errors", "fieldErrors"]) {
    const m = firstMessage(s[key]);
    if (m) return { result: "rejected", message: m };
  }
  if (s.status === "error" || s.ok === false) {
    return { result: "rejected", message: firstMessage(s.message) ?? "—" };
  }
  return { result: "ok", url: null };
}

/** Состояние формы (ошибки) → текст отказа: конфликт, общая ошибка, первая полевая. */
export function outcomeFromState(state: unknown): ReplayOutcome {
  const s = (state ?? {}) as { errors?: Record<string, unknown>; conflict?: unknown };
  if (typeof s.conflict === "string" && s.conflict) return { result: "rejected", message: s.conflict };
  const errors = s.errors ?? {};
  const form = errors.form;
  if (typeof form === "string" && form) return { result: "rejected", message: form };
  for (const v of Object.values(errors)) {
    if (typeof v === "string" && v) return { result: "rejected", message: v };
  }
  // Action вернул состояние без ошибок и без redirect — для наших форм так не
  // бывает; честно говорим «не записано», чтобы человек проверил.
  return { result: "rejected", message: "—" };
}
