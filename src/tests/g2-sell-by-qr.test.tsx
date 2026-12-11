// @vitest-environment jsdom
//
// G2 — продажа по QR в шоу-руме:
//   • jsQR-разбор кадра (iPhone Safari без BarcodeDetector);
//   • QR у владельца;
//   • ?batch= / ?pattern= в /prodazha — узор/партия выбраны сразу;
//   • карточка /k: «Продать» с узором/партией, своя бронь — продать можно,
//     чужая — строка «в брони у …», длинный список узоров свёрнут.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import QRCode from "qrcode";
import jsQR from "jsqr";

vi.mock("@/app/prodazha/actions", () => ({
  submitSale: vi.fn(),
  returnSalePartialAction: vi.fn(),
  returnSalePartialState: vi.fn(),
}));
vi.mock("@/app/prodazha/client-actions", () => ({
  searchClientsForSale: async () => ({ ok: true, clients: [] }),
  createClientForSale: vi.fn(),
  listSitesForClient: async () => ({ ok: true, sites: [] }),
  createSiteForSale: vi.fn(),
}));
vi.mock("@/app/obraztsy/actions", () => ({
  issueSampleAction: vi.fn(),
  sellSampleAction: vi.fn(),
}));

import { decodeQrPixels, scanSize } from "@/lib/qr-scan";
import { QR_ROLES } from "@/lib/hubs";
import {
  parseSaleVolumePreselectQuery,
  resolveSaleVolumePreselect,
} from "@/app/prodazha/sale-preselect";
import SaleForm, { initialStoneAndTarget, type StoneTypeGroup } from "@/app/prodazha/SaleForm";
import prodazhaDict from "@/i18n/prodazha";
import { buildCardView, type CardFacts, type StaffStockRow } from "@/lib/public-card";
import { capabilitiesFor } from "@/lib/permissions";
import { allRowsLabel, rowsSummary, sizeRange, unitNote } from "@/app/k/[code]/staff-card-text";

afterEach(cleanup);

