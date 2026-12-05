// @vitest-environment jsdom
//
// W10-A — фото приёмки/правки ужимаются в браузере до отправки:
// длинная сторона ≤ 1600 px, JPEG 0,82, поворот по EXIF; вместе ≤ 4 МБ.
// Canvas и createImageBitmap в jsdom нет — подменяем.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLIENT_IMAGE_MAX_EDGE,
  CLIENT_IMAGE_QUALITY,
  MAX_REQUEST_PHOTO_BYTES,
  fitWithin,
  formatMegabytes,
  formFiles,
  photoSubmitBlock,
  photosFitRequest,
  shrinkFileInput,
  shrinkImageFile,
  totalBytes,
} from "@/lib/client-image";

const MB = 1024 * 1024;

/** Файл заданного размера без выделения мегабайтов памяти на каждый тест. */
function fakeFile(name: string, size: number, type = "image/jpeg"): File {
  const f = new File(["x"], name, { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
}

type CanvasLog = { width: number; height: number; drawn: unknown[]; toBlob: unknown[] };
let canvasLog: CanvasLog[];
let encodedSize: number;
let bitmapSize: { width: number; height: number };
const bitmapOpts: unknown[] = [];

beforeEach(() => {
  canvasLog = [];
  encodedSize = 600 * 1024;
  bitmapSize = { width: 4000, height: 3000 };
  bitmapOpts.length = 0;
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async (_file: Blob, opts?: unknown) => {
      bitmapOpts.push(opts);
      return { ...bitmapSize, close: vi.fn() };
    }),
  );
  const realCreate = document.createElement.bind(document);
  vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
    if (tag !== "canvas") return realCreate(tag);
    const log: CanvasLog = { width: 0, height: 0, drawn: [], toBlob: [] };
    canvasLog.push(log);
    return {
      set width(v: number) {
        log.width = v;
      },
      get width() {
        return log.width;
      },
      set height(v: number) {
        log.height = v;
      },
      get height() {
        return log.height;
      },
      getContext: () => ({ drawImage: (...a: unknown[]) => log.drawn.push(a) }),
      toBlob: (cb: (b: Blob | null) => void, type: string, q: number) => {
        log.toBlob.push([type, q]);
        cb(new Blob([new Uint8Array(encodedSize)], { type }));
      },
    } as unknown as HTMLCanvasElement;
  }) as typeof document.createElement);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("fitWithin — размер после ужатия", () => {
  it("4000×3000 → 1600×1200, портрет 3000×4000 → 1200×1600", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000)).toEqual({ width: 1200, height: 1600 });
    expect(CLIENT_IMAGE_MAX_EDGE).toBe(1600);
  });
  it("маленькое фото не увеличиваем; нули — 0×0", () => {
    expect(fitWithin(1200, 800)).toEqual({ width: 1200, height: 800 });
    expect(fitWithin(0, 100)).toEqual({ width: 0, height: 0 });
  });
  it("узкая панорама: короткая сторона не меньше 1 px", () => {
    expect(fitWithin(16000, 5)).toEqual({ width: 1600, height: 1 });
  });
});

describe("лимит запроса", () => {
  it("сумма размеров и проверка 4 МБ", () => {
    const three = [fakeFile("a.jpg", MB), fakeFile("b.jpg", MB), fakeFile("c.jpg", MB)];
    expect(totalBytes(three)).toBe(3 * MB);
    expect(photosFitRequest(three)).toBe(true);
    expect(photosFitRequest([...three, fakeFile("d.jpg", 1.5 * MB)])).toBe(false);
    expect(MAX_REQUEST_PHOTO_BYTES).toBe(4 * MB);
  });
  it("мегабайты для текста — с запятой, вверх до 0,1", () => {
    expect(formatMegabytes(4.51 * MB)).toBe("4,6");
    expect(formatMegabytes(24 * MB)).toBe("24,0");
  });
});

