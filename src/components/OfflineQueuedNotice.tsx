"use client";

// «Сохранено на телефоне» — форма записана в офлайн-очередь
// (src/lib/offline/client.ts) и уйдёт сама, когда появится сеть.
// «Ввести ещё» — та же страница заново (новый ключ записи).
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import { useLocale } from "@/lib/i18n/client";
import offlineQueue from "@/i18n/offline-queue";
import type { OutboxKind } from "@/lib/offline/outbox";

export default function OfflineQueuedNotice({
  kind,
  label,
  againHref,
}: {
  kind: OutboxKind;
  label?: string;
  /** Куда «Ввести ещё»; по умолчанию — перезагрузить эту страницу. */
  againHref?: string;
}) {
  const m = offlineQueue[useLocale()];
  return (
    <div className="flex flex-col gap-4" role="status">
      <Alert variant="info" title={`${m.kind[kind]}: ${m.queuedTitle}`}>
        {label ? <p className="font-medium">{label}</p> : null}
        <p>{m.queuedBody}</p>
      </Alert>
      <Button
        size="lg"
        className="w-full"
        onClick={() => {
          if (againHref) window.location.assign(againHref);
          else window.location.reload();
        }}
      >
        {m.newEntry}
      </Button>
    </div>
  );
}
