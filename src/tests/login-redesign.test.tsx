// @vitest-environment jsdom
//
// /login — спокойный экран входа (U1-B). Было: WebGL-сфера, свечение,
// framer-motion. Стало: статичный логотип, «ONYX», форма; поля 16px (iOS не
// увеличивает страницу), placeholder «email», понятная строка про вход
// складчика через Telegram-бота. Вход (email+пароль в одной форме, Telegram)
// работает как раньше.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { LoginPageClient } from "@/app/login/LoginPageClient";
import { LocaleProvider } from "@/lib/i18n/client";
import auth from "@/i18n/auth";

afterEach(() => {
  cleanup();
});

const baseProps = {
  next: "/",
  loginError: false,
  magicError: false,
  tgDeepLink: null,
};

function styles(): string {
  return Array.from(document.querySelectorAll("style"))
    .map((s) => s.textContent ?? "")
    .join("\n");
}

describe("/login — спокойный экран", () => {
  it("форма сразу на месте: email (placeholder «email»), пароль, «Войти»", () => {
    render(<LoginPageClient {...baseProps} />);
    const email = screen.getByPlaceholderText("email") as HTMLInputElement;
    expect(email.type).toBe("email");
    expect(email.getAttribute("autocomplete")).toBe("username");
    expect(screen.getByLabelText("Пароль")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Войти" })).toBeTruthy();
    expect(screen.queryByPlaceholderText("you@example.com")).toBeNull();
  });

  it("никаких 3D, свечения и анимаций: нет canvas, keyframes, animation", () => {
    render(<LoginPageClient {...baseProps} />);
    expect(document.querySelector("canvas")).toBeNull();
    const css = styles();
    expect(css).not.toMatch(/@keyframes/);
    expect(css).not.toMatch(/animation\s*:/);
    expect(css).not.toMatch(/drop-shadow|glow/i);
    expect(document.querySelector("[data-variant]")).toBeNull();
  });

  it("логотип — статичная картинка 104px, декоративная", () => {
    render(<LoginPageClient {...baseProps} />);
    const logo = screen.getByTestId("login-logo") as HTMLImageElement;
    expect(logo.tagName).toBe("IMG");
    expect(logo.getAttribute("src")).toBe("/logo/onyx-sphere.jpg");
    expect(logo.getAttribute("aria-hidden")).toBe("true");
    expect(logo.getAttribute("width")).toBe("104");
    expect(screen.getByRole("heading", { name: "ONYX" })).toBeTruthy();
  });

  it("слогана «stones boutique» больше нет", () => {
    render(<LoginPageClient {...baseProps} />);
    expect(document.body.textContent?.toLowerCase()).not.toContain("stones boutique");
  });

  it("поля ввода 16px и не ниже 48px (iOS не зумит)", () => {
    render(<LoginPageClient {...baseProps} />);
    const email = screen.getByPlaceholderText("email");
    const cs = getComputedStyle(email);
    expect(cs.fontSize).toBe("16px");
    expect(cs.minHeight).toBe("48px");
  });

  it("loginError → понятный текст и aria-invalid на полях", () => {
    render(<LoginPageClient {...baseProps} loginError={true} />);
    expect(screen.getByRole("alert").textContent).toBe("Неверный логин или пароль.");
    expect(screen.getByPlaceholderText("email").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByLabelText("Пароль").getAttribute("aria-invalid")).toBe("true");
  });

  it("throttled и magic — свои тексты", () => {
    render(<LoginPageClient {...baseProps} throttledError={true} />);
    expect(screen.getByRole("alert").textContent).toBe(auth.ru.errThrottled);
    cleanup();
    render(<LoginPageClient {...baseProps} magicError={true} />);
    expect(screen.getByRole("alert").textContent).toBe(auth.ru.errMagic);
  });

  it("Telegram: короткая строка для складчиков + как войти; кнопка ведёт в бота", () => {
    render(
      <LoginPageClient {...baseProps} tgDeepLink="https://t.me/OnyxBot?start=login" />,
    );
    expect(screen.getByText("Складчикам: вход через Telegram-бота")).toBeTruthy();
    expect(screen.getByText(auth.ru.tgHow)).toBeTruthy();
    const link = screen.getByRole("link", { name: "Открыть бота" });
    expect(link.getAttribute("href")).toBe("https://t.me/OnyxBot?start=login");
  });

  it("без имени бота — объяснение остаётся, кнопки нет", () => {
    render(<LoginPageClient {...baseProps} />);
    expect(screen.getByText(auth.ru.tgHow)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Открыть бота" })).toBeNull();
  });

  it("узбекский: те же элементы на латинице", () => {
    render(
      <LocaleProvider locale="uz">
        <LoginPageClient {...baseProps} tgDeepLink="https://t.me/OnyxBot?start=login" />
      </LocaleProvider>,
    );
    expect(screen.getByRole("button", { name: "Kirish" })).toBeTruthy();
    expect(screen.getByText(auth.uz.tgTitle)).toBeTruthy();
    expect(screen.getByRole("link", { name: auth.uz.tgButton })).toBeTruthy();
  });

  it("«Войти» — type=submit, email и пароль в той же форме (Enter отправляет)", () => {
    render(<LoginPageClient {...baseProps} />);
    const button = screen.getByRole("button", { name: "Войти" }) as HTMLButtonElement;
    expect(button.type).toBe("submit");
    const form = button.closest("form");
    expect(form).not.toBeNull();
    expect(screen.getByPlaceholderText("email").closest("form")).toBe(form);
    expect(screen.getByLabelText("Пароль").closest("form")).toBe(form);
    expect((form!.querySelector('input[name="next"]') as HTMLInputElement).value).toBe("/");
  });

  it("страница прокручивается по вертикали (только overflow-x: hidden)", () => {
    render(<LoginPageClient {...baseProps} />);
    const css = styles();
    expect(css).not.toMatch(/\.login-root\s*{[^}]*overflow:\s*hidden/);
    expect(css).toContain("overflow-x: hidden");
  });

  it("ссылка на Android-приложение скрыта внутри приложения (App Store 2.3.10)", () => {
    render(<LoginPageClient {...baseProps} />);
    const link = screen.getByRole("link", { name: auth.ru.appLink });
    expect(link.getAttribute("href")).toBe("/ilova");
    expect(link.classList.contains("login-android-link")).toBe(true);
    expect(styles()).toMatch(/\.onyx-app \.login-android-link\s*{\s*display:\s*none;/);
  });
});
