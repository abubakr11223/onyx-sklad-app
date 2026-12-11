// Yagona qidiruv — so'rovni tanish (sof funksiyalar, DB'siz).
import { describe, expect, it } from "vitest";
import {
  nameVariantsOf,
  parseSearchQuery,
  parseSize,
  phoneDigitsOf,
  phoneMatchRank,
  sizeDistance,
} from "@/lib/global-search-query";

describe("parseSize — o'lcham sm da", () => {
  it.each([
    ["280x160", { a: 280, b: 160, thickness: null }],
    ["280х160", { a: 280, b: 160, thickness: null }], // kirill «х»
    ["280×160×2", { a: 280, b: 160, thickness: 2 }],
    ["280*160", { a: 280, b: 160, thickness: null }],
    ["280 160", { a: 280, b: 160, thickness: null }],
    ["280/160 см", { a: 280, b: 160, thickness: null }],
    ["2800x1600", { a: 280, b: 160, thickness: null }], // ≥1000 → mm
    ["2800*1600 мм", { a: 280, b: 160, thickness: null }],
    ["280x160x1,8", { a: 280, b: 160, thickness: 1.8 }],
  ])("%s", (raw, want) => {
    expect(parseSize(raw)).toEqual(want);
  });

  it("bitta son — faqat real plita oralig'ida (50–400)", () => {
    expect(parseSize("280")).toEqual({ a: 280, b: null, thickness: null });
    expect(parseSize("12")).toBeNull();
    expect(parseSize("7")).toBeNull();
    expect(parseSize("9000")).toBeNull();
  });

  it("matn — o'lcham emas", () => {
    expect(parseSize("оникс")).toBeNull();
    expect(parseSize("Тимур 280")).toBeNull();
  });
});

describe("phoneDigitsOf", () => {
  it("telefon qismlari — raqamlar", () => {
    expect(phoneDigitsOf("66 69")).toBe("6669");
    expect(phoneDigitsOf("6669")).toBe("6669");
    expect(phoneDigitsOf("+998 (90) 111-66-69")).toBe("998901116669");
  });
  it("harf aralash — telefon emas; 1 raqam — juda kam", () => {
    expect(phoneDigitsOf("Склад 12")).toBe("");
    expect(phoneDigitsOf("7")).toBe("");
  });
});

describe("nameVariantsOf — kirill ⇄ lotin", () => {
  it("lotin → kirill", () => {
    expect(nameVariantsOf("timur")).toContain("тимур");
    expect(nameVariantsOf("shoxrux")).toContain("шохрух");
  });
  it("kirill → lotin", () => {
    expect(nameVariantsOf("Тимур")).toEqual(expect.arrayContaining(["Тимур", "timur"]));
  });
  it("1 harf — qidirilmaydi", () => {
    expect(nameVariantsOf("т")).toEqual([]);
  });
});

describe("parseSearchQuery — bitta qator, hamma bo'lim", () => {
  it("«66 69» — telefon ham, o'lcham ham; ism emas", () => {
    const p = parseSearchQuery("66 69");
    expect(p.phoneDigits).toBe("6669");
    expect(p.size).toEqual({ a: 66, b: 69, thickness: null });
    expect(p.nameVariants).toEqual([]);
  });
  it("kod", () => {
    expect(parseSearchQuery("onx-7k3qd").code).toBe("ONX-7K3QD");
    expect(parseSearchQuery("7k3qd").code).toBe("ONX-7K3QD");
  });
  it("ism — telefon/o'lcham emas", () => {
    const p = parseSearchQuery("  Тимур   ");
    expect(p.text).toBe("Тимур");
    expect(p.phoneDigits).toBe("");
    expect(p.size).toBeNull();
    expect(p.nameVariants).toContain("timur");
  });
  it("juda qisqa yoki juda uzun", () => {
    expect(parseSearchQuery("a").nameVariants).toEqual([]);
    expect(parseSearchQuery("x".repeat(200)).text.length).toBe(80);
  });
});

describe("tartib yordamchilari", () => {
  it("phoneMatchRank: oxiri > o'rtasi > yo'q", () => {
    expect(phoneMatchRank("998901116669", "6669")).toBe(0);
    expect(phoneMatchRank("998901116669", "9011")).toBe(1);
    expect(phoneMatchRank("998901116669", "5555")).toBe(9);
  });
  it("sizeDistance: burish hisobga olinadi", () => {
    expect(sizeDistance({ a: 280, b: 160, thickness: null }, 160, 280)).toBe(0);
    expect(sizeDistance({ a: 280, b: 160, thickness: null }, 275, 158)).toBe(7);
    expect(sizeDistance({ a: 280, b: null, thickness: null }, 160, 282)).toBe(2);
    expect(sizeDistance({ a: 280, b: 160, thickness: null }, null, 160)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("emailQueryOf — поиск клиента по e-mail", () => {
  it("одно слово латиницей от 3 знаков → запрос; имя кириллицей, телефон, фраза → нет", async () => {
    const { emailQueryOf } = await import("@/lib/global-search");
    expect(emailQueryOf(" Ivan@Mail.ru ")).toBe("ivan@mail.ru");
    expect(emailQueryOf("client4")).toBe("client4");
    expect(emailQueryOf("mail.ru")).toBe("mail.ru");
    expect(emailQueryOf("Тимур")).toBe("");
    expect(emailQueryOf("6669")).toBe("");
    expect(emailQueryOf("ab")).toBe("");
    expect(emailQueryOf("marble works")).toBe("");
  });
});
