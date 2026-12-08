// §5.5a — singan tosh SHAKLINI aniqlash (Anthropic / Claude vision).
// TZ §5.5: suratdan AI faqat SHAKLNI chizadi (tomonlar soni + taxminiy polygon
// konturi) — REAL o'lchamlarni odam keyin o'lchaydi. Shu tufayli AI normalizatsiya
// qilingan (unit) polygon qaytaradi, o'lcham EMAS.
//
// U2 — modeldan PIKSEL koordinatalar so'raladi (rasm o'lchami W×H promptda),
// [0,1] ga kodda keltiriladi: modellar piksel nuqtalarni aniqroq beradi.
// Rasm o'lchami baytlardan (PNG IHDR / JPEG SOF) o'qiladi; noma'lum — null.
// Chaqiruv: timeout 20 s, 1 qayta urinish (server action uzoq osilib qolmasin).
//
// SDK'ni bevosita import qilmaydi — client ai-vision.ts'dan olinadi. chertyoj.ts SOF qoladi va biz undan
// validatePolygon/sideCount'ni import qilamiz (teskarisi emas).
//
// Deps-inyeksiya (photo-requests.ts / telegram-webhook.ts uslubida): test mock
// `deps.client` uzatadi — real API kalitisiz ishlaydi. Kalit yo'q bo'lsa — модуль
// НЕ падает: console.warn + null qaytaradi (signMagicLinkToken bo'sh-sekret uslubi).

import { sideCount, validatePolygon } from "@/lib/chertyoj";
// ТЗ №20 K — одна vision-модель на ИИ-чертёж и ИИ-поиск.
import {
  AI_VISION_EFFORT,
  AI_VISION_MODEL,
  createAnthropicVisionClient,
  visionRequestExtras,
} from "@/lib/ai-vision";

// ──────────────────── Tiplar / Типы ────────────────────

/** AI natijasi: tomonlar soni + normalizatsiya qilingan polygon uchlari. */
export interface ShapeResult {
  sideCount: number;
  vertices: { x: number; y: number }[];
}

/**
 * Anthropic client'ning bizga kerakli MINIMAL shakli — test oson mock qilishi
 * uchun (Prisma'ning to'liq tipini talab qilmaganimizdek). Минимальная форма клиента.
 */
export interface MinimalAnthropicClient {
  messages: {
    parse(
      args: Record<string, unknown>,
      options?: { timeout?: number; maxRetries?: number },
    ): Promise<{ parsed_output: unknown }>;
  };
}

export interface ImageSize {
  width: number;
  height: number;
}

export interface AnalyzeShapeDeps {
  client?: MinimalAnthropicClient;
  /** Rasm o'lchami (test/DI); berilmasa — baytlardan o'qiladi. */
  imageSize?: ImageSize;
}

/** Bitta chaqiruv: 20 s kutish, tarmoq xatosida 1 marta qayta (SDK). */
export const SHAPE_REQUEST_OPTIONS = { timeout: 20_000, maxRetries: 1 } as const;

/** Ramkadan biroz chiqish (piksel yaxlitlash) — kesiladi; undan ko'pi — yaroqsiz. */
const EDGE_TOLERANCE = 0.02;

// ──────────────────── Structured-output sxemasi ────────────────────
// json_schema qo'lda quriladi (Zod DEPENDENCY qo'shmaymiz). Cheklovlar:
// har object'da additionalProperties:false + required; minimum/maximum/minItems
// ИШЛАТИЛМАЙДИ (structured-output qo'llamaydi) — ularni parse'dan keyin kodda
// tekshiramiz (validatePolygon).
const SHAPE_JSON_SCHEMA = {
  type: "json_schema" as const,
  schema: {
    type: "object",
    properties: {
      sideCount: { type: "integer" },
      vertices: {
        type: "array",
        items: {
          type: "object",
          properties: {
            x: { type: "number" },
            y: { type: "number" },
          },
          required: ["x", "y"],
          additionalProperties: false,
        },
      },
    },
    required: ["sideCount", "vertices"],
    additionalProperties: false,
  },
};