/** QR-код → RGBA-пиксели (как кадр в canvas): модуль = `scale` px, поля 4 модуля. */
function qrPixels(text: string, scale = 6, invert = false) {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const quiet = 4;
  const side = (n + quiet * 2) * scale;
  const data = new Uint8ClampedArray(side * side * 4);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const mx = Math.floor(x / scale) - quiet;
      const my = Math.floor(y / scale) - quiet;
      const dark = mx >= 0 && my >= 0 && mx < n && my < n && qr.modules.get(my, mx) === 1;
      const v = dark !== invert ? 0 : 255;
      const i = (y * side + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return { data, side };
}

describe("G2 — jsQR-разбор кадра (без BarcodeDetector)", () => {
  it("читает ссылку с этикетки", () => {
    const { data, side } = qrPixels("https://onyx.uz/k/ONX-7K3QD");
    expect(decodeQrPixels(jsQR, data, side, side)).toBe("https://onyx.uz/k/ONX-7K3QD");
  });
  it("читает светлый код на тёмном фоне", () => {
    const { data, side } = qrPixels("ONX-7K3QD", 5, true);
    expect(decodeQrPixels(jsQR, data, side, side)).toBe("ONX-7K3QD");
  });
  it("пустой кадр и кадр без кода — null", () => {
    expect(decodeQrPixels(jsQR, new Uint8ClampedArray(0), 0, 0)).toBeNull();
    const blank = new Uint8ClampedArray(100 * 100 * 4).fill(255);
    expect(decodeQrPixels(jsQR, blank, 100, 100)).toBeNull();
  });
  it("кадр уменьшается до 640 по длинной стороне", () => {
    expect(scanSize(1920, 1080)).toEqual({ width: 640, height: 360 });
    expect(scanSize(480, 640)).toEqual({ width: 480, height: 640 });
    expect(scanSize(0, 0)).toEqual({ width: 0, height: 0 });
  });
});

describe("G2 — QR у владельца", () => {
  it("кнопка QR есть у владельца, менеджера и склада, у партнёра — нет", () => {
    expect(QR_ROLES).toEqual(expect.arrayContaining(["OWNER", "MANAGER", "WAREHOUSE", "WAREHOUSE_LEAD"]));
    expect(QR_ROLES).not.toContain("PARTNER");
  });
});

describe("G2 — /prodazha?batch= | ?pattern=", () => {
  it("разбор query: узор главнее, пусто — null", () => {
    expect(parseSaleVolumePreselectQuery({ batch: " b1 ", pattern: undefined })).toEqual({
      batchId: "b1",
      patternId: null,
    });
    expect(parseSaleVolumePreselectQuery({ batch: "", pattern: ["p1", "p2"] })).toEqual({
      batchId: null,
      patternId: "p1",
    });
  });
  it("решение: нет параметра / нет права / не найдено / найдено", () => {
    const q = { batchId: null, patternId: "p1" };
    const row = { kind: "PATTERN" as const, id: "p1", batchId: "b1", stoneTypeId: "st", stoneName: "Оникс" };
    expect(resolveSaleVolumePreselect({ canSell: true, query: { batchId: null, patternId: null }, row: null }).ok).toBe(false);
    expect(resolveSaleVolumePreselect({ canSell: false, query: q, row })).toMatchObject({ reason: "forbidden" });
    expect(resolveSaleVolumePreselect({ canSell: true, query: q, row: null })).toMatchObject({
      reason: "not_found",
      message: prodazhaDict.ru.pre.patternNotFound,
    });
    expect(
      resolveSaleVolumePreselect({ canSell: true, query: { batchId: "b9", patternId: null }, row: null, locale: "uz" }),
    ).toMatchObject({ message: prodazhaDict.uz.pre.batchNotFound });
    expect(resolveSaleVolumePreselect({ canSell: true, query: q, row })).toMatchObject({
      ok: true,
      kind: "PATTERN",
      id: "p1",
      stoneTypeId: "st",
    });
  });
});

const STONES: StoneTypeGroup[] = [
  {
    id: "st-1",
    name: "Оникс Белый",
    rockType: "оникс",
    slabs: [
      {
        id: "s-1",
        label: "Плита №1",
        status: "AVAILABLE",
        needsCheck: false,
        detail: "280×160 см",
        place: "Блок A1",
        reservedBy: null,
      },
    ],
    pieces: [],
    batches: [
      {
        id: "b-plain",
        title: "Партия от 01.10.2026",
        freeText: "свободно: 10 пл. · 50 м²",
        needsCheck: false,
        hasFree: true,
        patterns: [],
        locations: [{ id: "loc-1", label: "Блок A1 · 10 пл." }],
        myReservations: [],
      },
      {
        id: "b-pat",
        title: "Партия от 05.10.2026",
        freeText: "свободно: 6 пл. · 30 м²",
        needsCheck: false,
        hasFree: true,
        patterns: [
          { id: "p-light", description: "светлый", remainText: "свободно 4 пл.", hasFree: true, locations: [] },
          { id: "p-dark", description: "тёмный", remainText: "свободно 0", hasFree: false, locations: [] },
        ],
        locations: [],
        myReservations: [],
      },
    ],
  },
];

const f = prodazhaDict.ru.f;
const pick = (mode: "PATTERN_VOLUME" | "BATCH_VOLUME", unitId: string) => ({
  stoneTypeId: "st-1",
  mode,
  unitId,
  title: "",
  subtitle: "",
});

describe("G2 — форма продажи открывается с узором / партией", () => {
  it("узор со свободным остатком — сразу цель «узор»", () => {
    const r = initialStoneAndTarget(STONES, pick("PATTERN_VOLUME", "p-light"), f);
    expect(r.target).toMatchObject({ mode: "PATTERN_VOLUME", id: "p-light" });
    expect(r.target?.title).toBe(f.titlePattern("Оникс Белый", "светлый"));
  });
  it("однородная партия — сразу «объём из партии», место — первое", () => {
    const r = initialStoneAndTarget(STONES, pick("BATCH_VOLUME", "b-plain"), f);
    expect(r.target).toMatchObject({ mode: "BATCH_VOLUME", id: "b-plain" });
    expect(r.target?.locations?.[0]?.id).toBe("loc-1");
  });
  it("партия с узорами и узор без остатка — шаг 2 только по этой партии", () => {
    expect(initialStoneAndTarget(STONES, pick("BATCH_VOLUME", "b-pat"), f)).toMatchObject({
      target: null,
      focusBatchId: "b-pat",
    });
    expect(initialStoneAndTarget(STONES, pick("PATTERN_VOLUME", "p-dark"), f)).toMatchObject({
      target: null,
      focusBatchId: "b-pat",
    });
  });
  it("шаг 2 по партии: только она, «Все партии» возвращает остальные", () => {
    render(<SaleForm stoneTypes={STONES} initialPick={pick("BATCH_VOLUME", "b-pat")} />);
    expect(screen.getByText("светлый")).toBeTruthy();
    expect(screen.queryByText("Плита №1")).toBeNull();
    expect(screen.queryByText("Партия от 01.10.2026")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: f.allBatches }));
    expect(screen.getByText("Плита №1")).toBeTruthy();
    expect(screen.getByText("Партия от 01.10.2026")).toBeTruthy();
  });
  it("узор по QR — форма сразу на шаге «Клиент и оплата»", () => {
    render(<SaleForm stoneTypes={STONES} initialPick={pick("PATTERN_VOLUME", "p-light")} />);
    expect(screen.getByText("3. Клиент и оплата")).toBeTruthy();
  });
});

