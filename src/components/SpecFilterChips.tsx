// Тендер ТЗ §4.1 (T-03) — чипы-фильтры «Применение» и «Тег» для каталога и
// поиска. Ссылки (GET, без JS): повторное нажатие снимает фильтр, остальные
// параметры адреса сохраняются; курсор «Показать ещё» сбрасывается.
// Длинный справочник тегов (больше TAG_CHIPS_MAX) — вместо ряда чипов
// выпадающий список (GET-форма с теми же параметрами адреса).

import Link from "next/link";
import { chipClass } from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import { inputClass } from "@/components/ui/Field";
import { CHIP_SCROLLER } from "@/app/kamen/_ui/ios-blocks";
import { hrefWithParams } from "@/lib/catalog-chips";
import type { Locale } from "@/lib/i18n/locale";
import specsDict from "@/i18n/specs";
import { carriedParams, sameTagName, STONE_APPLICATIONS, TAG_CHIPS_MAX } from "@/lib/stone-specs";

type SP = Record<string, string | string[] | undefined>;

export default function SpecFilterChips({
  path,
  sp,
  tags,
  activeTag,
  activeApp,
  locale,
  hash = "",
  className = "",
}: {
  path: string;
  sp: SP;
  tags: readonly string[];
  activeTag: string;
  activeApp: string;
  locale: Locale;
  hash?: string;
  className?: string;
}) {
  const t = specsDict[locale] ?? specsDict.ru;
  const chip = (on: boolean) => chipClass(on, "min-h-11 shrink-0 px-4 desk:min-h-9");
  // «Показать ещё» (after/pn) от другого набора фильтров — сбрасываем.
  const href = (patch: Record<string, string | null>) =>
    hrefWithParams(path, sp, { after: null, pn: null, ...patch }, hash);
  const tagShown = activeTag && !tags.some((x) => sameTagName(x, activeTag)) ? [activeTag, ...tags] : tags;

  return (
    <div className={className}>
      <div className={CHIP_SCROLLER} role="group" aria-label={t.filter.application}>
        {STONE_APPLICATIONS.map((a) => {
          const on = activeApp === a;
          return (
            <Link key={a} href={href({ app: on ? null : a })} aria-current={on ? "true" : undefined} className={chip(on)}>
              {t.app[a]}
            </Link>
          );
        })}
      </div>
      {tags.length > TAG_CHIPS_MAX ? (
        <form method="get" action={path} className="mt-2 flex items-center gap-2">
          {carriedParams(sp).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          <label className="min-w-0 flex-1">
            <span className="sr-only">{t.filter.tag}</span>
            <select name="tag" defaultValue={activeTag} className={inputClass}>
              <option value="">{t.filter.anyTag}</option>
              {tagShown.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className={buttonClass("secondary", "md", "shrink-0")}>
            {t.filter.apply}
          </button>
        </form>
      ) : (
        tagShown.length > 0 && (
          <div className={CHIP_SCROLLER + " mt-2"} role="group" aria-label={t.filter.tag}>
            {tagShown.map((name) => {
              const on = !!activeTag && sameTagName(name, activeTag);
              return (
                <Link
                  key={name}
                  href={href({ tag: on ? null : name })}
                  aria-current={on ? "true" : undefined}
                  className={chip(on)}
                >
                  {name}
                </Link>
              );
            })}
          </div>
        )
      )}
    </div>
  );
}