export function shapePrompt(size: ImageSize): string {
  return (
    "You are given a photograph of a broken / irregular stone slab. " +
    `The image is ${size.width} × ${size.height} pixels. ` +
    "Trace ONLY the outer outline (silhouette) of the stone as a simple closed polygon. " +
    "Return the ordered vertices of that outline as PIXEL coordinates in this image " +
    `(x from 0 to ${size.width}, y from 0 to ${size.height}), ` +
    "with the origin at the top-left corner of the image (x → right, y → down). " +
    "Also return the number of sides (edges). Approximate the shape — 4 to 12 sides " +
    "is typical. Do NOT measure real-world dimensions; a human will measure each side " +
    "later. Order the vertices consistently around the perimeter (clockwise)."
  );
}

// ──────────────────── Rasm o'lchami / Размер картинки ────────────────────

const JPEG_SOF = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

/**
 * PNG (IHDR) yoki JPEG (SOFn) sarlavhasidan kenglik/balandlik. Tanilmasa — null.
 * Ширина/высота из заголовка PNG/JPEG; не распознали — null.
 */
export function readImageSize(bytes: Uint8Array): ImageSize | null {
  const b = bytes;
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const u32 = (i: number) =>
    ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  // PNG: 8 bayt imzo, keyin IHDR: uzunlik(4) "IHDR"(4) width(4) height(4).
  if (
    b.length >= 24 &&
    b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
    b[12] === 0x49 && b[13] === 0x48 && b[14] === 0x44 && b[15] === 0x52
  ) {
    const width = u32(16);
    const height = u32(20);
    return width > 0 && height > 0 ? { width, height } : null;
  }
  // JPEG: FFD8, keyin segmentlar FF <marker> <uzunlik 2 bayt> ...
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 3 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker === 0xff) {
        i += 1; // to'ldiruvchi bayt
        continue;
      }
      // Uzunliksiz markerlar (RSTn, TEM).
      if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
        i += 2;
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) return null; // EOI/SOS — SOF yo'q
      const len = u16(i + 2);
      if (len < 2) return null;
      if (JPEG_SOF.has(marker)) {
        if (i + 8 >= b.length) return null;
        const height = u16(i + 5);
        const width = u16(i + 7);
        return width > 0 && height > 0 ? { width, height } : null;
      }
      i += 2 + len;
    }
  }
  return null;
}

/**
 * Piksel uchlarni [0,1] ga keltiradi. Ramkadan EDGE_TOLERANCE gacha chiqish
 * kesiladi; undan ko'pi yoki son emas — null (model boshqa ramkada javob bergan).
 */
export function normalizePixelVertices(
  vertices: unknown,
  size: ImageSize,
): { x: number; y: number }[] | null {
  if (!Array.isArray(vertices)) return null;
  const out: { x: number; y: number }[] = [];
  for (const v of vertices) {
    if (v == null || typeof v !== "object") return null;
    const { x, y } = v as { x?: unknown; y?: unknown };
    if (typeof x !== "number" || typeof y !== "number") return null;
    const nx = x / size.width;
    const ny = y / size.height;
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return null;
    if (
      nx < -EDGE_TOLERANCE || nx > 1 + EDGE_TOLERANCE ||
      ny < -EDGE_TOLERANCE || ny > 1 + EDGE_TOLERANCE
    ) {
      return null;
    }
    const clamp = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 10000) / 10000;
    out.push({ x: clamp(nx), y: clamp(ny) });
  }
  return out;
}

// ──────────────────── Asosiy amal / Основная операция ────────────────────

/**
 * Suratdan singan tosh shaklini polygon sifatida aniqlaydi.
 * @param imageBase64  yangi qatorlarsiz base64 rasm ma'lumoti.
 * @param mediaType    rasm turi (base64 bilan mos bo'lishi shart).
 * @param deps.client  test/DI uchun inyeksiya qilinadigan client (ixtiyoriy).
 *
 * Fail-closed kontrakt — funksiya HECH QACHON throw qilmaydi, har xatoda null:
 * (1) kalit (ANTHROPIC_API_KEY) yo'q va client inyeksiya qilinmagan → null;
 * (2) API/tarmoq xatosi (reject: 429/400/network) → console.warn + null;
 * (3) SDK'ning messages.parse'i model JSON'ini parse qilolmay THROW qilsa
 *     (masalan max_tokens kesgan — AnthropicError) → console.warn + null;
 * (4) parsed_output null yoki polygon yaroqsiz → null;
 * (5) rasm o'lchami aniqlanmadi (PNG/JPEG emas) → null, API chaqirilmaydi.
 */
