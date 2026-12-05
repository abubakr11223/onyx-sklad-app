// @vitest-environment jsdom
//
// U2-B — «Отгрузки», карточка камня /k, карта склада: проще для склада.
//
// 1) Форма «Отгрузить»: вместо голого «Choose File» — кнопки «Фото» (камера)
//    и «Галерея»; отправляется только выбранный input (у второго нет name —
//    иначе formData.get("factPhoto") взял бы пустой файл соседа). Слишком
//    большое фото не уходит молча: сообщение, экшен не вызывается.
// 2) Словарь: «3 плиты · 12,6 м²», «Ещё N задач…», без «→» в подписях.
// 3) Размеры по указателю (desk:), не по ширине (md:) — в файлах экрана.

import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ShipForm from "@/app/otgruzki/ShipForm";
import ScrollToHash from "@/app/otgruzki/ScrollToHash";
import { LocaleProvider } from "@/lib/i18n/client";
import otgruzki from "@/i18n/otgruzki";
import kamen from "@/i18n/kamen";

const MB = 1024 * 1024;

function fakeFile(name: string, size: number, type = "image/jpeg"): File {
  const f = new File(["x"], name, { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
}

function fileInputs(container: HTMLElement): HTMLInputElement[] {
  return [...container.querySelectorAll<HTMLInputElement>('input[type="file"]')];
}

beforeEach(() => {
  // jsdom: нет object URL — превью подменяем.
  Object.assign(URL, {
    createObjectURL: vi.fn(() => "blob:preview"),
    revokeObjectURL: vi.fn(),
  });
});
afterEach(() => cleanup());

describe("ShipForm — «Фото» / «Галерея» вместо «Choose File»", () => {
  it("рисует две кнопки и большую «Отгрузить»; input камеры с capture, без name", () => {
    const action = vi.fn(async () => {});
    const { container } = render(<ShipForm id="ship-1" shipmentId="s1" action={action} />);
    expect(screen.getByRole("button", { name: "Фото" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Галерея" })).toBeTruthy();
    const ship = screen.getByRole("button", { name: "Отгрузить" });
    expect(ship.getAttribute("type")).toBe("submit");
    expect(ship.className).toContain("min-h-13"); // size lg
    const [cam, gal] = fileInputs(container);
    expect(cam.getAttribute("capture")).toBe("environment");
    expect(gal.hasAttribute("capture")).toBe(false);
    expect(cam.name).toBe("");
    expect(gal.name).toBe("");
    expect(container.querySelector("form")?.id).toBe("ship-1");
    expect(screen.queryByText(/Choose File/)).toBeNull();
  });

  it("выбранное из галереи фото уходит под name=factPhoto, «Убрать» — сбрасывает", async () => {
    const action = vi.fn(async () => {});
    const { container } = render(<ShipForm id="ship-1" shipmentId="s1" action={action} />);
    const [cam, gal] = fileInputs(container);
    await act(async () => {
      fireEvent.change(gal, { target: { files: [fakeFile("a.jpg", 200 * 1024)] } });
    });
    expect(screen.getByText("Фото добавлено")).toBeTruthy();
    expect(gal.name).toBe("factPhoto");
    expect(cam.name).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Убрать" }));
    expect(screen.queryByText("Фото добавлено")).toBeNull();
    expect(gal.name).toBe("");
    expect(screen.getByRole("button", { name: "Фото" })).toBeTruthy();
  });

  it("слишком большое фото: сообщение, экшен не вызывается", async () => {
    const action = vi.fn(async () => {});
    const { container } = render(<ShipForm id="ship-1" shipmentId="s1" action={action} />);
    const [cam] = fileInputs(container);
    await act(async () => {
      fireEvent.change(cam, { target: { files: [fakeFile("big.heic", 6 * MB, "image/heic")] } });
    });
    await act(async () => {
      fireEvent.submit(container.querySelector("form")!);
    });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("6,0 МБ"));
    expect(action).not.toHaveBeenCalled();
  });

  it("на узбекском — подписи из словаря", () => {
    render(
      <LocaleProvider locale="uz">
        <ShipForm id="ship-1" shipmentId="s1" action={vi.fn(async () => {})} />
      </LocaleProvider>,
    );
    expect(screen.getByRole("button", { name: "Foto" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Galereya" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Jo‘natish" })).toBeTruthy();
  });
});

describe("ScrollToHash — «Отгрузить» с /k ведёт к карточке задачи", () => {
  it("после монтирования прокручивает к #s-<id>", () => {
    vi.useFakeTimers();
    try {
      const card = document.createElement("li");
      card.id = "s-abc";
      const scroll = vi.fn();
      card.scrollIntoView = scroll;
      document.body.appendChild(card);
      window.history.replaceState(null, "", "/otgruzki?today=0#s-abc");
      render(<ScrollToHash />);
      vi.advanceTimersByTime(100);
      expect(scroll).toHaveBeenCalledWith({ block: "start" });
      card.remove();
    } finally {
      vi.useRealTimers();
      window.history.replaceState(null, "", "/");
    }
  });
});

describe("словарь «Отгрузок» (U2-B)", () => {
  it("что выдать: полные слова и м²", () => {
    expect(otgruzki.ru.qtyFull(3, 12.6)).toBe("3 плиты · 12,6 м²");
    expect(otgruzki.ru.qtyFull(1, null)).toBe("1 плита");
    expect(otgruzki.ru.qtyFull(5, null)).toBe("5 плит");
    expect(otgruzki.ru.qtyFull(null, null)).toBe("");
    expect(otgruzki.uz.qtyFull(3, 12.6)).toBe("3 plita · 12,6 m²");
  });

  it("строка «ещё на другие дни» и подписи без «→»", () => {
    expect(otgruzki.ru.otherDays(1)).toBe("Ещё 1 задача на другие дни или без даты.");
    expect(otgruzki.ru.otherDays(5)).toBe("Ещё 5 задач на другие дни или без даты.");
    expect(otgruzki.uz.otherDays(2)).toContain("2 ta");
    expect(otgruzki.ru.waybill).toBe("Накладная");
    expect(otgruzki.uz.waybill).not.toContain("→");
  });

  it("кнопки роли на /k есть в обоих языках", () => {
    for (const l of ["ru", "uz"] as const) {
      const b = kamen[l].byCode;
      expect([b.ship, b.split, b.move, b.requestPhoto].every((s) => s.length > 0)).toBe(true);
    }
    expect(kamen.ru.byCode.split).toBe("Разбить");
  });
});

describe("экран: размеры по указателю, без монограммы", () => {
  const src = (rel: string) => readFileSync(path.resolve(__dirname, "..", rel), "utf8");

  it("в «Отгрузках», накладной, /k и карточке вида нет md:-ступенек размера", () => {
    for (const f of [
      "app/otgruzki/page.tsx",
      "app/otgruzki/[id]/page.tsx",
      "app/k/[code]/page.tsx",
      "app/kamen/[id]/page.tsx",
    ]) {
      expect(src(f), f).not.toMatch(/md:(min-h|text-sm|text-xs)/);
    }
  });

  it("«Отгрузки»: фильтр за одной кнопкой, без голого file-input", () => {
    const page = src("app/otgruzki/page.tsx");
    expect(page).toContain("<details");
    expect(page).toContain("{t.filter}");
    expect(page).not.toContain('type="file"');
    expect(page).toContain("<ShipForm");
  });

  it("/k: заглушка фото — без буквы-монограммы", () => {
    expect(src("app/k/[code]/page.tsx")).not.toContain("charAt(0)");
  });
});