describe("shrinkImageFile", () => {
  it("8 МБ 4000×3000 → JPEG 1600×1200, качество 0,82, EXIF-поворот", async () => {
    const out = await shrinkImageFile(fakeFile("IMG_0001.HEIC.jpeg", 8 * MB));
    expect(bitmapOpts[0]).toEqual({ imageOrientation: "from-image" });
    expect(canvasLog[0]).toMatchObject({ width: 1600, height: 1200 });
    expect(canvasLog[0].drawn[0]).toEqual([expect.anything(), 0, 0, 1600, 1200]);
    expect(canvasLog[0].toBlob[0]).toEqual(["image/jpeg", CLIENT_IMAGE_QUALITY]);
    expect(CLIENT_IMAGE_QUALITY).toBe(0.82);
    expect(out.type).toBe("image/jpeg");
    expect(out.name).toBe("IMG_0001.HEIC.jpg");
    expect(out.size).toBe(600 * 1024);
  });

  it("PNG-скриншот тоже уходит JPEG'ом", async () => {
    const out = await shrinkImageFile(fakeFile("screen.png", 5 * MB, "image/png"));
    expect(out.type).toBe("image/jpeg");
    expect(out.name).toBe("screen.jpg");
  });

  it("браузер не декодирует (HEIC на компьютере) → исходный файл", async () => {
    vi.mocked(createImageBitmap).mockRejectedValueOnce(new Error("decode"));
    const f = fakeFile("a.heic", 3 * MB, "image/heic");
    expect(await shrinkImageFile(f)).toBe(f);
  });

  it("не картинка — не трогаем", async () => {
    const f = fakeFile("doc.pdf", MB, "application/pdf");
    expect(await shrinkImageFile(f)).toBe(f);
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  it("маленький JPEG, который при перекодировании вырос бы, — как есть", async () => {
    bitmapSize = { width: 1200, height: 900 };
    encodedSize = 400 * 1024;
    const f = fakeFile("small.jpg", 300 * 1024);
    expect(await shrinkImageFile(f)).toBe(f);
  });
});

describe("shrinkFileInput / проверка формы", () => {
  function setFiles(input: HTMLInputElement, files: File[]) {
    Object.defineProperty(input, "files", {
      configurable: true,
      writable: true,
      value: files as unknown as FileList,
    });
  }

  it("подменяет выбранные файлы ужатыми (через DataTransfer)", async () => {
    class FakeDataTransfer {
      list: File[] = [];
      items = { add: (f: File) => this.list.push(f) };
      get files() {
        return this.list as unknown as FileList;
      }
    }
    vi.stubGlobal("DataTransfer", FakeDataTransfer);
    const input = document.createElement("input");
    input.type = "file";
    setFiles(input, [fakeFile("a.jpg", 8 * MB), fakeFile("b.jpg", 7 * MB), fakeFile("c.jpg", 6 * MB)]);
    await shrinkFileInput(input);
    const now = [...(input.files as unknown as File[])];
    expect(now).toHaveLength(3);
    expect(now.every((f) => f.size === 600 * 1024 && f.type === "image/jpeg")).toBe(true);
    expect(totalBytes(now)).toBeLessThan(MAX_REQUEST_PHOTO_BYTES);
  });

  it("форма: пока ужимаются — busy; вместе > 4 МБ — tooBig; иначе можно", () => {
    const form = document.createElement("form");
    const a = document.createElement("input");
    a.type = "file";
    a.name = "batchPhoto";
    const b = document.createElement("input");
    b.type = "file";
    b.name = "patPhoto";
    form.append(a, b);
    setFiles(a, [fakeFile("a.jpg", 1.5 * MB), fakeFile("b.jpg", 1.5 * MB)]);
    setFiles(b, [fakeFile("c.jpg", 0.5 * MB)]);
    expect(formFiles(form)).toHaveLength(3);
    expect(photoSubmitBlock(form, 1)).toEqual({ kind: "busy" });
    expect(photoSubmitBlock(form, 0)).toBeNull();
    setFiles(b, [fakeFile("c.jpg", 2 * MB)]);
    expect(photoSubmitBlock(form, 0)).toEqual({ kind: "tooBig", bytes: 5 * MB });
  });
});
