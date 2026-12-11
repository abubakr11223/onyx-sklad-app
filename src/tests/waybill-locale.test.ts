// Накладная на языке КЛИЕНТА (решение владельца): по умолчанию — Client.locale,
// ?lang=ru|uz — вручную, мусор в ?lang — как без него, нет клиента — русский.
// Документ на узбекском не содержит кириллицы, кроме данных из БД.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadShipmentDocument } from "@/lib/shipments";
import {
  buildWaybillView,
  loadWaybillClientLocale,
  localizeGabarit,
  localizeLineWhat,
  resolveWaybillLocale,
  type WaybillView,
} from "@/app/otgruzki/[id]/waybill-view";

const shipmentFindFirst = vi.fn();
const auditFindFirst = vi.fn();
const db = {
  shipment: { findFirst: (...a: unknown[]) => shipmentFindFirst(...a) },
  auditLog: {
    findFirst: (...a: unknown[]) => auditFindFirst(...a),
    findMany: async (...a: unknown[]) => {
      const row = await auditFindFirst(...a);
      return row ? [row] : [];
    },
  },
} as unknown as Parameters<typeof loadShipmentDocument>[0];

const CYR = /[Ѐ-ӿ]/;

beforeEach(() => {
  vi.clearAllMocks();
  auditFindFirst.mockResolvedValue(null);
});

describe("resolveWaybillLocale", () => {
  it("по умолчанию — язык клиента", () => {
    expect(resolveWaybillLocale(undefined, "uz")).toBe("uz");
    expect(resolveWaybillLocale(undefined, "ru")).toBe("ru");
  });
  it("?lang перекрывает язык клиента", () => {
    expect(resolveWaybillLocale("ru", "uz")).toBe("ru");
    expect(resolveWaybillLocale("uz", "ru")).toBe("uz");
    expect(resolveWaybillLocale(["uz", "ru"], "ru")).toBe("uz");
  });
  it("мусор в ?lang — как без него", () => {
    for (const bad of ["en", "UZ", "", "uz;drop", "../"]) {
      expect(resolveWaybillLocale(bad, "uz")).toBe("uz");
      expect(resolveWaybillLocale(bad, null)).toBe("ru");
    }
  });
  it("нет клиента — русский", () => {
    expect(resolveWaybillLocale(undefined, null)).toBe("ru");
    expect(resolveWaybillLocale(undefined, undefined)).toBe("ru");
    expect(resolveWaybillLocale(undefined, "xx")).toBe("ru");
  });
});

describe("loadWaybillClientLocale", () => {
  it("язык клиента отгрузки; менеджер — запрос сужен до своих", async () => {
    shipmentFindFirst.mockResolvedValue({ client: { locale: "uz" }, sample: null });
    await expect(
      loadWaybillClientLocale(db, { shipmentId: "s1", canSeeAll: false, actorId: "mgr-A" }),
    ).resolves.toBe("uz");
    expect(shipmentFindFirst.mock.calls[0][0].where).toEqual({ id: "s1", managerId: "mgr-A" });
  });
  it("образец — язык клиента образца", async () => {
    shipmentFindFirst.mockResolvedValue({ client: null, sample: { client: { locale: "uz" } } });
    await expect(
      loadWaybillClientLocale(db, { shipmentId: "s1", canSeeAll: true, actorId: null }),
    ).resolves.toBe("uz");
    expect(shipmentFindFirst.mock.calls[0][0].where).toEqual({ id: "s1" });
  });
  it("нет клиента / чужая отгрузка — null (= русский)", async () => {
    shipmentFindFirst.mockResolvedValue({ client: null, sample: null });
    await expect(
      loadWaybillClientLocale(db, { shipmentId: "s1", canSeeAll: true, actorId: null }),
    ).resolves.toBeNull();
    shipmentFindFirst.mockResolvedValue(null);
    await expect(
      loadWaybillClientLocale(db, { shipmentId: "s1", canSeeAll: false, actorId: "mgr-B" }),
    ).resolves.toBeNull();
  });
});

