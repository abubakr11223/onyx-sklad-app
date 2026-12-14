// @vitest-environment jsdom
//
// W3 i18n (склад, часть A): приёмка, разбить, карта склада, фотозапросы,
// история, печать QR. Узбекский язык — по locale; без него — русский, как
// раньше (старые тесты проверяют русские тексты без изменений).
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/app/razbit/photo-actions", () => ({ outlinePiecePhoto: vi.fn() }));

import { LocaleProvider } from "@/lib/i18n/client";
import AreaHint from "@/app/priemka/AreaHint";
import PiecePhoto, { EMPTY_PHOTO } from "@/app/razbit/PiecePhoto";
import { validateIntake, type IntakeInput } from "@/lib/validators/intake";
import { parseLocationRow } from "@/lib/batch-edit";
import {
  breakCauseLabel,
  canBreak,
  parseBreakCause,
  parsePieceRow,
} from "@/lib/breaking";
import {
  actionLabelRu,
  describeHistoryEntry,
  entityLabelRu,
  formatFieldChange,
  formatHistoryQty,
} from "@/lib/history-labels";
import { formatGabarit } from "@/lib/dimensions";
import { formatLocation, validateLocationEdit } from "@/lib/locations";
import { patternStatusLabel } from "@/lib/pattern-status";
import { formatQrLabel } from "@/lib/qr";
import { formatQtyParts } from "@/lib/list-summary";
import { parseBulkCloseForm } from "@/app/fotozapros/bulk-close";
import karta from "@/i18n/karta";
import qrPrint from "@/i18n/qr-print";
import fotozapros from "@/i18n/fotozapros";
import istoriya from "@/i18n/istoriya";

afterEach(cleanup);

const CYRILLIC = /[А-Яа-яЁё]/;

function intakeInput(over: Partial<IntakeInput> = {}): IntakeInput {
  return {
    stoneTypeId: "",
    newStoneType: false,
    newName: "",
    newRockType: "",
    newColor: "",
    newDescription: "",
    newBasePrice: "",
    slabsTotal: "",
    areaTotalM2: "",
    arrivedAt: "",
    lengthMm: "",
    widthMm: "",
    thicknessMm: "",
    supplierNote: "",
    patternsEnabled: false,
    patterns: [],
    locations: [],
    ...over,
  } as IntakeInput;
}

describe("приёмка (priemka)", () => {
  it("validateIntake: ru по умолчанию, uz по locale", () => {
    const ru = validateIntake(intakeInput());
    const uz = validateIntake(intakeInput(), "uz");
    expect(ru.ok).toBe(false);
    expect(uz.ok).toBe(false);
    if (ru.ok || uz.ok) return;
    expect(ru.errors.stoneTypeId).toBe("Выберите вид камня из списка");
    expect(uz.errors.stoneTypeId).toBe("Ro‘yxatdan tosh turini tanlang");
    expect(uz.errors.locations).toBe("Kamida bitta joy qo‘shing");
    for (const msg of Object.values(uz.errors)) expect(msg).not.toMatch(CYRILLIC);
  });

  it("parseLocationRow (правка партии) — uz", () => {
    const r = parseLocationRow({ block: "", landmark: "", slabsHere: "", areaHereM2: "" }, "uz");
    expect(r).toEqual({ ok: false, message: "Joy: blokni kiriting", field: "block" });
    const ru = parseLocationRow({ block: "", landmark: "", slabsHere: "", areaHereM2: "" });
    expect(ru).toEqual({ ok: false, message: "Локация: укажите блок", field: "block" });
  });

  it("AreaHint рисуется на узбекском внутри LocaleProvider", () => {
    render(
      <LocaleProvider locale="uz">
        <AreaHint slabs="" lengthCm="" widthCm="" manual={false} value="" onRecalc={() => {}} />
      </LocaleProvider>,
    );
    expect(screen.queryByText("Maydon o‘lchamdan hisoblanadi")).toBeNull();
    cleanup();
    render(
      <LocaleProvider locale="uz">
        <AreaHint slabs="40" lengthCm="280" widthCm="160" manual={false} value="" onRecalc={() => {}} />
      </LocaleProvider>,
    );
    const p = screen.getByText(/^Hisoblandi:/);
    expect(p.textContent).toContain("sm =");
    expect(p.textContent).toContain("m²");
    expect(p.textContent).not.toMatch(CYRILLIC);
  });

  it("AreaHint без провайдера — русский, как раньше", () => {
    render(<AreaHint slabs="40" lengthCm="280" widthCm="160" manual={false} value="" onRecalc={() => {}} />);
    expect(screen.getByText("Посчитано: 40 × 280 × 160 см = 179,20 м²")).toBeTruthy();
    expect(screen.queryByText("Площадь посчитается из размера")).toBeNull();
  });
});

