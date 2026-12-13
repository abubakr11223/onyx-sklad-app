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

export function outcomeFromRedirect(url: string): ReplayOutcome {
  const q = url.includes("?") ? url.slice(url.indexOf("?") + 1) : "";
  const sp = new URLSearchParams(q);
  const err = sp.get("err") ?? sp.get("retErr");
  if (err) return { result: "rejected", message: err };
  return { result: "ok", url };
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