describe("подписи строки из lib/shipments", () => {
  it("бой / остаток / узор / объём — на языке документа; подпись плиты — как есть", () => {
    expect(localizeLineWhat("бой", "uz")).toBe("siniq");
    expect(localizeLineWhat("остаток", "uz")).toBe("qoldiq");
    expect(localizeLineWhat("объём из партии", "uz")).toBe("partiyadan hajm");
    expect(localizeLineWhat("узор «Golden»", "uz")).toBe("naqsh «Golden»");
    expect(localizeLineWhat("узор «Golden»", "ru")).toBe("узор «Golden»");
    expect(localizeLineWhat("P-12", "uz")).toBe("P-12");
  });
  it("размер: см → sm, «толщина не указана» → узбекский", () => {
    expect(localizeGabarit("118×64×1,8 см", "uz")).toBe("118×64×1,8 sm");
    expect(localizeGabarit("118×64 см · толщина не указана", "uz")).toBe(
      "118×64 sm · qalinlik ko‘rsatilmagan",
    );
    expect(localizeGabarit("118×64×1,8 см", "ru")).toBe("118×64×1,8 см");
  });
});

// Отгрузка со всеми видами строк. Данные БД (камни, коды, места, имена) —
// латиницей, чтобы любая кириллица в узбекском документе была нашей ошибкой.
function shipment() {
  return {
    id: "cmshipment0001abcd",
    kind: "SALE",
    note: "call 1h before",
    createdAt: new Date("2026-08-12T05:00:00Z"),
    completedAt: null,
    cancelledAt: new Date("2026-08-13T05:00:00Z"),
    plannedAt: new Date("2026-08-14T05:00:00Z"),
    plannedHasTime: true,
    deliveryMode: "DELIVERY",
    manager: { name: "Manager A" },
    client: { name: "Ahmad" },
    site: { name: "Villa", address: "Chilonzor 1" },
    saleRecord: { customerName: "Ahmad" },
    sample: null,
    lines: [
      {
        targetType: "SLAB",
        qtyOrderedSlabs: 2,
        qtyOrderedAreaM2: null,
        qtyShippedSlabs: 1,
        qtyShippedAreaM2: "0",
        locationSnapshot: "B1 · 2",
        slab: {
          label: "S-1",
          lengthMm: 275,
          widthMm: 185,
          thicknessMm: "1.8",
          code: "ONX-S1",
          stoneType: { name: "Travertine" },
        },
        piece: null,
        batch: null,
        batchPattern: null,
      },
      {
        targetType: "PIECE",
        qtyOrderedSlabs: 1,
        qtyOrderedAreaM2: null,
        qtyShippedSlabs: 0,
        qtyShippedAreaM2: "0",
        locationSnapshot: null,
        slab: null,
        piece: {
          kind: "BROKEN",
          boundingLengthMm: 100,
          boundingWidthMm: 50,
          thicknessMm: "2",
          code: "ONX-P1",
          stoneType: { name: "Onyx Honey" },
        },
        batch: null,
        batchPattern: null,
      },
      {
        targetType: "PATTERN_VOLUME",
        qtyOrderedSlabs: null,
        qtyOrderedAreaM2: "3.5",
        qtyShippedSlabs: 0,
        qtyShippedAreaM2: "1.25",
        locationSnapshot: null,
        slab: null,
        piece: null,
        batch: {
          lengthMm: 280,
          widthMm: 160,
          thicknessMm: null,
          code: "ONX-B1",
          stoneType: { name: "Marble" },
        },
        batchPattern: {
          description: "Golden",
          lengthMm: 280,
          widthMm: 160,
          thicknessMm: null,
          code: "ONX-BP1",
        },
      },
      {
        targetType: "BATCH_VOLUME",
        qtyOrderedSlabs: 3,
        qtyOrderedAreaM2: "2",
        qtyShippedSlabs: 1,
        qtyShippedAreaM2: "0.5",
        locationSnapshot: null,
        slab: null,
        piece: null,
        batch: {
          lengthMm: 280,
          widthMm: 160,
          thicknessMm: "2",
          code: "ONX-B1",
          stoneType: { name: "Marble" },
        },
        batchPattern: null,
      },
    ],
  };
}

/** Все строки вида, кроме данных из БД. */
function ownStrings(v: WaybillView): string[] {
  const out: string[] = [
    v.company,
    v.titlePrefix,
    v.dated,
    v.kindLabel,
    ...(v.cancelled ? [v.cancelled] : []),
    ...Object.values(v.columns),
    v.total.label,
    v.total.qty,
    v.total.area,
    ...(v.comment ? [v.comment.label] : []),
  ];
  for (const m of v.meta) {
    out.push(m.label);
    // Значения-справочники (способ получения, даты) — наши; имена — из БД.
    if (!["Ahmad", "Villa", "Manager A"].includes(m.value)) out.push(m.value);
    if (m.note && m.note.text !== "Chilonzor 1") out.push(m.note.text);
  }
  for (const l of v.lines) {
    out.push(l.what, l.qty, l.area, ...(l.gabarit ? [l.gabarit] : []), ...(l.partial ? [l.partial] : []));
  }
  for (const s of v.signatures) out.push(s.who, s.signature, s.fullName, s.date);
  return out;
}

