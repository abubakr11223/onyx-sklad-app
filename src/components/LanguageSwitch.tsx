"use client";

// Переключатель языка интерфейса «RU | UZ» (сегмент-контрол). Обычная форма
// на server action setLocale: работает и без JS. back — текущий адрес; сервер
// пропускает его через белый список (safeLocaleBack).
//
// tone="dark"  — экран входа /login (фон onyx-950);
// tone="light" — лист профиля (F1): сегмент-контрол iOS, как SegmentedControl.

import { usePathname } from "next/navigation";
import { setLocale } from "@/lib/i18n/actions";
import { useLocale } from "@/lib/i18n/client";
import { LOCALES, LOCALE_LABEL, LOCALE_SHORT } from "@/lib/i18n/locale";
import navDict from "@/i18n/nav";

const TONE = {
  dark: {
    track: "border border-onyx-800 bg-onyx-900",
    on: "bg-onyx-800 text-white",
    off: "text-side-text hover:text-white",
  },
  light: {
    track: "rounded-[0.75rem]! bg-ink/[0.06]",
    on: "rounded-[0.625rem]! bg-marble font-semibold text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12),0_1px_1px_rgba(0,0,0,0.04)]",
    off: "rounded-[0.625rem]! text-ink active:opacity-60",
  },
} as const;

export default function LanguageSwitch({
  tone = "dark",
  className = "",
  vertical = false,
}: {
  tone?: keyof typeof TONE;
  className?: string;
  /** Столбиком (свёрнутое боковое меню, 64px). */
  vertical?: boolean;
}) {
  const locale = useLocale();
  const pathname = usePathname() ?? "/";
  const t = TONE[tone];
  return (
    <form
      action={setLocale}
      aria-label={navDict[locale].language}
      className={className}
      onSubmit={(ev) => {
        // С JS — вернуться и на строку запроса (фильтры страницы).
        const back = ev.currentTarget.elements.namedItem("back");
        if (back instanceof HTMLInputElement) {
          back.value = window.location.pathname + window.location.search;
        }
      }}
    >
      <input type="hidden" name="back" value={pathname} />
      <div
        role="group"
        className={[
          "flex gap-0.5 rounded-field p-0.5",
          vertical ? "flex-col" : "",
          t.track,
        ].join(" ")}
      >
        {LOCALES.map((l) => {
          const active = l === locale;
          return (
            <button
              key={l}
              type="submit"
              name="locale"
              value={l}
              lang={l}
              title={LOCALE_LABEL[l]}
              aria-pressed={active}
              className={[
                "flex min-h-11 flex-1 items-center justify-center rounded-badge text-xs font-medium",
                vertical ? "w-full" : "min-w-11 px-2",
                "transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold",
                active ? t.on : t.off,
              ].join(" ")}
            >
              {LOCALE_SHORT[l]}
            </button>
          );
        })}
      </div>
    </form>
  );
}
