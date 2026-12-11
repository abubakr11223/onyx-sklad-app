"use client";

// Маленькая «ⓘ» с пояснением: по нажатию (телефон) и наведению (мышь).
// Вместо абзацев под карточками и полями — оговорка спрятана, но доступна.

import { useEffect, useId, useRef, useState } from "react";
import { TIP_PHONE } from "@/components/InfoHint";

export default function InfoTip({ text, label = "Пояснение" }: { text: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <span ref={ref} className="relative inline-flex align-middle">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={() => setOpen((v) => !v)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        className="relative grid size-5 place-items-center rounded-full text-ink-3 hover:text-ink-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-honey/40 after:absolute after:-inset-3 after:content-['']"
      >
        <svg viewBox="0 0 16 16" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.4} aria-hidden="true">
          <circle cx="8" cy="8" r="6.5" />
          <path d="M8 7.2v4" strokeLinecap="round" />
          <circle cx="8" cy="4.9" r="0.6" fill="currentColor" stroke="none" />
        </svg>
      </button>
      {open && (
        <span
          id={id}
          role="tooltip"
          className={"absolute left-1/2 top-full z-30 mt-2 w-64 max-w-[80vw] -translate-x-1/2 rounded-field bg-marble p-3 text-left text-[13px] font-normal leading-snug text-ink shadow-pop max-md:translate-x-0 " + TIP_PHONE}
        >
          {text}
        </span>
      )}
    </span>
  );
}
