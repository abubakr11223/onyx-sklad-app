// @vitest-environment jsdom
//
// Правка 31 a — SoftNavigation: GET-форма уходит переходом Next.js
// (router.push, scroll:false) вместо полной перезагрузки; поиск — живой.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

import SoftNavigation from "@/components/SoftNavigation";
import { SOFT_SUBMIT_EVENT } from "@/lib/soft-nav";

function mount(html: string) {
  render(<SoftNavigation />);
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.appendChild(host);
  return host;
}

function submit(form: HTMLFormElement, submitter?: HTMLElement) {
  const e = new SubmitEvent("submit", { bubbles: true, cancelable: true, submitter: submitter ?? null });
  form.dispatchEvent(e);
  return e;
}

beforeEach(() => {
  push.mockReset();
  replace.mockReset();
  window.history.replaceState(null, "", "/zayavki");
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("SoftNavigation", () => {
  it("фильтр (GET) — router.push без прокрутки, полной отправки нет", () => {
    const host = mount(`<form method="get"><select name="status"><option value="NEW" selected>N</option></select></form>`);
    const e = submit(host.querySelector("form")!);
    expect(e.defaultPrevented).toBe(true);
    expect(push).toHaveBeenCalledWith("/zayavki?status=NEW", { scroll: false });
  });

  it("лист фильтров получает событие и может закрыться", () => {
    const host = mount(`<form method="get" action="/katalog"><input name="rock" value="Оникс"></form>`);
    const onSoft = vi.fn();
    window.addEventListener(SOFT_SUBMIT_EVENT, onSoft);
    submit(host.querySelector("form")!);
    window.removeEventListener(SOFT_SUBMIT_EVENT, onSoft);
    expect(onSoft).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/katalog?rock=%D0%9E%D0%BD%D0%B8%D0%BA%D1%81", { scroll: false });
  });

  it("тот же адрес — replace (история не растёт)", () => {
    window.history.replaceState(null, "", "/zayavki?status=NEW");
    const host = mount(`<form method="get"><input name="status" value="NEW"></form>`);
    submit(host.querySelector("form")!);
    expect(replace).toHaveBeenCalledWith("/zayavki?status=NEW", { scroll: false });
    expect(push).not.toHaveBeenCalled();
  });

  it("POST, уже обработанная (preventDefault) форма и без сети — не трогает", () => {
    const host = mount(`<form method="post" action="/x"></form><form id="b" method="get"></form><form id="c" method="get"></form>`);
    const post = submit(host.querySelector("form")!);
    expect(post.defaultPrevented).toBe(false);
    const b = host.querySelector<HTMLFormElement>("#b")!;
    b.addEventListener("submit", (ev) => ev.preventDefault());
    submit(b);
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    const off = submit(host.querySelector<HTMLFormElement>("#c")!);
    expect(off.defaultPrevented).toBe(false);
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("живой поиск: пауза после ввода → replace; поле на другую страницу — ждёт Enter", () => {
    vi.useFakeTimers();
    const host = mount(`<form role="search"><input type="search" name="q"></form>
      <form role="search" action="/poisk" id="other"><input type="search" name="q"></form>`);
    const [q, q2] = [...host.querySelectorAll("input")];
    q.value = "Ал";
    q.dispatchEvent(new Event("input", { bubbles: true }));
    q.value = "Али";
    q.dispatchEvent(new Event("input", { bubbles: true }));
    act(() => {
      vi.advanceTimersByTime(399);
    });
    expect(replace).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/zayavki?q=%D0%90%D0%BB%D0%B8", { scroll: false });
    q2.value = "x";
    q2.dispatchEvent(new Event("input", { bubbles: true }));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(replace).toHaveBeenCalledTimes(1);
  });
});
