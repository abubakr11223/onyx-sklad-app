"use client";

// Фото партии с карточки камня: «Сфотографировать» открывает камеру,
// «Из галереи» — выбор снимков (до MAX_BATCH_PHOTOS за раз). Снимки ужимаются
// в браузере (src/lib/client-image.ts) и уходят сразу. Сервер —
// uploadBatchPhotos (batch-photo-actions.ts). Тот же приём, что RequestPhotoForm.

import { useRef, useState, type ChangeEvent } from "react";
import { useFormStatus } from "react-dom";
import Button from "@/components/ui/Button";
import { CameraIcon } from "@/components/ui/Icons";
import { useLocale } from "@/lib/i18n/client";
import { photoSubmitBlock, shrinkFileInput } from "@/lib/client-image";
import { MAX_BATCH_PHOTOS, MAX_BATCH_PHOTOS_TOTAL } from "@/lib/photos";
import kamen from "@/i18n/kamen";

export default function BatchPhotoForm({
  stoneTypeId,
  batchId,
  remaining,
  action,
}: {
  stoneTypeId: string;
  batchId: string;
  /** Сколько ещё фото влезает в партию (лимит на карточке). */
  remaining: number;
  action: (formData: FormData) => Promise<void>;
}) {
  const m = kamen[useLocale()];
  const formRef = useRef<HTMLFormElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const perUpload = Math.min(MAX_BATCH_PHOTOS, remaining);

  const onPick = async (ev: ChangeEvent<HTMLInputElement>) => {
    const input = ev.currentTarget;
    const other = input === camRef.current ? galRef.current : camRef.current;
    if (!input.files?.length) return;
    setError(null);
    if (input.files.length > perUpload) {
      input.value = "";
      setError(m.batchPhotoErr.limit(MAX_BATCH_PHOTOS, MAX_BATCH_PHOTOS_TOTAL));
      return;
    }
    setBusy(true);
    // Имя у обоих input'ов одно — соседний очищаем, сервер берёт непустые файлы.
    if (other) other.value = "";
    try {
      await shrinkFileInput(input);
    } catch {
      // не ужалось — отправим как есть, лимит проверим ниже
    }
    const form = formRef.current;
    if (!form) {
      setBusy(false);
      return;
    }
    if (photoSubmitBlock(form, 0)) {
      setBusy(false);
      input.value = "";
      setError(m.batchPhotoTooBig);
      return;
    }
    // FormData собирается синхронно в submit — дальше «занято» держит
    // useFormStatus (до конца action и redirect'а).
    form.requestSubmit();
    setBusy(false);
    input.value = "";
  };

  if (remaining <= 0) return null;

  return (
    <form data-offline-kind="batchPhoto" ref={formRef} action={action} className="mt-3 flex flex-col gap-2">
      <input type="hidden" name="stoneTypeId" value={stoneTypeId} />
      <input type="hidden" name="batchId" value={batchId} />
      <input
        ref={camRef}
        type="file"
        name="photo"
        accept="image/*"
        capture="environment"
        onChange={onPick}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />
      <input
        ref={galRef}
        type="file"
        name="photo"
        accept="image/*"
        multiple={perUpload > 1}
        onChange={onPick}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />
      <PhotoButtons
        shrinking={busy}
        takeLabel={m.batchPhotoTake}
        galleryLabel={m.batchPhotoGallery}
        sendingLabel={m.batchPhotoSending}
        onTake={() => camRef.current?.click()}
        onGallery={() => galRef.current?.click()}
      />
      {error && (
        <p role="alert" className="text-[13px] font-medium text-carnelian">
          {error}
        </p>
      )}
    </form>
  );
}

/** Кнопки внутри формы: useFormStatus видит отправку, пока идёт action. */
function PhotoButtons({
  shrinking,
  takeLabel,
  galleryLabel,
  sendingLabel,
  onTake,
  onGallery,
}: {
  shrinking: boolean;
  takeLabel: string;
  galleryLabel: string;
  sendingLabel: string;
  onTake: () => void;
  onGallery: () => void;
}) {
  const { pending } = useFormStatus();
  const busy = shrinking || pending;
  return (
    <div className="flex flex-col gap-2 desk:flex-row">
      <Button type="button" variant="secondary" className="w-full desk:w-auto" pending={busy} onClick={onTake}>
        <CameraIcon className="h-4 w-4 shrink-0" />
        {busy ? sendingLabel : takeLabel}
      </Button>
      <Button
        type="button"
        variant="secondary"
        className="w-full desk:w-auto"
        disabled={busy}
        onClick={onGallery}
      >
        {galleryLabel}
      </Button>
    </div>
  );
}
