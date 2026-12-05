// Страж словарей src/i18n/*.ts (docs/i18n.md). Каждый файл подхватывается
// сам: новый namespace не нужно здесь регистрировать.
//
// Проверяет: default-экспорт { ru, uz }; одинаковые ключи на всех уровнях;
// нет пустых строк; у функций одинаковое число аргументов; в uz нет кириллицы;
// апострофы в uz — только ‘ (U+2018) и ’ (U+2019), без ' ` ʻ ʼ.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "src/i18n");
const files = readdirSync(DIR).filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts"));

type Node = unknown;

/** Все различия формы ru/uz (путь + что не так). */
function diffShape(ru: Node, uz: Node, path: string, out: string[]): void {
  if (typeof ru === "function") {
    if (typeof uz !== "function") out.push(`${path}: ru — функция, uz — ${typeof uz}`);
    else if (ru.length !== uz.length) out.push(`${path}: аргументов ru ${ru.length}, uz ${uz.length}`);
    return;
  }
  if (typeof ru === "string") {
    if (typeof uz !== "string") out.push(`${path}: ru — строка, uz — ${typeof uz}`);
    return;
  }
  if (ru && typeof ru === "object") {
    if (!uz || typeof uz !== "object") {
      out.push(`${path}: ru — объект, uz — ${typeof uz}`);
      return;
    }
    const rk = Object.keys(ru).sort();
    const uk = Object.keys(uz).sort();
    for (const k of rk) if (!uk.includes(k)) out.push(`${path}.${k}: нет в uz`);
    for (const k of uk) if (!rk.includes(k)) out.push(`${path}.${k}: нет в ru`);
    for (const k of rk) {
      if (uk.includes(k)) {
        diffShape((ru as Record<string, Node>)[k], (uz as Record<string, Node>)[k], `${path}.${k}`, out);
      }
    }
    return;
  }
  out.push(`${path}: неожиданный тип ${typeof ru}`);
}

/** Все строки словаря (функции вызываются с числами-образцами). */
function strings(node: Node, path: string, out: { path: string; text: string }[]): void {
  if (typeof node === "string") out.push({ path, text: node });
  else if (typeof node === "function") {
    for (const n of [0, 1, 2, 5, 11, 21]) {
      const args = Array.from({ length: node.length }, () => n);
      const v = (node as (...a: number[]) => unknown)(...args);
      if (typeof v === "string") out.push({ path: `${path}(${n})`, text: v });
    }
  } else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) strings(v, `${path}.${k}`, out);
  }
}

describe("словари src/i18n", () => {
  it("есть хотя бы базовые namespace'ы", () => {
    for (const ns of ["common.ts", "nav.ts", "auth.ts", "home.ts", "roles.ts"]) {
      expect(files).toContain(ns);
    }
  });

  for (const file of files) {
    describe(file, () => {
      const load = async () => {
        const mod = (await import(/* @vite-ignore */ join(DIR, file))) as { default?: { ru?: Node; uz?: Node } };
        return mod.default;
      };

      it("default-экспорт { ru, uz }", async () => {
        const d = await load();
        expect(d && typeof d === "object").toBe(true);
        expect(Object.keys(d!).sort()).toEqual(["ru", "uz"]);
      });

      it("ru и uz одинаковой формы (ключи, вложенность, число аргументов)", async () => {
        const d = (await load())!;
        const problems: string[] = [];
        diffShape(d.ru, d.uz, file, problems);
        expect(problems).toEqual([]);
      });

      it("нет пустых строк", async () => {
        const d = (await load())!;
        const all: { path: string; text: string }[] = [];
        strings(d.ru, `${file}:ru`, all);
        strings(d.uz, `${file}:uz`, all);
        expect(all.filter((s) => s.text.trim() === "").map((s) => s.path)).toEqual([]);
      });

      it("узбекский — латиница, без кириллицы; апострофы ‘ и ’", async () => {
        const d = (await load())!;
        const all: { path: string; text: string }[] = [];
        strings(d.uz, `${file}:uz`, all);
        expect(all.filter((s) => /[Ѐ-ӿ]/.test(s.text)).map((s) => s.path)).toEqual([]);
        // o‘ g‘ — U+2018; tutuq belgisi — U+2019. Прямой ' и прочие — нельзя.
        expect(all.filter((s) => /['`ʻʼ]/.test(s.text)).map((s) => s.path)).toEqual([]);
      });
    });
  }
});
