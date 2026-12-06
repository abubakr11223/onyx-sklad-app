// W1-C — продажа по QR в шоу-руме: скан /k/<код> → «Продать» → диалог
// «Продать из шоу-рума» с этой единицей. Права (canSell), разбор ссылки,
// выбор пункта витрины, перенаправление старых ссылок /prodazha?slab=.
import { describe, expect, it } from "vitest";
import { capabilitiesFor } from "@/lib/permissions";
import { buildCardView, type CardFacts } from "@/lib/public-card";
import {
  parseShowroomSellParam,
  pickShowroomSellItem,
  showroomSellHref,
} from "@/lib/showroom-sell-link";
import { resolveSalePreselect } from "@/app/prodazha/sale-preselect";

const OPTS = { canSeePurchasePrice: false };

function showroomSlab(over: Partial<CardFacts> = {}): CardFacts {
  return {
    code: "ONX-592US",
    kind: "SLAB",
    stoneTypeId: "st1",
    ids: { stoneTypeId: "st1", batchId: "b1", batchPatternId: "p1", slabId: "s9", pieceId: null },
    name: "Травертин Classic",
    rockType: "Травертин",
    color: "бежевый",
    description: null,
    detail: "Плита №3 · Тёмные прожилки",
    size: "280 × 190 см",
    thickness: "2 см",
    photoIds: [],
    interiorPhotoIds: [],
    textures: [],
    free: { slabs: 0, areaM2: 0 },
    freePieces: 0,
    inShowroom: true,
    unitStatus: "SHOWROOM",
    staff: {
      rows: [],
      location: "Блок А · ориентир 2",
      activeReservations: 0,
      reservations: [],
      priceHintUzsM2: 450000,
      priceHintUsdM2: null,
      showroomBatchId: null,
    },
    ...over,
  };
}

describe("showroomSellHref / parseShowroomSellParam", () => {
  it("ссылка и разбор — туда и обратно", () => {
    const href = showroomSellHref("SLAB", "cmxammjdp000l7dygawhdbt4d");
    expect(href).toBe("/shourum?sell=SLAB%3Acmxammjdp000l7dygawhdbt4d");
    const sp = new URL(href, "https://x").searchParams;
    expect(parseShowroomSellParam(sp.get("sell"))).toEqual({
      targetType: "SLAB",
      unitId: "cmxammjdp000l7dygawhdbt4d",
    });
    expect(parseShowroomSellParam(["PIECE:pc1", "SLAB:s2"])).toEqual({
      targetType: "PIECE",
      unitId: "pc1",
    });
  });
  it("мусор — null", () => {
    for (const bad of [undefined, null, "", "SLAB", "SLAB:", ":s1", "BATCH:b1", "SLAB:a b", "SLAB:<x>"]) {
      expect(parseShowroomSellParam(bad as string | undefined)).toBeNull();
    }
    expect(parseShowroomSellParam("SLAB:" + "a".repeat(65))).toBeNull();
  });
});

describe("pickShowroomSellItem — диалог открывается только для камня на витрине", () => {
  const items = [
    { placementId: "pl1", targetType: "SLAB", unitId: "s1" },
    { placementId: "pl2", targetType: "PIECE", unitId: "p1" },
  ];
  it("нет параметра — обычная страница", () => {
    expect(pickShowroomSellItem(items, null, true)).toEqual({ state: "none" });
  });
  it("камень на витрине + canSell — открыть его диалог", () => {
    const r = pickShowroomSellItem(items, { targetType: "PIECE", unitId: "p1" }, true);
    expect(r).toEqual({ state: "open", item: items[1] });
  });
  it("тип должен совпасть (SLAB:p1 — не кусок p1)", () => {
    expect(pickShowroomSellItem(items, { targetType: "SLAB", unitId: "p1" }, true).state).toBe(
      "missing",
    );
  });
  it("камня на витрине уже нет (продан/возвращён) — не открывать", () => {
    expect(pickShowroomSellItem(items, { targetType: "SLAB", unitId: "gone" }, true).state).toBe(
      "missing",
    );
  });
  it("роль без canSell — не открывать даже существующий камень", () => {
    expect(pickShowroomSellItem(items, { targetType: "SLAB", unitId: "s1" }, false).state).toBe(
      "missing",
    );
  });
});

