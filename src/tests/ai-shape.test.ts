// §5.5a — AI shakl-aniqlash testlari MOCK client bilan (real kalit KERAK EMAS,
// tarmoqqa CHIQMAYDI). Normativ manba: TZ §5.5.
// U2 — model PIKSEL koordinata qaytaradi (rasm 1000×500), kod [0,1] ga keltiradi.
import { describe, expect, it, vi } from "vitest";
import {
  analyzeBrokenStoneShape,
  normalizePixelVertices,
  readImageSize,
  shapePrompt,
  SHAPE_REQUEST_OPTIONS,
  type MinimalAnthropicClient,
} from "@/lib/ai-shape";

/** Test rasmi o'lchami (baytlardan emas — deps.imageSize orqali). */
const SIZE = { width: 1000, height: 500 };
const W = SIZE.width;
const H = SIZE.height;

/** [0,1] → piksel (model javobi shu ko'rinishda keladi). */
const px = (vs: { x: number; y: number }[]) =>
  vs.map((v) => ({ x: v.x * W, y: v.y * H }));

const QUAD_VERTICES = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
const QUAD_PX = px(QUAD_VERTICES);

/** Minimal PNG sarlavhasi (imzo + IHDR) base64'da. */
function pngBase64(width: number, height: number): string {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b.toString("base64");
}

/** parsed_output'ni oldindan tayyorlab qaytaruvchi soxta client quradi. */
function makeClient(parsedOutput: unknown): {
  client: MinimalAnthropicClient;
  parse: ReturnType<typeof vi.fn>;
} {
  const parse = vi.fn().mockResolvedValue({ parsed_output: parsedOutput });
  return { client: { messages: { parse } }, parse };
}

describe("analyzeBrokenStoneShape — §5.5a", () => {
  it("to'g'ri parse → ShapeResult (validatsiyadan o'tgan polygon)", async () => {
    const { client, parse } = makeClient({
      sideCount: 4,
      vertices: QUAD_PX,
    });

    const result = await analyzeBrokenStoneShape("QUJD", "image/jpeg", {
      client,
      imageSize: SIZE,
    });

    expect(result).toEqual({ sideCount: 4, vertices: QUAD_VERTICES });
    expect(parse).toHaveBeenCalledTimes(1);

    // Vision-blok + structured-output sxemasi to'g'ri uzatilganini tekshiramiz.
    const args = parse.mock.calls[0][0];
    expect(args.model).toBe("claude-opus-5-5");
    expect(args.output_config.format.type).toBe("json_schema");
    // Opus 5.5: effort low (thinking o'chmaydi) + rad etilsa Opus 4.8 ga fallback.
    expect(args.output_config.effort).toBe("low");
    expect(args.max_tokens).toBe(8192);
    expect(args.betas).toEqual(["server-side-fallback-2026-06-01"]);
    expect(args.fallbacks).toEqual([{ model: "claude-opus-4-8" }]);
    const content = args.messages[0].content;
    expect(content[0]).toMatchObject({
      type: "image",
      source: { type: "base64", media_type: "image/jpeg", data: "QUJD" },
    });
    expect(content[1].type).toBe("text");
    // Promptda rasm o'lchami va piksel koordinata so'rovi.
    expect(content[1].text).toContain("1000 × 500 pixels");
    expect(content[1].text).toMatch(/PIXEL coordinates/);
    // Timeout 20 s + 1 qayta urinish ikkinchi argument sifatida.
    expect(parse.mock.calls[0][1]).toEqual({ timeout: 20_000, maxRetries: 1 });
    expect(SHAPE_REQUEST_OPTIONS).toEqual({ timeout: 20_000, maxRetries: 1 });
  });

  it("parsed_output null → null", async () => {
    const { client } = makeClient(null);
    const result = await analyzeBrokenStoneShape("QUJD", "image/png", { client, imageSize: SIZE });
    expect(result).toBeNull();
  });

  it("yaroqsiz polygon (2 nuqta) → null", async () => {
    const { client } = makeClient({
      sideCount: 2,
      vertices: px([
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ]),
    });
    const result = await analyzeBrokenStoneShape("QUJD", "image/jpeg", { client, imageSize: SIZE });
    expect(result).toBeNull();
  });

  it("diapazondan tashqari koordinata → null", async () => {
    const { client } = makeClient({
      sideCount: 4,
      vertices: px([
        { x: 0, y: 0 },
        { x: 1.4, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ]),
    });
    const result = await analyzeBrokenStoneShape("QUJD", "image/jpeg", { client, imageSize: SIZE });
    expect(result).toBeNull();
  });

  it("parse reject qilsa (tarmoq/429) → null, reject EMAS (fail-closed)", async () => {
    const parse = vi.fn().mockRejectedValue(new Error("network down"));
    const client: MinimalAnthropicClient = { messages: { parse } };

    // resolves — funksiya throw/reject qilmasligi kontraktning o'zi.
    await expect(
      analyzeBrokenStoneShape("QUJD", "image/jpeg", { client, imageSize: SIZE }),
    ).resolves.toBeNull();
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it("ANTHROPIC_API_KEY yo'q + client inyeksiya qilinmagan → null", async () => {
    // auth.test.ts uslubi: env'ni saqlab, o'chirib, oxirida tiklaymiz.
    const OLD_KEY = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    try {
      const result = await analyzeBrokenStoneShape("QUJD", "image/jpeg");
      expect(result).toBeNull();
    } finally {
      if (OLD_KEY !== undefined) process.env.ANTHROPIC_API_KEY = OLD_KEY;
    }
  });

  it("yopuvchi dublikat uch (oxirgisi ≈ birinchisi) tashlanadi: 6 uch → 5 tomon", async () => {
    // Jonli sinov: model polygon'ni birinchi uchni takrorlab «yopadi».
    const pentagon = [
      { x: 0.5, y: 0 },
      { x: 1, y: 0.4 },
      { x: 0.8, y: 1 },
      { x: 0.2, y: 1 },
      { x: 0, y: 0.4 },
      { x: 0.51, y: 0.01 }, // birinchisiga ~0.01 masofada — dublikat
    ];
    const { client } = makeClient({ sideCount: 6, vertices: px(pentagon) });

    const result = await analyzeBrokenStoneShape("QUJD", "image/jpeg", { client, imageSize: SIZE });

    expect(result).not.toBeNull();
    expect(result!.sideCount).toBe(5);
    expect(result!.vertices).toEqual(pentagon.slice(0, 5));
  });

  it("oxirgi uch birinchisidan uzoq bo'lsa — dedup QILINMAYDI", async () => {
    // QUAD_VERTICES: oxirgi {0,1} birinchi {0,0}dan y bo'yicha 1 uzoqda.
    const { client } = makeClient({ sideCount: 4, vertices: QUAD_PX });
    const result = await analyzeBrokenStoneShape("QUJD", "image/jpeg", { client, imageSize: SIZE });
    expect(result).toEqual({ sideCount: 4, vertices: QUAD_VERTICES });
  });

  it("dedup'dan keyin 3 uchdan kam qolsa → null", async () => {
    const { client } = makeClient({
      sideCount: 3,
      vertices: px([
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 0.01, y: 0.01 }, // birinchisining dublikati → 2 uch qoladi
      ]),
    });
    const result = await analyzeBrokenStoneShape("QUJD", "image/jpeg", { client, imageSize: SIZE });
    expect(result).toBeNull();
  });

  it("base64 ichidagi probel/yangi qatorlar yuborishdan oldin tozalanadi", async () => {
    const { client, parse } = makeClient({
      sideCount: 4,
      vertices: QUAD_PX,
    });
    await analyzeBrokenStoneShape("QU\nJD ==", "image/jpeg", {
      client,
      imageSize: SIZE,
    });
    const args = parse.mock.calls[0][0];
    expect(args.messages[0].content[0].source.data).toBe("QUJD==");
  });

  it("rasm o'lchami baytlardan (PNG) o'qiladi — deps.imageSize shart emas", async () => {
    const { client, parse } = makeClient({
      sideCount: 3,
      vertices: [
        { x: 0, y: 0 },
        { x: 800, y: 0 },
        { x: 400, y: 600 },
      ],
    });
    const result = await analyzeBrokenStoneShape(pngBase64(800, 600), "image/png", {
      client,
    });
    expect(result).toEqual({
      sideCount: 3,
      vertices: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 0.5, y: 1 },
      ],
    });
    expect(parse.mock.calls[0][0].messages[0].content[1].text).toContain(
      "800 × 600 pixels",
    );
  });

  it("o'lcham aniqlanmasa (rasm emas) → null, API chaqirilmaydi", async () => {
    const { client, parse } = makeClient({ sideCount: 4, vertices: QUAD_PX });
    const result = await analyzeBrokenStoneShape("QUJD", "image/jpeg", { client });
    expect(result).toBeNull();
    expect(parse).not.toHaveBeenCalled();
  });
});

