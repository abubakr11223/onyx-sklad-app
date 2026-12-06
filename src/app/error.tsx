"use client";

// Граница ошибок страницы (обязана быть client-компонентом). Вместо
// английского экрана Next — спокойный экран iOS: значок, заголовок, текст,
// большая медовая «Повторить» (reset) и «На главную».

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
    <main className="mx-auto flex min-h-[70vh] w-full max-w-[420px] flex-col items-center justify-center px-4 py-10 text-center">
      <span className="grid size-16 place-items-center rounded-full bg-carnelian-bg text-carnelian">
        <AlertTriangleIcon width={30} height={30} />
      </span>

      <h1 className="mt-5 text-[28px] font-bold leading-tight text-ink">{m.errorTitle}</h1>
      <p className="mt-2 text-[17px] text-ink-2">{m.errorBody}</p>

      <div className="mt-8 flex w-full flex-col gap-3">
        <Button variant="primary" size="lg" className="w-full" onClick={() => reset()}>
          {m.retry}
        </Button>
        <Link href="/" className={buttonClass("ghost", "lg", "w-full")}>
          {m.toHome}
        </Link>
      </div>

      {error.digest && (
        <p className="mt-6 text-[13px] text-ink-2">
          {m.errorCode} <span className="font-mono">{error.digest}</span>
        </p>
      )}
    </main>
  );
}
