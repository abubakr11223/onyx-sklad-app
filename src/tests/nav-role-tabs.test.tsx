// @vitest-environment jsdom
//
// U1 — навигация по роли: 4 ежедневных раздела в нижней панели, лист «Ещё»
// без повтора вкладок (аккаунт, язык и «Выйти» сверху), сворачиваемые редкие
// группы бокового меню и разные иконки у всех разделов.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ usePathname: () => "/poisk" }));
vi.mock("@/app/login/actions", () => ({ logoutSession: vi.fn() }));
vi.mock("@/lib/i18n/actions", () => ({ setLocale: vi.fn() }));

import BottomTabBar from "@/components/BottomTabBar";
import Nav from "@/components/Nav";
import {
  NAV_ITEMS,
  bottomTabItems,
  groupedNavItems,
  homeItem,
  moreSheetGroups,
} from "@/components/nav-items";
import {
  ROLE_TABS,
  bottomTabHrefs,
  navGroupOpen,
  navGroupOpenByDefault,
} from "@/lib/nav-tabs";
import { LocaleProvider } from "@/lib/i18n/client";
import { capabilitiesFor, type Role } from "@/lib/permissions";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const caps = (role: Role) => capabilitiesFor(role, { canSeePurchasePrice: false });
const tabs = (role: Role) => bottomTabItems(caps(role), "ru", role).map((i) => i.href);

describe("нижняя панель по роли", () => {
  it("складчик: Отгрузки · Приёмка · Поиск · Разбить", () => {
    expect(tabs("WAREHOUSE")).toEqual(["/otgruzki", "/priemka", "/poisk", "/razbit"]);
  });

  it("зав. складом — как складчик", () => {
    expect(tabs("WAREHOUSE_LEAD")).toEqual(tabs("WAREHOUSE"));
  });

  it("менеджер: Поиск · Продажа · Бронь · Клиенты", () => {
    expect(tabs("MANAGER")).toEqual(["/poisk", "/prodazha", "/bron", "/klienty"]);
  });

  it("владелец: Сводка · Продажа · Должники · Поиск", () => {
    expect(tabs("OWNER")).toEqual(["/svodka", "/prodazha", "/dolzhniki", "/poisk"]);
  });

  it("партнёр: Каталог · Мои заявки (ничего складского)", () => {
    expect(tabs("PARTNER")).toEqual(["/katalog", "/moi-zayavki"]);
  });

  it("каждая вкладка роли действительно видна этой роли", () => {
    for (const role of Object.keys(ROLE_TABS) as Role[]) {
      expect(tabs(role)).toEqual([...ROLE_TABS[role]]);
    }
  });

  it("недоступный раздел роли заменяется добором, без повторов", () => {
    expect(bottomTabHrefs("MANAGER", ["/poisk", "/prodazha", "/bron", "/otgruzki"])).toEqual([
      "/poisk",
      "/prodazha",
      "/bron",
      "/otgruzki",
    ]);
  });

  it("без роли — первые видимые по общему порядку, максимум 4", () => {
    const owner = caps("OWNER");
    expect(bottomTabItems(owner).map((i) => i.href)).toEqual([
      "/poisk",
      "/otgruzki",
      "/priemka",
      "/prodazha",
    ]);
    expect(bottomTabHrefs(null, [])).toEqual([]);
  });

  it("подписи по языку не меняют состав", () => {
    const owner = caps("OWNER");
    expect(bottomTabItems(owner, "uz", "OWNER").map((i) => i.short)).toEqual([
      "Hisobot",
      "Sotuv",
      "Qarzlar",
      "Qidiruv",
    ]);
  });
});

