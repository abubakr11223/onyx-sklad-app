// Заставка с анимацией в приложении Android/iOS (Capacitor).
//
// Нативная заставка iOS (LaunchScreen) — статичная картинка, анимировать её
// система не даёт. Поэтому поверх страницы стоит такой же слой: тот же фон
// #16130F и та же золотая сфера того же размера и на том же месте (вырезана из
// splash-2732x2732.png). Нативная заставка гаснет, под ней уже этот слой, и
// дальше сфера оживает: блик, золотое свечение, кольцо, и слой растворяется.
//
//  • только в приложении (window.Capacitor) и только при запуске: один раз за
//    сессию (sessionStorage), переходы по страницам её не показывают;
//  • в браузере — ничего: класс не ставится, картинка не грузится (она фоном
//    в CSS, а фон скрытого элемента браузер не качает);
//  • если скрипт страницы так и не запустился — CSS сам убирает слой через 6 с.

export const INTRO_IMAGE = "/logo/onyx-intro.webp";
const SESSION_KEY = "onyx-intro";

/** Класс на <html>: слой виден (ставит INTRO_SCRIPT до первой отрисовки). */
export const INTRO_CLASS = "onyx-intro";
/** Сфера оживает (после того как нативная заставка скрыта). */
export const INTRO_LIVE_CLASS = "onyx-intro-live";
/** Слой растворяется. */
export const INTRO_OUT_CLASS = "onyx-intro-out";

/** Сколько живёт анимация до растворения и сколько длится растворение, мс. */
export const INTRO_LIVE_MS = 1100;
export const INTRO_OUT_MS = 450;
/** Дольше картинку не ждём — заставку убираем как есть. */
const IMAGE_WAIT_MS = 1200;

/** В <head>, до первой отрисовки: в приложении при запуске — класс на <html>. */
export const INTRO_SCRIPT = `(function(){try{var C=window.Capacitor;if(!C||!C.isNativePlatform||!C.isNativePlatform())return;var K=${JSON.stringify(SESSION_KEY)};if(sessionStorage.getItem(K))return;sessionStorage.setItem(K,"1");document.documentElement.classList.add(${JSON.stringify(INTRO_CLASS)});var i=new Image();i.src=${JSON.stringify(INTRO_IMAGE)};window.__onyxIntroImage=i}catch(e){}})();`;

function waitImage(): Promise<void> {
  const img = (window as unknown as { __onyxIntroImage?: HTMLImageElement }).__onyxIntroImage;
  if (!img) return Promise.resolve();
  const decoded = img.decode ? img.decode().catch(() => {}) : Promise.resolve();
  return Promise.race([decoded, new Promise<void>((r) => setTimeout(r, IMAGE_WAIT_MS))]);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Скрыть нативную заставку и проиграть анимацию. `hideNative` — скрытие
 * нативной заставки (SplashScreen.hide). Без класса INTRO_CLASS (не запуск,
 * не приложение) — просто скрывает нативную заставку.
 */
export async function playNativeIntro(hideNative: () => Promise<void>): Promise<void> {
  const root = document.documentElement;
  if (!root.classList.contains(INTRO_CLASS)) {
    await hideNative();
    return;
  }
  // Сфера должна быть уже нарисована, когда нативная заставка погаснет —
  // иначе мелькнёт пустой фон.
  await waitImage();
  // Плагин не ответил — не держим заставку.
  await Promise.race([hideNative().catch(() => {}), sleep(1000)]);
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  root.classList.add(INTRO_LIVE_CLASS);
  await sleep(reduce ? 200 : INTRO_LIVE_MS);
  root.classList.add(INTRO_OUT_CLASS);
  await sleep(INTRO_OUT_MS);
  root.classList.remove(INTRO_CLASS, INTRO_LIVE_CLASS, INTRO_OUT_CLASS);
}
