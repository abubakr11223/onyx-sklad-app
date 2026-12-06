"use client";

// F2-D — фильтр-«чип» с выпадающим списком (как UIMenu iOS): серый чип
// «Менеджер: Все ⌄», выбор сразу отправляет GET-форму фильтров (значение
// остаётся в ссылке, как раньше). Нативный <select> — работает на любом
// телефоне без своих виджетов. Прозрачный <select> лежит поверх всего чипа:
// нажатие в любом месте чипа (не только на значение) открывает список.

import { Children, isValidElement, useState, type ReactNode, type SelectHTMLAttributes } from "react";
import { merge } from "@/components/ui/ios";

type OptionProps = { value?: string | number; children?: ReactNode };

/** Подпись выбранного <option> из children (для видимого текста чипа). */
function optionText(children: ReactNode, value: string): ReactNode {
  let first: ReactNode = null;
  let found: ReactNode = null;
  Children.forEach(children, (c) => {
    if (!isValidElement<OptionProps>(c)) return;
    const v = String(c.props.value ?? "");
    if (first === null) first = c.props.children;
    if (found === null && v === value) found = c.props.children;
  });
  return found ?? first;
}

export default function FilterSelect({
  label,
  active = false,
  className = "",
  children,
  defaultValue,
  ...select
}: Omit<SelectHTMLAttributes<HTMLSelectElement>, "onChange" | "defaultValue"> & {
  /** Подпись чипа перед значением. */
  label: string;
  /** Выбрано не «Все» — чип мёдом. */
  active?: boolean;
  defaultValue?: string;
  children: ReactNode;
}) {
  const [value, setValue] = useState(defaultValue ?? "");
  return (
    <label
      className={merge(
        "relative inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 rounded-full pl-4 pr-8 text-[15px] font-medium desk:min-h-8 desk:text-sm",
        "focus-within:ring-[3px] focus-within:ring-honey/40",
        active ? "bg-honey text-on-gold" : "bg-ink/[0.06] text-ink",
        className,
      )}
    >
      <span className="whitespace-nowrap">{label}:</span>
      <span aria-hidden="true" className="max-w-[11rem] truncate font-semibold">
        {optionText(children, value)}
      </span>
      <select
        {...select}
        defaultValue={defaultValue}
        onChange={(e) => {
          setValue(e.currentTarget.value);
          e.currentTarget.form?.requestSubmit();
        }}
        // 16px — iOS не увеличивает страницу при фокусе; сам select невидим.
        className="absolute inset-0 size-full cursor-pointer appearance-none rounded-full bg-transparent text-[16px] opacity-0"
      >
        {children}
      </select>
      <svg
        viewBox="0 0 12 8"
        width={12}
        height={8}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
      >
        <path d="m1 1.5 5 5 5-5" />
      </svg>
    </label>
  );
}
