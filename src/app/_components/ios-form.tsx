// F2-C — формы склада (приёмка, правка партии, «Разбить») в виде
// сгруппированного списка iOS: заголовок группы НАД белым блоком (BlockTitle),
// внутри — поля набора (Field); вложенные части (узор, место, кусок) — не
// карточки с рамкой, а разделы того же блока через «волосок». Переключатели
// «вкл/выкл» — iOS-тумблер на нативном checkbox (роль, label и name те же).
// Только вид: без состояния, годится и в серверных, и в клиентских файлах.

import type { InputHTMLAttributes, ReactNode } from "react";
import { merge } from "@/components/ui/ios";
import { sectionTitleClass } from "@/components/ui/List";

/** Группа формы: заголовок над белым блоком, подпись под ним. */
export function FormGroup({
  title,
  titleAfter,
  footer,
  children,
  className = "",
  blockClassName = "",
  id,
}: {
  title?: ReactNode;
  titleAfter?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  blockClassName?: string;
  id?: string;
}) {
  const titleId = id ? `${id}-title` : undefined;
  return (
    <section id={id} aria-labelledby={title && titleId ? titleId : undefined} className={merge("min-w-0", className)}>
      {title && (
        <div className={sectionTitleClass}>
          <h2 id={titleId} className="min-w-0">
            {title}
          </h2>
          {titleAfter && <div className="shrink-0 text-[15px] font-normal">{titleAfter}</div>}
        </div>
      )}
      <div className={merge("rounded-card bg-marble p-4", blockClassName)}>{children}</div>
      {footer && <p className="px-4 pt-2 text-[13px] text-ink-2">{footer}</p>}
    </section>
  );
}

/**
 * Вложенная часть белого блока (узор, место, кусок): от края до края блока,
 * сверху — волосок-разделитель вместо рамки карточки.
 */
export const SUBGROUP = "-mx-4 border-t border-line px-4 pt-4";

/** iOS-тумблер на нативном checkbox (51×31, мёд во включённом). */
export const SWITCH =
  "relative h-[31px] w-[51px] shrink-0 cursor-pointer appearance-none rounded-full bg-ink/15 transition-colors duration-200 " +
  "before:absolute before:left-[2px] before:top-[2px] before:size-[27px] before:rounded-full before:bg-marble before:shadow-[0_2px_6px_rgb(0_0_0/0.18)] before:transition-transform before:duration-200 dark:before:bg-ink " +
  "checked:bg-honey checked:before:translate-x-5 " +
  "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 disabled:cursor-not-allowed disabled:opacity-40";

/** Строка «подпись — тумблер» (как ячейка «Настроек» iOS). */
export function SwitchRow({
  label,
  hint,
  className = "",
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: ReactNode; hint?: ReactNode }) {
  return (
    <label className={merge("flex min-h-11 cursor-pointer items-center justify-between gap-3 py-1", className)}>
      <span className="min-w-0">
        <span className="block text-[17px] leading-snug text-ink desk:text-[15px]">{label}</span>
        {hint && <span className="mt-0.5 block text-[13px] text-ink-2">{hint}</span>}
      </span>
      <input type="checkbox" className={SWITCH} {...input} />
    </label>
  );
}

/** Нативный выбор файла: кнопка-«таблетка» мёда вместо пунктирной рамки. */
export const FILE_INPUT =
  "block w-full min-w-0 text-[15px] text-ink-2 " +
  "file:mr-3 file:min-h-11 file:cursor-pointer file:rounded-full file:border-0 file:bg-honey/15 file:px-4 file:text-[15px] file:font-semibold file:text-honey-ink " +
  "hover:file:bg-honey/25 desk:file:min-h-9 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 rounded-full";

/**
 * Поле поиска iOS (Searchbar): серая «таблетка» с лупой, без подписи над
 * полем (подпись — aria-label). Внутри обычной GET-формы вызывающего.
 */
export function SearchInput({
  label,
  className = "",
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { label: string }) {
  return (
    <div className={merge("relative min-w-0 flex-1", className)}>
      <svg
        viewBox="0 0 24 24"
        width={18}
        height={18}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        type="search"
        inputMode="search"
        aria-label={label}
        className={
          "min-h-11 w-full rounded-field border border-transparent bg-ink/[0.06] pl-10 pr-3 text-base text-ink placeholder:text-ink-3 " +
          "focus:border-honey focus:bg-marble focus:outline-none focus:ring-[3px] focus:ring-honey/25 desk:min-h-9 desk:text-sm"
        }
        {...input}
      />
    </div>
  );
}

/** Итог/сводка внутри блока: тонированная плашка без рамки. */
export const TOTAL_PILL = "tnum rounded-field bg-ink/[0.05] px-3 py-2.5 text-[15px] font-semibold text-ink";
