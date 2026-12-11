// Короткая подсказка за значком «i» (вместо абзаца пояснений под полем).
// Server-safe: <details> раскрывается тапом и мышью без JS; title — для
// наведения. Текст — одна короткая фраза.

/**
 * Телефон: подсказка — плашкой над панелью вкладок во всю ширину экрана.
 * Значок «i» стоит где угодно (у левого края, у правого), и плашка «от значка»
 * уезжала за экран; так она видна всегда.
 */
export const TIP_PHONE =
  "max-md:fixed max-md:inset-x-4 max-md:top-auto max-md:bottom-[calc(var(--onyx-tabbar-h)+env(safe-area-inset-bottom)+0.75rem)] max-md:z-50 max-md:w-auto max-md:max-w-none";

export default function InfoHint({
  text,
  className = "",
  align = "end",
}: {
  text: string;
  className?: string;
  /** Куда раскрывается подсказка: "end" — влево от значка (значок у правого края), "start" — вправо (значок слева, у заголовка). */
  align?: "start" | "end";
}) {
  return (
    <details className={`group/hint relative inline-block align-middle ${className}`}>
      <summary
        aria-label={text}
        title={text}
        className="flex size-11 cursor-pointer list-none items-center justify-center rounded-full text-ink-2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 desk:size-7 [&::-webkit-details-marker]:hidden"
      >
        <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 8h.01" />
        </svg>
      </summary>
      <span
        role="note"
        className={`absolute ${align === "start" ? "left-0" : "right-0"} top-full z-20 mt-1 w-64 rounded-card bg-marble p-3 text-left text-[15px] font-normal normal-case tracking-normal text-ink shadow-pop desk:text-[13px] ${TIP_PHONE}`}
      >
        {text}
      </span>
    </details>
  );
}