describe("карточка /k/<код> камня на витрине — кнопка «Продать» по ролям", () => {
  it("менеджер и владелец: «Продать» ведёт в продажу из шоу-рума с этой плитой", () => {
    for (const role of ["MANAGER", "OWNER"] as const) {
      const view = buildCardView(showroomSlab(), "staff", capabilitiesFor(role, OPTS));
      if (view.viewer !== "staff") throw new Error();
      expect(view.actions.sellHref).toBe(showroomSellHref("SLAB", "s9"));
      expect(view.actions.sellFromShowroom).toBe(true);
      // «В шоу-рум» для камня, который уже там, не нужен.
      expect(view.actions.showroomHref).toBeNull();
    }
  });
  it("кусок боя/остатка на витрине — PIECE:<id>", () => {
    const f = showroomSlab({
      kind: "PIECE",
      ids: { stoneTypeId: "st1", batchId: "b1", batchPatternId: null, slabId: null, pieceId: "pc7" },
    });
    const view = buildCardView(f, "staff", capabilitiesFor("MANAGER", OPTS));
    if (view.viewer !== "staff") throw new Error();
    expect(view.actions.sellHref).toBe(showroomSellHref("PIECE", "pc7"));
  });
  it("складчик (нет canSell) — кнопки продажи нет", () => {
    const view = buildCardView(showroomSlab(), "staff", capabilitiesFor("WAREHOUSE", OPTS));
    if (view.viewer !== "staff") throw new Error();
    expect(view.actions.sellHref).toBeNull();
    expect(view.actions.sellFromShowroom).toBe(false);
  });
  it("клиент без входа и партнёр — ни действий, ни цен, ни складских данных", () => {
    const client = buildCardView(showroomSlab(), "client", capabilitiesFor("PARTNER", OPTS));
    const partner = buildCardView(showroomSlab(), "partner", capabilitiesFor("PARTNER", OPTS));
    for (const v of [client, partner]) {
      expect(v.availability).toBe("IN_SHOWROOM");
      const json = JSON.stringify(v);
      for (const leak of ["actions", "shourum", "sell", "450000", "Блок", "priceHint"]) {
        expect(json).not.toContain(leak);
      }
    }
  });
  it("плита НЕ на витрине — прежняя продажа через /prodazha", () => {
    // Свободная плита: loadCardFacts даёт free = 1 плита (AVAILABLE, не «проверить»).
    const f = showroomSlab({
      unitStatus: "AVAILABLE",
      inShowroom: false,
      free: { slabs: 1, areaM2: 5.3 },
    });
    const view = buildCardView(f, "staff", capabilitiesFor("MANAGER", OPTS));
    if (view.viewer !== "staff") throw new Error();
    expect(view.actions.sellHref).toBe("/prodazha?slab=s9");
    expect(view.actions.sellFromShowroom).toBe(false);
    expect(view.actions.showroomHref).toBe(`/shourum?unit=${encodeURIComponent("SLAB:s9")}`);
  });
});

describe("/prodazha?slab= для камня на витрине", () => {
  it("SHOWROOM → reason «showroom» (страница перенаправляет в диалог шоу-рума)", () => {
    const r = resolveSalePreselect({
      canSell: true,
      actorId: "mgr1",
      kind: "SLAB",
      requestedId: "s9",
      unit: {
        id: "s9",
        status: "SHOWROOM",
        needsCheck: false,
        stoneTypeId: "st1",
        stoneName: "Травертин Classic",
        unitLabel: "Плита №3",
        activeReservationManagerId: null,
      },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("showroom");
  });
  it("без canSell — forbidden раньше любого перенаправления", () => {
    const r = resolveSalePreselect({
      canSell: false,
      actorId: "w1",
      kind: "SLAB",
      requestedId: "s9",
      unit: null,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("forbidden");
  });
});
