// Тендер ТЗ T-18 / T-19 — вход на /razbit/forma и /razbit/rez без камня
// (?slab= / ?piece= нет или единица не найдена): код с этикетки → нужная
// плита или кусок. Обычная GET-форма (?code=), без клиентского кода.

import Link from "next/link";
import { inputClass, labelClass, errorClass } from "@/components/ui/Field";
import { buttonClass } from "@/components/ui/Button";
import type { Locale } from "@/lib/i18n/locale";
import shapeDict from "@/i18n/shape";

export default function UnitEntry({
  path,
  code,
  notFound,
  locale,
}: {
  /** /razbit/forma | /razbit/rez */
  path: string;
  /** Что ввели в прошлый раз (?code=). */
  code: string;
  /** Показать «Камень не найден» (был код или битая ссылка). */
  notFound: boolean;
  locale: Locale;
}) {
  const t = shapeDict[locale].entry;
  return (
    <section className="rounded-card bg-marble p-4">
      <form method="get" action={path} className="flex flex-col gap-3">
        <label htmlFor="unit-code" className="flex flex-col gap-1.5">
          <span className={labelClass}>{t.code}</span>
          <input
            id="unit-code"
            name="code"
            defaultValue={code}
            placeholder="ONX-…"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className={inputClass + " font-mono"}
            aria-invalid={notFound ? true : undefined}
          />
          {notFound && (
            <span role="alert" className={errorClass}>
              {t.notFound}
            </span>
          )}
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={buttonClass("primary", "md")}>
            {t.open}
          </button>
          <Link href="/poisk" className={buttonClass("ghost", "md")}>
            {t.find}
          </Link>
        </div>
      </form>
    </section>
  );
}
