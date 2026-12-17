import { describe, expect, it } from "vitest";
import { fallbackFileName, fileNameFromDisposition, isDownloadLink } from "@/lib/native-download";

const O = "https://onyxstone.uz";

describe("скачивание в приложении", () => {
  it("файлом считаются ссылки выгрузок и ссылки с download — только своего сайта", () => {
    expect(isDownloadLink("/api/report/sklad?tab=vidy", O, false)).toBe(true);
    expect(isDownloadLink("/api/texture/ONX-AB12C", O, false)).toBe(true);
    expect(isDownloadLink("/api/3d/ONX-AB12C", O, false)).toBe(true);
    expect(isDownloadLink("/api/batch-doc/abc", O, false)).toBe(true);
    expect(isDownloadLink("/api/export/snapshot", O, false)).toBe(true);
    expect(isDownloadLink("/any/file.pdf", O, true)).toBe(true);
    expect(isDownloadLink("/kamen/1", O, false)).toBe(false);
    expect(isDownloadLink("/api/photo/1", O, false)).toBe(false);
    expect(isDownloadLink("https://evil.example/api/report/x", O, true)).toBe(false);
    expect(isDownloadLink("http://[bad", O, true)).toBe(false);
  });

  it("имя файла: filename* важнее filename, кириллица раскодируется", () => {
    expect(fileNameFromDisposition(`attachment; filename="sklad.xlsx"`, "f")).toBe("sklad.xlsx");
    expect(
      fileNameFromDisposition(`attachment; filename="x.pdf"; filename*=UTF-8''%D0%BD%D0%B0%D0%BA%D0%BB.pdf`, "f"),
    ).toBe("накл.pdf");
    expect(fileNameFromDisposition(`attachment; filename*=UTF-8''%E0%A4%A; filename="ok.zip"`, "f")).toBe("ok.zip");
    expect(fileNameFromDisposition("inline; filename=doc.jpg", "f")).toBe("doc.jpg");
    expect(fileNameFromDisposition(null, "f.bin")).toBe("f.bin");
  });

  it("запасное имя — последний кусок пути", () => {
    expect(fallbackFileName("/api/texture/ONX-AB12C?x=1", O)).toBe("ONX-AB12C");
    expect(fallbackFileName("/", O)).toBe("file");
  });
});
