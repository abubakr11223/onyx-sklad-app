// Короткая подсказка за значком «i» (вместо абзаца пояснений под полем).
// Server-safe: <details> раскрывается тапом и мышью без JS; title — для
// наведения. Текст — одна короткая фраза.

export default function InfoHint({ text, className = "" }: { text: string; className?: string }) {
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
        className="absolute right-0 top-full z-20 mt-1 w-64 rounded-card bg-marble p-3 text-[15px] text-ink shadow-pop desk:text-[13px]"
      >
        {text}
      </span>
    </details>
  );
}
