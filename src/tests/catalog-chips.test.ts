// /katalog и /poisk — чипы фильтров (src/lib/catalog-chips.ts):
//   • «В наличии» / «Все» — пара, активен ровно один, ссылки не теряют
//     прочие параметры адреса;
//   • породы без повторов по регистру, активный чип — без регистра;
//   • чипы ИИ-поиска по-узбекски: цвета палитры, тон, рисунок — переведены,
//     значения в адресе прежние (русские слова / enum).
import { describe, expect, it } from "vitest";
import {
  aiFilterChips,
  hrefWithParams,
  rockChipLabel,
  sameRock,
  stockChips,
  uniqRocks,
} from "@/lib/catalog-chips";
import { parseCatalogFilters } from "@/lib/catalog";
import { publicDict } from "@/lib/public-i18n";
import { TRAIT_COLORS, TRAIT_COLOR_UZ, parseWantedTraits, traitColorLabel } from "@/lib/stone-traits";

type SP = Record<string, string | string[] | undefined>;

function params(href: string): URLSearchParams {
  return new URL(href, "http://x").searchParams;
}

describe("«В наличии» / «Все»", () => {
  const rest: SP = { q: "onyx", rock: "Оникс", tcolor: "медовый", tone: "LIGHT", pat: "VEINS", vein: "белый", aiPhoto: "1", l: "300", w: "160", t: "2" };

  it("stock=1: активен только «В наличии»; «Все» убирает stock", () => {
    const c = stockChips({ ...rest, stock: "1" });
    expect(c.inStock.active).toBe(true);
    expect(c.all.active).toBe(false);
    expect(params(c.inStock.href).get("stock")).toBe("1");
    expect(params(c.all.href).has("stock")).toBe(false);
    expect(c.inStock.href.startsWith("/katalog?")).toBe(true);
  });

  it("без stock: активен только «Все»; «В наличии» ставит stock=1", () => {
    const c = stockChips(rest);
    expect(c.inStock.active).toBe(false);
    expect(c.all.active).toBe(true);
    expect(params(c.inStock.href).get("stock")).toBe("1");
    expect(params(c.all.href).has("stock")).toBe(false);
  });

  it("обе ссылки сохраняют все остальные параметры", () => {
    for (const sp of [rest, { ...rest, stock: "1" }]) {
      const c = stockChips(sp);
      for (const href of [c.inStock.href, c.all.href]) {
        const p = params(href);
        for (const [k, v] of Object.entries(rest)) expect(p.get(k)).toBe(v);
      }
    }
  });

  it("пустой адрес: «Все» — /katalog, «В наличии» — /katalog?stock=1", () => {
    const c = stockChips({});
    expect(c.all.href).toBe("/katalog");
    expect(c.inStock.href).toBe("/katalog?stock=1");
  });
});

describe("hrefWithParams", () => {
  it("меняет и убирает только свои параметры, массив — первое значение, пустые — не пишет", () => {
    const href = hrefWithParams("/katalog", { rock: "Оникс", q: ["a", "b"], color: "", stock: "1" }, { rock: null, t: "2" }, "#results");
    expect(href.endsWith("#results")).toBe(true);
    const p = params(href.replace("#results", ""));
    expect(p.has("rock")).toBe(false);
    expect(p.get("q")).toBe("a");
    expect(p.has("color")).toBe(false);
    expect(p.get("stock")).toBe("1");
    expect(p.get("t")).toBe("2");
  });
});

describe("породы без повторов по регистру", () => {
  it("«оникс» и «Оникс» — один чип с устойчивой подписью, порядок строк не важен", () => {
    const a = uniqRocks(["оникс", "Оникс", "Мрамор", " мрамор ", "ОНИКС", "Травертин", null, ""]);
    const b = uniqRocks(["ОНИКС", "Травертин", " мрамор ", "Оникс", "оникс", "Мрамор"]);
    expect(a).toEqual(["Мрамор", "Оникс", "Травертин"]);
    expect(b).toEqual(a);
  });

  it("только строчный вариант — остаётся, подпись чипа — с заглавной", () => {
    expect(uniqRocks(["гранит", "гранит"])).toEqual(["гранит"]);
    expect(rockChipLabel("гранит")).toBe("Гранит");
  });

  it("разные написания не склеиваются (это чистка данных, не код)", () => {
    expect(uniqRocks(["Granit", "Гранит"])).toHaveLength(2);
  });

  it("активный чип — без регистра: rock=оникс подсвечивает «Оникс»", () => {
    expect(sameRock("Оникс", "оникс")).toBe(true);
    expect(sameRock("Оникс", " ОНИКС ")).toBe(true);
    expect(sameRock("Оникс", "Мрамор")).toBe(false);
    expect(sameRock("Оникс", "")).toBe(false);
    expect(sameRock("", "")).toBe(false);
  });
});

