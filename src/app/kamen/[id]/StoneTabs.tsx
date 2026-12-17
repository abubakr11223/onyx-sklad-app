"use client";

// Правка 38 — вкладки карточки камня «Плиты · Продажи · Настройки».
//
// Все разделы рендерит сервер (формы, ссылки, права — как были); вкладка
// только прячет чужие панели (`hidden`). Поэтому:
//   • ?tab=<ключ> открывает вкладку (ссылка, перезагрузка, без JS);
//   • якорь из другой страницы (#locations, #photo-request, #batch-…, #specs…)
//     сам открывает вкладку, где лежит элемент, и прокручивает к нему;
//   • после действия (redirect с ?locOk=1 и т.п.) сервер выбирает вкладку
//     формы (initial), а router.refresh() вкладку не сбрасывает.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

export interface StoneTab {
  key: string;
  label: string;
}

const TRACK =
  "flex max-w-full gap-0.5 overflow-x-auto rounded-[0.75rem] bg-ink/[0.06] p-0.5 [scrollbar-width:none]";
const TAB =
  "flex min-h-11 flex-auto shrink-0 items-center justify-center whitespace-nowrap rounded-[0.625rem] px-3 text-[15px] font-medium transition-[background-color,box-shadow] duration-200 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 desk:min-h-8 desk:text-sm";
const TAB_ON = "bg-marble font-semibold text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12),0_1px_1px_rgba(0,0,0,0.04)]";
const TAB_OFF = "text-ink active:opacity-60";

/** Вкладка, где лежит элемент с этим id, и видна ли она (null — элемента нет во вкладках). */
function tabOf(id: string): { key: string; hidden: boolean } | null {
  if (!id) return null;
  const panel = document.getElementById(id)?.closest<HTMLElement>("[data-tab-panel]");
  const key = panel?.dataset.tabPanel;
  return panel && key ? { key, hidden: panel.hidden === true } : null;
}

export default function StoneTabs({
  tabs,
  initial,
  panels,
  label,
}: {
  tabs: StoneTab[];
  initial: string;
  panels: Record<string, ReactNode>;
  label: string;
}) {
  const [active, setActive] = useState(initial);
  const navRef = useRef<HTMLDivElement>(null);
  // Вкладку открыли ради якоря — после показа панели прокрутить к нему.
  const pendingScroll = useRef<string | null>(null);

  const openHash = useCallback(() => {
    let id = "";
    try {
      id = decodeURIComponent(window.location.hash.slice(1));
    } catch {
      return;
    }
    const tab = tabOf(id);
    if (!tab) return;
    if (!tab.hidden) {
      // Вкладка уже видна: браузер прыгнул к якорю ещё до загрузки страницы,
      // и разметка выше могла сдвинуться — довести ещё раз.
      document.getElementById(id)?.scrollIntoView({ block: "start" });
      return;
    }
    pendingScroll.current = id;
    setActive(tab.key);
  }, []);

  // Мягкий переход на эту же карточку с другим ?tab= / флагом результата
  // (redirect после формы) — сервер прислал другой initial: следуем ему.
  const [prevInitial, setPrevInitial] = useState(initial);
  if (prevInitial !== initial) {
    setPrevInitial(initial);
    setActive(initial);
  }
  // Якорь читаем после отрисовки (кадр спустя): адрес — внешнее состояние.
  useEffect(() => {
    const raf = requestAnimationFrame(openHash);
    return () => cancelAnimationFrame(raf);
  }, [initial, openHash]);

  useEffect(() => {
    window.addEventListener("hashchange", openHash);
    return () => window.removeEventListener("hashchange", openHash);
  }, [openHash]);

  useEffect(() => {
    const id = pendingScroll.current;
    if (!id) return;
    pendingScroll.current = null;
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: "start" }));
  }, [active]);

  function choose(key: string) {
    setActive(key);
    // Адрес с ?tab= — ссылкой можно поделиться, перезагрузка откроет ту же
    // вкладку. Якорь убираем: он указывал в прежнюю вкладку.
    const url = new URL(window.location.href);
    url.searchParams.set("tab", key);
    url.hash = "";
    window.history.replaceState(window.history.state, "", url);
    const nav = navRef.current;
    if (nav && nav.getBoundingClientRect().top < 0) nav.scrollIntoView({ block: "start" });
  }

  return (
    <div className="mt-6">
      <div ref={navRef} role="tablist" aria-label={label} className={TRACK + " mb-5 scroll-mt-20"}>
        {tabs.map((t) => {
          const on = t.key === active;
          return (
            <a
              key={t.key}
              href={`?tab=${t.key}`}
              role="tab"
              id={`tab-${t.key}`}
              aria-selected={on}
              aria-controls={`panel-${t.key}`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                choose(t.key);
              }}
              className={TAB + " " + (on ? TAB_ON : TAB_OFF)}
            >
              {t.label}
            </a>
          );
        })}
      </div>
      {tabs.map((t) => (
        <div
          key={t.key}
          id={`panel-${t.key}`}
          role="tabpanel"
          aria-labelledby={`tab-${t.key}`}
          data-tab-panel={t.key}
          hidden={t.key !== active}
        >
          {panels[t.key]}
        </div>
      ))}
    </div>
  );
}
