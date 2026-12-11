"use client";

// Лист выбора камня. Телефон — панель на весь экран с полем поиска СВЕРХУ
// (как единый поиск: лист, выезжающий снизу, с автофокусом ломал прокрутку на
// iPhone — поле уезжало за экран). Планшет / десктоп — окно по центру.
// Esc и тап по фону закрывают, прокрутка страницы блокируется, портал в body.
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useLocale } from "@/lib/i18n/client";
import dict from "@/i18n/stone-picker";
import StonePicker, { type StonePickerProps } from "./StonePicker";

export default function StonePickerSheet({
  open,
  onClose,
  title,
  ...picker
}: StonePickerProps & { open: boolean; onClose: () => void; title?: string }) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(<Panel onClose={onClose} title={title} {...picker} />, document.body);
}

function Panel({ onClose, title, ...picker }: StonePickerProps & { onClose: () => void; title?: string }) {
  const t = dict[useLocale()];
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Высота клавиатуры: конец списка не прячется под ней.
    const vv = window.visualViewport;
    const syncKb = () => {
      if (!vv || !panelRef.current) return;
      const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      panelRef.current.style.setProperty("--onyx-kb", `${Math.round(kb)}px`);
    };
    vv?.addEventListener("resize", syncKb);
    vv?.addEventListener("scroll", syncKb);
    syncKb();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      vv?.removeEventListener("resize", syncKb);
      vv?.removeEventListener("scroll", syncKb);
    };
  }, []);

  return (
    <div
      className="onyx-modal-layer fixed inset-0 z-[60] flex justify-center md:items-center md:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div aria-hidden="true" className="onyx-backdrop pointer-events-none absolute inset-0 hidden bg-black/40 md:block" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title ?? t.title}
        className="relative flex h-full w-full flex-col bg-travertine pt-[env(safe-area-inset-top)] text-ink md:h-[min(720px,85vh)] md:max-w-[600px] md:rounded-card md:pt-0 md:shadow-pop"
      >
        <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-2 md:px-5 md:pt-4">
          <h2 className="min-w-0 truncate text-[20px] font-bold text-ink">{title ?? t.title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 shrink-0 px-1 text-[17px] text-honey-ink active:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 desk:min-h-9 desk:text-[15px]"
          >
            {t.close}
          </button>
        </div>
        <StonePicker {...picker} autoFocus />
      </div>
    </div>
  );
}