describe("лист «Ещё»", () => {
  it("не повторяет вкладки, но содержит все остальные разделы роли", () => {
    for (const role of Object.keys(ROLE_TABS) as Role[]) {
      const c = caps(role);
      const inBar = tabs(role);
      const inSheet = moreSheetGroups(c, "ru", role).flatMap((g) => g.items.map((i) => i.href));
      expect(inSheet.filter((h) => inBar.includes(h))).toEqual([]);
      const all = groupedNavItems(c).flatMap((g) => g.items.map((i) => i.href));
      expect([...inBar, ...inSheet].sort()).toEqual([...all].sort());
    }
  });

  it("складчик: сверху аккаунт, «Выйти», язык; Главная; без вкладок панели", () => {
    render(<BottomTabBar caps={caps("WAREHOUSE")} user={{ name: "Bek", role: "WAREHOUSE" }} />);
    const bar = screen.getByRole("navigation", { name: "Основная навигация" });
    expect(within(bar).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/otgruzki",
      "/priemka",
      "/poisk",
      "/razbit",
    ]);
    fireEvent.click(within(bar).getByRole("button", { name: "Ещё" }));
    const sheet = screen.getByRole("dialog", { name: "Все разделы" });
    const text = sheet.textContent ?? "";
    expect(text.indexOf("Bek")).toBeLessThan(text.indexOf("Главная"));
    expect(text.indexOf("Выйти")).toBeLessThan(text.indexOf("Главная"));
    expect(within(sheet).getAllByRole("button", { name: "RU" })).toHaveLength(1);
    const hrefs = within(sheet).getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/");
    expect(hrefs).toContain("/shourum");
    expect(hrefs).not.toContain("/otgruzki");
    expect(hrefs).not.toContain("/poisk");
  });

  it("Esc и тап по ручке закрывают лист", () => {
    render(<BottomTabBar caps={caps("MANAGER")} user={{ name: "Ali", role: "MANAGER" }} />);
    const more = screen.getByRole("button", { name: "Ещё" });
    fireEvent.click(more);
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(more);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Закрыть" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("свайп вниз дальше порога закрывает, короткий — нет", () => {
    render(<BottomTabBar caps={caps("OWNER")} user={{ name: "Ali", role: "OWNER" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Ещё" }));
    const sheet = screen.getByRole("dialog");
    fireEvent.touchStart(sheet, { touches: [{ clientY: 100 }] });
    fireEvent.touchMove(sheet, { touches: [{ clientY: 140 }] });
    fireEvent.touchEnd(sheet);
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.touchStart(sheet, { touches: [{ clientY: 100 }] });
    fireEvent.touchMove(sheet, { touches: [{ clientY: 260 }] });
    fireEvent.touchEnd(sheet);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("партнёру строка «Главная» не нужна (его главная — каталог)", () => {
    render(<BottomTabBar caps={caps("PARTNER")} user={{ name: "Dilnoza", role: "PARTNER" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Ещё" }));
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).queryAllByRole("link")).toHaveLength(0);
    expect(within(sheet).getByText("Выйти")).toBeTruthy();
  });

  it("uz — подписи листа на узбекском", () => {
    render(
      <LocaleProvider locale="uz">
        <BottomTabBar caps={caps("WAREHOUSE")} user={{ name: "Bek", role: "WAREHOUSE" }} />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Yana" }));
    const sheet = screen.getByRole("dialog", { name: "Barcha bo‘limlar" });
    expect(within(sheet).getByText("Chiqish")).toBeTruthy();
    expect(within(sheet).getByText(homeItem("uz").label)).toBeTruthy();
    expect(within(sheet).getByText("Shourum")).toBeTruthy();
  });
});

describe("сворачиваемые группы бокового меню", () => {
  const ownerGroups = groupedNavItems(caps("OWNER"));
  const hrefsOf = (key: string) =>
    ownerGroups.find((g) => g.key === key)?.items.map((i) => i.href) ?? [];

  it("владелец: «Справочники» и «Контроль» свёрнуты, «Сводка» в «Продажах»", () => {
    expect(hrefsOf("sales")).toContain("/svodka");
    expect(navGroupOpenByDefault("directories", hrefsOf("directories"), "OWNER")).toBe(false);
    expect(navGroupOpenByDefault("control", hrefsOf("control"), "OWNER")).toBe(false);
    expect(navGroupOpenByDefault("sklad", hrefsOf("sklad"), "OWNER")).toBe(true);
  });

  it("менеджер: «Справочники» открыты — там его ежедневные «Клиенты»", () => {
    expect(navGroupOpenByDefault("directories", ["/klienty", "/obekty"], "MANAGER")).toBe(true);
  });

  it("группа с текущей страницей открыта всегда; иначе — выбор пользователя", () => {
    const base = { groupKey: "control", groupHrefs: ["/istoriya", "/accounts"], role: "OWNER" as const };
    expect(navGroupOpen({ ...base, pathname: "/accounts/bot", saved: false })).toBe(true);
    expect(navGroupOpen({ ...base, pathname: "/poisk", saved: true })).toBe(true);
    expect(navGroupOpen({ ...base, pathname: "/poisk" })).toBe(false);
  });

  it("Nav: клик по заголовку раскрывает группу и запоминает выбор", () => {
    render(<Nav caps={caps("OWNER")} user={{ name: "Ali", role: "OWNER" }} />);
    const toggle = screen.getByRole("button", { name: "Контроль" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.getElementById("onyx-nav-group-control")?.className).toContain("hidden");
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Контроль" }).getAttribute("aria-expanded")).toBe("true");
    expect(JSON.parse(localStorage.getItem("onyx-nav-groups") ?? "{}")).toEqual({ control: true });
  });

  it("серверный рендер Nav — группы по умолчанию (без localStorage)", () => {
    const html = renderToStaticMarkup(<Nav caps={caps("OWNER")} user={{ name: "Ali", role: "OWNER" }} />);
    expect(html).toContain('aria-controls="onyx-nav-group-directories"');
    expect(html).toContain('aria-expanded="false"');
  });
});

describe("иконки разделов", () => {
  it("ни одна иконка не повторяется (включая Главную)", () => {
    const icons = [...NAV_ITEMS.map((i) => i.Icon), homeItem().Icon];
    expect(new Set(icons).size).toBe(icons.length);
  });
});
