// BUG-05 — единый форматтер дат/времени в Asia/Tashkent (UTC+5).
// ПОЧЕМУ явный timeZone: сервер (Vercel/Node) работает в UTC, а Intl без
// опции timeZone форматирует по времени процесса — экран отставал на 5 часов
// (17:03 показывался как 12:03). Хранение остаётся в UTC (.toISOString() не
// трогаем) — переводим ТОЛЬКО отображение. Модуль чистый (client-safe): без
// server-only зависимостей, поэтому даёт одинаковый результат на сервере и
// клиенте. UZ: server UTCda ishlaydi — ko'rsatishda vaqt zonasini aniq beramiz.
export const APP_TZ = "Asia/Tashkent"; // UTC+5

const dateOnly = new Intl.DateTimeFormat("ru-RU", {
  timeZone: APP_TZ,
  dateStyle: "short",
});
const dateTime = new Intl.DateTimeFormat("ru-RU", {
  timeZone: APP_TZ,
  dateStyle: "short",
  timeStyle: "short",
});

/** Только дата в Ташкенте: «21.07.2026». */
export const formatTashkentDate = (d: Date) => dateOnly.format(d);

/** Дата и время в Ташкенте: «21.07.2026, 17:03». */
export const formatTashkentDateTime = (d: Date) => dateTime.format(d);

const isoDateFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** «Сегодня» в Ташкенте как ISO-дата YYYY-MM-DD (для <input type="date">). */
export const todayTashkentISO = (now: Date = new Date()) => isoDateFmt.format(now);

/**
 * Конец ТАШКЕНТСКОГО календарного дня как мгновение (UTC-инстант).
 * ПОЧЕМУ: сравнения «истекает сегодня» должны идти по дню пользователя
 * (UTC+5), а не по UTC-дню сервера — иначе около полуночи бронь помечается
 * неверно. Границу берём из ташкентской даты `now` и фиксируем 23:59:59.999
 * при смещении +05:00 (у Asia/Tashkent нет DST — стабильный UTC+5).
 * UZ: taqqoslash Toshkent kuni bo'yicha, server UTC kuni bo'yicha emas.
 */
export const endOfTashkentDay = (now: Date = new Date()): Date =>
  new Date(`${todayTashkentISO(now)}T23:59:59.999+05:00`);

const hmFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: APP_TZ,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * Сохранённое мгновение → значения для <input type="date"> / <input type="time">
 * в Ташкенте («2026-12-10», «14:30»). Без даты — пустые строки; время — только
 * если оно было задано (иначе в plannedAt полночь-заглушка).
 * ПОЧЕМУ: форма «Изменить дату» должна показывать текущие дату/время — иначе
 * смена только способа отгрузки отправляла пустую дату и стирала её.
 */
export function tashkentDateTimeInputs(
  d: Date | null,
  hasTime: boolean,
): { date: string; time: string } {
  if (!d) return { date: "", time: "" };
  return { date: isoDateFmt.format(d), time: hasTime ? hmFmt.format(d) : "" };
}
