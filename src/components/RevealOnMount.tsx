"use client";

// Итог действия должен быть виден: баннер, который появился ниже или выше
// экрана (карточка плиты на телефоне — «Плита перемещена.» под сгибом),
// прокручивается в поле зрения, когда появляется. Уже видимый — не трогаем.
// Таймер — как у ScrollToHash: после гидратации роутер Next может вернуть
// страницу наверх, прокручиваем после него.

import { useEffect, useRef, type ReactNode } from "react";

export default function RevealOnMount({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = window.setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight || document.documentElement.clientHeight;
      // Запас сверху — под липкую шапку, снизу — под панель действий / таббар.
      if (r.top < 72 || r.bottom > vh - 120) el.scrollIntoView?.({ block: "center" });
    }, 80);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
