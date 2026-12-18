// Витрина для гостей: шапка (знак ONYX, разделы, язык, «Вход») и подвал.
//
// Только для тех, кто НЕ вошёл: вошедшие (сотрудник, дизайнер) видят те же
// страницы в своей оболочке приложения (AppShell). Классы «dark pub» —
// тёмная тема-витрина (globals.css .pub): все блоки внутри берут её токены.
import Link from "next/link";
import type { ReactNode } from "react";
import { LOGO_SPHERE_SRC } from "@/components/login/logo-asset";
import LocaleSwitch from "@/components/public/LocaleSwitch";
import { htmlLangOf, type PublicDict, type PublicLocale } from "@/lib/public-i18n";

export type PublicShellTexts = Pick<
  PublicDict,
  | "language"
  | "navCollection"
  | "navShowroom3d"
  | "staffLogin"
  | "footerTagline"
  | "footerApp"
  | "footerPrivacy"
>;

const NAV_LINK =
  "inline-flex min-h-11 items-center text-[12px] font-medium uppercase tracking-[0.22em] text-ink-2 transition-colors duration-200 hover:text-ink focus-visible:outline-none focus-visible:text-ink";

export function Wordmark({ size = "md" }: { size?: "md" | "lg" }) {
  const big = size === "lg";
  return (
    <span className="inline-flex items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={LOGO_SPHERE_SRC}
        alt=""
        aria-hidden="true"
        width={big ? 40 : 30}
        height={big ? 40 : 30}
        className={"block rounded-full " + (big ? "size-10" : "size-[30px]")}
      />
      <span
        className={
          "font-display font-medium leading-none tracking-[0.34em] text-ink " +
          (big ? "text-[30px]" : "text-[22px] md:text-[24px]")
        }
      >
        ONYX
      </span>
    </span>
  );
}

export default function PublicShell({
  locale,
  back,
  t,
  current,
  children,
}: {
  locale: PublicLocale;
  /** Куда вернуть после смены языка (тот же адрес). */
  back: string;
  t: PublicShellTexts;
  current?: "collection" | "showroom";
  children: ReactNode;
}) {
  const year = new Date().getFullYear();
  return (
    <div lang={htmlLangOf(locale)} className="dark pub flex min-h-[100dvh] flex-col">
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#0e0c09]/85 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-[1360px] items-center justify-between gap-4 px-5 md:h-20 md:px-10">
          <Link
            href="/katalog"
            aria-label="Onyx"
            className="shrink-0 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-honey/50"
          >
            <Wordmark />
          </Link>
          <nav aria-label="Onyx" className="hidden items-center gap-9 md:flex">
            <Link
              href="/katalog"
              aria-current={current === "collection" ? "page" : undefined}
              className={NAV_LINK + (current === "collection" ? " text-ink" : "")}
            >
              {t.navCollection}
            </Link>
            <Link
              href="/showroom-3d"
              aria-current={current === "showroom" ? "page" : undefined}
              className={NAV_LINK + (current === "showroom" ? " text-ink" : "")}
            >
              {t.navShowroom3d}
            </Link>
          </nav>
          <div className="flex items-center gap-2 md:gap-5">
            <LocaleSwitch locale={locale} back={back} t={t} compact />
            <Link
              href="/login"
              className="hidden min-h-11 items-center text-[12px] font-medium uppercase tracking-[0.22em] text-ink-3 transition-colors duration-200 hover:text-ink-2 sm:inline-flex"
            >
              {t.staffLogin}
            </Link>
          </div>
        </div>
      </header>

      <div className="flex-1">{children}</div>

      <footer className="mt-24 border-t border-white/[0.06]">
        <div className="mx-auto grid w-full max-w-[1360px] gap-10 px-5 py-14 md:grid-cols-[1.4fr_1fr] md:px-10 md:py-20">
          <div className="max-w-sm">
            <Wordmark size="lg" />
            <p className="mt-5 font-display text-[22px] leading-snug text-ink-2">{t.footerTagline}</p>
          </div>
          <nav aria-label={t.footerTagline} className="grid grid-cols-2 gap-x-8 gap-y-1 self-end md:justify-self-end">
            <Link href="/katalog" className={NAV_LINK}>
              {t.navCollection}
            </Link>
            <Link href="/showroom-3d" className={NAV_LINK}>
              {t.navShowroom3d}
            </Link>
            {/* Ссылка на Android-приложение — только в браузере (как на /login). */}
            <Link href="/ilova" className={NAV_LINK + " pub-app-link"}>
              {t.footerApp}
            </Link>
            <Link href="/maxfiylik" className={NAV_LINK}>
              {t.footerPrivacy}
            </Link>
            <Link href="/login" className={NAV_LINK}>
              {t.staffLogin}
            </Link>
          </nav>
        </div>
        <div className="mx-auto w-full max-w-[1360px] px-5 pb-[max(28px,env(safe-area-inset-bottom))] md:px-10">
          <hr className="pub-rule mb-6" />
          <p className="tnum text-[12px] uppercase tracking-[0.22em] text-ink-3">© {year} Onyx</p>
        </div>
      </footer>
    </div>
  );
}
