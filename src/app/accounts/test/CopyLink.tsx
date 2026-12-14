"use client";

import { useState } from "react";

/** Кнопка «Копировать» для ссылки входа тестовой роли. */
export default function CopyLink({ url, label, done }: { url: string; label: string; done: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="rounded-lg px-3 py-1.5 text-sm font-medium text-honey-ink hover:bg-ink/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-honey"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          window.prompt(label, url);
        }
      }}
    >
      {copied ? done : label}
    </button>
  );
}
