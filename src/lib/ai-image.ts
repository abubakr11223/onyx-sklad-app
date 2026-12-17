// п.25/26 правок — ИИ-картинки через Vercel AI Gateway (решение владельца:
// Google Gemini 3 Pro Image, без ElevenLabs). Один вызов = «картинка-референс
// + промпт → одна картинка». Модель переопределяется env AI_IMAGE_MODEL.
//
// Fail-closed: нет ключа / нет кредитов / отказ модели → { ok: false, error },
// вызывающий код не падает. Стоит денег — вызывается только из фоновых задач,
// которые сотрудник запустил кнопкой (src/lib/ai-runners.ts), никогда в тестах.
import { generateText } from "ai";

export const DEFAULT_AI_IMAGE_MODEL = "google/gemini-3-pro-image";

export function aiImageModel(env: Record<string, string | undefined> = process.env): string {
  return env.AI_IMAGE_MODEL?.trim() || DEFAULT_AI_IMAGE_MODEL;
}

/** Пропорции, которые принимает Gemini image (imageConfig.aspectRatio). */
export const GEMINI_ASPECTS = [
  "1:1",
  "2:3",
  "3:2",
  "3:4",
  "4:3",
  "4:5",
  "5:4",
  "9:16",
  "16:9",
  "21:9",
] as const;
export type GeminiAspect = (typeof GEMINI_ASPECTS)[number];

/** Ближайшая поддерживаемая пропорция к ширине × высоте (по логарифму отношения). */
export function nearestAspect(width: number, height: number): GeminiAspect {
  if (!(width > 0) || !(height > 0)) return "1:1";
  const want = Math.log(width / height);
  let best: GeminiAspect = "1:1";
  let bestD = Infinity;
  for (const a of GEMINI_ASPECTS) {
    const [w, h] = a.split(":").map(Number);
    const d = Math.abs(Math.log(w / h) - want);
    if (d < bestD) {
      bestD = d;
      best = a;
    }
  }
  return best;
}

/**
 * Ошибка Gateway → короткая причина для UI: «nokey» (нет ключа/OIDC),
 * «nocredits» (нет кредитов), иначе — первая строка без ANSI-цветов.
 */
export function aiErrorReason(raw: string): string {
  const plain = raw.replace(/\u001b\[[0-9;]*m/g, "").replace(/\s+/g, " ").trim();
  if (/unauthenticated|AI_GATEWAY_API_KEY|invalid api key|\b401\b/i.test(plain)) return "nokey";
  if (/insufficient (funds|credits|balance)|no credits|\b402\b|top up/i.test(plain)) return "nocredits";
  return plain.split(/(?<=\.)\s/)[0].slice(0, 160) || "failed";
}

export interface AiRefImage {
  bytes: Uint8Array;
  mediaType: string;
}

export type AiImageResult =
  | { ok: true; bytes: Uint8Array; mediaType: string }
  | { ok: false; error: string };

export async function editImage(args: {
  prompt: string;
  ref: AiRefImage;
  aspectRatio?: GeminiAspect;
  imageSize?: "1K" | "2K" | "4K";
  model?: string;
}): Promise<AiImageResult> {
  const model = args.model ?? aiImageModel();
  try {
    const imageConfig: Record<string, string> = {};
    if (args.aspectRatio) imageConfig.aspectRatio = args.aspectRatio;
    if (args.imageSize) imageConfig.imageSize = args.imageSize;
    const result = await generateText({
      model,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: args.prompt },
            { type: "image", image: args.ref.bytes, mediaType: args.ref.mediaType },
          ],
        },
      ],
      providerOptions: {
        google: { responseModalities: ["TEXT", "IMAGE"], imageConfig },
      },
    });
    const img = result.files.find((f) => f.mediaType.startsWith("image/"));
    if (!img) return { ok: false, error: `модель не вернула изображение (${model})` };
    return { ok: true, bytes: img.uint8Array, mediaType: img.mediaType };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[ai-image] ${model}:`, err);
    return { ok: false, error: aiErrorReason(msg) };
  }
}
