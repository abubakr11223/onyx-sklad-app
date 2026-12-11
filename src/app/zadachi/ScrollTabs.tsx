"use client";

// Вкладки «Задач» на телефоне шире экрана (5 сегментов). Обёртка:
// активная вкладка прокручивается в зону видимости, а у края, за которым
// есть ещё вкладки, — мягкое затухание (подсказка «листай вбок»).

import { useEffect, useRef, useState, type ReactNode } from "react";

export default function ScrollTabs({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const nav = ref.current?.querySelector("nav");
    if (!nav) return;
    const update = () =>
      setEdges({
        left: nav.scrollLeft > 4,
        right: nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4,
      });
    const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
    if (active) {
      const left = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
      nav.scrollLeft = Math.max(0, left);
    }
    update();
    nav.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      nav.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  const mask =
    edges.left && edges.right
      ? "linear-gradient(to right, transparent, black 28px, black calc(100% - 28px), transparent)"
      : edges.right
        ? "linear-gradient(to right, black calc(100% - 36px), transparent)"
        : edges.left
          ? "linear-gradient(to right, transparent, black 36px)"
          : undefined;

  return (
    <div ref={ref} style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}>
      {children}
    </div>
  );
}
