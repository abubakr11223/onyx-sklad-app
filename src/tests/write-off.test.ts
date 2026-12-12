// «Списать» партии — чистые проверки причины/комментария (без БД).
import { describe, expect, it } from "vitest";
import {
  MAX_WRITE_OFF_COMMENT,
  parseWriteOffReason,
  validateWriteOffReason,
} from "@/lib/write-off";

describe("parseWriteOffReason", () => {
  it("знает четыре причины, регистр не важен", () => {
    expect(parseWriteOffReason("SOLD")).toBe("SOLD");
    expect(parseWriteOffReason("broken")).toBe("BROKEN");
    expect(parseWriteOffReason(" Defect ")).toBe("DEFECT");
    expect(parseWriteOffReason("OTHER")).toBe("OTHER");
  });
  it("мусор и пусто — null", () => {
    expect(parseWriteOffReason("")).toBeNull();
    expect(parseWriteOffReason("LOST")).toBeNull();
    expect(parseWriteOffReason(null)).toBeNull();
  });
});

describe("validateWriteOffReason", () => {
  it("без причины — ошибка поля reason", () => {
    expect(validateWriteOffReason(null, "", "ru")?.field).toBe("reason");
  });
  it("«Другое» требует комментарий", () => {
    expect(validateWriteOffReason("OTHER", "  ", "ru")?.field).toBe("comment");
    expect(validateWriteOffReason("OTHER", "упала с погрузчика", "ru")).toBeNull();
  });
  it("остальные причины — комментарий по желанию", () => {
    expect(validateWriteOffReason("BROKEN", "", "ru")).toBeNull();
    expect(validateWriteOffReason("SOLD", "", "uz")).toBeNull();
  });
  it("длинный комментарий — ошибка (RU и UZ)", () => {
    const long = "x".repeat(MAX_WRITE_OFF_COMMENT + 1);
    expect(validateWriteOffReason("DEFECT", long, "ru")?.message).toMatch(/длиннее/);
    expect(validateWriteOffReason("DEFECT", long, "uz")?.message).toMatch(/uzun/);
  });
});
