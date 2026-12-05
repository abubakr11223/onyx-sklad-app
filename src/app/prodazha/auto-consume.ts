// U2-C — «Закрыть мою бронь» отмечается сама, если у выбранного клиента есть
// моя бронь на эту же партию (продают ровно то, что ему держали). Чистая
// функция: какой бронью погашать по умолчанию. Менеджер может снять галочку —
// тогда действует его выбор (SaleForm хранит «тронуто»).

export type ConsumableReservation = {
  id: string;
  /** Клиент из справочника; null — старая бронь со свободным текстом. */
  clientId?: string | null;
  customerName?: string;
};

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru");

/** id брони этого клиента (по clientId, у старых — по имени) или "". */
export function matchingReservationId(
  reservations: readonly ConsumableReservation[],
  client: { id: string; name: string } | null,
): string {
  if (!client) return "";
  const byId = reservations.find((r) => r.clientId === client.id);
  if (byId) return byId.id;
  const name = norm(client.name);
  const byName = reservations.find(
    (r) => !r.clientId && r.customerName !== undefined && norm(r.customerName) === name,
  );
  return byName?.id ?? "";
}
