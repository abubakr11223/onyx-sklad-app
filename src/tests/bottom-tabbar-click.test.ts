// Konsta 5.6 iOS-вкладки: после её программного клика настоящий клик пальца
// отменяется — иначе браузер перезагружал страницу на каждое касание вкладки
// (в iOS-приложении — «Onyx не открылся»). src/components/BottomTabBar.tsx.
import { describe, expect, it } from "vitest";
import { blockNativeTabClick, DOUBLE_CLICK_WINDOW_MS } from "@/components/BottomTabBar";

describe("blockNativeTabClick", () => {
  it("настоящий клик сразу после программного — отменить", () => {
    expect(blockNativeTabClick(true, 1050, 1000)).toBe(true);
  });
  it("программный клик Konsta не трогаем (это и есть переход Next.js)", () => {
    expect(blockNativeTabClick(false, 1050, 1000)).toBe(false);
  });
  it("обычный клик (мышь, касание активной вкладки) — не трогаем", () => {
    expect(blockNativeTabClick(true, 5000, -Infinity)).toBe(false);
    expect(blockNativeTabClick(true, 1000 + DOUBLE_CLICK_WINDOW_MS, 1000)).toBe(false);
  });
});
