// @vitest-environment jsdom
//
// Заставка с анимацией в приложении (src/lib/native-intro.ts): класс ставится
// только в приложении и только один раз за сессию; анимация скрывает нативную
// заставку и убирает за собой все классы.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  APP_CLASS,
  INTRO_CLASS,
  INTRO_LIVE_CLASS,
  INTRO_MIN_MS,
  INTRO_OUT_CLASS,
  INTRO_OUT_MS,
  INTRO_SCRIPT,
  INTRO_START_SCRIPT,
  playNativeIntro,
} from "@/lib/native-intro";

type W = { Capacitor?: unknown; __onyxIntroImage?: unknown; __onyxIntroLiveAt?: unknown };

afterEach(() => {
  delete (window as W).Capacitor;
  delete (window as W).__onyxIntroImage;
  delete (window as W).__onyxIntroLiveAt;
  sessionStorage.clear();
  document.documentElement.className = "";
  vi.useRealTimers();
});

const root = () => document.documentElement.classList;

describe("заставка: скрипт в <head>", () => {
  it("в браузере — ничего", () => {
    new Function(INTRO_SCRIPT)();
    expect(root().contains(INTRO_CLASS)).toBe(false);
  });

  it("в приложении — при запуске, один раз за сессию", () => {
    (window as W).Capacitor = { isNativePlatform: () => true };
    new Function(INTRO_SCRIPT)();
    expect(root().contains(INTRO_CLASS)).toBe(true);
    document.documentElement.className = "";
    new Function(INTRO_SCRIPT)();
    expect(root().contains(INTRO_CLASS)).toBe(false);
  });

  it("класс приложения — при каждой загрузке, не только при запуске", () => {
    (window as W).Capacitor = { isNativePlatform: () => true };
    new Function(INTRO_SCRIPT)();
    document.documentElement.className = "";
    new Function(INTRO_SCRIPT)();
    expect(root().contains(APP_CLASS)).toBe(true);
    expect(root().contains(INTRO_CLASS)).toBe(false);
  });

  it("в браузере класса приложения нет", () => {
    new Function(INTRO_SCRIPT)();
    expect(root().contains(APP_CLASS)).toBe(false);
  });

  it("Capacitor в браузере (не нативная платформа) — ничего", () => {
    (window as W).Capacitor = { isNativePlatform: () => false };
    new Function(INTRO_SCRIPT)();
    expect(root().contains(INTRO_CLASS)).toBe(false);
  });
});

describe("заставка: старт до скриптов страницы", () => {
  it("картинка готова — сфера крутится и нативная заставка гаснет сразу", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(0), 16));
    const nativePromise = vi.fn(() => Promise.resolve());
    (window as W).Capacitor = { isNativePlatform: () => true, nativePromise };
    new Function(INTRO_SCRIPT)();
    (window as W).__onyxIntroImage = { complete: true };
    new Function(INTRO_START_SCRIPT)();
    await vi.advanceTimersByTimeAsync(40);
    expect(root().contains(INTRO_LIVE_CLASS)).toBe(true);
    expect(nativePromise).toHaveBeenCalledWith("SplashScreen", "hide", { fadeOutDuration: 180 });
    vi.unstubAllGlobals();
  });

  it("без класса (браузер) — ничего не делает", () => {
    const nativePromise = vi.fn(() => Promise.resolve());
    (window as W).Capacitor = { isNativePlatform: () => false, nativePromise };
    new Function(INTRO_START_SCRIPT)();
    expect(nativePromise).not.toHaveBeenCalled();
    expect(root().contains(INTRO_LIVE_CLASS)).toBe(false);
  });
});

describe("заставка: проигрывание", () => {
  it("без класса — только скрыть нативную заставку", async () => {
    const hide = vi.fn(() => Promise.resolve());
    await playNativeIntro(hide);
    expect(hide).toHaveBeenCalledTimes(1);
    expect(root().contains(INTRO_LIVE_CLASS)).toBe(false);
  });

  it("страница готова — минимум крутится, растворяется, убирает классы", async () => {
    vi.useFakeTimers();
    root().add(INTRO_CLASS);
    const hide = vi.fn(() => Promise.resolve());
    const done = playNativeIntro(hide);
    await vi.advanceTimersByTimeAsync(0);
    expect(hide).toHaveBeenCalledTimes(1);
    expect(root().contains(INTRO_LIVE_CLASS)).toBe(true);
    expect(root().contains(INTRO_OUT_CLASS)).toBe(false);
    await vi.advanceTimersByTimeAsync(INTRO_MIN_MS);
    expect(root().contains(INTRO_OUT_CLASS)).toBe(true);
    await vi.advanceTimersByTimeAsync(INTRO_OUT_MS);
    await done;
    expect(root().contains(INTRO_CLASS)).toBe(false);
    expect(root().contains(INTRO_LIVE_CLASS)).toBe(false);
    expect(root().contains(INTRO_OUT_CLASS)).toBe(false);
  });

  it("уже крутилась дольше минимума — растворяется сразу", async () => {
    vi.useFakeTimers();
    root().add(INTRO_CLASS, INTRO_LIVE_CLASS);
    (window as W).__onyxIntroLiveAt = Date.now() - 2000;
    const done = playNativeIntro(() => Promise.resolve());
    await vi.advanceTimersByTimeAsync(0);
    expect(root().contains(INTRO_OUT_CLASS)).toBe(true);
    await vi.advanceTimersByTimeAsync(INTRO_OUT_MS);
    await done;
    expect(root().contains(INTRO_CLASS)).toBe(false);
  });

  it("нативная заставка не отвечает — слой всё равно уходит", async () => {
    vi.useFakeTimers();
    root().add(INTRO_CLASS);
    const done = playNativeIntro(() => new Promise<void>(() => {}));
    await vi.advanceTimersByTimeAsync(600 + INTRO_MIN_MS + INTRO_OUT_MS);
    await done;
    expect(root().contains(INTRO_CLASS)).toBe(false);
  });
});
