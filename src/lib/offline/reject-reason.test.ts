import { describe, expect, it } from "vitest";
import { readableRejectReason } from "./reject-reason";

const known = { denied: "нет прав", notfound: "запись не найдена" };

describe("readableRejectReason", () => {
  it("keeps human text from the server", () => {
    expect(readableRejectReason("Плита уже продана", known)).toBe("Плита уже продана");
    expect(readableRejectReason("Укажите блок (например «А»)", known)).toBe("Укажите блок (например «А»)");
  });
  it("translates known codes", () => {
    expect(readableRejectReason("denied", known)).toBe("нет прав");
    expect(readableRejectReason(" notfound ", known)).toBe("запись не найдена");
  });
  it("hides unknown codes, dash and empty", () => {
    expect(readableRejectReason("nofile", known)).toBeNull();
    expect(readableRejectReason("toString", known)).toBeNull();
    expect(readableRejectReason("—", known)).toBeNull();
    expect(readableRejectReason("", known)).toBeNull();
    expect(readableRejectReason(undefined, known)).toBeNull();
  });
});
