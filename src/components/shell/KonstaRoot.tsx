"use client";

// F1 — корень Konsta UI для всего сайта: тема iOS на всех платформах
// (владелец хочет один вид и на Android, и на компьютере), безопасные зоны
// (--k-safe-area-* из env()), поддержка тёмной темы (класс .dark на <html>
// ставит src/lib/theme.ts). Компоненты Konsta — клиентские: провайдер здесь,
// а серверные страницы остаются серверными и приходят сюда как children.

import type { ReactNode } from "react";
import { App } from "konsta/react";

export default function KonstaRoot({ children }: { children: ReactNode }) {
  return (
    <App theme="ios" dark safeAreas className="onyx-app">
      {children}
    </App>
  );
}