describe("readImageSize", () => {
  it("PNG IHDR → width/height", () => {
    expect(readImageSize(Buffer.from(pngBase64(1600, 1200), "base64"))).toEqual({
      width: 1600,
      height: 1200,
    });
  });

  it("JPEG: APP0 segmentidan keyin SOF0 → width/height", () => {
    const bytes = Buffer.from([
      0xff, 0xd8, // SOI
      0xff, 0xe0, 0x00, 0x06, 0x4a, 0x46, 0x49, 0x46, // APP0 (len 6)
      0xff, 0xc0, 0x00, 0x11, 0x08, // SOF0, len 17, precision 8
      0x04, 0xb0, // height 1200
      0x06, 0x40, // width 1600
      0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
    ]);
    expect(readImageSize(bytes)).toEqual({ width: 1600, height: 1200 });
  });

  it("noma'lum format → null", () => {
    expect(readImageSize(Buffer.from("ABC"))).toBeNull();
    expect(readImageSize(new Uint8Array())).toBeNull();
  });
});

describe("normalizePixelVertices", () => {
  it("piksel → [0,1]; ramkadan biroz chiqish kesiladi", () => {
    expect(
      normalizePixelVertices(
        [
          { x: -5, y: 0 },
          { x: 1010, y: 250 },
          { x: 500, y: 505 },
        ],
        SIZE,
      ),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0.5 },
      { x: 0.5, y: 1 },
    ]);
  });

  it("ramkadan ancha tashqari yoki son emas → null", () => {
    expect(normalizePixelVertices([{ x: 1100, y: 0 }], SIZE)).toBeNull();
    expect(normalizePixelVertices([{ x: "1", y: 0 }], SIZE)).toBeNull();
    expect(normalizePixelVertices(null, SIZE)).toBeNull();
  });

  it("prompt rasm o'lchamini aytadi", () => {
    expect(shapePrompt({ width: 1600, height: 900 })).toContain("1600 × 900 pixels");
  });
});
