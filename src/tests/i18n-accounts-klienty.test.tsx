// @vitest-environment jsdom
//
// «Сотрудники», «Клиенты», «Объекты», вход из Telegram — на узбекском
// (namespace'ы accounts / klienty / obekty). Страницы рендерятся целиком
// (server components → HTML) с подменённой БД и сессией; язык — getLocale().
// По-русски — те же страницы без изменений.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import type { Locale } from "@/lib/i18n/locale";

let locale: Locale = "uz";
vi.mock("@/lib/i18n/server", () => ({ getLocale: async () => locale }));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("next/script", () => ({ default: () => null }));

const caps = vi.fn();
vi.mock("@/lib/session", () => ({
  getCapabilities: () => caps(),
  currentActorId: async () => "owner-1",
  getRealSessionUser: async () => ({ id: "owner-1", role: "OWNER", name: "Owner" }),
}));

vi.mock("@/app/accounts/actions", () => ({
  createAccount: vi.fn(),
  createAccountState: vi.fn(),
  deleteAccount: vi.fn(),
  reactivateAccount: vi.fn(),
  changeRole: vi.fn(),
  saveEmployeeAccess: vi.fn(),
  resetPassword: vi.fn(),
  changePhone: vi.fn(),
  changeEmail: vi.fn(),
  changeTelegramId: vi.fn(),
  unlinkTelegram: vi.fn(),
  setCanSeePurchasePrice: vi.fn(),
  setCanWriteOff: vi.fn(),
  approveTelegramRequest: vi.fn(),
  rejectTelegramRequest: vi.fn(),
}));
vi.mock("@/app/klienty/actions", () => ({ setClientLocaleAction: vi.fn() }));
vi.mock("@/app/obekty/actions", () => ({ completeSiteAction: vi.fn() }));

const users = [
  {
    id: "owner-1",
    name: "Owner",
    email: "owner@onyx.local",
    role: "OWNER",
    isActive: true,
    phone: null,
    telegramId: null,
    canSeePurchasePrice: true,
  },
  {
    id: "wh-1",
    name: "Bobur",
    email: "wh@onyx.local",
    role: "WAREHOUSE",
    isActive: true,
    phone: null,
    telegramId: null,
    canSeePurchasePrice: false,
  },
];
vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findMany: async () => users,
      findUnique: async ({ where }: { where: { id: string } }) =>
        users.find((u) => u.id === where.id) ?? null,
    },
    telegramAccessRequest: {
      findMany: async () => [
        { id: "r1", name: null, username: null, phone: null, telegramId: "1" },
      ],
    },
    client: { findMany: async () => [{ id: "cl1", name: "Ahmad" }] },
    // Правка №39 — лента истории карточки (оплаты, брони, отгрузки …).
    payment: { findMany: async () => [] },
    reservation: { findMany: async () => [] },
    shipment: { findMany: async () => [] },
    lead: { findMany: async () => [] },
    managerTask: { findMany: async () => [] },
    auditLog: { findMany: async () => [] },
  },
}));

