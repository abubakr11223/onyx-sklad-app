// Заставка с анимацией в приложении Android/iOS (Capacitor).
//
// Нативная заставка iOS (LaunchScreen) — статичная картинка, анимировать её
// система не даёт. Поэтому поверх страницы стоит такой же слой: тот же фон
// #16130F и та же золотая сфера того же размера и на том же месте (вырезана из
// splash-2732x2732.png). Как только слой нарисован — ещё до загрузки скриптов
// страницы — нативная заставка гаснет, и сфера сразу крутится. Страница
// готова — слой быстро растворяется.
//
//  • только в приложении (window.Capacitor) и только при запуске: один раз за
//    сессию (sessionStorage), переходы по страницам её не показывают;
//  • в браузере — ничего: класс не ставится, картинка не грузится (она фоном
//    в CSS, а фон скрытого элемента браузер не качает);
//  • если скрипт страницы так и не запустился — CSS сам убирает слой через 8 с.

export const INTRO_IMAGE = "/logo/onyx-intro.webp";
const SESSION_KEY = "onyx-intro";

/** Класс на <html>: страница открыта в приложении (всегда, не только при запуске). */
export const APP_CLASS = "onyx-app";
/** Класс на <html>: слой виден (ставит INTRO_SCRIPT до первой отрисовки). */
export const INTRO_CLASS = "onyx-intro";
/** Сфера крутится (нативная заставка уже скрыта). */
export const INTRO_LIVE_CLASS = "onyx-intro-live";
/** Слой растворяется. */
export const INTRO_OUT_CLASS = "onyx-intro-out";

/** Минимум, сколько сфера крутится (чтобы не мелькнула), и растворение, мс. */
export const INTRO_MIN_MS = 450;
export const INTRO_OUT_MS = 320;

/** В <head>, до первой отрисовки: в приложении при запуске — класс на <html>. */
export const INTRO_SCRIPT = `(function(){try{var C=window.Capacitor;if(!C||!C.isNativePlatform||!C.isNativePlatform())return;document.documentElement.classList.add(${JSON.stringify(APP_CLASS)});var K=${JSON.stringify(SESSION_KEY)};if(sessionStorage.getItem(K))return;sessionStorage.setItem(K,"1");document.documentElement.classList.add(${JSON.stringify(INTRO_CLASS)});var i=new Image();i.src=${JSON.stringify(INTRO_IMAGE)};window.__onyxIntroImage=i}catch(e){}})();`;

/**
 * Сразу после слоя в <body>: картинка загружена и кадр нарисован — сфера
 * крутится, нативная заставка гаснет. Не ждёт скриптов страницы: нативный
 * мост Capacitor (nativePromise) есть с самого начала документа.
 */
export const INTRO_START_SCRIPT = `(function(){try{var d=document.documentElement;if(!d.classList.contains(${JSON.stringify(INTRO_CLASS)}))return;var done=false;function go(){if(done)return;done=true;requestAnimationFrame(function(){requestAnimationFrame(function(){d.classList.add(${JSON.stringify(INTRO_LIVE_CLASS)});window.__onyxIntroLiveAt=Date.now();var C=window.Capacitor;try{if(C&&C.nativePromise)C.nativePromise("SplashScreen","hide",{fadeOutDuration:180}).catch(function(){})}catch(e){}})})}var i=window.__onyxIntroImage;if(!i||i.complete)go();else{i.onload=go;i.onerror=go;setTimeout(go,700)}}catch(e){}})();`;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Страница готова: скрыть нативную заставку (если ещё не скрыта) и убрать
 * слой — не раньше INTRO_MIN_MS после старта вращения. `hideNative` —
 * SplashScreen.hide. Без класса INTRO_CLASS (не запуск, не приложение) —
 * просто скрывает нативную заставку.
 */
export async function playNativeIntro(hideNative: () => Promise<void>): Promise<void> {
  const root = document.documentElement;
  if (!root.classList.contains(INTRO_CLASS)) {
    await hideNative();
    return;
  }
  // Повторный hide безвреден; плагин не ответил — не ждём.
  await Promise.race([hideNative().catch(() => {}), sleep(600)]);
  const w = window as unknown as { __onyxIntroLiveAt?: number };
  if (!root.classList.contains(INTRO_LIVE_CLASS)) {
    root.classList.add(INTRO_LIVE_CLASS);
    w.__onyxIntroLiveAt = Date.now();
  }
  const spun = Date.now() - (w.__onyxIntroLiveAt ?? Date.now());
  await sleep(Math.max(0, INTRO_MIN_MS - spun));
  root.classList.add(INTRO_OUT_CLASS);
  await sleep(INTRO_OUT_MS);
  root.classList.remove(INTRO_CLASS, INTRO_LIVE_CLASS, INTRO_OUT_CLASS);
}
