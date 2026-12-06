// @vitest-environment jsdom
//
// M1 — офлайн в интерфейсе: полоса «нет интернета», общий отказ отправки форм
// без сети (OfflineSubmitGuard) и аппаратная «Назад» в приложении Android.

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import OfflineSubmitGuard, { shouldBlockOfflineSubmit } from "@/components/OfflineSubmitGuard";
import OfflineBanner, { isOfflineView } from "@/components/OfflineBanner";
import { backAction } from "@/components/NativeAppBridge";
import { LocaleProvider } from "@/lib/i18n/client";
import offline from "@/i18n/offline";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ replace: vi.fn() }),
}));

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => value });
}

function formStub(attrs: Record<string, string>) {
  return {
    getAttribute: (n: string) => attrs[n] ?? null,
    hasAttribute: (n: string) => n in attrs,
  };
}

afterEach(() => {
  cleanup();
  setOnline(true);
  delete document.documentElement.dataset.onyxCached;
  window.history.replaceState({}, "", "/");
});

describe("shouldBlockOfflineSubmit", () => {
  it("онлайн — никогда не мешает", () => {
    expect(shouldBlockOfflineSubmit(formStub({}), true, "/prodazha")).toBe(false);
  });
  it("офлайн: server action / POST / onSubmit-форма — стоп", () => {
    expect(shouldBlockOfflineSubmit(formStub({}), false, "/prodazha")).toBe(true);
    expect(shouldBlockOfflineSubmit(formStub({ method: "post" }), false, "/bron")).toBe(true);
    expect(shouldBlockOfflineSubmit(formStub({ action: "javascript:throw 1" }), false, "/otgruzki")).toBe(true);
  });
  it("офлайн: GET-поиск, data-offline-ok и приёмка — не трогает", () => {
    expect(shouldBlockOfflineSubmit(formStub({ method: "GET" }), false, "/poisk")).toBe(false);
    expect(shouldBlockOfflineSubmit(formStub({ "data-offline-ok": "" }), false, "/x")).toBe(false);
    expect(shouldBlockOfflineSubmit(formStub({}), false, "/priemka")).toBe(false);
    expect(shouldBlockOfflineSubmit(formStub({}), false, "/priemka/edit/1")).toBe(true);
  });
});

describe("OfflineSubmitGuard", () => {
  function setup(locale: "ru" | "uz" = "ru") {
    const action = vi.fn();
    const onToast = vi.fn();
    window.addEventListener("onyx-toast", (e) => onToast((e as CustomEvent).detail));
    render(
      <LocaleProvider locale={locale}>
        <OfflineSubmitGuard />
        <form action={action}>
          <button type="submit">Отгрузить</button>
        </form>
      </LocaleProvider>,
    );
    return { action, onToast };
  }

  it("без сети форма с server action не уходит, тост на языке интерфейса", async () => {
    setOnline(false);
    const { action, onToast } = setup("uz");
    await act(async () => {
      fireEvent.click(screen.getByText("Отгрузить"));
    });
    expect(action).not.toHaveBeenCalled();
    expect(onToast).toHaveBeenCalledWith({ msg: offline.uz.submitOffline, variant: "danger" });
  });

  it("онлайн — форма уходит как обычно", async () => {
    const { action, onToast } = setup();
    await act(async () => {
      fireEvent.click(screen.getByText("Отгрузить"));
    });
    expect(action).toHaveBeenCalledTimes(1);
    expect(onToast).not.toHaveBeenCalled();
  });

  it("onSubmit-форма (useActionState) тоже остановлена, обработчик не вызван", async () => {
    setOnline(false);
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(
      <>
        <OfflineSubmitGuard />
        <form onSubmit={onSubmit}>
          <button type="submit">Забронировать</button>
        </form>
      </>,
    );
    await act(async () => {
      fireEvent.click(screen.getByText("Забронировать"));
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("на /priemka форма сама решает (черновик приёмки)", async () => {
    setOnline(false);
    window.history.replaceState({}, "", "/priemka");
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(
      <>
        <OfflineSubmitGuard />
        <form onSubmit={onSubmit}>
          <button type="submit">Принять партию</button>
        </form>
      </>,
    );
    await act(async () => {
      fireEvent.click(screen.getByText("Принять партию"));
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe("OfflineBanner", () => {
  it("isOfflineView: офлайн или страница из сохранённых", () => {
    expect(isOfflineView(true, undefined)).toBe(false);
    expect(isOfflineView(false, undefined)).toBe(true);
    expect(isOfflineView(true, "1")).toBe(true);
  });

  it("страница из сохранённых — полоса видна (RU)", () => {
    document.documentElement.dataset.onyxCached = "1";
    render(<OfflineBanner />);
    expect(screen.getByRole("status").textContent).toBe(offline.ru.banner);
  });

  it("сеть пропала — полоса появляется (UZ), вернулась — исчезает", () => {
    render(
      <LocaleProvider locale="uz">
        <OfflineBanner />
      </LocaleProvider>,
    );
    expect(screen.queryByRole("status")).toBeNull();
    act(() => {
      setOnline(false);
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByRole("status").textContent).toBe(offline.uz.banner);
    act(() => {
      setOnline(true);
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("backAction (Android «Назад»)", () => {
  it("главная и вход — выход; есть история — назад; нет — на главную", () => {
    expect(backAction("/", true)).toBe("exit");
    expect(backAction("/login", false)).toBe("exit");
    expect(backAction("/otgruzki", true)).toBe("back");
    expect(backAction("/kamen/1", false)).toBe("home");
  });
});