function facts(over: Partial<CardFacts> = {}): CardFacts {
  return {
    code: "ONX-AAAAA",
    kind: "SLAB",
    stoneTypeId: "st1",
    ids: { stoneTypeId: "st1", batchId: "b1", batchPatternId: "p1", slabId: "s1", pieceId: null },
    name: "Оникс",
    rockType: "оникс",
    color: null,
    description: null,
    detail: null,
    size: null,
    thickness: null,
    photoIds: [],
    interiorPhotoIds: [],
    textures: [],
    free: { slabs: 0, areaM2: 0 },
    freePieces: 0,
    inShowroom: false,
    unitStatus: "RESERVED",
    staff: {
      rows: [],
      location: null,
      activeReservations: 1,
      reservations: [],
      priceHintUzsM2: null,
      priceHintUsdM2: null,
      showroomBatchId: null,
      unitHold: null,
    },
    ...over,
  };
}
const MGR = capabilitiesFor("MANAGER", { canSeePurchasePrice: false });
const HOLD_DATE = new Date("2026-12-20T07:00:00Z");

function staffView(fc: CardFacts) {
  const v = buildCardView(fc, "staff", MGR);
  if (v.viewer !== "staff") throw new Error();
  return v;
}

describe("G2 — карточка /k: продать или почему нельзя", () => {
  it("код узора / партии — «Продать» открывает продажу с ним", () => {
    const pat = staffView(facts({ kind: "PATTERN", unitStatus: null, free: { slabs: 3, areaM2: 12 } }));
    expect(pat.actions.sellHref).toBe(`/prodazha?catalogQ=${encodeURIComponent("Оникс")}&pattern=p1`);
    const batch = staffView(
      facts({
        kind: "BATCH",
        unitStatus: null,
        free: { slabs: 3, areaM2: 12 },
        ids: { stoneTypeId: "st1", batchId: "b1", batchPatternId: null, slabId: null, pieceId: null },
      }),
    );
    expect(batch.actions.sellHref).toBe(`/prodazha?catalogQ=${encodeURIComponent("Оникс")}&batch=b1`);
  });
  it("плита под моей бронью — продать можно; строка «Ваша бронь до …»", () => {
    const base = facts();
    const v = staffView({
      ...base,
      staff: { ...base.staff!, unitHold: { managerName: "Алишер", expiresAt: HOLD_DATE, mine: true } },
    });
    expect(v.actions.sellHref).toBe("/prodazha?slab=s1");
    expect(v.actions.reserveHref).toBeNull();
    expect(unitNote(v, "ru")).toEqual({ text: "Ваша бронь до 20.12.2026.", tone: "info" });
  });
  it("плита в чужой брони — продать нельзя, одна строка с менеджером и сроком", () => {
    const base = facts();
    const v = staffView({
      ...base,
      staff: { ...base.staff!, unitHold: { managerName: "Алишер", expiresAt: HOLD_DATE, mine: false } },
    });
    expect(v.actions.sellHref).toBeNull();
    expect(unitNote(v, "ru")?.text).toBe("В брони у Алишер до 20.12.2026 — продать нельзя.");
    expect(unitNote(v, "uz")?.text).toBe("Алишер bronida, 20.12.2026 gacha — sotib bo‘lmaydi.");
  });
  it("продана / образец / проверка / партия без остатка — своя строка", () => {
    expect(unitNote(staffView(facts({ unitStatus: "SOLD" })), "ru")?.text).toBe("Уже продано.");
    expect(unitNote(staffView(facts({ unitStatus: "SAMPLE" })), "ru")?.tone).toBe("danger");
    expect(
      unitNote(staffView(facts({ unitStatus: "AVAILABLE", unitNeedsCheck: true })), "ru")?.text,
    ).toMatch(/проверки/);
    expect(
      unitNote(staffView(facts({ unitStatus: "AVAILABLE", free: { slabs: 1, areaM2: 5 } })), "ru"),
    ).toBeNull();
    expect(unitNote(staffView(facts({ kind: "BATCH", unitStatus: null })), "ru")?.text).toBe(
      "Свободного нет — всё продано или в брони.",
    );
  });
});

const row = (i: number, over: Partial<StaffStockRow> = {}): StaffStockRow => ({
  id: `p${i}`,
  batchId: "b1",
  label: `узор ${i}`,
  code: null,
  format: null,
  freeSlabs: 2,
  freeAreaM2: 9.5,
  heldSlabs: 0,
  heldAreaM2: 0,
  location: "",
  lengthCm: 200 + i * 20,
  widthCm: 150,
  ...over,
});

describe("G2 — сводка длинного списка узоров", () => {
  it("число позиций, диапазон размеров, свободно плит / м²", () => {
    const rows = [row(1), row(2), row(3), row(4)];
    expect(rowsSummary(rows, "ru")).toBe("4 позиции · 220–280 × 150 см · свободно 8 пл. / 38 м²");
    expect(rowsSummary(rows, "uz")).toBe("4 ta pozitsiya · 220–280 × 150 sm · bo‘sh 8 plita / 38 m²");
  });
  it("без размеров — без диапазона", () => {
    expect(sizeRange([row(1, { lengthCm: null })], "ru")).toBeNull();
  });
  it("«Все узоры (N)» — только узоры; есть партия — «узоры и партии»", () => {
    expect(allRowsLabel([row(1), row(2)], "ru")).toBe("Все узоры (2)");
    expect(allRowsLabel([row(1), row(2, { id: "b1" })], "ru")).toBe("Все узоры и партии (2)");
  });
});
