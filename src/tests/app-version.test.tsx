// @vitest-environment jsdom
//
// Рассинхрон версий после деплоя (src/lib/app-version.ts, VersionWatcher):
// старый клиент не должен делать клиентский переход Next.js в новую сборку —
// иначе в приложении «Onyx не открылся».

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import {
  alreadyReloadedFor,
  hardNavigationHref,
  hasUnsavedInput,
  isStale,
  markReloadedFor,
  RELOADED_KEY,
} from "@/lib/app-version";

const click = { defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };

function anchor(html: string): HTMLAnchorElement {
  document.body.innerHTML = html;
  return document.querySelector("a")!;
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  sessionStorage.clear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("isStale", () => {
  it("разные сборки — устарел", () => {
    expect(isStale("a", "b")).toBe(true);
  });
  it("та же сборка, нет ответа, dev — не устарел", () => {
    expect(isStale("a", "a")).toBe(false);
    expect(isStale("a", null)).toBe(false);
    expect(isStale("a", "")).toBe(false);
    expect(isStale("dev", "b")).toBe(false);
    expect(isStale("a", "dev")).toBe(false);
  });
});

describe("hasUnsavedInput", () => {
  it("пустая форма — можно перезагружать", () => {
    document.body.innerHTML = `<input value="x"><textarea>t</textarea><select><option selected>1</option><option>2</option></select>`;
    expect(hasUnsavedInput(document)).toBe(false);
  });
  it("введённый текст — нельзя", () => {
    document.body.innerHTML = `<input value="">`;
    (document.querySelector("input") as HTMLInputElement).value = "123";
    expect(hasUnsavedInput(document)).toBe(true);
  });
  it("фокус в поле — нельзя", () => {
    document.body.innerHTML = `<input>`;
    (document.querySelector("input") as HTMLInputElement).focus();
    expect(hasUnsavedInput(document)).toBe(true);
  });
  it("изменённый select и чекбокс — нельзя", () => {
    document.body.innerHTML = `<select><option selected>1</option><option>2</option></select>`;
    (document.querySelector("select") as HTMLSelectElement).selectedIndex = 1;
    expect(hasUnsavedInput(document)).toBe(true);
    document.body.innerHTML = `<input type="checkbox">`;
    (document.querySelector("input") as HTMLInputElement).checked = true;
    expect(hasUnsavedInput(document)).toBe(true);
  });
  it("скрытые и readonly поля не мешают", () => {
    document.body.innerHTML = `<input type="hidden" value="a"><input readonly value="b">`;
    (document.querySelectorAll("input")[0] as HTMLInputElement).value = "z";
    expect(hasUnsavedInput(document)).toBe(false);
  });
});

describe("отметка перезагрузки", () => {
  it("одна перезагрузка на версию сервера", () => {
    expect(alreadyReloadedFor("v2", sessionStorage)).toBe(false);
    markReloadedFor("v2", sessionStorage);
    expect(sessionStorage.getItem(RELOADED_KEY)).toBe("v2");
    expect(alreadyReloadedFor("v2", sessionStorage)).toBe(true);
    expect(alreadyReloadedFor("v3", sessionStorage)).toBe(false);
  });
});

describe("hardNavigationHref", () => {
  const origin = location.origin;
  it("внутренняя ссылка — путь", () => {
    expect(hardNavigationHref(click, anchor(`<a href="/prodazha?x=1#a">x</a>`), origin)).toBe("/prodazha?x=1#a");
  });
  it("внешние, tel:, target, download, якорь, модификаторы — не трогаем", () => {
    expect(hardNavigationHref(click, anchor(`<a href="https://example.com/">x</a>`), origin)).toBeNull();
    expect(hardNavigationHref(click, anchor(`<a href="tel:+998">x</a>`), origin)).toBeNull();
    expect(hardNavigationHref(click, anchor(`<a href="/a" target="_blank">x</a>`), origin)).toBeNull();
    expect(hardNavigationHref(click, anchor(`<a href="/a" download>x</a>`), origin)).toBeNull();
    expect(hardNavigationHref(click, anchor(`<a href="#top">x</a>`), origin)).toBeNull();
    expect(hardNavigationHref({ ...click, metaKey: true }, anchor(`<a href="/a">x</a>`), origin)).toBeNull();
    expect(hardNavigationHref({ ...click, defaultPrevented: true }, anchor(`<a href="/a">x</a>`), origin)).toBeNull();
    expect(hardNavigationHref(click, null, origin)).toBeNull();
  });
});

describe("VersionWatcher", () => {
  let reload: ReturnType<typeof vi.fn>;
  let assign: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_BUILD_ID", "old");
    reload = vi.fn();
    assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, origin: window.location.origin, reload, assign });
  });

  async function mount(serverId: string) {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: serverId })));
    vi.stubGlobal("fetch", fetchMock);
    const { default: VersionWatcher } = await import("@/components/VersionWatcher");
    render(<VersionWatcher />);
    await act(async () => {});
    return fetchMock;
  }

  async function resume() {
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
  }

  it("новая версия при возвращении — одна тихая перезагрузка", async () => {
    await mount("new");
    expect(reload).not.toHaveBeenCalled(); // при первой загрузке — нет
    await resume();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    await resume();
    await new Promise((r) => setTimeout(r, 250));
    expect(reload).toHaveBeenCalledTimes(1); // без петли
  });

  it("та же версия — ничего", async () => {
    const fetchMock = await mount("old");
    await resume();
    expect(fetchMock).toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it("введённые данные — не перезагружает", async () => {
    document.body.innerHTML = `<input value="">`;
    (document.querySelector("input") as HTMLInputElement).value = "5";
    await mount("new");
    await resume();
    await new Promise((r) => setTimeout(r, 250));
    expect(reload).not.toHaveBeenCalled();
  });

  it("перезагрузка ждёт полной загрузки страницы", async () => {
    const state = vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
    await mount("new");
    await resume();
    await new Promise((r) => setTimeout(r, 250));
    expect(reload).not.toHaveBeenCalled(); // страница ещё грузится — не трогаем
    state.mockReturnValue("complete");
    window.dispatchEvent(new Event("load"));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it("устаревший клиент: ссылка — полной загрузкой страницы", async () => {
    await mount("new");
    const a = document.createElement("a");
    a.href = "/prodazha";
    a.textContent = "go";
    const bubble = vi.fn();
    a.addEventListener("click", bubble);
    document.body.appendChild(a);
    a.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    expect(bubble).not.toHaveBeenCalled(); // клиентский переход Next.js не стартует
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/prodazha"));
  });

  it("актуальный клиент: ссылки не трогает", async () => {
    await mount("old");
    const a = document.createElement("a");
    a.href = "/prodazha";
    a.addEventListener("click", (e) => e.preventDefault()); // jsdom не умеет навигацию
    document.body.appendChild(a);
    a.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    expect(assign).not.toHaveBeenCalled();
  });
});

// Правка 31 d — мягкое обновление после деплоя.
describe("VersionWatcher — мягкое обновление (правка 31 d)", () => {
  let reload: ReturnType<typeof vi.fn>;
  let assign: ReturnType<typeof vi.fn>;
  const toastMock = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    toastMock.mockReset();
    vi.doMock("@/components/ui/toast", () => ({ toast: toastMock }));
    vi.stubEnv("NEXT_PUBLIC_BUILD_ID", "old");
    reload = vi.fn();
    assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, origin: window.location.origin, reload, assign });
  });
  afterEach(() => {
    vi.doUnmock("@/components/ui/toast");
  });

  async function mount(serverId: string) {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: serverId }))));
    const { default: VersionWatcher } = await import("@/components/VersionWatcher");
    render(<VersionWatcher />);
    await act(async () => {});
  }

  function clickLink() {
    const a = document.createElement("a");
    a.href = "/prodazha";
    const bubble = vi.fn((e: Event) => e.preventDefault());
    a.addEventListener("click", bubble);
    document.body.appendChild(a);
    a.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    return bubble;
  }

  it("новая версия, пока человек работает — не перезагружает, а предлагает «Обновить» (один раз)", async () => {
    await mount("new");
    expect(reload).not.toHaveBeenCalled();
    await waitFor(() => expect(toastMock).toHaveBeenCalledTimes(1));
    const [msg, , opts] = toastMock.mock.calls[0];
    expect(msg).toBe("Onyx обновился");
    expect(opts.action.label).toBe("Обновить");
    // Нажал «Обновить» — перезагрузка после догрузки страницы.
    opts.action.onClick();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it("без Skew Protection: флаг для мягких переходов ставится, ссылки — полной загрузкой", async () => {
    await mount("new");
    const { needsHardNavigation } = await import("@/lib/app-version");
    await waitFor(() => expect(needsHardNavigation()).toBe(true));
    const bubble = clickLink();
    expect(bubble).not.toHaveBeenCalled();
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/prodazha"));
  });

  it("со Skew Protection: ссылки остаются переходами Next.js (без перезагрузки)", async () => {
    vi.stubEnv("NEXT_PUBLIC_SKEW_PROTECTION", "1");
    await mount("new");
    await waitFor(() => expect(toastMock).toHaveBeenCalled());
    const { needsHardNavigation } = await import("@/lib/app-version");
    expect(needsHardNavigation()).toBe(false);
    const bubble = clickLink();
    expect(bubble).toHaveBeenCalledTimes(1);
    await new Promise((r) => setTimeout(r, 250));
    expect(assign).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it("актуальная версия — ни предложения, ни флага", async () => {
    await mount("old");
    await new Promise((r) => setTimeout(r, 50));
    expect(toastMock).not.toHaveBeenCalled();
    const { needsHardNavigation } = await import("@/lib/app-version");
    expect(needsHardNavigation()).toBe(false);
  });
});
