// @vitest-environment jsdom
//
// U1-B — /poisk: «Поиск по описанию» (бывш. «Спросить ИИ») и «Найти по фото»
// остаются на /poisk (раньше уводили в /katalog); кнопки показывают отправку;
// пустой ответ — «Ничего не найдено. Измените запрос.» без «оставьте заявку»;
// битое фото в выдаче — нейтральная плашка.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

class RedirectError extends Error {
  constructor(public url: string) {
    super(`REDIRECT:${url}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new RedirectError(url);
  },
}));

const aiTextSearch = vi.fn();
const aiPhotoSearch = vi.fn();
vi.mock("@/lib/ai-search", () => ({
  AI_PHOTO_MAX_BYTES: 10 * 1024 * 1024,
  aiTextSearch: (...a: unknown[]) => aiTextSearch(...a),
  aiPhotoSearch: (...a: unknown[]) => aiPhotoSearch(...a),
}));

const getCapabilities = vi.fn();
vi.mock("@/lib/session", () => ({
  getCapabilities: () => getCapabilities(),
  currentActorId: async () => "u1",
}));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/telegram", () => ({ sendMessage: vi.fn() }));
vi.mock("@/app/katalog/ai-actions", () => ({
  aiTextSearchAction: vi.fn(),
  aiPhotoSearchAction: vi.fn(),
}));

import { poiskPhotoSearch, poiskSearch, poiskTextSearch } from "@/app/poisk/actions";
import {
  describeHrefWithout,
  isDescribeMode,
  poiskDescribeHref,
  poiskSearchHref,
} from "@/lib/poisk-describe";
import { capabilitiesFor } from "@/lib/permissions";
import AiSearchBox from "@/components/public/AiSearchBox";
import PhotoThumb from "@/app/poisk/PhotoThumb";
import poisk from "@/i18n/poisk";
import shourum from "@/i18n/shourum";

function fd(fields: Record<string, string | File>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof RedirectError) return e.url;
    throw e;
  }
  throw new Error("no redirect");
}

beforeEach(() => {
  aiTextSearch.mockReset();
  aiPhotoSearch.mockReset();
  getCapabilities.mockReset();
  getCapabilities.mockResolvedValue(capabilitiesFor("MANAGER", { canSeePurchasePrice: false }));
});

afterEach(() => cleanup());

describe("poisk-describe — адреса", () => {
  it("ответ разбора всегда открывается на /poisk, только параметры поиска", () => {
    const p = new URLSearchParams({ rock: "Оникс", l: "300", w: "160", ai: "светлый оникс", junk: "x" });
    const href = poiskDescribeHref(p);
    expect(href.startsWith("/poisk?")).toBe(true);
    expect(href).not.toContain("katalog");
    expect(href).not.toContain("junk");
    expect(href.endsWith("#results")).toBe(true);
    const back = new URL(href, "http://x").searchParams;
    expect(back.get("ai")).toBe("светлый оникс");
    expect(back.get("rock")).toBe("Оникс");
  });

  it("режим описания включают ai или aiPhoto, обычный q — нет", () => {
    expect(isDescribeMode({ ai: "оникс" })).toBe(true);
    expect(isDescribeMode({ aiPhoto: "1" })).toBe(true);
    expect(isDescribeMode({ q: "оникс", l: "100", w: "50" })).toBe(false);
  });

  it("чип убирает только свой фильтр, фраза остаётся", () => {
    const href = describeHrefWithout({ ai: "оникс", rock: "Оникс", l: "300", w: "160" }, ["l", "w"]);
    const sp = new URL(href, "http://x").searchParams;
    expect(sp.get("ai")).toBe("оникс");
    expect(sp.get("rock")).toBe("Оникс");
    expect(sp.has("l")).toBe(false);
    expect(sp.has("w")).toBe(false);
  });

  it("обычный поиск: форма → /poisk?q=…&l=…&w=…", () => {
    expect(poiskSearchHref(fd({ q: " травертин ", l: "120", w: "" }))).toBe(
      "/poisk?q=%D1%82%D1%80%D0%B0%D0%B2%D0%B5%D1%80%D1%82%D0%B8%D0%BD&l=120",
    );
    expect(poiskSearchHref(fd({}))).toBe("/poisk");
  });
});

describe("server actions /poisk", () => {
  it("«Поиск по описанию» → разбор под сотрудником и redirect на /poisk (не /katalog)", async () => {
    aiTextSearch.mockResolvedValue({
      params: new URLSearchParams({ rock: "Оникс", ai: "светлый оникс" }),
    });
    const url = await redirectOf(poiskTextSearch(fd({ ai: "светлый оникс" })));
    expect(url).toBe("/poisk?ai=%D1%81%D0%B2%D0%B5%D1%82%D0%BB%D1%8B%D0%B9+%D0%BE%D0%BD%D0%B8%D0%BA%D1%81&rock=%D0%9E%D0%BD%D0%B8%D0%BA%D1%81#results");
    expect(aiTextSearch).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ text: "светлый оникс", viewer: "staff", channel: "STAFF" }),
    );
  });

  it("пустая фраза — просто /poisk, без вызова разбора", async () => {
    expect(await redirectOf(poiskTextSearch(fd({ ai: "  " })))).toBe("/poisk");
    expect(aiTextSearch).not.toHaveBeenCalled();
  });

  it("фото → /poisk с признаками; плохой файл → /poisk?aiPhoto=bad", async () => {
    aiPhotoSearch.mockResolvedValue({ params: new URLSearchParams({ tone: "LIGHT", aiPhoto: "1" }) });
    const photo = new File([new Uint8Array([1, 2, 3])], "a.jpg", { type: "image/jpeg" });
    // jsdom File без arrayBuffer() — как в браузере/Node, отдаём байты.
    Object.defineProperty(photo, "arrayBuffer", {
      value: async () => new Uint8Array([1, 2, 3]).buffer,
    });
    const url = await redirectOf(poiskPhotoSearch(fd({ photo })));
    expect(url).toBe("/poisk?aiPhoto=1&tone=LIGHT#results");
    const txt = new File(["x"], "a.txt", { type: "text/plain" });
    expect(await redirectOf(poiskPhotoSearch(fd({ photo: txt })))).toBe("/poisk?aiPhoto=bad#results");
  });

  it("партнёр не пользуется поиском сотрудника — в каталог", async () => {
    getCapabilities.mockResolvedValue(capabilitiesFor("PARTNER", { canSeePurchasePrice: false }));
    expect(await redirectOf(poiskTextSearch(fd({ ai: "оникс" })))).toBe("/katalog");
    expect(aiTextSearch).not.toHaveBeenCalled();
  });

  it("обычный поиск идёт через action (кнопка знает об отправке)", async () => {
    expect(await redirectOf(poiskSearch(fd({ q: "оникс" })))).toBe(
      "/poisk?q=%D0%BE%D0%BD%D0%B8%D0%BA%D1%81",
    );
  });
});

describe("AiSearchBox на /poisk", () => {
  it("заголовок «Поиск по описанию», форма отдаёт свой action", () => {
    const textAction = vi.fn(async () => {});
    render(<AiSearchBox labels={poisk.ru.ai} textAction={textAction} photoAction={vi.fn()} />);
    expect(screen.getByRole("textbox", { name: "Поиск по описанию" })).toBeTruthy();
    const button = screen.getByRole("button", { name: "Найти" }) as HTMLButtonElement;
    expect(button.type).toBe("submit");
    expect(screen.getByRole("button", { name: "Найти по фото" })).toBeTruthy();
  });
});

describe("PhotoThumb — битое фото", () => {
  it("404 картинки → нейтральная плашка с кодом вида, без значка битого img", () => {
    render(<PhotoThumb photoId="ph1" fallbackText="ONX-7K3QD" />);
    const img = document.querySelector("img") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("/api/photo/ph1");
    fireEvent.error(img);
    expect(document.querySelector("img")).toBeNull();
    const ph = document.querySelector("[data-photo-placeholder]") as HTMLElement;
    expect(ph.textContent).toBe("ONX-7K3QD");
  });

  it("без фото — сразу плашка", () => {
    render(<PhotoThumb photoId={null} fallbackText="М" />);
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByText("М")).toBeTruthy();
  });
});

describe("слова на экране", () => {
  it("нет «ИИ» в подписях поиска, «Ищем: …», пустой ответ без «оставьте заявку»", () => {
    for (const loc of ["ru", "uz"] as const) {
      const m = poisk[loc];
      expect(m.ai.title).not.toMatch(/ИИ|intellekt/i);
      expect(m.nothingFound).not.toMatch(/заявк|ariza/i);
    }
    expect(poisk.ru.ai.title).toBe("Поиск по описанию");
    expect(poisk.uz.ai.title).toBe("Tavsif bo‘yicha qidiruv");
    expect(poisk.ru.describe.searching("светлый оникс")).toBe("Ищем: «светлый оникс»");
    expect(poisk.ru.nothingFound).toBe("Ничего не найдено. Измените запрос.");
  });

  it("шоу-рум: «Объёмный просмотр» вместо «3D-режим для планшета»", () => {
    expect(shourum.ru.mode3d).toBe("Объёмный просмотр");
    expect(shourum.uz.mode3d).toBe("Hajmli ko‘rinish");
  });
});
