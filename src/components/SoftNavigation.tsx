"use client";

// Правка 31 (a, c) — экран не перезагружается и не прыгает.
//
//  • GET-формы (чипы-фильтры, поиск, «Показать») — переход Next.js вместо
//    полной загрузки страницы: левое меню и прокрутка остаются на месте,
//    ссылка в адресной строке та же, что раньше (src/lib/soft-nav.ts).
//  • Поиск (form role="search") — живой: результат обновляется через
//    ~0,4 с после последней буквы, Enter — сразу.
//  • Формы действий в списках с data-keep-scroll («Связался», «Снять бронь»,
//    «Срочно»…) — после ответа сервера прокрутка остаётся на той же строке
//    (если сервер вернул ошибку — наверх, к баннеру ошибки).
//  • Пока сервер готовит ответ — содержимое чуть бледнеет (с задержкой
//    150 мс: на быстрых ответах ничего не мигает).
//
// Без сети — форма уходит как раньше (её обслуживает service worker).

import { useEffect, useLayoutEffect, useRef, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  KEEP_SCROLL_ATTR,
  LIVE_SEARCH_DELAY_MS,
  SOFT_SUBMIT_EVENT,
  hasErrorParam,
  isLiveSearchField,
  samePlace,
  softGetHref,
} from "@/lib/soft-nav";
import { needsHardNavigation } from "@/lib/app-version";

/** Сколько ждём ответа действия, чтобы вернуть прокрутку. */
const KEEP_SCROLL_TTL_MS = 30_000;

type Kept = {
  path: string;
  y: number;
  /** Блок списка, в котором нажали: держим его на том же месте экрана. */
  anchor: Element | null;
  anchorTop: number;
  at: number;
};

/** Список, в котором нажали (строка может уехать — держим сам список). */
function anchorOf(form: HTMLFormElement): Element | null {
  return form.closest("[data-keep-scroll-anchor], ul, ol") ?? form;
}

export default function SoftNavigation() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams()?.toString() ?? "";
  const [pending, startTransition] = useTransition();
  const kept = useRef<Kept | null>(null);
  const liveTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const root = document.documentElement;
    if (pending) root.setAttribute("data-soft-pending", "");
    else root.removeAttribute("data-soft-pending");
  }, [pending]);

  useEffect(() => {
    const go = (href: string, replace: boolean) => {
      const here = location.pathname + location.search;
      startTransition(() => {
        if (replace || samePlace(href, here)) router.replace(href, { scroll: false });
        else router.push(href, { scroll: false });
      });
    };

    // Всплытие на window — ПОСЛЕ обработчиков React (onSubmit, server actions):
    // если форму уже взяли они (preventDefault), не трогаем.
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement)) return;
      if (e.defaultPrevented) {
        // Действие в списке: запомнить, где стояли.
        if (form.hasAttribute(KEEP_SCROLL_ATTR)) {
          const anchor = anchorOf(form);
          kept.current = {
            path: location.pathname,
            y: window.scrollY,
            anchor,
            anchorTop: anchor ? anchor.getBoundingClientRect().top : 0,
            at: Date.now(),
          };
        }
        return;
      }
      // Без сети или устаревшая сборка без Skew Protection — как раньше.
      if (!navigator.onLine || needsHardNavigation()) return;
      let entries: [string, FormDataEntryValue][];
      try {
        entries = [...new FormData(form, e.submitter ?? undefined).entries()];
      } catch {
        entries = [...new FormData(form).entries()];
      }
      const href = softGetHref(form, e.submitter as HTMLButtonElement | null, entries, location.origin);
      if (!href) return;
      e.preventDefault();
      window.clearTimeout(liveTimer.current);
      kept.current = null;
      go(href, false);
      // Лист с формой (фильтры каталога) закрывается сам — раньше его
      // закрывала полная перезагрузка.
      window.dispatchEvent(new CustomEvent(SOFT_SUBMIT_EVENT, { detail: form }));
    };

    // Живой поиск: пауза после ввода → тот же переход (replace — без
    // засорения истории каждой буквой).
    const onInput = (e: Event) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement) || !isLiveSearchField(el)) return;
      if ((e as InputEvent).isComposing) return;
      const form = el.form!;
      window.clearTimeout(liveTimer.current);
      liveTimer.current = window.setTimeout(() => {
        if (!form.isConnected || !navigator.onLine || needsHardNavigation()) return;
        const href = softGetHref(form, null, [...new FormData(form).entries()], location.origin);
        // Живой поиск — только по этой же странице (поле, уводящее на другую
        // страницу, ждёт Enter, как раньше).
        if (!href || href.split(/[?#]/)[0] !== location.pathname) return;
        kept.current = null;
        go(href, true);
      }, LIVE_SEARCH_DELAY_MS);
    };

    // Переход по ссылке — запомненная прокрутка действия уже не нужна.
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.("a[href]")) kept.current = null;
    };

    window.addEventListener("submit", onSubmit);
    document.addEventListener("click", onClick, true);
    document.addEventListener("input", onInput, true);
    return () => {
      window.removeEventListener("submit", onSubmit);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("input", onInput, true);
      window.clearTimeout(liveTimer.current);
    };
  }, [router]);

  // Ответ действия пришёл (адрес сменился) — вернуть прокрутку. Layout-эффект:
  // до отрисовки, поверх прокрутки наверх, которую делает Next.js.
  useLayoutEffect(() => {
    const k = kept.current;
    if (!k) return;
    kept.current = null;
    if (Date.now() - k.at > KEEP_SCROLL_TTL_MS || k.path !== pathname) return;
    if (hasErrorParam(search)) return; // ошибка — баннер наверху, пусть его видно
    let y = k.y;
    if (k.anchor?.isConnected) y += k.anchor.getBoundingClientRect().top + window.scrollY - (k.y + k.anchorTop);
    const restore = () => window.scrollTo(0, Math.max(0, y));
    restore();
    // Next.js прокручивает к изменившемуся сегменту после отрисовки — ещё раз.
    requestAnimationFrame(restore);
  }, [pathname, search]);

  return <div aria-hidden="true" className="onyx-soft-progress onyx-shell-chrome" />;
}
