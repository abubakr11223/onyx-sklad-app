"use client";

// Клиент подборки — тот же поиск по справочнику, что в продаже и брони
// (ClientPicker): клиентов сотни, выпадающий список на 500 строк не годится.
// Клиент необязателен; выбранный уходит формой скрытым полем clientId.

import { useState } from "react";
import ClientPicker from "@/app/prodazha/ClientPicker";
import type { ClientHit } from "@/app/prodazha/client-actions";

export default function CollectionClientField({ inputId, title }: { inputId: string; title: string }) {
  const [client, setClient] = useState<ClientHit | null>(null);
  return <ClientPicker value={client} onChange={setClient} inputId={inputId} title={title} required={false} />;
}
