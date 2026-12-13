"use client";

// Фото по запросу прямо из приложения: «Сфотографировать» открывает камеру,
// «Из галереи» — выбор снимка. Снимок ужимается в браузере
// (src/lib/client-image.ts) и уходит сразу, без лишней кнопки «Отправить».
// Сервер — uploadRequestPhoto (те же правила, что у Telegram-бота).

import { useRef, useState, type ChangeEvent } from "react";
import { useFormStatus } from "react-dom";
import PhotoSourceButtons from "@/components/ui/PhotoSourceButtons";
import { useLocale } from "@/lib/i18n/client";
import { photoSubmitBlock, shrinkFileInput } from "@/lib/client-image";
import fotozapros from "@/i18n/fotozapros";

export default function RequestPhotoForm({
  requestId,
  action,
}: {
  requestId: string;
  action: (formData: FormData) => Promise<void>;
}) {
  const m = fotozapros[useLocale()];
  const formRef = useRef<HTMLFormElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onPick = async (ev: ChangeEvent<HTMLInputElement>) => {
    const input = ev.currentTarget;
    const other = input === camRef.current ? galRef.current : camRef.current;
    if (!input.files?.length) return;
    setError(null);
    setBusy(true);
    // Имя у обоих input'ов постоянное (React сам снимает атрибуты, которых
    // нет в props) — соседний просто очищаем, сервер берёт непустой файл.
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
    const block = photoSubmitBlock(form, 0);
    if (block) {
      setBusy(false);
      input.value = "";
      setError(m.photoErrTooBig);
      return;
    }
    // FormData React собирает синхронно в submit — дальше «занято» держит
    // useFormStatus (до конца action и redirect'а), а input чистим, чтобы
    // тот же снимок можно было выбрать ещё раз.
    form.requestSubmit();
    setBusy(false);
    input.value = "";
  };

  return (
    <form data-offline-kind="photoShot" ref={formRef} action={action} className="mt-3 flex flex-col gap-2">
      <input type="hidden" name="id" value={requestId} />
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
        onChange={onPick}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
      />
      <PhotoButtons
        shrinking={busy}
        takeLabel={m.photoTake}
        galleryLabel={m.photoGallery}
        sendingLabel={m.photoSending}
        onTake={() => camRef.current?.click()}
        onGallery={() => galRef.current?.click()}
      />
      {error && (
        <p role="alert" className="text-xs font-medium text-carnelian">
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
    <PhotoSourceButtons
      takeVariant="primary"
      takeLabel={takeLabel}
      galleryLabel={galleryLabel}
      busyLabel={sendingLabel}
      busy={busy}
      onTake={onTake}
      onGallery={onGallery}
    />
  );
}
