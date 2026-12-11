// Plain module (без «use server») — состояние формы задачи для useActionState
// и чистые помощники адресов возврата.

export type TaskFormState = {
  /** Ошибки полей (ключ = name поля) и `form` — ошибка всей формы. */
  errors: Record<string, string>;
};

export function emptyTaskFormState(): TaskFormState {
  return { errors: {} };
}

/** Куда вернуться после действия: только свои разделы (задачи, карточка клиента). */
export function taskBackPath(raw: unknown, fallback = "/zadachi"): string {
  if (typeof raw !== "string") return fallback;
  const s = raw.trim();
  if (s.startsWith("//") || /[\\\s]/.test(s)) return fallback;
  if (!/^\/(zadachi|klienty\/[A-Za-z0-9_-]+)(?:[/?#].*)?$/.test(s)) return fallback;
  return s;
}

/** Добавить ?ok=<код> к адресу (старый ok/err снимается, якорь сохраняется). */
export function withResult(path: string, key: "ok" | "err", code: string): string {
  const [beforeHash, hash] = path.split("#", 2);
  const [base, query = ""] = beforeHash.split("?", 2);
  const p = new URLSearchParams(query);
  p.delete("ok");
  p.delete("err");
  p.set(key, code);
  return `${base}?${p.toString()}${hash ? `#${hash}` : ""}`;
}
