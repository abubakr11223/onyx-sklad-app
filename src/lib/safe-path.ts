// Единая защита от open-redirect для «куда вернуться» (`next`, `back` …).
//
// Раньше каждая страница/экшен держала свою копию проверки, и копии разошлись:
// /login (страница) проверяла только «//», а «/\evil.com» пропускала — браузер
// нормализует «\» в «/» и уходит на внешний хост (протокол-относительный URL).
// Теперь все места, где цель — произвольный ЛОКАЛЬНЫЙ путь, зовут одну функцию.

/** C0-управляющие символы и DEL: браузер вырезает \t \n \r прямо из URL. */
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function isSafeShape(s: string): boolean {
  if (!s.startsWith("/")) return false;
  // «//host» и «/\host» — протокол-относительный внешний адрес.
  if (s[1] === "/" || s[1] === "\\") return false;
  // «\» нигде не нужен в нашем пути; браузеры считают его разделителем.
  if (s.includes("\\")) return false;
  // «/\t/evil» → браузер выкидывает таб → «//evil».
  if (CONTROL_CHARS.test(s)) return false;
  return true;
}

/**
 * Возвращает `raw`, если это безопасный локальный путь того же сайта, иначе
 * `fallback`. Безопасный = строка начинается ровно с одного «/», второй символ
 * не «/» и не «\», нет «\» и управляющих символов — ни в исходной строке, ни
 * после однократного percent-декодирования (`/%5Cevil`, `/%2F/evil`, `/%09/evil`).
 * Пробелы по краям обрезаются (браузер их тоже срезает). Некорректная
 * percent-кодировка → `fallback`.
 */
export function safeLocalPath(raw: unknown, fallback = "/"): string {
  if (typeof raw !== "string") return fallback;
  const s = raw.trim();
  if (!isSafeShape(s)) return fallback;
  let decoded: string;
  try {
    decoded = decodeURIComponent(s);
  } catch {
    return fallback;
  }
  if (!isSafeShape(decoded)) return fallback;
  return s;
}
