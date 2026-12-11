"use client";

// Ошибка отчёта — тот же спокойный экран, что у всего приложения.
import RootError from "../error";

export default function OtchetyError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <RootError {...props} />;
}
