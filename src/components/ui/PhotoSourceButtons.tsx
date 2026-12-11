// Onyx UI — пара кнопок выбора снимка: «Сфотографировать» (камера) и «Из
// галереи». Общая для «Разбить», «Запрос фото» и любых будущих форм с фото.
//
// Правило вёрстки одно: кнопки стоят в ряд, пока обе подписи помещаются
// целиком, иначе — друг под другом на всю ширину. Подпись не переносится и не
// обрезается («Сфотографироват…» на телефоне 360px — баг половинной сетки).

import Button, { type ButtonVariant } from "./Button";
import { CameraIcon } from "./Icons";

export default function PhotoSourceButtons({
  takeLabel,
  galleryLabel,
  busyLabel,
  onTake,
  onGallery,
  busy = false,
  takeVariant = "secondary",
}: {
  takeLabel: string;
  galleryLabel: string;
  /** Подпись первой кнопки, пока снимок обрабатывается/отправляется. */
  busyLabel?: string;
  onTake: () => void;
  onGallery: () => void;
  busy?: boolean;
  /** Главное действие формы — primary; внутри длинной формы — secondary. */
  takeVariant?: ButtonVariant;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        variant={takeVariant}
        pending={busy}
        onClick={onTake}
        className="flex-auto whitespace-nowrap px-4"
      >
        {!busy && <CameraIcon className="h-4 w-4 shrink-0" />}
        {busy && busyLabel ? busyLabel : takeLabel}
      </Button>
      <Button
        type="button"
        variant="secondary"
        disabled={busy}
        onClick={onGallery}
        className="flex-auto whitespace-nowrap px-4"
      >
        {galleryLabel}
      </Button>
    </div>
  );
}
