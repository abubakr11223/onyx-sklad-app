// F1 — светлая / тёмная тема. Тёмная — класс `dark` на <html> (вариант
// `dark:` Konsta и Tailwind, globals.css). По умолчанию «Авто»: следует
// prefers-color-scheme устройства; без предпочтения — светлая. Выбор
// человека (лист профиля) — localStorage, только на этом устройстве.
//
// Чистый модуль: константы + скрипт, который layout.tsx вставляет в <head>
// ДО первой отрисовки (без мигания светлым на тёмном телефоне).

export type ThemePref = "auto" | "light" | "dark";

export const THEME_PREFS: readonly ThemePref[] = ["auto", "light", "dark"];
export const THEME_KEY = "onyx-theme";

export function isThemePref(v: unknown): v is ThemePref {
  return v === "auto" || v === "light" || v === "dark";
}

/** Тёмная ли тема при этом выборе и предпочтении системы. */
export function resolveDark(pref: ThemePref, systemDark: boolean): boolean {
  return pref === "dark" || (pref === "auto" && systemDark);
}

/**
 * Скрипт для <head>: ставит/снимает класс `dark` и `color-scheme`, слушает
 * смену темы системы. Глобальная функция `__onyxSetTheme(pref)` — для листа
 * профиля (без перезагрузки).
 */
export const THEME_SCRIPT = `(function(){try{var K=${JSON.stringify(THEME_KEY)},d=document.documentElement,m=window.matchMedia("(prefers-color-scheme: dark)");function p(){var v=null;try{v=localStorage.getItem(K)}catch(e){}return v==="light"||v==="dark"?v:"auto"}function a(){var v=p(),on=v==="dark"||(v==="auto"&&m.matches);d.classList.toggle("dark",on);d.style.colorScheme=on?"dark":"light";d.dataset.theme=v}a();if(m.addEventListener)m.addEventListener("change",a);window.__onyxSetTheme=function(v){try{if(v==="auto")localStorage.removeItem(K);else localStorage.setItem(K,v)}catch(e){}a()}}catch(e){}})();`;
