// @vitest-environment jsdom
//
// Правка 31 (a, c) — фильтры/поиск без полной перезагрузки и возврат на тот же
// отфильтрованный список после действия (src/lib/soft-nav.ts, return-to.ts).

import { describe, expect, it } from "vitest";
import { hasErrorParam, isLiveSearchField, samePlace, softGetHref } from "@/lib/soft-nav";
import { listReturnHref } from "@/lib/return-to";

const origin = window.location.origin;

function form(html: string): HTMLFormElement {
  document.body.innerHTML = html;
  return document.querySelector("form")!;
}

function href(f: HTMLFormElement, submitter: HTMLElement | null = null) {
  const fd = submitter ? new FormData(f, submitter) : new FormData(f);
  return softGetHref(f, submitter as HTMLButtonElement | null, [...fd.entries()], origin);
}

describe("softGetHref — GET-форма → тот же адрес, что дал бы браузер", () => {
  it("фильтр-чипы и поиск: путь из action, все поля по порядку (пустые тоже)", () => {
    const f = form(`<form method="get" action="/zayavki">
      <select name="status"><option value="">Все</option><option value="NEW" selected>Новая</option></select>
      <input name="type" value="">
      <input type="hidden" name="partner" value="abc123def456">
    </form>`);
    expect(href(f)).toBe("/zayavki?status=NEW&type=&partner=abc123def456");
  });

  it("без action — текущая страница; кириллица и пробелы кодируются как у браузера", () => {
    const f = form(`<form role="search"><input name="q" value="Оникс зелёный"></form>`);
    const out = href(f)!;
    expect(out.startsWith(window.location.pathname + "?q=")).toBe(true);
    expect(new URLSearchParams(out.split("?")[1]).get("q")).toBe("Оникс зелёный");
  });

  it("пустая форма — путь без «?»", () => {
    expect(href(form(`<form method="get" action="/katalog"></form>`))).toBe("/katalog");
  });

  it("кнопка с name/value участвует, как в браузере", () => {
    const f = form(`<form method="get" action="/otgruzki"><button name="tab" value="archive">Архив</button></form>`);
    expect(href(f, f.querySelector("button"))).toBe("/otgruzki?tab=archive");
  });

  it("не трогает: POST, server action, чужой сайт, новое окно, data-native-submit", () => {
    expect(href(form(`<form method="post" action="/x"><input name="a" value="1"></form>`))).toBeNull();
    expect(href(form(`<form method="get" action="javascript:throw new Error('x')"></form>`))).toBeNull();
    expect(href(form(`<form method="get" action="https://evil.example/x"></form>`))).toBeNull();
    expect(href(form(`<form method="get" action="/x" target="_blank"></form>`))).toBeNull();
    expect(href(form(`<form method="get" action="/x" data-native-submit></form>`))).toBeNull();
  });

  it("formmethod/formtarget у кнопки перекрывают форму", () => {
    const f = form(`<form method="get" action="/x"><button formmethod="post">Сохранить</button><button id="n" formtarget="_blank">Окно</button></form>`);
    expect(href(f, f.querySelector("button"))).toBeNull();
    expect(href(f, f.querySelector("#n"))).toBeNull();
  });
});

describe("isLiveSearchField — живой поиск только в форме поиска", () => {
  it("поле поиска в form role=search (GET) — да", () => {
    const f = form(`<form role="search"><input type="search" name="q"><input name="t"><input type="date" name="d"></form>`);
    const [q, t, d] = [...f.querySelectorAll("input")];
    expect(isLiveSearchField(q)).toBe(true);
    expect(isLiveSearchField(t)).toBe(true);
    expect(isLiveSearchField(d)).toBe(false);
  });
  it("обычный фильтр, POST, свой поиск (лист ⌘K) — нет", () => {
    expect(isLiveSearchField(form(`<form method="get"><input name="q"></form>`).querySelector("input")!)).toBe(false);
    expect(isLiveSearchField(form(`<form role="search" method="post"><input name="q"></form>`).querySelector("input")!)).toBe(false);
    expect(isLiveSearchField(form(`<form role="search" data-own-search><input name="q"></form>`).querySelector("input")!)).toBe(false);
  });
});

describe("samePlace / hasErrorParam", () => {
  it("hash не в счёт", () => {
    expect(samePlace("/a?x=1#t", "/a?x=1")).toBe(true);
    expect(samePlace("/a?x=1", "/a?x=2")).toBe(false);
  });
  it("err / error / *Err с текстом — ошибка; ok и пустые — нет", () => {
    expect(hasErrorParam("?status=NEW&error=transition")).toBe(true);
    expect(hasErrorParam("err=%D0%9D%D0%B5%D1%82")).toBe(true);
    expect(hasErrorParam("?locErr=x")).toBe(true);
    expect(hasErrorParam("?ok=updated&status=NEW")).toBe(false);
    expect(hasErrorParam("?error=")).toBe(false);
  });
});

describe("listReturnHref — действие возвращает на тот же отфильтрованный список", () => {
  it("фильтры и «сколько показано» сохраняются, старые флеши заменяются новым", () => {
    expect(
      listReturnHref("https://onyxstone.uz/zayavki?status=NEW&type=DESIGNER&n=30&ok=updated", "/zayavki", { ok: "updated" }),
    ).toBe("/zayavki?status=NEW&type=DESIGNER&n=30&ok=updated");
    expect(
      listReturnHref("https://onyxstone.uz/otgruzki?today=1&client=Ali&err=old&warn=x", "/otgruzki", { ok: "urgent" }),
    ).toBe("/otgruzki?today=1&client=Ali&ok=urgent");
  });
  it("ошибка — тоже на тот же список", () => {
    expect(listReturnHref("http://localhost:3000/zayavki?mine=1", "/zayavki", { error: "transition" })).toBe(
      "/zayavki?mine=1&error=transition",
    );
  });
  it("нет Referer / другая страница / мусор — как раньше: base + флеш", () => {
    expect(listReturnHref(null, "/zayavki", { ok: "updated" })).toBe("/zayavki?ok=updated");
    expect(listReturnHref("https://onyxstone.uz/klienty?q=1", "/zayavki", { ok: "updated" })).toBe("/zayavki?ok=updated");
    expect(listReturnHref("::::", "/zayavki", { ok: "updated" })).toBe("/zayavki?ok=updated");
    expect(listReturnHref("https://evil.example/zayavki?status=NEW", "/zayavki")).toBe("/zayavki?status=NEW");
  });
  it("путь всегда наш base — открытого редиректа нет", () => {
    const out = listReturnHref("https://evil.example//evil.example/x?a=1", "/bron", { ok: "1" });
    expect(out).toBe("/bron?ok=1");
  });
});
