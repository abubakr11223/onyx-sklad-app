// QA /otgruzki — регрессии:
// 1) «Отгрузить часть»: «1,5» плит, «-1»/«abc» м² отгружали ВЕСЬ остаток
//    (Number() → NaN, домен считал NaN «пустым полем»). Теперь — ошибка.
// 3) Смена только способа отгрузки стирала плановую дату: поля даты/времени
//    формы были без defaultValue, а пустая дата = «снять дату».
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const confirmShipment = vi.fn();
const shipmentFindFirst = vi.fn();
const shipmentUpdate = vi.fn();
const auditCreate = vi.fn();
const lineFindMany = vi.fn();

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
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/session", () => ({
  getCapabilities: async () => ({
    canConfirmShipment: true,
    canSell: true,
    canSeeAllClients: true,
  }),
  currentActorId: async () => "u1",
}));
vi.mock("@/lib/i18n/server", () => ({ getLocale: async () => "ru" }));
vi.mock("@/lib/db", () => ({
  db: {
    shipment: {
      findFirst: (...a: unknown[]) => shipmentFindFirst(...a),
      update: (...a: unknown[]) => shipmentUpdate(...a),
    },
    auditLog: { create: (...a: unknown[]) => auditCreate(...a) },
    shipmentLine: { findMany: (...a: unknown[]) => lineFindMany(...a) },
    $transaction: async (ops: unknown[]) => ops,
  },
}));
vi.mock("@/lib/shipments", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/shipments")>();
  return { ...actual, confirmShipment: (...a: unknown[]) => confirmShipment(...a) };
});
vi.mock("@/lib/shipment-photo", () => ({ attachShipmentFactPhoto: vi.fn() }));
vi.mock("@/lib/photo-blob", () => ({ putPhotoBlob: vi.fn() }));
vi.mock("@/lib/sale-returns", () => ({ acceptSaleReturn: vi.fn() }));
vi.mock("@/lib/min-stock-hook", () => ({ checkMinStockSafe: vi.fn() }));

import { confirmShipmentAction, updateShipmentPlanAction } from "@/app/otgruzki/actions";
import { tashkentDateTimeInputs } from "@/lib/datetime";
import otgruzki from "@/i18n/otgruzki";

