// @vitest-environment jsdom
//
// W3-6 — финальная зачистка перевода: остатки в общих файлах.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { leadErrorText, photoErrorText, volumeRequestErrorText } from "@/lib/flash-errors";
import { VOLUME_REQUEST_ERROR_RU } from "@/lib/partners";
import { ensureFormError } from "@/lib/form-errors";
import { staleBackupMessage } from "@/lib/backup-status";
import { snapshotCaption, type Snapshot } from "@/lib/db-snapshot";
import { formatLocation } from "@/lib/locations";
import { publicDict } from "@/lib/public-i18n";
import StoneTile from "@/components/public/StoneTile";
import type { CatalogItem } from "@/lib/catalog";
import common from "@/i18n/common";
import kamen from "@/i18n/kamen";

afterEach(cleanup);

const CYR = /[А-Яа-яЁё]/;

describe("коды ?leadErr / ?photoErr → текст на языке интерфейса", () => {
  it("leadErr: ru — прежние тексты, uz — без кириллицы", () => {
    expect(leadErrorText("denied")).toBe("Недостаточно прав.");
    expect(leadErrorText("stone")).toBe("Камень не найден.");
    expect(leadErrorText("note")).toBe(VOLUME_REQUEST_ERROR_RU.note);
    expect(leadErrorText("denied", "uz")).toBe("Ruxsat yetarli emas.");
    expect(leadErrorText("volume", "uz")).toBe(volumeRequestErrorText("volume", "uz"));
    for (const code of ["denied", "stone", "volume", "slabs", "area", "due", "site", "note", "zzz"]) {
      expect(CYR.test(leadErrorText(code, "uz"))).toBe(false);
    }
  });

  it("photoErr: коды из /poisk, незнакомый — «Ошибка»", () => {
    expect(photoErrorText("denied")).toBe("Запросить фото может только менеджер или владелец");
    expect(photoErrorText("notFound", "uz")).toBe("Partiya topilmadi");
    expect(photoErrorText("toString", "uz")).toBe(common.uz.error);
    expect(photoErrorText("Партия не найдена", "ru")).toBe(common.ru.error);
  });
});

describe("ensureFormError — запасной текст по языку", () => {
  it("ru по умолчанию, uz по locale, явный fallback сильнее", () => {
    expect(ensureFormError({ a: " " }).form).toBe("Проверьте поля формы");
    expect(ensureFormError({ a: " " }, undefined, "uz").form).toBe("Forma maydonlarini tekshiring");
    expect(ensureFormError({ a: " " }, "X", "uz").form).toBe("X");
  });

  it("сетка склада: тексты ошибок блока/ориентира", () => {
    expect(common.ru.locGridNoLandmark("A", "7")).toBe("В блоке «A» нет ориентира «7». Выберите из списка.");
    expect(common.uz.locGridNoBlock("Z")).toContain("«Z» bloki ombor xaritasida yo‘q");
  });
});

describe("резервная копия — на языке владельца", () => {
  const NOW = "2026-09-02T10:00:00.000Z";
  it("staleBackupMessage: ru прежний, uz без кириллицы", () => {
    expect(staleBackupMessage(null, NOW)).toContain("ни одной резервной копии");
    const uz = staleBackupMessage("2026-09-01T00:00:00.000Z", NOW, "uz");
    expect(uz).toContain("34 soat oldin");
    expect(CYR.test(uz)).toBe(false);
  });

  it("snapshotCaption: uz-подписи таблиц", () => {
    const snap: Snapshot = { version: 1, takenAt: "2026-08-24T21:00:00.000Z", counts: { stoneType: 3 }, rows: {} };
    expect(snapshotCaption(snap)).toContain("Виды камня: 3");
    const uz = snapshotCaption(snap, "uz");
    expect(uz).toContain("Tosh turlari: 3");
    expect(CYR.test(uz)).toBe(false);
  });
});

describe("места склада и карточка по коду", () => {
  it("formatLocation: uz — Blok / mo‘ljal", () => {
    expect(formatLocation("A", "2", "uz")).toBe("Blok A · mo‘ljal 2");
    expect(formatLocation("A", "2")).toBe("Блок A · ориентир 2");
  });

  it("блок сотрудника на /k — словарь без кириллицы в uz", () => {
    const m = kamen.uz.byCode;
    expect(m.until("01.01.2027")).toBe("01.01.2027 gacha");
    expect(kamen.ru.byCode.until("01.01.2027")).toBe("до 01.01.2027");
  });
});

describe("StoneTile — пометки сотрудника на языке страницы", () => {
  const item = {
    code: "ONX-AAAAA",
    name: "Оникс",
    rockType: "оникс",
    color: null,
    photoId: null,
    availability: "IN_STOCK",
    viewer: "staff",
    freeSlabs: 2,
    freeAreaM2: 5,
    freePieces: 1,
    sizes: [],
    thicknesses: [],
    hiddenReason: "noPhoto",
  } as unknown as CatalogItem;

  it("uz: siniq/qoldiq и короткая «Rasm yo‘q · yashirin» с пояснением в title", () => {
    render(<StoneTile item={item} t={publicDict("uz")} />);
    expect(screen.getByText(/siniq\/qoldiq: 1/)).toBeTruthy();
    const badge = screen.getByText("Rasm yo‘q · yashirin");
    expect(badge.getAttribute("title")).toBe("Rasm yo‘q — mijozlar bu toshni ko‘rmaydi");
    expect(badge.hasAttribute("aria-label")).toBe(false);
  });

  it("ru: короткая «Скрыт из каталога» с пояснением в title", () => {
    render(<StoneTile item={{ ...item, hiddenReason: "flagOff" } as CatalogItem} t={publicDict("ru")} />);
    expect(screen.getByText(/бой\/остатки: 1/)).toBeTruthy();
    const badge = screen.getByText("Скрыт из каталога");
    expect(badge.getAttribute("title")).toBe("Скрыт из каталога — клиенты этот камень не видят");
    expect(badge.hasAttribute("aria-label")).toBe(false);
  });
});
