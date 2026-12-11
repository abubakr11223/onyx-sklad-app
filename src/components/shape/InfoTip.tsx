// Короткая подсказка за значком «i» (вместо абзаца пояснений под полем).
// <details> — работает касанием и без JS; текст — всплывающая плашка.

import { TIP_PHONE } from "@/components/InfoHint";

export default function InfoTip({ text, label }: { text: string; label: string }) {
  return (
    <details className="relative inline-block align-middle">
      <summary
        aria-label={label}
        title={text}
        className="flex size-11 cursor-pointer list-none items-center justify-center rounded-full text-ink-2 desk:size-7 [&::-webkit-details-marker]:hidden"
      >
        <span
          aria-hidden
          className="flex size-5 items-center justify-center rounded-full border border-current text-[12px] font-semibold"
        >
          i
        </span>
      </summary>
      <div
        role="note"
        className={`absolute left-0 top-full z-20 mt-1 w-[min(18rem,80vw)] rounded-field bg-marble p-3 text-[13px] text-ink shadow-lg ring-1 ring-line ${TIP_PHONE}`}
      >
        {text}
      </div>
    </details>
  );
}
