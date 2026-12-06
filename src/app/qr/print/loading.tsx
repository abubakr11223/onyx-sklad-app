"use client";

import { useLocale } from "@/lib/i18n/client";
import qrPrint from "@/i18n/qr-print";

export default function Loading() {
  const m = qrPrint[useLocale()];
  return (
    <main className="max-w-5xl p-4 md:p-6 xl:p-8">
      <p className="text-sm text-ink-2">{m.loading}</p>
    </main>
  );
}