export async function analyzeBrokenStoneShape(
  imageBase64: string,
  mediaType: "image/jpeg" | "image/png",
  deps: AnalyzeShapeDeps = {},
): Promise<ShapeResult | null> {
  let client = deps.client;

  // Client inyeksiya qilinmagan — real Anthropic'ni LAZY quramiz (modulni import
  // qilish build vaqtida kalit talab qilmasin uchun). Kalit yo'q bo'lsa — null.
  if (!client) {
    if (!process.env.ANTHROPIC_API_KEY) {
      console.warn(
        "[ai-shape] ANTHROPIC_API_KEY o'rnatilmagan — shakl aniqlash o'tkazib yuborildi (null).",
      );
      return null;
    }
    // createAnthropicVisionClient() — kalitni env'dan oladi (beta: fallback uchun).
    client = createAnthropicVisionClient() as MinimalAnthropicClient;
  }

  // Telegram-manbali base64'da yangi qator/probellar uchrashi mumkin — API
  // ularni qabul qilmaydi, defensiv tozalaymiz.
  const data = imageBase64.replace(/\s+/g, "");

  // Piksel koordinatalar uchun rasm o'lchami kerak; bilmasak — so'ramaymiz.
  const size = deps.imageSize ?? readImageSize(Buffer.from(data, "base64"));
  if (!size || !(size.width > 0) || !(size.height > 0)) {
    console.warn("[ai-shape] rasm o'lchami aniqlanmadi — null qaytarildi.");
    return null;
  }

  // Butun API-chaqiruv + validatsiya try ichida: SDK parse'i tarmoq xatosida
  // reject qiladi, buzuq model-JSON'da esa AnthropicError THROW qiladi (parsed_output:
  // null QAYTARMAYDI) — ikkalasi ham fail-closed kontraktga ko'ra null bo'lishi kerak.
  try {
    const response = await client.messages.parse(
      {
        model: AI_VISION_MODEL,
        // Opus 5.5: thinking har doim yoqiq va max_tokens'dan sarflaydi — zaxira.
        max_tokens: 8192,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: { type: "base64", media_type: mediaType, data },
              },
              { type: "text", text: shapePrompt(size) },
            ],
          },
        ],
        output_config: { format: SHAPE_JSON_SCHEMA, effort: AI_VISION_EFFORT },
        ...visionRequestExtras(),
      },
      SHAPE_REQUEST_OPTIONS,
    );

    // parsed_output null bo'lishi mumkin — himoyalaymiz.
    const parsed = response.parsed_output as { vertices?: unknown } | null;
    const normalized =
      parsed == null ? null : normalizePixelVertices(parsed.vertices, size);
    if (normalized == null || !validatePolygon(normalized)) {
      console.warn("[ai-shape] AI polygon yaroqsiz yoki bo'sh — null qaytarildi.");
      return null;
    }

    // Jonli sinovda model polygon'ni ba'zan birinchi uchni TAKRORLAB «yopadi»
    // (5 tomon → 6 uch). Oxirgi uch birinchisiga juda yaqin bo'lsa (ikkala o'q
    // bo'yicha ~0.02 epsilon ichida) — tashlab yuboramiz, aks holda chertyojda
    // ortiqcha «tomon» paydo bo'ladi. Модель иногда замыкает полигон, повторяя
    // первую вершину — убираем дубликат.
    const EPS = 0.02;
    const vertices = [...normalized];
    const first = vertices[0];
    const last = vertices[vertices.length - 1];
    if (Math.abs(last.x - first.x) <= EPS && Math.abs(last.y - first.y) <= EPS) {
      vertices.pop();
    }
    // Dedup'dan keyin ham haqiqiy polygon qolishi shart (kamida 3 uch).
    if (vertices.length < 3) {
      console.warn("[ai-shape] dedup'dan keyin polygon juda kichik — null qaytarildi.");
      return null;
    }

    // sideCount'ni uchlar sonidan hosil qilamiz (AI qaytargan raqamga ishonmasdan) —
    // determinik va polygon bilan izchil.
    return { sideCount: sideCount(vertices), vertices };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[ai-shape] API/parse xatosi — null qaytarildi: ${msg}`);
    return null;
  }
}
