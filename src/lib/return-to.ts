// Правка 31 (c) — действие в отфильтрованном списке («Связался», «Снять
// бронь», «Срочно»…) возвращает на ТОТ ЖЕ список: фильтр и страница
// сохраняются, меняется только флеш-сообщение (ok / err …). Раньше redirect
// шёл на голый «/zayavki?ok=…» — фильтр слетал.
//
// Откуда пришли, берём из Referer запроса действия (браузер шлёт полный адрес
// своей страницы). Доверяем только запросу: путь всегда наш `base`, параметры
// пересобираются заново — открытого редиректа нет. Нет Referer / другая
// страница — как раньше: `base` + флеш.

/** Флеш-параметры прошлых действий: в новый адрес их не переносим. */
function isFlashParam(name: string): boolean {
  return (
    name === "ok" ||
    name === "err" ||
    name === "error" ||
    name === "warn" ||
    name === "cancelled" ||
    name === "extended" ||
    /^[a-z][A-Za-z0-9]*(Ok|Err)$/.test(name)
  );
}

/**
 * Адрес возврата: `base` + фильтры страницы, с которой пришли (если это она
 * же) + новые флеш-параметры `flash` (в этом порядке).
 */
export function listReturnHref(
  referer: string | null | undefined,
  base: string,
  flash: Record<string, string> = {},
): string {
  const out = new URLSearchParams();
  if (referer) {
    try {
      const url = new URL(referer, "http://x.invalid");
      if (url.pathname === base) {
        for (const [k, v] of url.searchParams) if (!isFlashParam(k)) out.append(k, v);
      }
    } catch {
      /* мусор в Referer — без фильтров */
    }
  }
  for (const [k, v] of Object.entries(flash)) out.set(k, v);
  const qs = out.toString();
  return base + (qs ? `?${qs}` : "");
}

/** То же в server action: Referer берётся из текущего запроса. */
export async function returnTo(base: string, flash: Record<string, string> = {}): Promise<string> {
  let referer: string | null = null;
  try {
    const { headers } = await import("next/headers");
    referer = (await headers()).get("referer");
  } catch {
    /* вне запроса (тесты, офлайн-повтор без заголовка) — без фильтров */
  }
  return listReturnHref(referer, base, flash);
}
