// U1-C — «каждая кнопка срабатывает с первого тапа».
//
// Статический страж: в форме, которая отправляет server action
// (`<form action={…}>` или `onSubmit` с startTransition), кнопка отправки
// обязана знать, что форма уже уходит — иначе быстрый двойной тап шлёт
// экшен дважды («Отгружено», а следом красное «Уже отгружено полностью»).
//
// Разрешено:
//   • <SubmitButton> — useFormStatus → спиннер + disabled;
//   • <ConfirmSubmitButton> — системный confirm() сам останавливает второй тап;
//   • любой элемент с type="submit" и prop `pending=` (клиентские формы
//     на useActionState передают pending сами).
// Запрещено: <Button type="submit"> / <button type="submit"> / <button> без
// type внутри такой формы.
//
// GET-формы фильтров (`method="get"`, `action="/путь"`) — это навигация,
// не мутация; они не проверяются.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const APP = join(ROOT, "src/app");
// /login ведёт отдельная задача (редизайн входа): там одна кнопка «Войти»,
// после неё — redirect. Убрать из списка, когда вход перейдёт на SubmitButton.
const OUT_OF_SCOPE = ["src/app/login/"];

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return walk(p);
    return p.endsWith(".tsx") ? [p] : [];
  });
}

/**
 * Конец открывающего JSX-тега, начинающегося в `start` (на «<»): учитывает
 * фигурные скобки, строки и //-комментарии между атрибутами.
 */
function openingTagEnd(src: string, start: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = start + 1; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === "\\") {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "/" && src[i + 1] === "/") {
      const nl = src.indexOf("\n", i);
      i = nl === -1 ? src.length : nl;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      const close = src.indexOf("*/", i + 2);
      i = close === -1 ? src.length : close + 1;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
    else if (ch === ">" && depth === 0) return i;
  }
  return src.length;
}

interface Offender {
  line: number;
  tag: string;
}

/** Кнопки отправки без pending внутри форм server action. */
function findPlainSubmits(src: string): Offender[] {
  const out: Offender[] = [];
  const formRe = /<form[\s>]/g;
  let m: RegExpExecArray | null;
  while ((m = formRe.exec(src))) {
    const tagEnd = openingTagEnd(src, m.index);
    const attrs = src.slice(m.index, tagEnd);
    const isGet = /method=["']get["']/i.test(attrs);
    const isAction = /\baction=\{/.test(attrs) || /\bonSubmit=\{/.test(attrs);
    const close = src.indexOf("</form>", tagEnd);
    const bodyEnd = close === -1 ? src.length : close;
    if (isGet || !isAction) continue;
    const body = src.slice(tagEnd, bodyEnd);
    const elRe = /<([A-Za-z][\w.]*)\b/g;
    let el: RegExpExecArray | null;
    while ((el = elRe.exec(body))) {
      const tag = el[1];
      const abs = tagEnd + el.index;
      const end = openingTagEnd(src, abs);
      const elAttrs = src.slice(abs, end);
      const isSubmit =
        /\btype=["']submit["']/.test(elAttrs) ||
        (tag === "button" && !/\btype=/.test(elAttrs));
      if (!isSubmit) continue;
      if (tag === "SubmitButton" || tag === "ConfirmSubmitButton") continue;
      if (/\bpending=\{/.test(elAttrs)) continue;
      out.push({ line: src.slice(0, abs).split("\n").length, tag });
    }
  }
  return out;
}

describe("findPlainSubmits (сам сканер)", () => {
  it("ловит голую кнопку в форме server action", () => {
    const src = `<form action={doIt}><Button type="submit">Да</Button></form>`;
    expect(findPlainSubmits(src)).toEqual([{ line: 1, tag: "Button" }]);
  });
  it("ловит <button> без type (по умолчанию submit)", () => {
    const src = `<form action={doIt}>\n<button className="x">Да</button></form>`;
    expect(findPlainSubmits(src)).toEqual([{ line: 2, tag: "button" }]);
  });
  it("пропускает SubmitButton, pending и GET-фильтры", () => {
    const src = [
      `<form action={doIt}><SubmitButton>Да</SubmitButton></form>`,
      `<form action={formAction}><Button type="submit" pending={pending}>Да</Button></form>`,
      `<form method="get" action="/x"><Button type="submit">Найти</Button></form>`,
      `<form action={doIt}><Button type="button" onClick={f}>Нет</Button></form>`,
    ].join("\n");
    expect(findPlainSubmits(src)).toEqual([]);
  });
  it("не путает «>» внутри {…} и //-комментариев", () => {
    const src = `<form\n // controlled <select> => reset\n onSubmit={(e) => go(e)}>\n<Button type="submit">Да</Button></form>`;
    expect(findPlainSubmits(src)).toEqual([{ line: 4, tag: "Button" }]);
  });
});

describe("src/app: кнопки отправки server action знают pending", () => {
  it("нет ни одной голой кнопки отправки", () => {
    const offenders: string[] = [];
    for (const file of walk(APP)) {
      if (OUT_OF_SCOPE.some((p) => relative(ROOT, file).startsWith(p))) continue;
      const src = readFileSync(file, "utf8");
      for (const o of findPlainSubmits(src)) {
        offenders.push(`${relative(ROOT, file)}:${o.line} <${o.tag}>`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