describe("разбить (razbit)", () => {
  it("parseBreakCause / canBreak / parsePieceRow — uz", () => {
    expect(parseBreakCause("", null, "uz")).toEqual({
      ok: false,
      message: "Sababni ko‘rsating (siniq / kesish / …)",
    });
    expect(parseBreakCause("")).toEqual({
      ok: false,
      message: "Укажите причину (бой / распил / …)",
    });
    const sold = canBreak("SOLD", "uz");
    expect(sold.allowed).toBe(false);
    if (!sold.allowed) expect(sold.message).toBe("Plita allaqachon sotilgan — bo‘lib bo‘lmaydi");
    const row = parsePieceRow(
      {
        kind: "",
        sidesMm: "",
        boundingLengthMm: "x",
        boundingWidthMm: "",
        thicknessMm: "",
        areaM2: "",
        block: "",
        landmark: "",
      },
      "uz",
    );
    expect(row.ok).toBe(false);
    if (!row.ok) {
      expect(row.errors.kind).toBe("Tanlang: siniq yoki qoldiq");
      for (const msg of Object.values(row.errors)) expect(msg).not.toMatch(CYRILLIC);
    }
  });

  it("подпись причины по коду (код не меняется)", () => {
    expect(breakCauseLabel("MOVE_BREAK")).toBe("Бой при перемещении");
    expect(breakCauseLabel("MOVE_BREAK", "uz")).toBe("Ko‘chirishda sindi");
  });

  it("PiecePhoto — кнопка на узбекском", () => {
    render(
      <LocaleProvider locale="uz">
        <PiecePhoto index={0} value={EMPTY_PHOTO} onChange={() => {}} />
      </LocaleProvider>,
    );
    expect(screen.getByText("Suratga olish")).toBeTruthy();
    expect(screen.getByText("Galereyadan")).toBeTruthy();
  });
});

describe("склад: подписи (stock-labels)", () => {
  it("габарит, локация, количество, статус узора — uz", () => {
    expect(formatGabarit(280, 160, 2)).toBe("280×160×2 см");
    expect(formatGabarit(280, 160, 2, "uz")).toBe("280×160×2 sm");
    expect(formatLocation("A1", "3", "uz")).not.toMatch(CYRILLIC);
    expect(formatQtyParts(3, 12.5, "uz")).toContain("m²");
    expect(formatQtyParts(3, 12.5, "uz")).not.toMatch(CYRILLIC);
    expect(patternStatusLabel("SOLD", "uz")).not.toMatch(CYRILLIC);
    const bad = validateLocationEdit({ block: "", landmark: "" } as never, "uz");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(JSON.stringify(bad)).not.toMatch(CYRILLIC);
  });
});

describe("история (istoriya)", () => {
  it("действие, сущность, количество, правка поля — uz", () => {
    expect(actionLabelRu("INTAKE")).toBe("Приёмка");
    expect(actionLabelRu("INTAKE", "uz")).toBe("Qabul");
    expect(entityLabelRu("Batch", "uz")).toBe("Partiya");
    expect(formatHistoryQty(6, 24.69, "uz")).toBe("6 plita / 24,69 m²");
    expect(formatFieldChange({ field: "block", old: "A1", new: "B2" }, {}, "uz")).toContain(
      "Blok",
    );
  });

  it("describeHistoryEntry — имя камня из БД не переводится", () => {
    const d = describeHistoryEntry(
      {
        action: "INTAKE",
        entityType: "Batch",
        entityId: "b1",
        payload: { stoneName: "Мрамор", slabsTotal: 6, patternCount: 2 },
      },
      {},
      "uz",
    );
    expect(d.summary).toBe("Мрамор · 6 plita · 2 naqsh");
  });

  it("страница: счётчик правок", () => {
    expect(istoriya.uz.changes(3)).toBe("3 ta o‘zgarish");
    expect(istoriya.ru.changes(3)).toBe("3 изменения");
  });
});

describe("фотозапросы (fotozapros)", () => {
  it("parseBulkCloseForm — ошибка на узбекском", () => {
    const fd = new FormData();
    const uz = parseBulkCloseForm(fd, "uz");
    expect(uz).toEqual({ ok: false, error: fotozapros.uz.errNoConfirm });
    expect(uz.ok ? "" : uz.error).not.toMatch(CYRILLIC);
    const ru = parseBulkCloseForm(fd);
    expect(ru.ok ? "" : ru.error).toBe(fotozapros.ru.errNoConfirm);
  });
});

describe("карта склада и печать QR", () => {
  it("karta: число плит и подтверждение удаления — uz", () => {
    expect(karta.uz.slabsApprox(5)).not.toMatch(CYRILLIC);
    expect(karta.uz.deleteBlockConfirm("A1", 2)).toContain("A1");
    expect(karta.uz.title).toBe("Ombor xaritasi");
  });

  it("QR: единицы на этикетке и подписи печати — uz", () => {
    const label = formatQrLabel(
      {
        code: "S-1",
        kind: "SLAB",
        name: "Мрамор",
        rockType: "мрамор",
        color: null,
        detail: null,
        lengthCm: 280,
        widthCm: 160,
        thicknessCm: 2,
      } as never,
      "uz",
    );
    expect(label.size).toBe("280 × 160 sm");
    expect(label.thickness).toBe("2 sm");
    expect(qrPrint.uz.title).not.toMatch(CYRILLIC);
  });
});
