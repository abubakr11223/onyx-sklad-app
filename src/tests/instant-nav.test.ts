import { describe, expect, it } from "vitest";
import { instantNavTarget, type ClickInfo } from "@/lib/instant-nav";

const plain: ClickInfo = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, target: null, download: false };
const here = "https://onyxstone.uz/hub/kamni?x=1";

describe("instantNavTarget", () => {
  it("a plain click to another screen of the site → its path", () => {
    expect(instantNavTarget("/hub/prodazhi", here, plain)).toBe("/hub/prodazhi");
    expect(instantNavTarget("https://onyxstone.uz/", here, plain)).toBe("/");
  });
  it("the same screen (even with other query) → no instant switch", () => {
    expect(instantNavTarget("/hub/kamni", here, plain)).toBeNull();
    expect(instantNavTarget("/hub/kamni?y=2", here, plain)).toBeNull();
  });
  it("new tab, modifiers, middle button, download, other site → null", () => {
    expect(instantNavTarget("/", here, { ...plain, metaKey: true })).toBeNull();
    expect(instantNavTarget("/", here, { ...plain, ctrlKey: true })).toBeNull();
    expect(instantNavTarget("/", here, { ...plain, button: 1 })).toBeNull();
    expect(instantNavTarget("/", here, { ...plain, target: "_blank" })).toBeNull();
    expect(instantNavTarget("/api/report/x", here, { ...plain, download: true })).toBeNull();
    expect(instantNavTarget("https://t.me/onyx", here, plain)).toBeNull();
  });
});
