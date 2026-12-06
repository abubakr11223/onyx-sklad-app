"use client";

// F2-B — миниатюра камня в строке списка (44px, скругление 8px, как Thumb в
// p3). Нет фото или снимок не загрузился (onError) — нейтральная заглушка
// stone-100 с иконкой фото: ни «битой» картинки, ни alt-текста на экране.

import { useState } from "react";
import { PhotoIcon } from "./icons";

export default function StoneThumb({
  photoId,
  size = 44,
}: {
  /** id фото для /api/photo/<id>; null — заглушка. */
  photoId?: string | null;
  size?: number;
}) {
  const [failed, setFailed] = useState(false);
  const box = { width: size, height: size };
  if (!photoId || failed) {
    return (
      <span
        aria-hidden="true"
        style={box}
        className="grid shrink-0 place-items-center rounded-lg bg-stone-100 text-ink-3"
      >
        <PhotoIcon width={Math.round(size * 0.45)} height={Math.round(size * 0.45)} />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- прокси /api/photo, не статика
    <img
      src={`/api/photo/${photoId}`}
      alt=""
      loading="lazy"
      style={box}
      onError={() => setFailed(true)}
      className="block shrink-0 rounded-lg bg-stone-100 object-cover"
    />
  );
}
