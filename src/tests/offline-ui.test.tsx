// @vitest-environment jsdom
//
// M1 — офлайн в интерфейсе: полоса «нет интернета», общий отказ отправки форм
// без сети (OfflineSubmitGuard) и аппаратная «Назад» в приложении Android.

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import OfflineSubmitGuard, { shouldBlockOfflineSubmit } from "@/components/OfflineSubmitGuard";
import OfflineBanner, { bannerMode, cachedCopyAction, isOfflineView } from "@/components/OfflineBanner";
import { backAction } from "@/components/NativeAppBridge";
import { LocaleProvider } from "@/lib/i18n/client";
import offline from "@/i18n/offline";

const refresh = vi.fn();
const router = { replace: vi.fn(), refresh };
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => router,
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
  delete document.documentElement.dataset.onyxCopy;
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

  it("bannerMode: нет сети / копия при живой сети / ничего", () => {
    expect(bannerMode(false, undefined)).toBe("offline");
    expect(bannerMode(false, "1")).toBe("offline");
    expect(bannerMode(true, "1")).toBe("refreshing");
    expect(bannerMode(true, undefined)).toBeNull();
  });

  it("нет сети и страница из сохранённых — полоса «нет интернета» (RU), без обновления", () => {
    setOnline(false);
    document.documentElement.dataset.onyxCopy = "1";
    refresh.mockClear();
    render(<OfflineBanner />);
    expect(screen.getByRole("status").textContent).toBe(offline.ru.banner);
    expect(refresh).not.toHaveBeenCalled();
    delete document.documentElement.dataset.onyxCopy;
  });

  it("сеть есть, страница из сохранённых (сервер был медленным) — подтягивает свежее и убирает полосу", async () => {
    setOnline(true);
    document.documentElement.dataset.onyxCopy = "1";
    refresh.mockClear();
    await act(async () => {
      render(<OfflineBanner />);
    });
    // Обновление — только после полной загрузки страницы (+AFTER_LOAD_MS).
    expect(screen.getByRole("status").textContent).toBe(offline.ru.refreshing);
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(document.documentElement.dataset.onyxCopy).toBeUndefined());
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("cachedCopyAction: та же сборка — обновить, новая — перезагрузить, нет ответа — ждать", () => {
    expect(cachedCopyAction("a", "a")).toBe("refresh");
    expect(cachedCopyAction("a", "b")).toBe("reload");
    expect(cachedCopyAction("a", null)).toBe("wait");
    expect(cachedCopyAction("dev", null)).toBe("refresh");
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
