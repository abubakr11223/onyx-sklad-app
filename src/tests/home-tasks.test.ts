// U1-B — главная: 2–4 задачи роли со счётчиком; счётчик = список по ссылке.
// Без БД: фейковый Prisma запоминает where каждого count() — проверяем, что
// это ТО ЖЕ условие, что у целевого списка (shipmentsListWhere, leadsPageWhere,
// saleHistoryWhere, …), и что ссылки ведут на отфильтрованные списки.
import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { capabilitiesFor, type Role } from "@/lib/permissions";
import {
  homeRoleOf,
  homeTaskHref,
  homeTaskKeys,
  loadHomeTasks,
} from "@/lib/home-tasks";
import { shipmentsListWhere } from "@/lib/shipments";
import { leadsPageWhere } from "@/lib/leads";
import { filtersFromSearchParams, saleHistoryWhere } from "@/lib/sale-history";
import { NEEDS_CHECK_WHERE } from "@/lib/poisk-check";
import { overdueTasksWhere } from "@/lib/manager-tasks";

const caps = (role: Role) => capabilitiesFor(role, { canSeePurchasePrice: role === "OWNER" });

// 2026-12-05 15:00 Ташкент (UTC+5).
const NOW = new Date("2026-12-05T10:00:00.000Z");
const TODAY = "2026-12-05";

type Call = { model: string; op: string; args: unknown };

function fakeDb(opts: { counts?: Record<string, number>; fail?: string[] } = {}) {
  const calls: Call[] = [];
  const model = (name: string) => ({
    count: async (args: unknown) => {
      calls.push({ model: name, op: "count", args });
      if (opts.fail?.includes(name)) throw new Error(`boom ${name}`);
      return opts.counts?.[name] ?? 0;
    },
    findMany: async (args: unknown) => {
      calls.push({ model: name, op: "findMany", args });
      if (name === "debt") {
        return [
          {
            amount: new Prisma.Decimal("1000000"),
            repaidAmount: new Prisma.Decimal("250000"),
            currency: "UZS",
            dueDate: null,
            saleRecord: { customerName: "Алишер", customerContact: "+998 90" },
          },
          {
            amount: new Prisma.Decimal("120"),
            repaidAmount: new Prisma.Decimal("0"),
            currency: "USD",
            dueDate: null,
            saleRecord: { customerName: "Алишер", customerContact: "+998 90" },
          },
          {
            amount: new Prisma.Decimal("500000"),
            repaidAmount: null,
            currency: "UZS",
            dueDate: null,
            saleRecord: { customerName: "Бахтиёр", customerContact: null },
          },
        ];
      }
      return [];
    },
  });
  const db = {
    shipment: model("shipment"),
    photoRequest: model("photoRequest"),
    batch: model("batch"),
    slab: model("slab"),
    piece: model("piece"),
    reservation: model("reservation"),
    lead: model("lead"),
    debt: model("debt"),
    saleRecord: model("saleRecord"),
    managerTask: model("managerTask"),
  };
  return { db: db as unknown as PrismaClient, calls };
}

const whereOf = (calls: Call[], m: string) =>
  (calls.find((c) => c.model === m)?.args as { where: unknown } | undefined)?.where;

describe("homeRoleOf / homeTaskKeys", () => {
  it("роль главной — по правам; зав. складом = склад", () => {
    expect(homeRoleOf(caps("OWNER"))).toBe("owner");
    expect(homeRoleOf(caps("MANAGER"))).toBe("manager");
    expect(homeRoleOf(caps("WAREHOUSE"))).toBe("warehouse");
    expect(homeRoleOf(caps("WAREHOUSE_LEAD"))).toBe("warehouse");
    expect(homeRoleOf(caps("PARTNER"))).toBeNull();
  });

  it("2–4 плитки на роль, без «Партий» и дублей меню", () => {
    expect(homeTaskKeys("warehouse")).toEqual(["shipToday", "photos", "needsCheck"]);
    // Правка 29 — менеджер начинает с «Новые заявки» и «Ждут ответа».
    expect(homeTaskKeys("manager")).toEqual(["newLeads", "leadsAwaiting", "tasksOverdue", "reservationsExpiring"]);
    expect(homeTaskKeys("owner")).toEqual([
      "debts",
      "salesToday",
      "needsCheck",
      "reservationsExpiring",
    ]);
    expect(homeTaskKeys(null)).toEqual([]);
  });
});

describe("homeTaskHref — ссылка на отфильтрованный список", () => {
  it("каждая плитка ведёт в свой фильтр, «Требует проверки» — не в голый /poisk", () => {
    expect(homeTaskHref("shipToday", TODAY)).toBe("/otgruzki?today=1");
    expect(homeTaskHref("photos", TODAY)).toBe("/fotozapros");
    expect(homeTaskHref("needsCheck", TODAY)).toBe("/poisk?check=1");
    expect(homeTaskHref("newLeads", TODAY)).toBe("/zayavki?status=NEW");
    expect(homeTaskHref("leadsAwaiting", TODAY)).toBe("/zayavki?status=WAIT");
    expect(homeTaskHref("debts", TODAY)).toBe("/dolzhniki");
    expect(homeTaskHref("salesToday", TODAY)).toBe(
      "/prodazha?view=history&from=2026-12-05&to=2026-12-05",
    );
    expect(homeTaskHref("reservationsExpiring", TODAY)).toBe("/bron?expiring=1");
  });
});

