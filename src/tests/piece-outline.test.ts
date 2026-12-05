// «Разбить» — контур куска по фото: разбор скрытых полей формы (контур, ключ
// фото) и итоговый чертёж. Чистый модуль, без БД и сети.
import { describe, expect, it } from "vitest";
import {
  isPiecePhotoKey,
  outlineDrawingDataUri,
  parseOutline,
  piecePhotoPathPrefix,
  serializeOutline,
} from "@/lib/piece-outline";

const QUAD = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
const UUID = "0f8fad5b-d9cb-469f-a165-70867728950e";

describe("parseOutline — контур из формы", () => {
  it("пусто → null (кусок без фото)", () => {
    expect(parseOutline("")).toBeNull();
    expect(parseOutline("   ")).toBeNull();
  });

  it("serialize → parse даёт тот же контур", () => {
    expect(parseOutline(serializeOutline(QUAD))).toEqual(QUAD);
  });

  it("мусор, не многоугольник, вне [0,1], больше 20 вершин → invalid", () => {
    expect(parseOutline("{не json")).toBe("invalid");
    expect(parseOutline(JSON.stringify(QUAD.slice(0, 2)))).toBe("invalid");
    expect(parseOutline(JSON.stringify([...QUAD.slice(0, 3), { x: 2, y: 0 }]))).toBe(
      "invalid",
    );
    const many = Array.from({ length: 21 }, (_, i) => ({ x: i / 21, y: (i % 2) / 2 }));
    expect(parseOutline(JSON.stringify(many))).toBe("invalid");
    expect(parseOutline(JSON.stringify(many.slice(0, 20)))).not.toBe("invalid");
  });

  it("лишние поля вершин отбрасываются", () => {
    const withExtra = QUAD.map((v) => ({ ...v, evil: "<script>" }));
    expect(parseOutline(JSON.stringify(withExtra))).toEqual(QUAD);
  });
});

describe("isPiecePhotoKey — только ключи нашего загрузчика", () => {
  it("диск: local:pieces/<uuid>.jpg|png", () => {
    expect(isPiecePhotoKey(`local:${piecePhotoPathPrefix(UUID)}.jpg`)).toBe(true);
    expect(isPiecePhotoKey(`local:pieces/${UUID}.png`)).toBe(true);
  });

  it("Vercel Blob: https://<store>.public.blob.vercel-storage.com/pieces/<uuid>[-suffix].jpg", () => {
    expect(
      isPiecePhotoKey(`https://abc123.public.blob.vercel-storage.com/pieces/${UUID}.jpg`),
    ).toBe(true);
    expect(
      isPiecePhotoKey(
        `https://abc123.public.blob.vercel-storage.com/pieces/${UUID}-Xy12AbC.png`,
      ),
    ).toBe(true);
  });

  it("чужое — нет: обход пути, другой каталог, чужой хост, file_id, query", () => {
    expect(isPiecePhotoKey(`local:../pieces/${UUID}.jpg`)).toBe(false);
    expect(isPiecePhotoKey(`local:patterns/${UUID}.jpg`)).toBe(false);
    expect(isPiecePhotoKey(`local:pieces/${UUID}.gif`)).toBe(false);
    expect(isPiecePhotoKey(`https://evil.test/pieces/${UUID}.jpg`)).toBe(false);
    expect(
      isPiecePhotoKey(`http://abc.public.blob.vercel-storage.com/pieces/${UUID}.jpg`),
    ).toBe(false);
    expect(
      isPiecePhotoKey(`https://abc.public.blob.vercel-storage.com/pieces/${UUID}.jpg?x=1`),
    ).toBe(false);
    expect(isPiecePhotoKey("AgACAgIAAxkBAAIB-telegramfileid")).toBe(false);
    expect(isPiecePhotoKey("")).toBe(false);
    expect(isPiecePhotoKey(42)).toBe(false);
  });
});

describe("outlineDrawingDataUri — итоговый чертёж", () => {
  it("SVG data-URI с измеренными сторонами вместо номеров", () => {
    const uri = outlineDrawingDataUri(QUAD, [118, 64, 95, 61]);
    expect(uri.startsWith("data:image/svg+xml;base64,")).toBe(true);
    const svg = Buffer.from(uri.split(",")[1], "base64").toString("utf8");
    for (const s of ["118", "64", "95", "61"]) expect(svg).toContain(`>${s}</text>`);
    expect(svg).toContain("<polygon");
  });
});
