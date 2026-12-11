// Телефон или нет — по User-Agent запроса. Нужен только чтобы первая страница
// длинных списков на телефоне (сайт в браузере и приложение Capacitor — тот же
// WebView) была короче: карточки там во всю ширину и в 3–5 раз выше строки
// таблицы. Дальше — те же «Показать ещё»/курсор. Не влияет на права и данные.

import { headers } from "next/headers";

/** Чистая проверка UA (тестируется без запроса). Планшеты — не телефон. */
export function isPhoneUserAgent(ua: string | null | undefined): boolean {
  if (!ua) return false;
  if (/iPad|Tablet/i.test(ua)) return false;
  return /iPhone|iPod|Android.+Mobile|Mobile.+Android|Windows Phone/i.test(ua);
}

/** Запрос пришёл с телефона (серверные страницы и действия). */
export async function isPhoneRequest(): Promise<boolean> {
  try {
    return isPhoneUserAgent((await headers()).get("user-agent"));
  } catch {
    return false;
  }
}

/** Размер страницы списка: `phone` на телефоне, иначе `wide`. */
export async function pageSizeFor(wide: number, phone: number): Promise<number> {
  return (await isPhoneRequest()) ? Math.min(wide, phone) : wide;
}
