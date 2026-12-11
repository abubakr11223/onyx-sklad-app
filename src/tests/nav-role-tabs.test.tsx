// @vitest-environment jsdom
//
// F1 — навигация по центрам ролей (p1/hub-doc, src/lib/hubs.ts): вкладки
// нижней панели по роли, КАЖДЫЙ видимый роли раздел — ровно в одном центре
// (ничего не потерялось, ничего не задвоилось), «Управление» владельца — в
// листе профиля (там же язык, оформление и «Выйти»), разные иконки у всех
// разделов и центров, «Назад» и подсветка активного центра.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ usePathname: () => "/poisk" }));
vi.mock("@/app/login/actions", () => ({ logoutSession: vi.fn() }));
vi.mock("@/lib/i18n/actions", () => ({ setLocale: vi.fn() }));

import BottomTabBar from "@/components/BottomTabBar";
import Nav from "@/components/Nav";
import ProfileSheet from "@/components/shell/ProfileSheet";
import KonstaRoot from "@/components/shell/KonstaRoot";
import { HUB_ICONS } from "@/components/shell/hub-icons";
import {
  NAV_ITEMS,
  homeItem,
  hubPlacement,
  hubSectionItems,
  roleHubs,
} from "@/components/nav-items";
import {
  HUB_KEYS,
  PROFILE_HUBS,
  ROLE_HUBS,
  activeHub,
  isRootPath,
  parentHref,
  placeSections,
  tabHubs,
} from "@/lib/hubs";
import { capabilitiesFor, type Role } from "@/lib/permissions";

afterEach(cleanup);

const ROLES: Role[] = ["WAREHOUSE", "WAREHOUSE_LEAD", "MANAGER", "OWNER", "PARTNER"];
const caps = (role: Role) => capabilitiesFor(role, { canSeePurchasePrice: false });
const hubsOf = (role: Role) => roleHubs(caps(role), "ru", role);
const tabs = (role: Role) => hubsOf(role).filter((h) => h.tab);

describe("вкладки нижней панели по роли (центры)", () => {
  it("кладовщик: Сегодня · Приёмка · Отгрузка · Камни", () => {
    expect(tabs("WAREHOUSE").map((h) => h.label)).toEqual(["Сегодня", "Приёмка", "Отгрузка", "Камни"]);
    expect(tabs("WAREHOUSE").map((h) => h.href)).toEqual(["/", "/hub/priemka", "/otgruzki", "/hub/kamni"]);
  });

  it("зав. складом — как кладовщик", () => {
    expect(tabs("WAREHOUSE_LEAD").map((h) => h.href)).toEqual(tabs("WAREHOUSE").map((h) => h.href));
  });

  it("менеджер: Сегодня · Камни · Продажи · Клиенты", () => {
    expect(tabs("MANAGER").map((h) => h.label)).toEqual(["Сегодня", "Камни", "Продажи", "Клиенты"]);
  });

  it("владелец: Сегодня · Камни · Продажи · Клиенты · Отчёты; «Управление» не вкладка", () => {
    expect(tabs("OWNER").map((h) => h.label)).toEqual(["Сегодня", "Камни", "Продажи", "Клиенты", "Отчёты"]);
    const mgmt = hubsOf("OWNER").find((h) => h.key === "upravlenie");
    expect(mgmt?.tab).toBe(false);
    expect(mgmt?.sections.map((s) => s.href)).toEqual(["/accounts", "/accounts/bot", "/import", "/postavshchiki", "/tegi"]);
  });

  it("партнёр: Каталог · Мои заявки (ничего складского)", () => {
    expect(tabs("PARTNER").map((h) => [h.label, h.href])).toEqual([
      ["Каталог", "/katalog"],
      ["Мои заявки", "/moi-zayavki"],
    ]);
    const all = hubsOf("PARTNER").flatMap((h) => h.sections.map((s) => s.href));
    expect(all).not.toContain("/poisk");
    expect(all).not.toContain("/priemka");
  });

  it("порядок вкладок = ROLE_HUBS (центр без разделов не показывается)", () => {
    for (const role of ROLES) {
      const keys = tabs(role).map((h) => h.key);
      expect(keys).toEqual(ROLE_HUBS[role].filter((k) => keys.includes(k)));
      expect(keys.length).toBeGreaterThanOrEqual(2);
      expect(keys.length).toBeLessThanOrEqual(5);
    }
  });

  it("tabHubs (чистая функция) совпадает с тем, что рисует оболочка", () => {
    for (const role of ROLES) {
      const visible = hubSectionItems(caps(role)).map((s) => s.href);
      expect(tabHubs(role, visible).map((h) => h.href)).toEqual(tabs(role).map((h) => h.href));
    }
  });
});

