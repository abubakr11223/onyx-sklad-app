"use server";

// «Разбить» — фото куска и контур (TZ §5.5) прямо в панели, без Telegram.
//
// Форма отправляет снимок сюда сразу после съёмки: фото сохраняется в
// хранилище (тот же драйвер, что у приёмки), ИИ обводит контур (lib/ai-shape.ts,
// логика не менялась). В БД здесь НИЧЕГО не пишется: фото без хозяина быть не
// может (Photo_owner_check), поэтому запись Photo появится только вместе с
// куском — в submitBreak. Брошенный снимок остаётся лишь файлом в хранилище.
//
// ИИ недоступен (нет ключа, сбой сети, мусор от модели) → outline: null; форма
// одной строкой предлагает ввести размеры вручную, фото при этом сохраняется.

import { randomUUID } from "node:crypto";
import { getCapabilities } from "@/lib/session";
import { analyzeBrokenStoneShape } from "@/lib/ai-shape";
import { putPhotoBlob } from "@/lib/photo-blob";
import {
  isPiecePhotoMime,
  PIECE_PHOTO_MAX_BYTES,
  piecePhotoPathPrefix,
} from "@/lib/piece-outline";
import type { Vertex } from "@/lib/chertyoj";
import { getLocale } from "@/lib/i18n/server";
import razbit from "@/i18n/razbit";

export type PiecePhotoResult =
  | { ok: true; photoKey: string; outline: Vertex[] | null }
  | { ok: false; error: string };

export async function outlinePiecePhoto(
  formData: FormData,
): Promise<PiecePhotoResult> {
  const m = razbit[await getLocale()];
  // Гейт тот же, что у submitBreak: бой записывает склад (OWNER/WAREHOUSE).
  if (!(await getCapabilities()).canManageWarehouse) {
    return { ok: false, error: m.errDenied };
  }

  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: m.errPhotoNotReceived };
  }
  const mediaType = file.type === "image/jpg" ? "image/jpeg" : file.type;
  if (!isPiecePhotoMime(mediaType)) {
    return { ok: false, error: m.errPhotoType };
  }
  if (file.size > PIECE_PHOTO_MAX_BYTES) {
    return { ok: false, error: m.errPhotoSize };
  }

  const bytes = Buffer.from(await file.arrayBuffer());

  let photoKey: string;
  try {
    const stored = await putPhotoBlob({
      pathPrefix: piecePhotoPathPrefix(randomUUID()),
      bytes,
      mediaType,
    });
    photoKey = stored.storageKey;
  } catch (err) {
    console.error("[razbit] фото куска не сохранилось:", err);
    return {
      ok: false,
      error: m.errPhotoSave,
    };
  }

  // Никогда не бросает: любой сбой ИИ → null (fail-closed контракт ai-shape).
  const shape = await analyzeBrokenStoneShape(bytes.toString("base64"), mediaType);
  return { ok: true, photoKey, outline: shape ? shape.vertices : null };
}
