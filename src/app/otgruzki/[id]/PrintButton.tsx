"use client";

// Кнопка «Печать» накладной: системный диалог печати (там же «Сохранить как
// PDF»). Сама кнопка на бумагу не попадает — она в панели .print:hidden.
import Button from "@/components/ui/Button";
import { useLocale } from "@/lib/i18n/client";
import common from "@/i18n/common";

export default function PrintButton() {
  const c = common[useLocale()];
  return (
    <Button type="button" onClick={() => window.print()}>
      <svg
        viewBox="0 0 24 24"
        width={16}
        height={16}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="shrink-0"
      >
        <path d="M7 9V3h10v6" />
        <path d="M7 18H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
        <path d="M7 14h10v7H7z" />
      </svg>
      {c.print}
    </Button>
  );
}
