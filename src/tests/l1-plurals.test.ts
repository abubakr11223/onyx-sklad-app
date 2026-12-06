// L1 — число плит/партий/строк в подписях склоняется (pluralRu / countRu):
// не «1 плит», «2 плит», «5 плиты». По-узбекски существительное после числа
// не склоняется — одна форма.
import { describe, expect, it } from "vitest";
import poisk from "@/i18n/poisk";
import priemka from "@/i18n/priemka";
import razbit from "@/i18n/razbit";
import importDict from "@/i18n/import";
import istoriya from "@/i18n/istoriya";
import otgruzki from "@/i18n/otgruzki";

describe("L1 — русские подписи с числом", () => {
  it("Поиск: первые N плит / партий / видов", () => {
    const m = poisk.ru;
    expect(m.firstNSlabs(1)).toContain("первые 1 плита —");
    expect(m.firstNSlabs(3)).toContain("первые 3 плиты —");
    expect(m.firstNSlabs(200)).toContain("первые 200 плит —");
    expect(m.firstNBatches(21)).toBe("Показаны первые 21 партия.");
    expect(m.firstNBatches(50)).toBe("Показаны первые 50 партий.");
    expect(m.firstScanned(2)).toMatch(/^Первые 2 вида не в наличии/);
    expect(m.firstScanned(1000)).toMatch(/^Первые 1000 видов не в наличии/);
  });

  it("Приёмка: разложено / нельзя меньше — родительный после «из» и «меньше»", () => {
    const v = priemka.ru.val;
    const be = priemka.ru.be;
    expect(v.patOverPlaced("светлый", 2, 1)).toBe("Узор «светлый»: разложено 2 плиты, а в узоре только 1");
    expect(v.patOverPlaced("светлый", 6, 5)).toBe("Узор «светлый»: разложено 6 плит, а в узоре только 5");
    expect(v.slabsNotPlaced(0, 1)).toBe("Разложено 0 из 1 плиты — разложите остальные по локациям");
    expect(v.slabsNotPlaced(3, 21)).toBe("Разложено 3 из 21 плиты — разложите остальные по локациям");
    expect(be.slabsFloor(1)).toMatch(/^Нельзя меньше 1 плиты:/);
    expect(be.slabsFloor(4)).toMatch(/^Нельзя меньше 4 плит:/);
    expect(be.patSlabsFloor("x", 1)).toBe("Узор «x»: нельзя меньше 1 плиты (уже продано)");
    expect(be.slabsSumMismatch(2, 1)).toMatch(/^Разложено 2 из 1 плиты —/);
    expect(be.slabsSumMismatch(2, 40)).toMatch(/^Разложено 2 из 40 плит —/);
  });

  it("Разбить: список ограничен, в узоре свободно N", () => {
    const m = razbit.ru;
    expect(m.capSlabs(100, 101)).toBe("Показано 100 из 101 плиты — уточните поиск выше.");
    expect(m.capBatches(100, 300)).toBe("Показано 100 из 300 партий — уточните поиск выше.");
    expect(m.dom.patternNoFree("x", 1)).toBe("В узоре «x» свободно 1 плита — бой списать не из чего");
    expect(m.dom.patternNoFree("x", 0)).toBe("В узоре «x» свободно 0 плит — бой списать не из чего");
  });

  it("Импорт и История", () => {
    expect(importDict.ru.fileErr.tooManyRows(5001, 5000)).toMatch(/^В файле 5001 строка — больше/);
    expect(importDict.ru.fileErr.tooManyRows(5002, 5000)).toMatch(/^В файле 5002 строки — больше/);
    expect(istoriya.ru.intro(200)).toBe("Последние 200 действий, новые сверху.");
    expect(istoriya.ru.intro(1)).toBe("Последние 1 действие, новые сверху.");
  });

  it("Отгрузки: «3 плиты · 12,6 м²», «1 строка»", () => {
    expect(otgruzki.ru.lines(1)).toBe("1 строка");
    expect(otgruzki.ru.lines(5)).toBe("5 строк");
  });
});

describe("L1 — по-узбекски одна форма", () => {
  it("число + существительное без склонения", () => {
    expect(poisk.uz.firstNSlabs(3)).toContain("3 plita");
    expect(priemka.uz.val.patOverPlaced("x", 2, 1)).toContain("2 plita");
    expect(otgruzki.uz.lines(5)).toBe("5 qator");
  });
});