const money = [{ currency: "UZS" as const, amount: "1500000.00", count: 1 }];
vi.mock("@/lib/clients-directory", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/clients-directory")>();
  return {
    ...real,
    listClientsDirectoryPage: async () => ({
      items: [
        {
          id: "cl1",
          name: "Ahmad",
          type: "B2B",
          kind: "COMPANY",
          email: null,
          phone: "+998901234567",
          managerId: "owner-1",
          managerName: "Owner",
          saleCount: 2,
          purchaseTotals: money,
          hasActiveDebt: true,
          activeDebtTotals: money,
        },
      ],
      nextCursor: "x",
    }),
    getClientDirectoryCard: async () => ({
      id: "cl1",
      name: "Ahmad",
      type: "B2C",
      phone: "+998901234567",
      extraContacts: null,
      comment: null,
      kind: "INDIVIDUAL",
      kindChosen: false,
      email: null,
      messengers: {},
      source: null,
      sourceNote: null,
      requisites: {},
      locale: "uz",
      managerId: "owner-1",
      managerName: "Owner",
      createdAt: new Date("2026-08-01T00:00:00Z"),
      sites: [],
      sales: [
        {
          id: "s1",
          soldAt: new Date("2026-08-02T00:00:00Z"),
          returnedAt: null,
          targetType: "SLAB",
          qtySlabs: 2,
          qtyAreaM2: "3.5",
          price: "1500000",
          currency: "UZS",
          paymentMethod: "CASH",
          siteId: null,
          siteName: null,
          managerName: "Owner",
        },
      ],
      debts: [],
      reservations: [],
      purchaseTotals: money,
      debtTotals: [],
      volume: { qtySlabs: 2, qtyAreaM2: "3.500", saleCount: 1 },
    }),
    listSitesDirectory: async () => [
      {
        id: "site1",
        name: "Villa",
        type: "RESIDENTIAL",
        status: "ACTIVE",
        address: null,
        clientId: "cl1",
        clientName: "Ahmad",
        managerId: "owner-1",
        managerName: "Owner",
        purchaseTotals: money,
        volume: { qtySlabs: 3, qtyAreaM2: "0", saleCount: 1 },
      },
    ],
  };
});
vi.mock("@/lib/samples", () => ({ listSamples: async () => [] }));
vi.mock("@/lib/collections", () => ({
  listCollections: async () => [],
  collectionPath: (c: string) => `/podborka/${c}`,
}));

import { capabilitiesFor } from "@/lib/permissions";
import { LocaleProvider } from "@/lib/i18n/client";
import { formatMoneyLineLoc, formatVolumeLine } from "@/lib/clients-directory";
import AccountsPage from "@/app/accounts/page";
import AccountCardPage from "@/app/accounts/[id]/page";
import KlientyPage from "@/app/klienty/page";
import ClientCardPage from "@/app/klienty/[id]/page";
import ObektyPage from "@/app/obekty/page";
import TgMiniApp from "@/app/tg/page";

// Intl ставит неразрывные пробелы между разрядами — для сравнения обычные.
const sp = (s: string | null) => (s ?? "").replace(/[\u00a0\u202f]/g, " ");
// Клиентские формы берут язык из LocaleProvider (в приложении его даёт layout).
const html = (el: unknown) =>
  sp(renderToStaticMarkup(<LocaleProvider locale={locale}>{el as ReactElement}</LocaleProvider>));
const CYR = /[Ѐ-ӿ]/;

beforeEach(() => {
  locale = "uz";
  caps.mockResolvedValue(capabilitiesFor("OWNER", { canSeePurchasePrice: true }));
});
afterEach(cleanup);

describe("справочники — деньги и объём по языку", () => {
  it("uz: so‘m, plita, m²; ru — как раньше", () => {
    expect(sp(formatMoneyLineLoc(money, "uz"))).toBe("1 500 000 so‘m");
    expect(sp(formatMoneyLineLoc(money))).toBe("1 500 000 сум");
    expect(formatVolumeLine({ qtySlabs: 3, qtyAreaM2: "12.5" }, "uz")).toBe("3 plita · 12,5 m²");
    expect(formatVolumeLine({ qtySlabs: 3, qtyAreaM2: "12.5" })).toBe("3 плиты · 12,5 м²");
  });
});

