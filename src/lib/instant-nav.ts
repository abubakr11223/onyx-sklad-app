// Мгновенный отклик меню: нажатие на вкладку (нижняя панель / боковое меню)
// сразу подсвечивает её и показывает заготовку экрана, не дожидаясь сервера.
// Здесь — чистое решение «считать ли клик переходом» (тестируется без DOM).

export const INSTANT_NAV_ATTR = "data-instant-nav";
/** Сервер не ответил за это время — вернуть прежний экран (переход не случился). */
export const INSTANT_NAV_TIMEOUT_MS = 12_000;
/** Заготовку экрана показываем, только если сервер думает дольше этого. */
export const INSTANT_NAV_PLACEHOLDER_DELAY_MS = 150;

export type ClickInfo = {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  target: string | null;
  download: boolean;
};

/**
 * Путь, на который уходит клик, или null, если это не обычный переход
 * внутри сайта на ДРУГОЙ экран (новая вкладка, чужой сайт, файл, тот же экран).
 */
export function instantNavTarget(
  href: string,
  currentHref: string,
  click: ClickInfo,
): string | null {
  if (click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return null;
  if (click.download || (click.target && click.target !== "_self")) return null;
  let url: URL;
  let cur: URL;
  try {
    cur = new URL(currentHref);
    url = new URL(href, cur);
  } catch {
    return null;
  }
  if (url.origin !== cur.origin) return null;
  if (url.pathname === cur.pathname) return null;
  return url.pathname;
}
