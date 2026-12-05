"use client";

// Язык для клиентских компонентов. LocaleProvider стоит в src/app/layout.tsx
// (значение — из getLocale() на сервере), поэтому первый рендер уже на нужном
// языке и гидратация не расходится.
//
//   const locale = useLocale();
//   const m = common[locale];      // тот же словарь, что и на сервере
//
// Без провайдера (юнит-тест компонента) — русский.

import { createContext, useContext, type ReactNode } from "react";
import { DEFAULT_LOCALE, type Locale } from "./locale";

const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}
