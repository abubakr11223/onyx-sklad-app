// @vitest-environment jsdom
//
// Офлайн: какие разделы приложения сохраняются заранее (src/lib/offline-prefetch.ts).
import { afterEach, describe, expect, it } from "vitest";
import { isSectionPath, prefetchUrls, takeNew, PREFETCHED_KEY } from "@/lib/offline-prefetch";

afterEach(() => {
  document.body.innerHTML = "";
  sessionStorage.clear();
});

describe("isSectionPath", () => {
  it("разделы и хабы — да, карточки и служебные — нет", () => {
    for (const p of ["/", "/prodazha", "/klienty", "/hub/kamni"]) expect(isSectionPath(p)).toBe(true);
    for (const p of ["/klienty/12", "/kamen/5", "/hub/a/b", "/api/version", "/login", "/logout", "/tg", "/_next/x"]) {
      expect(isSectionPath(p)).toBe(false);
    }
  });
});

describe("prefetchUrls", () => {
  it("сначала меню, без дублей, текущей страницы, внешних, загрузок и токенов", () => {
    window.history.replaceState(null, "", "/prodazha");
    document.body.innerHTML = `
      <main>
        <a href="/klienty">k</a><a href="/klienty/5">card</a><a href="https://evil.example/x">ext</a>
        <a href="/svodka" download>dl</a><a href="/zayavki" target="_blank">new</a>
        <a href="/podborka?token=1">tok</a><a href="tel:+998">tel</a><a href="/prodazha">self</a>
      </main>
      <nav><a href="/hub/kamni">hub</a><a href="/">home</a><a href="/klienty">k</a></nav>`;
    expect(prefetchUrls(document, location.origin, 24, 0)).toEqual(["/hub/kamni", "/", "/klienty"]);
  });

  it("не больше лимита", () => {
    document.body.innerHTML = Array.from({ length: 40 }, (_, i) => `<a href="/s${i}">x</a>`).join("");
    expect(prefetchUrls(document, location.origin, 5)).toHaveLength(5);
  });
});

describe("takeNew", () => {
  it("в одной сессии каждый адрес отправляется один раз", () => {
    expect(takeNew(["/a", "/b"], sessionStorage)).toEqual(["/a", "/b"]);
    expect(takeNew(["/b", "/c"], sessionStorage)).toEqual(["/c"]);
    expect(JSON.parse(sessionStorage.getItem(PREFETCHED_KEY)!)).toEqual(["/a", "/b", "/c"]);
  });
});

describe("prefetchUrls — карточки со страницы", () => {
  it("после разделов, с отдельным лимитом", () => {
    document.body.innerHTML =
      '<nav><a href="/kamen">K</a></nav>' +
      Array.from({ length: 20 }, (_, i) => `<a href="/kamen/${i + 1}">s</a>`).join("") +
      '<a href="/accounts/1">x</a><a href="/kamen/1/edit">e</a>';
    const urls = prefetchUrls(document, window.location.origin, 24, 5);
    expect(urls[0]).toBe("/kamen");
    expect(urls.slice(1)).toEqual(["/kamen/1", "/kamen/2", "/kamen/3", "/kamen/4", "/kamen/5"]);
  });
});
