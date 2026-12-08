// @vitest-environment jsdom
//
// Заставка с анимацией в приложении (src/lib/native-intro.ts): класс ставится
// только в приложении и только один раз за сессию; анимация скрывает нативную
// заставку и убирает за собой все классы.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  INTRO_CLASS,
  INTRO_LIVE_CLASS,
  INTRO_LIVE_MS,
  INTRO_OUT_CLASS,
  INTRO_OUT_MS,
  INTRO_SCRIPT,
  playNativeIntro,
} from "@/lib/native-intro";

type W = { Capacitor?: unknown; __onyxIntroImage?: unknown };

afterEach(() => {
  delete (window as W).Capacitor;
  delete (window as W).__onyxIntroImage;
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

  it("Capacitor в браузере (не нативная платформа) — ничего", () => {
    (window as W).Capacitor = { isNativePlatform: () => false };
    new Function(INTRO_SCRIPT)();
    expect(root().contains(INTRO_CLASS)).toBe(false);
  });
});

describe("заставка: проигрывание", () => {
  it("без класса — только скрыть нативную заставку", async () => {
    const hide = vi.fn(() => Promise.resolve());
    await playNativeIntro(hide);
    expect(hide).toHaveBeenCalledTimes(1);
    expect(root().contains(INTRO_LIVE_CLASS)).toBe(false);
  });

  it("с классом — скрыть нативную, оживить, раствориться, убрать классы", async () => {
    vi.useFakeTimers();
    root().add(INTRO_CLASS);
    const hide = vi.fn(() => Promise.resolve());
    const done = playNativeIntro(hide);
    await vi.advanceTimersByTimeAsync(0);
    expect(hide).toHaveBeenCalledTimes(1);
    expect(root().contains(INTRO_LIVE_CLASS)).toBe(true);
    await vi.advanceTimersByTimeAsync(INTRO_LIVE_MS);
    expect(root().contains(INTRO_OUT_CLASS)).toBe(true);
    await vi.advanceTimersByTimeAsync(INTRO_OUT_MS);
    await done;
    expect(root().contains(INTRO_CLASS)).toBe(false);
    expect(root().contains(INTRO_LIVE_CLASS)).toBe(false);
    expect(root().contains(INTRO_OUT_CLASS)).toBe(false);
  });

  it("нативная заставка не скрылась (ошибка) — анимация всё равно уходит", async () => {
    vi.useFakeTimers();
    root().add(INTRO_CLASS);
    const done = playNativeIntro(() => Promise.reject(new Error("no plugin")));
    await vi.advanceTimersByTimeAsync(INTRO_LIVE_MS + INTRO_OUT_MS);
    await done;
    expect(root().contains(INTRO_CLASS)).toBe(false);
  });
});
