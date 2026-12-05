// R2 — «Нет доступа» (server-компонент). Страница закрыта текущей роли.
// Вместо тупика с одной ссылкой — перечисляем разделы, которые роли ДОСТУПНЫ
// (тот же canAccessNav), чтобы это была подсказка-редирект, а не глухой угол.
// Caps читаются здесь же (getCapabilities) — вызывающие рендерят <NoAccess/>
// без пропов, контракт не меняется.

import Link from "next/link";
import { getCapabilities } from "@/lib/session";
import { visibleNavItems } from "@/components/nav-items";
import { getLocale } from "@/lib/i18n/server";
import common from "@/i18n/common";

export default async function NoAccess() {
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const m = common[locale];
  const sections = visibleNavItems(caps, locale);

  return (
    <div className="rounded-card border border-line bg-paper-2/60 p-6 text-center">
      <h1 className="text-display font-semibold text-ink">{m.noAccess}</h1>
      <p className="mt-2 text-base text-ink-2">{m.noAccessBody}</p>

      <ul className="mx-auto mt-5 flex max-w-md flex-col gap-2">
        {sections.map((section) => {
          const cls =
            "flex min-h-11 items-center gap-2.5 rounded-field border border-line bg-marble px-4 text-left text-ink transition-colors duration-150 hover:border-honey hover:text-honey-ink";
          const body = (
            <>
              <section.Icon
                width={20}
                height={20}
                className="shrink-0 text-gold-deep"
              />
              <span className="shrink-0 font-semibold">{section.label}</span>
              <span className="ml-auto text-right text-sm text-ink-2">
                {section.description}
              </span>
            </>
          );
          return (
            <li key={section.href}>
              {section.external ? (
                <a href={section.href} className={cls}>
                  {body}
                </a>
              ) : (
                <Link href={section.href} className={cls}>
                  {body}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