describe("ничего не потерялось: каждый раздел — ровно в одном центре", () => {
  it("для каждой роли разделы центров = все видимые разделы, без повторов", () => {
    for (const role of ROLES) {
      const visible = hubSectionItems(caps(role)).map((s) => s.href).sort();
      const placed = hubsOf(role).flatMap((h) => h.sections.map((s) => s.href));
      expect(new Set(placed).size).toBe(placed.length);
      expect([...placed].sort()).toEqual(visible);
    }
  });

  it("неизвестный раздел не теряется — уходит в последний центр-вкладку", () => {
    const p = placeSections("MANAGER", ["/poisk", "/novyi-razdel"]);
    expect(p.flatMap((h) => h.sections)).toContain("/novyi-razdel");
    expect(p.find((h) => h.key === "klienty")?.sections).toContain("/novyi-razdel");
  });

  it("у владельца склад внутри «Камней», отгрузки — внутри «Продаж»", () => {
    const h = hubsOf("OWNER");
    const of = (href: string) => h.find((x) => x.sections.some((s) => s.href === href))?.key;
    expect(of("/priemka")).toBe("kamni");
    expect(of("/razbit")).toBe("kamni");
    expect(of("/otgruzki")).toBe("prodazhi");
    expect(of("/svodka")).toBe("otchety");
    expect(of("/istoriya")).toBe("otchety");
    expect(of("/dolzhniki")).toBe("klienty");
  });

  it("Telegram-бот — строка «Управления» только у того, кто управляет сотрудниками", () => {
    for (const role of ROLES) {
      const has = hubSectionItems(caps(role)).some((s) => s.href === "/accounts/bot");
      expect(has).toBe(caps(role).canManageAccounts);
    }
  });

  it("центры профиля — только у владельца", () => {
    expect(PROFILE_HUBS.OWNER).toEqual(["upravlenie"]);
    for (const role of ROLES.filter((r) => r !== "OWNER")) expect(PROFILE_HUBS[role]).toEqual([]);
  });
});

describe("активный центр, «Назад»", () => {
  const placement = (role: Role) => hubPlacement(hubsOf(role));

  it("подстраница раздела подсвечивает его центр", () => {
    expect(activeHub("/klienty/12", placement("MANAGER"))).toBe("klienty");
    expect(activeHub("/otgruzki/5", placement("MANAGER"))).toBe("prodazhi");
    expect(activeHub("/otgruzki/5", placement("WAREHOUSE"))).toBe("otgruzka");
    expect(activeHub("/kamen/7", placement("WAREHOUSE"))).toBe("kamni");
    expect(activeHub("/hub/kamni", placement("OWNER"))).toBe("kamni");
    expect(activeHub("/", placement("OWNER"))).toBe("today");
  });

  it("корень центра — без «Назад»; внутренняя страница — назад к разделу/центру", () => {
    const p = placement("MANAGER");
    expect(isRootPath("/", p)).toBe(true);
    expect(isRootPath("/hub/klienty", p)).toBe(true);
    expect(isRootPath("/klienty/12", p)).toBe(false);
    expect(parentHref("/klienty/12", p)).toBe("/klienty");
    expect(parentHref("/klienty", p)).toBe("/hub/klienty");
  });
});

