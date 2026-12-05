"use client";

// Глобальная граница ошибок (обязана быть client-компонентом). Раньше воркер
// увидел бы дефолтный английский экран Next — теперь дружелюбный русский текст
// и кнопка «Повторить» (reset). error.tsx рендерится ВНЕ layout, поэтому
// навигацию сюда не тянем — даём явный путь назад.

import Link from "next/link";
import { useEffect } from "react";
import Button, { buttonClass } from "@/components/ui/Button";
import { AlertTriangleIcon } from "@/components/ui/Icons";
import { useLocale } from "@/lib/i18n/client";
import common from "@/i18n/common";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const m = common[useLocale()];
  useEffect(() => {
    // Диагностика в консоль — без внешних логгеров (слабая сеть).
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-4 text-center">
      <span className="flex size-14 items-center justify-center rounded-card bg-carnelian-bg text-carnelian">
        <AlertTriangleIcon width={28} height={28} />
      </span>

      <h1 className="mt-5 text-display font-semibold text-ink">{m.errorTitle}</h1>
      <p className="mt-2 text-base text-ink-2">{m.errorBody}</p>

      <div className="mt-6 flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
        <Button variant="primary" onClick={() => reset()}>
          {m.retry}
        </Button>
        <Link href="/" className={buttonClass("secondary")}>
          {m.toHome}
        </Link>
      </div>

      {error.digest && (
        <p className="mt-6 text-xs text-ink-2">
          {m.errorCode} {error.digest}
        </p>
      )}
    </main>
  );
}