describe("/accounts на узбекском", () => {
  it("заголовки, формы, бейджи — узбекские; данные — как есть", async () => {
    const out = html(await AccountsPage({ searchParams: Promise.resolve({ error: "password" }) }));
    expect(out).toContain("Xodimlar");
    expect(out).toContain("Yangi akkaunt");
    expect(out).toContain("Akkaunt yaratish");
    expect(out).toContain("Kirish uchun arizalar (Telegram)");
    expect(out).toContain("Parol kamida 8 belgidan iborat bo‘lsin.");
    expect(out).toContain("Omborchi");
    expect(out).toContain("Telegram bog‘lanmagan — foto so‘rovlar kelmaydi");
    expect(CYR.test(out)).toBe(false);
  });

  it("карточка своего аккаунта — «Mening akkauntim» (U2-C: переехал из списка)", async () => {
    const out = html(
      await AccountCardPage({
        params: Promise.resolve({ id: "owner-1" }),
        searchParams: Promise.resolve({ ok: "email" }),
      }),
    );
    expect(out).toContain("Mening akkauntim");
    expect(out).toContain("Loginni saqlash");
    expect(out).toContain('name="back" value="/accounts/owner-1"');
    expect(CYR.test(out)).toBe(false);
  });

  it("карточка складчика — все действия на одном экране", async () => {
    const out = html(
      await AccountCardPage({
        params: Promise.resolve({ id: "wh-1" }),
        searchParams: Promise.resolve({}),
      }),
    );
    expect(out).toContain("Bobur");
    // Правка №41 — «Роль» и «Своя роль» — одна форма «Rol va huquqlarni saqlash».
    expect(out).toContain("Rol va huquqlarni saqlash");
    expect(out).toContain("Nozik sozlash");
    expect(out).toContain("Parol o‘rnatish");
    expect(out).toContain("Telefonni saqlash");
    expect(out).toContain("Telegram ID ni saqlash");
    expect(out).toContain("Faolsizlantirish…");
    expect(out).not.toContain("Mening akkauntim");
    expect(CYR.test(out)).toBe(false);
  });

  it("ru — прежние тексты", async () => {
    locale = "ru";
    const out = html(await AccountsPage({ searchParams: Promise.resolve({ ok: "created" }) }));
    expect(out).toContain("Сотрудники");
    expect(out).toContain("Аккаунт создан.");
    expect(out).toContain("Создать аккаунт");
  });
});

describe("/klienty на узбекском", () => {
  it("список: колонки, тип, долг в so‘m", async () => {
    const out = html(await KlientyPage({ searchParams: Promise.resolve({}) }));
    expect(out).toContain("Mijozlar");
    expect(out).toContain("Kompaniya");
    expect(out).toContain("Xaridlar");
    expect(out).toContain("1 500 000 so‘m");
    expect(out).toContain("Yana ko‘rsatish");
    expect(CYR.test(out)).toBe(false);
  });

  it("карточка: поле «Hujjatlar tili» с выбранным O‘zbekcha", async () => {
    const out = html(
      await ClientCardPage({
        params: Promise.resolve({ id: "cl1" }),
        searchParams: Promise.resolve({ ok: "locale" }),
      }),
    );
    expect(out).toContain("Hujjatlar tili");
    expect(out).toContain("Hujjatlar tili saqlandi.");
    expect(out).toMatch(/aria-pressed="true"[^>]*>O‘zbekcha</);
    expect(out).toMatch(/aria-pressed="false"[^>]*>Русский</);
    // Правка №39 — одна лента «Tarix», вкладка-фильтр «Sotuvlar» со счётчиком.
    expect(out).toContain("Tarix");
    expect(out).toMatch(/Sotuvlar<!-- -->.*1|Sotuvlar[^<]*<[^>]*>1/);
    expect(out).toContain("Plita · 2 plita · 3,5 m² · Naqd · obyektsiz");
    // Кириллица — только название языка «Русский» в переключателе.
    expect(CYR.test(out.replace("Русский", ""))).toBe(false);
  });

  it("карточка по-русски: «Язык документов»", async () => {
    locale = "ru";
    const out = html(
      await ClientCardPage({ params: Promise.resolve({ id: "cl1" }), searchParams: Promise.resolve({}) }),
    );
    expect(out).toContain("Язык документов");
    expect(out).toContain("Наличные");
  });
});

describe("/obekty на узбекском", () => {
  it("список: тип, статус, объём", async () => {
    const out = html(await ObektyPage({ searchParams: Promise.resolve({}) }));
    expect(out).toContain("Obyektlar");
    expect(out).toContain("Turar joy");
    expect(out).toContain("Faol");
    expect(out).toContain("3 plita");
    expect(CYR.test(out)).toBe(false);
  });
});

describe("/tg на узбекском", () => {
  it("вне Telegram — подсказка на узбекском", async () => {
    render(
      <LocaleProvider locale="uz">
        <TgMiniApp />
      </LocaleProvider>,
    );
    expect(await screen.findByText("Telegram orqali kirilmoqda…")).toBeTruthy();
  });
});