describe("оболочка в DOM", () => {
  it("нижняя панель: ссылки центров роли, активный — aria-current", () => {
    render(
      <KonstaRoot>
        <BottomTabBar caps={caps("WAREHOUSE")} user={{ name: "Bek", role: "WAREHOUSE" }} />
      </KonstaRoot>,
    );
    const bar = screen.getByRole("navigation", { name: "Центры" });
    const links = within(bar).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/", "/hub/priemka", "/otgruzki", "/hub/kamni"]);
    // usePathname → /poisk: «Поиск» живёт в «Камнях».
    expect(within(bar).getByRole("link", { current: "page" }).textContent).toContain("Камни");
  });

  it("боковое меню: все разделы роли, текущий отмечен, профиль открывается", () => {
    const onOpen = vi.fn();
    render(
      <KonstaRoot>
        <Nav caps={caps("OWNER")} user={{ name: "Ali Karimov", role: "OWNER" }} onOpenProfile={onOpen} />
      </KonstaRoot>,
    );
    const nav = screen.getByRole("navigation", { name: "Основная навигация" });
    const hrefs = within(nav).getAllByRole("link").map((a) => a.getAttribute("href"));
    for (const s of hubSectionItems(caps("OWNER"))) expect(hrefs).toContain(s.href);
    expect(within(nav).getByRole("link", { current: "page" }).getAttribute("href")).toBe("/poisk");
    fireEvent.click(within(nav).getByRole("button", { name: /Ali Karimov/ }));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("лист профиля владельца: «Управление», язык, оформление, «Выйти»; Esc закрывает", () => {
    const onClose = vi.fn();
    render(
      <KonstaRoot>
        <ProfileSheet
          open
          onClose={onClose}
          user={{ name: "Ali", role: "OWNER" }}
          profileHubs={hubsOf("OWNER").filter((h) => !h.tab && h.key !== "today")}
        />
      </KonstaRoot>,
    );
    const sheet = screen.getByRole("dialog", { name: "Профиль" });
    expect(within(sheet).getByText("Управление")).toBeTruthy();
    const hrefs = within(sheet).getAllByRole("link").map((a) => a.getAttribute("href"));
    // T-16 — «Безопасность входа» (/profil) есть у каждого, «Управление» — у владельца.
    expect(hrefs).toEqual(["/profil", "/accounts", "/accounts/bot", "/import", "/postavshchiki", "/tegi"]);
    expect(within(sheet).getByRole("button", { name: "Выйти" })).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "RU" })).toBeTruthy();
    expect(within(sheet).getByRole("radio", { name: "Тёмная" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("лист профиля кладовщика — без «Управления»", () => {
    render(
      <ProfileSheet open onClose={() => {}} user={{ name: "Bek", role: "WAREHOUSE" }} profileHubs={[]} />,
    );
    const sheet = screen.getByRole("dialog", { name: "Профиль" });
    expect(within(sheet).queryByText("Управление")).toBeNull();
    // T-16 — только личная «Безопасность входа», никаких ссылок управления.
    expect(within(sheet).queryAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/profil"]);
    expect(within(sheet).getByRole("button", { name: "Выйти" })).toBeTruthy();
  });
});

describe("иконки", () => {
  it("ни одна иконка раздела не повторяется (включая Главную)", () => {
    const icons = [...NAV_ITEMS.map((i) => i.Icon), homeItem().Icon];
    expect(new Set(icons).size).toBe(icons.length);
  });

  it("у каждого центра своя иконка", () => {
    const icons = HUB_KEYS.map((k) => HUB_ICONS[k]);
    expect(new Set(icons).size).toBe(HUB_KEYS.length);
  });
});
