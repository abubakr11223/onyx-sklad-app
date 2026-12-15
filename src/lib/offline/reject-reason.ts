// Причина отказа офлайн-записи в списке «Не отправлено». Сервер при отказе
// часто отвечает редиректом с кодом (?err=denied, ?bphErr=limit…) — экран
// страницы переводит код сам, а очередь получала его сырым и показывала
// «Сервер не принял: limit». Здесь код → текст; незнакомый код и «—» не
// показываем вовсе (остаётся только статус).

const CODE = /^[a-z][A-Za-z0-9_]*$/;

export function readableRejectReason(
  message: string | null | undefined,
  known: Readonly<Record<string, string>>,
): string | null {
  const m = (message ?? "").trim();
  if (!m || m === "—") return null;
  if (!CODE.test(m)) return m;
  return Object.prototype.hasOwnProperty.call(known, m) ? known[m] : null;
}
