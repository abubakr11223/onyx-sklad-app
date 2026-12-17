// п.26 правок (было §6.7 «B») — фотореалистичные ИИ-интерьеры камня вместо
// three.js-3D. Источник — ОЧИЩЕННАЯ текстура плиты (п.25, src/lib/texture-ai.ts),
// а не сырое фото: на нём отражения неба и блики, модель их «рисовала» в
// интерьер. Модель — Gemini 3 Pro Image через AI Gateway (src/lib/ai-image.ts;
// старый env INTERIOR_AI_MODEL по-прежнему переопределяет модель интерьеров).
//
// Fail-closed: нет ключа/ошибка/пустой ответ → сцена не вошла в результат,
// первая причина — в error. Стоит денег — генерим один раз на камень, по
// кнопке сотрудника (фоновая задача), не при открытии страниц.
import { aiImageModel, editImage, type AiRefImage } from "./ai-image";

/** Сцены интерьера: ключ (в пути хранилища) + RU-подпись + сцена для промпта. */
export const INTERIOR_SCENES: Array<{ key: string; label: string; scene: string }> = [
  {
    key: "kitchen",
    label: "Кухня",
    scene:
      "a modern premium kitchen: the stone is the kitchen island top with waterfall sides and the full-height backsplash",
  },
  {
    key: "bathroom",
    label: "Ванная",
    scene:
      "a luxury bathroom: the stone covers the wall behind a floating vanity and the vanity top, with a freestanding bathtub",
  },
  {
    key: "living",
    label: "Гостиная",
    scene:
      "a high-end living room: the stone is a large feature wall around a fireplace / TV area, with designer furniture",
  },
  {
    key: "reception",
    label: "Ресепшен",
    scene:
      "a hotel or office lobby: the stone is the front of the reception desk and the wall behind it",
  },
];

export interface GeneratedInterior {
  scene: string; // ключ сцены
  label: string; // RU-подпись
  bytes: Uint8Array;
  mediaType: string;
}

export type RefImage = AiRefImage;

export interface InteriorOptions {
  /** Размер плиты, см — модель держит реальный масштаб рисунка. */
  slabCm?: { lengthCm: number; widthCm: number } | null;
}

export function interiorPrompt(sceneText: string, stoneDesc: string, opts: InteriorOptions = {}): string {
  const size = opts.slabCm
    ? ` One slab is ${opts.slabCm.lengthCm} × ${opts.slabCm.widthCm} cm — keep the real scale of the pattern; large surfaces show visible slab joints, bookmatched where natural.`
    : "";
  return [
    `Photorealistic architectural interior photograph of ${sceneText}.`,
    `The attached image is a clean, flat, straight-on scan of a polished natural stone slab (${stoneDesc}).`,
    `Use exactly this stone as the main finishing material: same colour, same veining and pattern, no invented veins, no recolouring.${size}`,
    "Polished surface with soft natural reflections of the room only (no sky).",
    "Warm daylight, premium design, wide-angle eye-level shot, sharp focus.",
    "No people, no text, no logos, no watermarks.",
  ].join(" ");
}

type OneResult = { ok: true; image: GeneratedInterior } | { ok: false; error: string };

async function generateOne(
  ref: RefImage,
  scene: (typeof INTERIOR_SCENES)[number],
  stoneDesc: string,
  opts: InteriorOptions,
): Promise<OneResult> {
  const res = await editImage({
    prompt: interiorPrompt(scene.scene, stoneDesc, opts),
    ref,
    aspectRatio: "4:3",
    imageSize: "2K",
    model: process.env.INTERIOR_AI_MODEL?.trim() || aiImageModel(),
  });
  if (!res.ok) {
    console.error(`[interior-ai] сцена ${scene.key} — ошибка: ${res.error}`);
    return { ok: false, error: res.error };
  }
  return {
    ok: true,
    image: { scene: scene.key, label: scene.label, bytes: res.bytes, mediaType: res.mediaType },
  };
}

/**
 * Интерьеры по очищенной текстуре для всех сцен. Пустой массив = ничего не
 * сгенерировалось (ключ не настроен или все вызовы упали).
 */
export async function generateInteriors(
  ref: RefImage,
  stoneDesc: string,
  opts: InteriorOptions = {},
): Promise<{ images: GeneratedInterior[]; error?: string }> {
  const results = await Promise.all(INTERIOR_SCENES.map((s) => generateOne(ref, s, stoneDesc, opts)));
  const images = results
    .filter((r): r is { ok: true; image: GeneratedInterior } => r.ok)
    .map((r) => r.image);
  const firstErr = results.find((r): r is { ok: false; error: string } => !r.ok);
  return { images, error: firstErr?.error };
}
