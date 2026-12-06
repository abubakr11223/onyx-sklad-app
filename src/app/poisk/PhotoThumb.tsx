"use client";

// Миниатюра вида в выдаче /poisk. Если /api/photo/<id> не отдал картинку
// (404, файл удалён) — вместо значка «битой картинки» та же нейтральная
// плашка с кодом вида, что и у вида без фото.

import { useState } from "react";

const BOX = "h-14 w-14 shrink-0 rounded-field sm:h-16 sm:w-16";

export default function PhotoThumb({
  photoId,
  fallbackText,
}: {
  photoId: string | null;
  /** Код вида (ONX-…) или первая буква породы. */
  fallbackText: string;
}) {
  const [broken, setBroken] = useState(false);
  if (photoId && !broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`/api/photo/${photoId}`}
        alt=""
        loading="lazy"
        onError={() => setBroken(true)}
        className={`${BOX} border border-line bg-stone-100 object-cover`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      data-photo-placeholder
      className={`${BOX} flex items-center justify-center bg-stone-100 px-1 text-center font-mono text-[11px] font-medium leading-tight text-ink-2`}
    >
      {fallbackText}
    </span>
  );
}