function fd(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

async function run(action: (f: FormData) => Promise<void>, fields: Record<string, string>) {
  try {
    await action(fd(fields));
  } catch (e) {
    if (e instanceof RedirectError) return decodeURIComponent(e.url);
    throw e;
  }
  throw new Error("no redirect");
}

beforeEach(() => {
  vi.clearAllMocks();
  confirmShipment.mockResolvedValue({ status: "PARTIAL" });
});

describe("confirmShipmentAction — «Отгрузить часть»", () => {
  it.each([
    ["плиты «1,5»", { qtySlabs: "1,5" }],
    ["плиты «abc»", { qtySlabs: "abc" }],
    ["плиты «0»", { qtySlabs: "0" }],
    ["м² «-1»", { qtyAreaM2: "-1" }],
    ["м² «abc»", { qtyAreaM2: "abc" }],
    ["м² «0»", { qtyAreaM2: "0" }],
  ])("%s → ошибка, домен не вызывается", async (_l, qty) => {
    const url = await run(confirmShipmentAction, { shipmentId: "s1", ...qty });
    expect(url).toContain("err=");
    expect(url).toContain(otgruzki.ru.domain.badQty);
    expect(confirmShipment).not.toHaveBeenCalled();
  });

  it("оба поля пустые → весь остаток (null, null)", async () => {
    const url = await run(confirmShipmentAction, { shipmentId: "s1", qtySlabs: "", qtyAreaM2: "" });
    expect(url).toContain("ok=shipped");
    expect(confirmShipment).toHaveBeenCalledWith(
      expect.objectContaining({ qtySlabs: null, qtyAreaM2: null }),
    );
  });

  it("м² «1,5» → 1.5; плиты «2» → 2", async () => {
    await run(confirmShipmentAction, { shipmentId: "s1", qtySlabs: "2", qtyAreaM2: "1,5" });
    expect(confirmShipment).toHaveBeenCalledWith(
      expect.objectContaining({ qtySlabs: 2, qtyAreaM2: 1.5 }),
    );
  });
});

describe("confirmShipmentAction — «Собрать» → «Отгрузить» (allLines, правка №40)", () => {
  const line = (id: string, shipped: number) => ({
    id,
    targetType: "BATCH_VOLUME",
    qtyOrderedSlabs: 2,
    qtyOrderedAreaM2: null,
    qtyShippedSlabs: shipped,
    qtyShippedAreaM2: 0,
  });
  it("отгружает весь остаток каждой неотгруженной строки", async () => {
    lineFindMany.mockResolvedValue([line("l1", 0), line("l2", 2), line("l3", 1)]);
    const url = await run(confirmShipmentAction, { shipmentId: "s1", allLines: "1", qtySlabs: "1" });
    expect(url).toContain("ok=shipped");
    expect(confirmShipment).toHaveBeenCalledTimes(2);
    expect(confirmShipment).toHaveBeenNthCalledWith(1, expect.objectContaining({ lineId: "l1", qtySlabs: null, qtyAreaM2: null }));
    expect(confirmShipment).toHaveBeenNthCalledWith(2, expect.objectContaining({ lineId: "l3", qtySlabs: null, qtyAreaM2: null }));
  });
  it("всё уже отгружено → ошибка, домен не вызывается", async () => {
    lineFindMany.mockResolvedValue([line("l1", 2)]);
    const url = await run(confirmShipmentAction, { shipmentId: "s1", allLines: "1" });
    expect(url).toContain("err=");
    expect(confirmShipment).not.toHaveBeenCalled();
  });
});

describe("updateShipmentPlanAction — дата не стирается сменой способа", () => {
  const planned = new Date("2026-12-10T14:30:00+05:00");

  beforeEach(() => {
    shipmentFindFirst.mockResolvedValue({
      id: "s1",
      plannedAt: planned,
      plannedHasTime: true,
      deliveryMode: "DELIVERY",
    });
  });

  it("форма предзаполнена текущими датой/временем (Ташкент)", () => {
    expect(tashkentDateTimeInputs(planned, true)).toEqual({ date: "2026-12-10", time: "14:30" });
    expect(tashkentDateTimeInputs(planned, false)).toEqual({ date: "2026-12-10", time: "" });
    expect(tashkentDateTimeInputs(new Date("2026-12-10T00:00:00+05:00"), true)).toEqual({
      date: "2026-12-10",
      time: "00:00",
    });
    expect(tashkentDateTimeInputs(null, false)).toEqual({ date: "", time: "" });

    const page = readFileSync(path.resolve(__dirname, "../app/otgruzki/page.tsx"), "utf8");
    const dateInput = page.match(/name="plannedDate"[\s\S]*?\/>/)?.[0] ?? "";
    const timeInput = page.match(/name="plannedTime"[\s\S]*?\/>/)?.[0] ?? "";
    expect(dateInput).toMatch(/defaultValue=\{tashkentDateTimeInputs\(s\.plannedAt, s\.plannedHasTime\)\.date\}/);
    expect(timeInput).toMatch(/defaultValue=\{tashkentDateTimeInputs\(s\.plannedAt, s\.plannedHasTime\)\.time\}/);
  });

  it("предзаполненная дата + новый способ → дата сохраняется", async () => {
    const { date, time } = tashkentDateTimeInputs(planned, true);
    const url = await run(updateShipmentPlanAction, {
      shipmentId: "s1",
      plannedDate: date,
      plannedTime: time,
      deliveryMode: "PICKUP",
    });
    expect(url).toContain("ok=plan");
    expect(shipmentUpdate.mock.calls[0][0].data).toEqual({
      plannedAt: planned,
      plannedHasTime: true,
      deliveryMode: "PICKUP",
    });
  });

  it("поля даты нет в запросе → дата не трогается", async () => {
    await run(updateShipmentPlanAction, { shipmentId: "s1", deliveryMode: "PICKUP" });
    expect(shipmentUpdate.mock.calls[0][0].data).toEqual({
      plannedAt: planned,
      plannedHasTime: true,
      deliveryMode: "PICKUP",
    });
  });

  it("поле даты очищено намеренно → дата снимается", async () => {
    await run(updateShipmentPlanAction, {
      shipmentId: "s1",
      plannedDate: "",
      plannedTime: "",
      deliveryMode: "PICKUP",
    });
    expect(shipmentUpdate.mock.calls[0][0].data).toEqual({
      plannedAt: null,
      plannedHasTime: false,
      deliveryMode: "PICKUP",
    });
  });
});
