"use client";

// Modal — доступный диалог в духе iOS (F1, Konsta Sheet / Dialog):
//   телефон (<768px) — лист снизу (Sheet iOS: скругление 2rem, «ручка»,
//                       безопасная зона снизу), выезжает снизу;
//   планшет/десктоп  — карточка по центру (480px; size="lg" — 640px).
// Вид меняет CSS (md:), без JS — первый кадр уже правильный.
//
// Поведение прежнее: Esc и тап по фону закрывают, фокус уходит внутрь,
// прокрутка страницы блокируется на время показа; role="dialog",
// aria-modal, aria-labelledby. Композиционный: контент задаёт вызывающий.
// Рендерится в document.body (портал) — фиксированный слой не зависит от
// предков с transform/blur (стеклянные панели Konsta).

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

export default function Modal({
  open,
  onClose,
  title,
  children,
  labelledById = "onyx-modal-title",
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  children: React.ReactNode;
  labelledById?: string;
  /** Ширина на широком экране: md = 480px, lg = 640px. */
  size?: "md" | "lg";
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  // Последний onClose в ref: эффект ниже не перезапускается на каждом рендере
  // (иначе инлайн-onClose возвращал фокус в первое поле при каждом нажатии).
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Фокус внутрь диалога (первая кнопка/поле или сама карточка).
    const focusable = cardRef.current?.querySelector<HTMLElement>(
      "button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])",
    );
    (focusable ?? cardRef.current)?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="onyx-modal-layer fixed inset-0 z-[60] flex items-end justify-center md:items-center md:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Затемнение (Konsta Sheet backdrop). Клик — закрыть. */}
      <div aria-hidden="true" className="onyx-backdrop pointer-events-none absolute inset-0 bg-black/40" />
      <div
        ref={cardRef}
        className={[
          "onyx-sheet relative w-full overflow-y-auto overscroll-contain bg-marble text-ink shadow-pop",
          // Телефон — лист снизу.
          "max-h-[92dvh] rounded-t-4xl px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]",
          // Широкий экран — карточка по центру.
          "md:max-h-[85vh] md:rounded-card md:p-6",
          size === "lg" ? "md:max-w-[640px]" : "md:max-w-[480px]",
          "focus:outline-none",
        ].join(" ")}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? labelledById : undefined}
        tabIndex={-1}
      >
        {/* «Ручка» листа iOS — только на телефоне. */}
        <div aria-hidden="true" className="mx-auto mb-3 h-[5px] w-9 rounded-full bg-ink/20 md:hidden" />
        {title && (
          <h3 id={labelledById} className="mb-3 text-[17px] font-semibold text-ink">
            {title}
          </h3>
        )}
        {children}
      </div>
    </div>,
    document.body,
  );
}
