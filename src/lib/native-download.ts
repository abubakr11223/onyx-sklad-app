// Скачивание файлов внутри приложения (Capacitor, docs/mobile-app.md).
// WKWebView на iPhone не умеет «скачать файл по ссылке»: Excel, архив текстур
// и документы поставки просто не открываются. Поэтому в приложении файл
// забирается запросом и отдаётся в системное «Поделиться» (сохранить в Файлы,
// открыть в Excel, отправить в Telegram). На Android файлы сохраняет сама
// оболочка (MainActivity — DownloadManager). Чистые функции — под тестом.

const DOWNLOAD_PREFIXES = ["/api/report/", "/api/texture/", "/api/3d/", "/api/batch-doc/", "/api/export/"];

/** Ссылка ведёт на файл для скачивания (тот же сайт)? */
export function isDownloadLink(href: string, origin: string, hasDownloadAttr: boolean): boolean {
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return false;
  }
  if (url.origin !== origin) return false;
  return hasDownloadAttr || DOWNLOAD_PREFIXES.some((p) => url.pathname.startsWith(p));
}

/** Имя файла из Content-Disposition (filename*=UTF-8''… важнее filename="…"). */
export function fileNameFromDisposition(header: string | null, fallback: string): string {
  if (header) {
    const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header);
    if (star) {
      try {
        return decodeURIComponent(star[1].trim());
      } catch {
        // битое кодирование — берём обычное имя ниже
      }
    }
    const plain = /filename\s*=\s*"([^"]+)"/.exec(header) ?? /filename\s*=\s*([^;]+)/.exec(header);
    if (plain) return plain[1].trim();
  }
  return fallback;
}

/** Запасное имя — последний кусок пути. */
export function fallbackFileName(href: string, origin: string): string {
  try {
    const last = new URL(href, origin).pathname.split("/").filter(Boolean).pop();
    return last || "file";
  } catch {
    return "file";
  }
}
