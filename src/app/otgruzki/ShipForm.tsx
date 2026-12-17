"use client";

// U2-B — форма «Отгрузить» на карточке задачи: кнопка «Фото» (камера) и
// «Галерея» вместо голого «Choose File», фото ужимается в браузере
// (src/lib/client-image.ts) до отправки, затем большая кнопка «Отгрузить».
//
// Отправка — тот же server action confirmShipmentAction и те же поля формы
// (shipmentId, factPhoto, qtySlabs/qtyAreaM2 — последние живут в «Подробнее»
// и привязаны к форме атрибутом form=id). Тап по «Отгрузить», пока фото ещё
// ужимается, не теряется: форма уйдёт сама, как только фото готово.

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useFormStatus } from "react-dom";
import Button from "@/components/ui/Button";
import { CameraIcon } from "@/components/ui/Icons";
import { useLocale } from "@/lib/i18n/client";
import { formatMegabytes, photoSubmitBlock, usePhotoShrink } from "@/lib/client-image";
import otgruzki from "@/i18n/otgruzki";
import offlineDict from "@/i18n/offline";
import { toast } from "@/components/ui/toast";
import { withOfflineQueueVoid } from "@/lib/offline/client";
import { newMutationId } from "@/lib/offline/mutation-id";
import OfflineQueuedNotice from "@/components/OfflineQueuedNotice";

type Source = "cam" | "gal";

function ShipSubmit({ queued, label }: { queued: boolean; label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="lg" pending={pending || queued} className="w-full desk:w-auto desk:self-start">
      {label}
    </Button>
  );
}

export default function ShipForm({
  id,
  shipmentId,
  action,
  label,
  allLines = false,
}: {
  /** Правка №40 — из листа «Собрать»: весь остаток по всем строкам задачи. */
  allLines?: boolean;
  /** id формы — к нему привязаны поля «Отгрузить часть» в «Подробнее». */
  id: string;
  shipmentId: string;
  action: (formData: FormData) => Promise<void>;
  /** Подпись в офлайн-очереди (клиент / что отгружаем). */
  label?: string;
}) {
  const locale = useLocale();
  const m = otgruzki[locale];
  // Офлайн: отгрузка без сети записывается на телефоне и уходит сама
  // (src/lib/offline/*); сервер по mutationId не отгрузит её дважды.
  const [mutationId] = useState(newMutationId);
  const [savedOffline, setSavedOffline] = useState(false);
  const shipAction = useMemo(
    () =>
      withOfflineQueueVoid(action, {
        kind: "ship",
        label: () => label ?? "",
        onQueued: () => setSavedOffline(true),
        onUnsaved: () => toast(offlineDict[locale].submitOffline, "danger"),
      }),
    [action, label, locale],
  );
  const { shrinking, onPhotoChange } = usePhotoShrink();
  const formRef = useRef<HTMLFormElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ src: Source; url: string } | null>(null);
  const [queued, setQueued] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Тап «Отгрузить» во время ужатия: отправляем, как только фото готово.
  // Флаг queued сбрасывает onSubmit (обработчик события), не эффект.
  useEffect(() => {
    if (queued && shrinking === 0) formRef.current?.requestSubmit();
  }, [queued, shrinking]);

  // Превью — object URL; освобождаем при замене и уходе со страницы.
  useEffect(() => {
    const url = picked?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [picked?.url]);

  const onPick = (src: Source) => (ev: ChangeEvent<HTMLInputElement>) => {
    const input = ev.currentTarget;
    const other = src === "cam" ? galRef.current : camRef.current;
    if (other) other.value = "";
    setError(null);
    const file = input.files?.[0];
    if (!file) {
      setPicked(null);
      return;
    }
    setPicked({ src, url: URL.createObjectURL(file) });
    void onPhotoChange(ev);
  };

  const clear = () => {
    if (camRef.current) camRef.current.value = "";
    if (galRef.current) galRef.current.value = "";
    setPicked(null);
    setError(null);
  };

  const onSubmit = (ev: FormEvent<HTMLFormElement>) => {
    const block = photoSubmitBlock(ev.currentTarget, shrinking);
    if (!block) {
      setQueued(false);
      return;
    }
    ev.preventDefault();
    if (block.kind === "busy") {
      setQueued(true);
      return;
    }
    setQueued(false);
    setError(m.photoTooBig(formatMegabytes(block.bytes)));
  };

  if (savedOffline) {
    return (
      <div className="mt-3 border-t border-line pt-3">
        <OfflineQueuedNotice kind="ship" label={label} />
      </div>
    );
  }

  return (
    <form
      id={id}
      ref={formRef}
      action={shipAction}
      onSubmit={onSubmit}
      data-offline-ok=""
      className="mt-3 flex flex-col gap-3 border-t border-line pt-3"
    >
      <input type="hidden" name="shipmentId" value={shipmentId} />
      <input type="hidden" name="mutationId" value={mutationId} />
      {allLines && <input type="hidden" name="allLines" value="1" />}
      {/* Отправляется только выбранный input (у другого нет name): иначе
          formData.get("factPhoto") взял бы пустой файл из соседнего. */}
      <input
        ref={camRef}
        type="file"
        accept="image/*"
        capture="environment"
        name={picked?.src === "cam" ? "factPhoto" : undefined}
        onChange={onPick("cam")}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />
      <input
        ref={galRef}
        type="file"
        accept="image/*"
        name={picked?.src === "gal" ? "factPhoto" : undefined}
        onChange={onPick("gal")}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />
      {picked ? (
        <div className="flex items-center gap-3" role="group" aria-label={m.factPhoto}>
          {/* eslint-disable-next-line @next/next/no-img-element -- локальный object URL */}
          <img
            src={picked.url}
            alt=""
            className="h-11 w-11 shrink-0 rounded-field border border-line object-cover"
          />
          <span className="min-w-0 flex-1 text-sm text-ink">{m.photoAdded}</span>
          <Button type="button" variant="secondary" onClick={clear}>
            {m.photoRemove}
          </Button>
        </div>
      ) : (
        <div className="flex gap-2" role="group" aria-label={m.factPhoto}>
          <Button
            type="button"
            variant="secondary"
            className="flex-1 desk:flex-none"
            onClick={() => camRef.current?.click()}
          >
            <CameraIcon className="h-4 w-4 shrink-0" />
            {m.photo}
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="flex-1 desk:flex-none"
            onClick={() => galRef.current?.click()}
          >
            {m.gallery}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs font-medium text-carnelian">
          {error}
        </p>
      )}
      <ShipSubmit queued={queued} label={m.ship} />
    </form>
  );
}