describe("цвета палитры по-узбекски", () => {
  it("у каждого цвета TRAIT_COLORS есть узбекская подпись латиницей", () => {
    for (const c of TRAIT_COLORS) {
      const uz = TRAIT_COLOR_UZ[c];
      expect(uz, c).toBeTruthy();
      expect(uz, c).not.toMatch(/[а-яё]/i);
      expect(traitColorLabel(c, "uz")).toBe(uz);
      expect(traitColorLabel(c, "ru")).toBe(c);
    }
    expect(traitColorLabel("медовый", "uz")).toBe("asal rang");
    expect(traitColorLabel("коричневый", "uz")).toBe("jigarrang");
    expect(traitColorLabel("белый", "uz")).toBe("oq");
    expect(traitColorLabel("чёрный", "uz")).toBe("qora");
    expect(traitColorLabel("серый", "uz")).toBe("kulrang");
    expect(traitColorLabel("бежевый", "uz")).toBe("bej");
  });

  it("регистр и «ё/е» не мешают; незнакомое слово — как есть", () => {
    expect(traitColorLabel("черный", "uz")).toBe("qora");
    expect(traitColorLabel("Бежевый", "uz")).toBe("bej");
    expect(traitColorLabel("антрацит", "uz")).toBe("антрацит");
  });
});

describe("чипы ИИ-поиска", () => {
  const sp: SP = {
    ai: "медовый оникс",
    rock: "Оникс",
    color: "бежевый",
    tcolor: "медовый",
    tone: "MEDIUM",
    pat: "BOLD_VEINS",
    vein: "коричневый",
    l: "300",
    w: "160",
    t: "2",
    q: "onyx",
  };
  const chipsFor = (locale: "ru" | "uz", withQuery = true) =>
    aiFilterChips({
      sp,
      filters: parseCatalogFilters(sp),
      wanted: parseWantedTraits(sp),
      locale,
      names: publicDict(locale),
      withQuery,
    });

  it("UZ: ни одного русского слова в подписях цветов, тона и рисунка", () => {
    const labels = Object.fromEntries(chipsFor("uz").map((c) => [c.keys.join("+"), c.label]));
    expect(labels.color).toBe("rang: bej");
    expect(labels.tcolor).toBe("rang: asal rang");
    expect(labels.vein).toBe("tomirlar: jigarrang");
    expect(labels.tone).toBe("ton: o‘rta");
    expect(labels.pat).toBe("naqsh: yirik tomirli");
    expect(labels["l+w"]).toBe("o‘lcham: 300 × 160 sm");
    expect(labels.q).toBe("«onyx»");
  });

  it("RU: подписи прежние, русские значения", () => {
    const labels = Object.fromEntries(chipsFor("ru").map((c) => [c.keys.join("+"), c.label]));
    expect(labels.tcolor).toBe("цвет: медовый");
    expect(labels.vein).toBe("прожилки: коричневый");
    expect(labels.tone).toBe("тон: средний");
    expect(labels.rock).toBe("порода: Оникс");
  });

  it("чип убирает свой параметр, а в адресе остаются русские значения", () => {
    const chips = chipsFor("uz");
    const vein = chips.find((c) => c.keys[0] === "vein")!;
    const href = hrefWithParams("/katalog", sp, Object.fromEntries(vein.keys.map((k) => [k, null])));
    const p = params(href);
    expect(p.has("vein")).toBe(false);
    expect(p.get("tcolor")).toBe("медовый");
    expect(p.get("tone")).toBe("MEDIUM");
  });

  it("чип текста q — только когда просили (каталог вне режима ИИ — без него)", () => {
    expect(chipsFor("ru", false).some((c) => c.keys[0] === "q")).toBe(false);
    expect(chipsFor("ru", true).some((c) => c.keys[0] === "q")).toBe(true);
  });
});