describe("loadHomeTasks — склад", () => {
  it("отгрузки сегодня, фотозапросы, требует проверки — условия как у списков", async () => {
    const { db, calls } = fakeDb({
      counts: { shipment: 4, photoRequest: 2, batch: 1, slab: 2, piece: 3 },
    });
    const c = caps("WAREHOUSE");
    const tasks = await loadHomeTasks(db, { caps: c, actorId: "u-wh", now: NOW });

    expect(tasks.map((t) => [t.key, t.count, t.href])).toEqual([
      ["shipToday", 4, "/otgruzki?today=1"],
      ["photos", 2, "/fotozapros"],
      ["needsCheck", 6, "/poisk?check=1"],
    ]);
    // /otgruzki?today=1 строит where тем же хелпером (open + плановая дата сегодня).
    expect(whereOf(calls, "shipment")).toEqual(
      shipmentsListWhere({
        canSeeAll: true,
        actorId: "u-wh",
        tab: "open",
        filters: { today: true },
      }),
    );
    // Очередь склада: ждущие, ничьи или мои (как список /fotozapros).
    expect(whereOf(calls, "photoRequest")).toEqual({
      status: "PENDING",
      OR: [{ assigneeId: null }, { assigneeId: "u-wh" }],
    });
    for (const m of ["batch", "slab", "piece"]) {
      expect(whereOf(calls, m)).toEqual(NEEDS_CHECK_WHERE);
    }
    // Чужие данные склад не считает.
    const models = new Set(calls.map((x) => x.model));
    for (const m of ["reservation", "lead", "debt", "saleRecord"]) {
      expect(models.has(m)).toBe(false);
    }
  });
});

describe("loadHomeTasks — менеджер", () => {
  it("только СВОИ брони со сроком до конца завтра + новые заявки", async () => {
    const { db, calls } = fakeDb({ counts: { reservation: 3, lead: 5, managerTask: 2 } });
    const tasks = await loadHomeTasks(db, { caps: caps("MANAGER"), actorId: "u-m", now: NOW });

    expect(tasks.map((t) => [t.key, t.count, t.href])).toEqual([
      ["newLeads", 5, "/zayavki?status=NEW"],
      ["leadsAwaiting", 5, "/zayavki?status=WAIT"],
      ["tasksOverdue", 2, "/zadachi?tab=overdue"],
      ["reservationsExpiring", 3, "/bron?expiring=1"],
    ]);
    expect(whereOf(calls, "reservation")).toEqual({
      status: "ACTIVE",
      managerId: "u-m",
      expiresAt: { gt: NOW, lte: new Date("2026-12-06T23:59:59.999+05:00") },
    });
    // Правка 29 — счётчики = строки вида «Заявок» по умолчанию («Мои партнёры»
    // + не закреплённые): тот же where, что у списка.
    const leadWheres = calls.filter((c) => c.model === "lead").map((c) => (c.args as { where: unknown }).where);
    expect(leadWheres).toEqual([
      leadsPageWhere({ status: "NEW", cursor: null, mineScopeManagerId: "u-m" }),
      leadsPageWhere({ awaiting: true, cursor: null, mineScopeManagerId: "u-m" }),
    ]);
    // T-11 — просроченные задачи: тот же where, что вкладка «Просрочено» (свои).
    expect(whereOf(calls, "managerTask")).toEqual(
      overdueTasksWhere({ canSeeAllClients: false, actorId: "u-m" }, NOW),
    );
    expect(JSON.stringify(whereOf(calls, "managerTask"))).toContain("u-m");
    // Должники менеджеру не видны — плитки нет и запроса нет.
    expect(calls.some((x) => x.model === "debt")).toBe(false);
  });

  it("без actorId брони не считаются (не показываем чужие)", async () => {
    const { db, calls } = fakeDb();
    const tasks = await loadHomeTasks(db, { caps: caps("MANAGER"), actorId: null, now: NOW });
    expect(tasks.map((t) => t.key)).toEqual(["newLeads", "leadsAwaiting"]);
    expect(calls.some((x) => x.model === "reservation")).toBe(false);
  });
});

describe("loadHomeTasks — владелец", () => {
  it("долги по валютам (сум и $ отдельно), продажи сегодня, проверка, брони всех", async () => {
    const { db, calls } = fakeDb({ counts: { saleRecord: 7, reservation: 2, batch: 1 } });
    const tasks = await loadHomeTasks(db, { caps: caps("OWNER"), actorId: "u-o", now: NOW });

    expect(tasks.map((t) => t.key)).toEqual([
      "debts",
      "salesToday",
      "needsCheck",
      "reservationsExpiring",
    ]);
    const debts = tasks[0];
    expect(debts.count).toBe(2); // два должника
    expect(debts.money).toEqual([
      { currency: "UZS", amount: "1250000.00", count: 2 },
      { currency: "USD", amount: "120.00", count: 1 },
    ]);
    expect(tasks[1]).toMatchObject({
      count: 7,
      href: "/prodazha?view=history&from=2026-12-05&to=2026-12-05",
    });
    // Тот же where, что история продаж с from=to=сегодня (владелец — все менеджеры).
    expect(whereOf(calls, "saleRecord")).toEqual(
      saleHistoryWhere(filtersFromSearchParams({ from: TODAY, to: TODAY }, null), null),
    );
    // Брони владельца — все (без managerId).
    expect(whereOf(calls, "reservation")).not.toHaveProperty("managerId");
  });

  it("сбой одного счётчика скрывает только его плитку", async () => {
    const { db } = fakeDb({ counts: { reservation: 1 }, fail: ["saleRecord"] });
    const tasks = await loadHomeTasks(db, { caps: caps("OWNER"), actorId: "u-o", now: NOW });
    expect(tasks.map((t) => t.key)).toEqual(["debts", "needsCheck", "reservationsExpiring"]);
  });
});
