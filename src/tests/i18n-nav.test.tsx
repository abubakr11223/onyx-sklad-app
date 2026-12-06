// @vitest-environment jsdom
//
// Оболочка на узбекском (F1): центры, разделы, боковое меню, нижняя панель и
// лист профиля берут подписи из src/i18n/nav.ts и src/i18n/hubs.ts по языку
// LocaleProvider; без провайдера — русский.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ usePathname: () => "/otgruzki" }));
vi.mock("@/app/login/actions", () => ({ logoutSession: vi.fn() }));
vi.mock("@/lib/i18n/actions", () => ({ setLocale: vi.fn() }));

import Nav from "@/components/Nav";
import BottomTabBar from "@/components/BottomTabBar";
import ProfileSheet from "@/components/shell/ProfileSheet";
import KonstaRoot from "@/components/shell/KonstaRoot";
import { LocaleProvider } from "@/lib/i18n/client";
import { capabilitiesFor } from "@/lib/permissions";
import { roleHubs, visibleNavItems } from "@/components/nav-items";
import hubsDict from "@/i18n/hubs";
import { HUB_KEYS } from "@/lib/hubs";

afterEach(cleanup);

const owner = capabilitiesFor("OWNER", { canSeePurchasePrice: true });
const user = { name: "Ali", role: "OWNER" as const };

describe("центры и разделы по языку", () => {
  it("по умолчанию — русские подписи", () => {
    expect(visibleNavItems(owner).map((i) => i.label)).toContain("Отгрузки");
    expect(roleHubs(owner, "ru", "OWNER").map((h) => h.label)).toEqual([
      "Сегодня",
      "Камни",
      "Продажи",
      "Клиенты",
      "Отчёты",
      "Управление",
    ]);
  });

  it("uz — подписи по глоссарию, тот же состав и порядок", () => {
    const labels = visibleNavItems(owner, "uz").map((i) => i.label);
    expect(labels).toEqual(expect.arrayContaining(["Jo‘natmalar", "Qabul", "Ombor xaritasi", "Qarzdorlar"]));
    expect(roleHubs(owner, "uz", "OWNER").map((h) => h.label)).toEqual([
      "Bugun",
      "Toshlar",
      "Sotuvlar",
      "Mijozlar",
      "Hisobotlar",
      "Boshqaruv",
    ]);
    expect(roleHubs(owner, "uz", "OWNER").map((h) => h.href)).toEqual(
      roleHubs(owner, "ru", "OWNER").map((h) => h.href),
    );
  });

  it("у каждого центра есть подпись на обоих языках, и они различаются там, где должны", () => {
    for (const k of HUB_KEYS) {
      expect(hubsDict.ru.hubs[k].label.length).toBeGreaterThan(0);
      expect(hubsDict.uz.hubs[k].label.length).toBeGreaterThan(0);
    }
    expect(hubsDict.uz.hubs.today.label).not.toBe(hubsDict.ru.hubs.today.label);
  });
});

describe("Nav / BottomTabBar / профиль на узбекском", () => {
  it("Nav: центры, разделы, роль", () => {
    render(
      <LocaleProvider locale="uz">
        <KonstaRoot>
          <Nav caps={owner} user={user} />
        </KonstaRoot>
      </LocaleProvider>,
    );
    const nav = screen.getByRole("navigation", { name: "Asosiy navigatsiya" });
    expect(within(nav).getByText("Jo‘natmalar")).toBeTruthy();
    expect(within(nav).getByText("Toshlar")).toBeTruthy();
    expect(within(nav).getByText("Egasi")).toBeTruthy();
    expect(screen.queryByText("Отгрузки")).toBeNull();
    // /otgruzki у владельца — внутри «Sotuvlar»; строка отмечена.
    expect(within(nav).getByRole("link", { current: "page" }).textContent).toContain("Jo‘natmalar");
  });

  it("Nav без провайдера — русский", () => {
    render(<Nav caps={owner} user={user} />);
    expect(screen.getByRole("navigation", { name: "Основная навигация" })).toBeTruthy();
    expect(screen.getByText("Отгрузки")).toBeTruthy();
    expect(screen.getByText("Владелец")).toBeTruthy();
  });

  it("BottomTabBar: подписи центров по-узбекски", () => {
    render(
      <LocaleProvider locale="uz">
        <KonstaRoot>
          <BottomTabBar caps={owner} user={user} />
        </KonstaRoot>
      </LocaleProvider>,
    );
    const bar = screen.getByRole("navigation", { name: "Markazlar" });
    expect(within(bar).getAllByRole("link").map((a) => a.textContent)).toEqual([
      "Bugun",
      "Toshlar",
      "Sotuvlar",
      "Mijozlar",
      "Hisobotlar",
    ]);
  });

  it("лист профиля: «Chiqish», «Ko‘rinish», UZ отмечен", () => {
    render(
      <LocaleProvider locale="uz">
        <ProfileSheet open onClose={() => {}} user={user} profileHubs={[]} />
      </LocaleProvider>,
    );
    const sheet = screen.getByRole("dialog", { name: "Profil" });
    expect(within(sheet).getByText("Chiqish")).toBeTruthy();
    expect(within(sheet).getByText("Ko‘rinish")).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "UZ" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(sheet).getByRole("radio", { name: "Avto" })).toBeTruthy();
  });
});