describe("buildWaybillView — весь документ на языке документа", () => {
  it("uz: узбекские заголовки, колонки, итог, подписи; без кириллицы", async () => {
    shipmentFindFirst.mockResolvedValue(shipment());
    const doc = (await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: true,
      actorId: null,
    }))!;
    const v = buildWaybillView(doc, "uz");

    expect(v.titlePrefix).toBe("Yuk xati №");
    expect(v.kindLabel).toBe("Sotuv");
    expect(v.cancelled).toBe("Jo‘natma bekor qilingan");
    expect(v.columns).toMatchObject({ name: "Nomi", size: "O‘lcham", qty: "Dona", area: "m²" });
    expect(v.total.label).toBe("Jami");
    expect(v.signatures.map((s) => s.who)).toEqual(["Topshirdi", "Qabul qildi"]);
    expect(v.meta.map((m) => m.label)).toEqual([
      "Qabul qiluvchi",
      "Obyekt",
      "Olish usuli",
      "Jo‘natish sanasi",
      "Menejer",
    ]);
    expect(v.meta.find((m) => m.label === "Olish usuli")?.value).toBe("Obyektga yetkazib berish");
    expect(v.lines.map((l) => l.what)).toEqual(["S-1", "siniq", "naqsh «Golden»", "partiyadan hajm"]);
    expect(v.lines[0].gabarit).toMatch(/ sm$/);
    expect(v.lines[2].gabarit).toContain("qalinlik ko‘rsatilmagan");
    expect(v.lines[0].partial).toBeNull();
    expect(v.lines[2].partial).toBe("jo‘natildi: 1,25 m²");
    expect(v.lines[3].partial).toBe("jo‘natildi: 1 plita, 0,50 m²");

    const own = ownStrings(v);
    expect(own.filter((s) => CYR.test(s))).toEqual([]);
    // И целиком: при латинских данных БД во всём документе нет кириллицы.
    expect(CYR.test(JSON.stringify(v))).toBe(false);
  });

  it("ru: документ как раньше", async () => {
    shipmentFindFirst.mockResolvedValue(shipment());
    const doc = (await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: true,
      actorId: null,
    }))!;
    const v = buildWaybillView(doc, "ru");
    expect(v.titlePrefix).toBe("Накладная №");
    expect(v.dated).toMatch(/^от \d{2}\.\d{2}\.\d{4}$/);
    expect(v.columns).toMatchObject({ name: "Наименование", qty: "Шт", area: "м²", note: "Примечание" });
    expect(v.total.label).toBe("Итого");
    expect(v.lines.map((l) => l.what)).toEqual(["S-1", "бой", "узор «Golden»", "объём из партии"]);
    expect(v.lines[3].partial).toBe("отгружено 1 пл., 0,50 м²");
    expect(v.meta.find((m) => m.label === "Получение")?.value).toBe("Доставка на объект");
    expect(v.signatures.map((s) => s.who)).toEqual(["Отпустил", "Получил"]);
  });

  it("шоу-рум: получатель на языке документа", async () => {
    shipmentFindFirst.mockResolvedValue({ ...shipment(), kind: "SHOWROOM", client: null, cancelledAt: null });
    const doc = (await loadShipmentDocument(db, {
      shipmentId: "s1",
      canSeeAll: true,
      actorId: null,
    }))!;
    expect(buildWaybillView(doc, "uz").meta[0]).toEqual({ label: "Qabul qiluvchi", value: "Shourum" });
    expect(buildWaybillView(doc, "ru").meta[0]).toEqual({ label: "Получатель", value: "Шоу-рум" });
  });
});

import { localizeLocationSnapshot } from "@/lib/locations";

describe("накладная uz — адрес из снимка", () => {
  it("служебные слова переводятся, блок и ориентир — как записаны", () => {
    expect(localizeLocationSnapshot("Блок A1 · ориентир 3", "uz")).not.toContain("Блок");
    expect(localizeLocationSnapshot("Блок A1 · ориентир 3", "uz")).toContain("A1");
    expect(localizeLocationSnapshot("Блок A1 · ориентир 3", "uz")).toContain("3");
    expect(localizeLocationSnapshot("Блок B", "uz")).toContain("B");
    expect(localizeLocationSnapshot("Блок A1 · ориентир 3", "ru")).toBe("Блок A1 · ориентир 3");
    expect(localizeLocationSnapshot("Шоу-рум", "uz")).toBe("Шоу-рум");
  });
});
