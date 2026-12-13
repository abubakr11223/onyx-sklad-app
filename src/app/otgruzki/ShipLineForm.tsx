"use client";

// Отгрузить одну строку отгрузки (несколько позиций). Без сети строка
// записывается на телефоне и уходит сама (src/lib/offline/*); сервер по
// mutationId не отгрузит её дважды.
import { useMemo, useState } from "react";
import SubmitButton from "@/components/ui/SubmitButton";
import { toast } from "@/components/ui/toast";
import OfflineQueuedNotice from "@/components/OfflineQueuedNotice";
import { useLocale } from "@/lib/i18n/client";
import offlineDict from "@/i18n/offline";
import { withOfflineQueueVoid } from "@/lib/offline/client";
import { newMutationId } from "@/lib/offline/mutation-id";

export default function ShipLineForm({
  shipmentId,
  lineId,
  action,
  buttonLabel,
  label,
}: {
  shipmentId: string;
  lineId: string;
  action: (formData: FormData) => Promise<void>;
  buttonLabel: string;
  /** Подпись в офлайн-очереди. */
  label?: string;
}) {
  const locale = useLocale();
  const [mutationId] = useState(newMutationId);
  const [savedOffline, setSavedOffline] = useState(false);
  const lineAction = useMemo(
    () =>
      withOfflineQueueVoid(action, {
        kind: "ship",
        label: () => label ?? "",
        onQueued: () => setSavedOffline(true),
        onUnsaved: () => toast(offlineDict[locale].submitOffline, "danger"),
      }),
    [action, label, locale],
  );
  if (savedOffline) return <OfflineQueuedNotice kind="ship" label={label} />;
  return (
    <form action={lineAction} data-offline-ok="">
      <input type="hidden" name="shipmentId" value={shipmentId} />
      <input type="hidden" name="lineId" value={lineId} />
      <input type="hidden" name="mutationId" value={mutationId} />
      <SubmitButton size="lg" className="w-full desk:w-auto">
        {buttonLabel}
      </SubmitButton>
    </form>
  );
}
