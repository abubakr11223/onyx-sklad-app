// «Разбить» — outlinePiecePhoto: фото куска сохраняется, ИИ обводит контур.
// Вызов ИИ замокан (ключа в тестах нет); отдельный тест — с НАСТОЯЩИМ
// analyzeBrokenStoneShape без ключа: фото сохраняется, контура нет — форма
// уходит в ручной ввод (путь «ИИ недоступен»).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({
  getCapabilities: vi.fn(),
  putPhotoBlob: vi.fn(),
  analyze: vi.fn(),
  useRealAi: { on: false },
}));

vi.mock("@/lib/session", () => ({
  getCapabilities: (...a: unknown[]) => M.getCapabilities(...a),
}));
vi.mock("@/lib/photo-blob", () => ({
  putPhotoBlob: (...a: unknown[]) => M.putPhotoBlob(...a),
}));
vi.mock("@/lib/ai-shape", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai-shape")>();
  return {
    ...actual,
    analyzeBrokenStoneShape: (...a: Parameters<typeof actual.analyzeBrokenStoneShape>) =>
      M.useRealAi.on ? actual.analyzeBrokenStoneShape(...a) : M.analyze(...a),
  };
});

import { outlinePiecePhoto } from "@/app/razbit/photo-actions";

const QUAD = [
  { x: 0.1, y: 0.1 },
  { x: 0.9, y: 0.1 },
  { x: 0.8, y: 0.9 },
  { x: 0.2, y: 0.8 },
];
const KEY = "local:pieces/0f8fad5b-d9cb-469f-a165-70867728950e.jpg";

function fd(file?: File | string): FormData {
  const f = new FormData();
  if (file !== undefined) f.set("photo", file);
  return f;
}
const jpeg = (bytes = 64, type = "image/jpeg") =>
  new File([new Uint8Array(bytes).fill(7)], "piece.jpg", { type });

const savedKey = process.env.ANTHROPIC_API_KEY;

beforeEach(() => {
  M.getCapabilities.mockReset().mockResolvedValue({ canManageWarehouse: true });
  M.putPhotoBlob.mockReset().mockResolvedValue({ storageKey: KEY, mediaType: "image/jpeg" });
  M.analyze.mockReset().mockResolvedValue({ sideCount: 4, vertices: QUAD });
  M.useRealAi.on = false;
});
afterEach(() => {
  if (savedKey === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = savedKey;
});

describe("outlinePiecePhoto — фото + контур в панели", () => {
  it("ИИ обвёл → ключ фото и контур; ИИ получил base64 того же снимка", async () => {
    const res = await outlinePiecePhoto(fd(jpeg(5)));
    expect(res).toEqual({ ok: true, photoKey: KEY, outline: QUAD });

    expect(M.putPhotoBlob).toHaveBeenCalledTimes(1);
    const put = M.putPhotoBlob.mock.calls[0][0];
    expect(put.mediaType).toBe("image/jpeg");
    expect(put.pathPrefix).toMatch(/^pieces\/[0-9a-f-]{36}$/);

    expect(M.analyze).toHaveBeenCalledTimes(1);
    const [b64, mime] = M.analyze.mock.calls[0];
    expect(Buffer.from(b64, "base64")).toEqual(Buffer.from(new Uint8Array(5).fill(7)));
    expect(mime).toBe("image/jpeg");
  });

  it("ИИ не смог (null) → фото сохранено, outline: null (ручной ввод)", async () => {
    M.analyze.mockResolvedValue(null);
    const res = await outlinePiecePhoto(fd(jpeg()));
    expect(res).toEqual({ ok: true, photoKey: KEY, outline: null });
  });

  it("без ключа ИИ (настоящий analyzeBrokenStoneShape) → outline: null, не падает", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    M.useRealAi.on = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await outlinePiecePhoto(fd(jpeg()));
    expect(res).toEqual({ ok: true, photoKey: KEY, outline: null });
    warn.mockRestore();
  });

  it("нет доступа (не склад) → отказ, ничего не сохраняется и ИИ не зовётся", async () => {
    M.getCapabilities.mockResolvedValue({ canManageWarehouse: false });
    const res = await outlinePiecePhoto(fd(jpeg()));
    expect(res.ok).toBe(false);
    expect(M.putPhotoBlob).not.toHaveBeenCalled();
    expect(M.analyze).not.toHaveBeenCalled();
  });

  it("нет файла / пустой / не картинка / HEIC / больше 10 МБ → понятная ошибка", async () => {
    for (const input of [
      fd(),
      fd("text"),
      fd(jpeg(0)),
      fd(jpeg(10, "application/pdf")),
      fd(jpeg(10, "image/heic")),
      fd(jpeg(10 * 1024 * 1024 + 1)),
    ]) {
      const res = await outlinePiecePhoto(input);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.length).toBeGreaterThan(5);
    }
    expect(M.putPhotoBlob).not.toHaveBeenCalled();
    expect(M.analyze).not.toHaveBeenCalled();
  });

  it("хранилище упало → ошибка, ИИ не зовётся (фото не к чему привязать)", async () => {
    M.putPhotoBlob.mockRejectedValue(new Error("disk full"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await outlinePiecePhoto(fd(jpeg()));
    expect(res.ok).toBe(false);
    expect(M.analyze).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it("PNG проходит как image/png", async () => {
    await outlinePiecePhoto(fd(jpeg(8, "image/png")));
    expect(M.analyze.mock.calls[0][1]).toBe("image/png");
  });
});
