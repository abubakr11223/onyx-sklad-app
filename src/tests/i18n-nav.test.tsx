// @vitest-environment jsdom
//
// Оболочка на узбекском: боковое меню и нижняя панель берут подписи из
// src/i18n/nav.ts по языку LocaleProvider; без провайдера — русский.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ usePathname: () => "/otgruzki" }));
vi.mock("@/app/login/actions", () => ({ logoutSession: vi.fn() }));
vi.mock("@/lib/i18n/actions", () => ({ setLocale: vi.fn() }));

import Nav from "@/components/Nav";
import BottomTabBar from "@/components/BottomTabBar";
import { LocaleProvider } from "@/lib/i18n/client";
import { capabilitiesFor } from "@/lib/permissions";
import { bottomTabItems, groupedNavItems, visibleNavItems } from "@/components/nav-items";

afterEach(cleanup);

const owner = capabilitiesFor("OWNER", { canSeePurchasePrice: true });
const user = { name: "Ali", role: "OWNER" as const };

describe("nav-items по языку", () => {
  it("по умолчанию — русские подписи (как раньше)", () => {
    const labels = visibleNavItems(owner).map((i) => i.label);
    expect(labels).toContain("Отгрузки");
    expect(groupedNavItems(owner).map((g) => g.title)).toEqual([
      "Склад",
      "Продажи",
      "Справочники",
      "Контроль",
    ]);
  });

  it("uz — подписи и группы по глоссарию", () => {
    const labels = visibleNavItems(owner, "uz").map((i) => i.label);
    expect(labels).toEqual(expect.arrayContaining(["Jo‘natmalar", "Qabul", "Ombor xaritasi", "Qarzdorlar"]));
    expect(groupedNavItems(owner, "uz").map((g) => g.title)).toEqual([
      "Ombor",
      "Sotuvlar",
      "Ma’lumotnomalar",
      "Nazorat",
    ]);
    // Тот же состав и порядок, меняются только подписи.
    expect(bottomTabItems(owner, "uz").map((i) => i.href)).toEqual(
      bottomTabItems(owner).map((i) => i.href),
    );
  });
});

describe("Nav / BottomTabBar на узбекском", () => {
  it("Nav: разделы, роль, «Chiqish», переключатель RU | UZ", () => {
    render(
      <LocaleProvider locale="uz">
        <Nav caps={owner} user={user} />
      </LocaleProvider>,
    );
    const nav = screen.getByRole("navigation", { name: "Asosiy navigatsiya" });
    expect(within(nav).getByText("Jo‘natmalar")).toBeTruthy();
    expect(within(nav).getByText("Ombor")).toBeTruthy();
    expect(screen.getByText("Egasi")).toBeTruthy();
    expect(screen.getByText("Chiqish")).toBeTruthy();
    expect(screen.queryByText("Отгрузки")).toBeNull();
    // Текущий язык отмечен.
    const uzButtons = screen.getAllByRole("button", { name: "UZ" });
    expect(uzButtons[0].getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("button", { name: "RU" })[0].getAttribute("aria-pressed")).toBe("false");
  });

  it("Nav без провайдера — русский", () => {
    render(<Nav caps={owner} user={user} />);
    expect(screen.getByRole("navigation", { name: "Основная навигация" })).toBeTruthy();
    expect(screen.getByText("Отгрузки")).toBeTruthy();
    expect(screen.getByText("Владелец")).toBeTruthy();
  });

  it("BottomTabBar: короткие подписи и «Yana»", () => {
    render(
      <LocaleProvider locale="uz">
        <BottomTabBar caps={owner} user={user} />
      </LocaleProvider>,
    );
    // Вкладки владельца (U1): Hisobot · Sotuv · Qarzlar · Qidiruv.
    expect(screen.getByText("Qarzlar")).toBeTruthy();
    expect(screen.getByText("Yana")).toBeTruthy();
  });
});
