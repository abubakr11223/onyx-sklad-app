// @vitest-environment jsdom
//
// F1 — iOS-кит на Konsta UI: тема (Авто/Светлая/Тёмная до первой отрисовки),
// значки строки состояния приложения, подтверждение удаления диалогом
// (вместо confirm()), тост с «Отменить», Modal (Esc), степпер со скрытым
// полем, список iOS.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn() }) }));

import { THEME_SCRIPT, resolveDark } from "@/lib/theme";
import { statusBarStyle } from "@/components/NativeAppBridge";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import Toaster, { toast } from "@/components/ui/toast";
import Modal from "@/components/ui/Modal";
import Stepper from "@/components/ui/Stepper";
import KonstaRoot from "@/components/shell/KonstaRoot";
import { ListRow, ListSection } from "@/components/ui/List";
import { buttonClass } from "@/components/ui/Button";

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.className = "";
});

function mockSystemDark(dark: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: dark && q.includes("dark"),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

describe("тема", () => {
  it("resolveDark: авто следует системе, ручной выбор — нет", () => {
    expect(resolveDark("auto", true)).toBe(true);
    expect(resolveDark("auto", false)).toBe(false);
    expect(resolveDark("light", true)).toBe(false);
    expect(resolveDark("dark", false)).toBe(true);
  });

  it("скрипт в <head>: класс dark по системе и по выбору, выбор запоминается", () => {
    mockSystemDark(true);
    new Function(THEME_SCRIPT)();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.dataset.theme).toBe("auto");
    const set = (window as unknown as { __onyxSetTheme: (v: string) => void }).__onyxSetTheme;
    set("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem("onyx-theme")).toBe("light");
    set("auto");
    expect(localStorage.getItem("onyx-theme")).toBeNull();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("по умолчанию (система светлая) — светлая", () => {
    mockSystemDark(false);
    new Function(THEME_SCRIPT)();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("строка состояния: тёмные значки только на светлой оболочке", () => {
    expect(statusBarStyle(true, false)).toBe("LIGHT");
    expect(statusBarStyle(true, true)).toBe("DARK");
    expect(statusBarStyle(false, false)).toBe("DARK");
  });
});

describe("ConfirmSubmitButton — диалог вместо confirm()", () => {
  function setup() {
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(
      <KonstaRoot>
        <form onSubmit={onSubmit}>
          <ConfirmSubmitButton message="Удалить блок A-3?">Удалить</ConfirmSubmitButton>
        </form>
      </KonstaRoot>,
    );
    return onSubmit;
  }

  it("первое нажатие не отправляет — открывает диалог с текстом", () => {
    const onSubmit = setup();
    fireEvent.click(screen.getByRole("button", { name: "Удалить" }));
    expect(onSubmit).not.toHaveBeenCalled();
    const dlg = screen.getByRole("alertdialog");
    expect(dlg.textContent).toContain("Удалить блок A-3?");
  });

  it("«Отмена» и Esc — без отправки", () => {
    const onSubmit = setup();
    fireEvent.click(screen.getByRole("button", { name: "Удалить" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Отмена" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Удалить" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("«Подтвердить» отправляет форму этой кнопкой", () => {
    const onSubmit = setup();
    fireEvent.click(screen.getByRole("button", { name: "Удалить" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Подтвердить" }));
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("после подтверждённой отправки следующее нажатие снова спрашивает", () => {
    // Форма осталась на экране (сервер вернул ошибку): второе нажатие не должно
    // уйти без диалога — так списывали камень без подтверждения.
    const onSubmit = setup();
    fireEvent.click(screen.getByRole("button", { name: "Удалить" }));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Подтвердить" }));
    expect(onSubmit).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Удалить" }));
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });
});

describe("toast с действием", () => {
  it("кнопка «Отменить» вызывает действие и убирает тост", () => {
    render(<Toaster />);
    const undo = vi.fn();
    act(() => toast("Бронь снята", "success", { action: { label: "Отменить", onClick: undo } }));
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Бронь снята");
    fireEvent.click(within(status).getByRole("button", { name: "Отменить" }));
    expect(undo).toHaveBeenCalledOnce();
    expect(screen.queryByText("Бронь снята")).toBeNull();
  });
});

describe("Modal", () => {
  it("dialog с заголовком; Esc и тап по фону закрывают", () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Снять бронь">
        <p>Текст</p>
      </Modal>,
    );
    const dlg = screen.getByRole("dialog", { name: "Снять бронь" });
    expect(dlg.getAttribute("aria-modal")).toBe("true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(dlg.parentElement!);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("закрытый — ничего не рисует", () => {
    render(
      <Modal open={false} onClose={() => {}} title="X">
        <p>Текст</p>
      </Modal>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("Stepper", () => {
  it("− / + меняют число в пределах и скрытое поле формы", () => {
    const { container } = render(
      <KonstaRoot>
        <Stepper name="slabs" label="Плиты" defaultValue={1} min={1} max={2} />
      </KonstaRoot>,
    );
    const input = container.querySelector('input[name="slabs"]') as HTMLInputElement;
    expect(input.value).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Плиты: больше" }));
    expect(input.value).toBe("2");
    fireEvent.click(screen.getByRole("button", { name: "Плиты: больше" }));
    expect(input.value).toBe("2");
    fireEvent.click(screen.getByRole("button", { name: "Плиты: меньше" }));
    expect(input.value).toBe("1");
  });
});

describe("ListSection / ListRow", () => {
  it("секция с заголовком; строка-ссылка с шевроном и значением справа", () => {
    render(
      <ListSection id="s" title="Сегодня">
        <ListRow href="/otgruzki" title="Отгрузить" after="3" />
        <ListRow title="Телефон" after="+998" />
      </ListSection>,
    );
    const section = screen.getByRole("region", { name: "Сегодня" });
    const link = within(section).getByRole("link");
    expect(link.getAttribute("href")).toBe("/otgruzki");
    expect(link.textContent).toContain("3");
    expect(link.querySelector("svg")).not.toBeNull();
    expect(within(section).getAllByRole("listitem")).toHaveLength(2);
  });

  it("buttonClass — заливка мёдом с тёмным текстом, без z-10 Konsta", () => {
    const c = buttonClass("primary", "lg");
    expect(c).toContain("bg-honey");
    expect(c).toContain("text-on-gold");
    expect(c).toContain("min-h-13");
    expect(c).not.toContain("z-10");
  });
});
