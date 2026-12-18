// ТЗ №20 H/I (§9.3) — переключатель ru / uz публичных страниц (карточка /k,
// каталог, подборка). Server action ставит cookie на год и возвращает на ту же
// страницу (back проверяется белым списком в setPublicLocale — без open-redirect).
import { setPublicLocale } from "@/app/k/actions";
import {
  PUBLIC_LOCALES,
  PUBLIC_LOCALE_LABEL,
  type PublicDict,
  type PublicLocale,
} from "@/lib/public-i18n";

export default function LocaleSwitch({
  locale,
  back,
  t,
  compact = false,
}: {
  locale: PublicLocale;
  back: string;
  t: Pick<PublicDict, "language">;
  /** Шапка витрины: «RU · UZ» строчными капителями, без трека. */
  compact?: boolean;
}) {
  if (compact) {
    return (
      <form action={setPublicLocale} className="flex items-center" aria-label={t.language}>
        <input type="hidden" name="back" value={back} />
        {PUBLIC_LOCALES.map((l, i) => (
          <span key={l} className="flex items-center">
            {i > 0 && (
              <span aria-hidden className="text-[12px] text-ink-3">
                /
              </span>
            )}
            <button
              type="submit"
              name="locale"
              value={l}
              aria-pressed={l === locale}
              aria-label={PUBLIC_LOCALE_LABEL[l]}
              className={
                "min-h-11 min-w-9 px-1.5 text-[12px] font-medium uppercase tracking-[0.22em] transition-colors duration-200 " +
                "focus-visible:outline-none focus-visible:text-ink " +
                (l === locale ? "text-ink" : "text-ink-3 hover:text-ink-2")
              }
            >
              {l}
            </button>
          </span>
        ))}
      </form>
    );
  }
  return (
    // F2-A — iOS-сегменты (серый трек, белая выбранная «таблетка»).
    <form
      action={setPublicLocale}
      className="flex gap-0.5 rounded-[0.75rem] bg-ink/[0.06] p-0.5"
      aria-label={t.language}
    >
      <input type="hidden" name="back" value={back} />
      {PUBLIC_LOCALES.map((l) => (
        <button
          key={l}
          type="submit"
          name="locale"
          value={l}
          aria-pressed={l === locale}
          className={
            "min-h-11 rounded-[0.625rem] px-3 text-[15px] font-medium transition-colors duration-150 desk:min-h-8 desk:text-sm " +
            "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 " +
            (l === locale
              ? "bg-marble font-semibold text-ink shadow-[0_1px_3px_rgba(0,0,0,0.12)]"
              : "text-ink-2 active:opacity-60")
          }
        >
          {PUBLIC_LOCALE_LABEL[l]}
        </button>
      ))}
    </form>
  );
}
