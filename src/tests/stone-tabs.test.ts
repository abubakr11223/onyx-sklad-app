// Правка 38 — вкладка карточки камня при загрузке: ?tab=, флаг результата
// действия (вкладка формы), иначе первая видимая.
import { describe, expect, it } from "vitest";
import { pickStoneTab } from "@/app/kamen/[id]/stone-tabs";

const ALL = ["plity", "prodazhi", "nastroiki"];

describe("pickStoneTab", () => {
  it("по умолчанию — первая видимая", () => {
    expect(pickStoneTab("", [], ALL)).toBe("plity");
    expect(pickStoneTab("", [], ["prodazhi", "nastroiki"])).toBe("prodazhi");
  });
  it("?tab= — если вкладка видна; чужой/скрытый ключ — игнор", () => {
    expect(pickStoneTab("nastroiki", ["tab"], ALL)).toBe("nastroiki");
    expect(pickStoneTab("xxx", ["tab"], ALL)).toBe("plity");
    expect(pickStoneTab("plity", ["tab"], ["prodazhi"])).toBe("prodazhi");
  });
  it("результат формы открывает её вкладку", () => {
    expect(pickStoneTab("", ["locOk"], ALL)).toBe("plity");
    expect(pickStoneTab("", ["hintErr"], ALL)).toBe("nastroiki");
    expect(pickStoneTab("", ["cardOk"], ALL)).toBe("nastroiki");
    expect(pickStoneTab("", ["aiOk"], ALL)).toBe("prodazhi");
    expect(pickStoneTab("", ["intDel"], ALL)).toBe("prodazhi");
    expect(pickStoneTab("", ["photo"], ALL)).toBe("plity");
    // ?tab= важнее флага.
    expect(pickStoneTab("prodazhi", ["minOk"], ALL)).toBe("prodazhi");
  });
});
