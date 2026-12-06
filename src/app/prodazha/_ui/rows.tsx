// F2-B — строки-поля для форм продаж в виде iOS-формы (Settings / Konsta
// ListInput inline): подпись слева, значение/поле справа в той же белой
// ячейке inset-списка — без «серых коробок под подписью» веб-формы.
// Server-friendly (без хуков): годится и в серверных страницах, и в
// клиентских формах. Кладутся внутрь <ListSection> (kit) как <li>.
//
//   <ListSection title="Цена">
//     <FormRow label="Цена продажи" htmlFor="f-price" required error={…}>
//       <input id="f-price" className={rowInputClass} … />
//     </FormRow>
//   </ListSection>

import type { ReactNode } from "react";
import { LIST_ITEM, merge } from "@/components/ui/ios";
import { requiredMark } from "@/components/ui/Field";
import { SearchGlyph, UpDownIcon } from "./icons";

/** Поле ввода внутри строки: прозрачное, текст справа, 17px (16+ на касании). */
export const rowInputClass =
  "tnum min-h-11 w-full min-w-0 rounded-lg bg-transparent text-right text-[17px] text-ink " +
  "placeholder:text-ink-3 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 " +
  "disabled:opacity-40 aria-[invalid=true]:text-carnelian aria-[invalid=true]:placeholder:text-carnelian/60 " +
  "desk:min-h-9";

/** Поле на всю ширину строки (комментарий, имя): текст слева. */
export const rowInputLeftClass = merge(rowInputClass, "text-left");

/** Нативный select как «меню» iOS: значение справа (honey-ink), стрелки ⇅. */
export const rowSelectClass =
  "min-h-11 w-full min-w-0 cursor-pointer appearance-none truncate rounded-lg bg-transparent pe-6 text-right " +
  "text-[17px] text-ink-2 [text-align-last:right] focus:outline-none focus-visible:ring-[3px] " +
  "focus-visible:ring-honey/40 disabled:opacity-40 aria-[invalid=true]:text-carnelian desk:min-h-9";

/** Обёртка select + значок ⇅ справа. */
export function RowSelect({ children }: { children: ReactNode }) {
  return (
    <span className="relative flex min-w-0 flex-1 items-center justify-end">
      {children}
      <UpDownIcon className="pointer-events-none absolute right-0 text-ink-3" />
    </span>
  );
}

/**
 * Строка формы: подпись + контрол. `stacked` — подпись сверху мелко, контрол
 * на всю ширину (длинные значения: комментарий, поиск, сегменты).
 */
export function FormRow({
  label,
  htmlFor,
  required = false,
  children,
  error,
  errorId,
  hint,
  stacked = false,
  media,
  id,
  className = "",
}: {
  label?: ReactNode;
  htmlFor?: string;
  required?: boolean;
  children: ReactNode;
  error?: string;
  /** id сообщения об ошибке (aria-describedby у контрола). */
  errorId?: string;
  hint?: ReactNode;
  stacked?: boolean;
  media?: ReactNode;
  id?: string;
  className?: string;
}) {
  const labelEl = label ? (
    <label
      htmlFor={htmlFor}
      className={merge(
        stacked ? "block text-[13px] font-medium text-ink-2" : "shrink-0 text-[17px] text-ink desk:text-[15px]",
        required && requiredMark,
        !stacked && "max-w-[55%]",
      )}
    >
      {label}
    </label>
  ) : null;
  return (
    <li id={id} className={merge("group/row", className)}>
      <div className={merge(LIST_ITEM.content, "w-full")}>
        {media && <div className={merge(LIST_ITEM.media, "items-center")}>{media}</div>}
        <div className={merge(LIST_ITEM.inner, "min-w-0 py-1.5 group-last/row:hairline-transparent")}>
          {stacked ? (
            <div className="flex flex-col gap-0.5 pt-1.5">
              {labelEl}
              {children}
            </div>
          ) : (
            <div className="flex min-h-11 items-center gap-3 desk:min-h-9">
              {labelEl}
              <div className="flex min-w-0 flex-1 items-center justify-end gap-2">{children}</div>
            </div>
          )}
          {error ? (
            <p id={errorId} className="pb-1.5 text-[13px] font-medium text-carnelian">
              {error}
            </p>
          ) : hint ? (
            <p className="pb-1.5 text-[13px] text-ink-2">{hint}</p>
          ) : null}
        </div>
      </div>
    </li>
  );
}

/**
 * Строка выбора iOS (галочка справа у выбранной) на нативном radio/checkbox:
 * работает без JS, клавиатура — стрелки/пробел, диктор читает как радио.
 */
export function RadioRow({
  name,
  value,
  label,
  sub,
  defaultChecked,
  checked,
  onChange,
  type = "radio",
  disabled,
}: {
  name: string;
  value: string;
  label: ReactNode;
  sub?: ReactNode;
  defaultChecked?: boolean;
  checked?: boolean;
  onChange?: (checked: boolean) => void;
  type?: "radio" | "checkbox";
  disabled?: boolean;
}) {
  return (
    <li className="group/row">
      <label
        className={merge(
          LIST_ITEM.contentLink,
          "w-full cursor-pointer has-[:focus-visible]:bg-ink/[0.06] has-[:disabled]:cursor-default has-[:disabled]:opacity-40",
        )}
      >
        <input
          type={type}
          name={name}
          value={value}
          defaultChecked={defaultChecked}
          checked={checked}
          onChange={onChange ? (e) => onChange(e.target.checked) : undefined}
          disabled={disabled}
          className="peer sr-only"
        />
        <span className={merge(LIST_ITEM.inner, "flex min-w-0 items-center gap-3 group-last/row:hairline-transparent")}>
          <span className="min-w-0 flex-1">
            <span className="block text-[17px] leading-snug desk:text-[15px]">{label}</span>
            {sub && <span className="block text-[15px] leading-snug text-ink-2">{sub}</span>}
          </span>
          <svg
            viewBox="0 0 24 24"
            width={22}
            height={22}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.25}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="invisible shrink-0 text-honey-ink group-has-[:checked]/row:visible"
          >
            <path d="M20 6 9 17l-5-5" />
          </svg>
        </span>
      </label>
    </li>
  );
}

/** Строка-контейнер без подписи (сегменты, кнопки внутри белого блока). */
export function BlockRow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <li className="group/row">
      <div className={merge(LIST_ITEM.content, "w-full")}>
        <div className={merge(LIST_ITEM.inner, "min-w-0 group-last/row:hairline-transparent", className)}>
          {children}
        </div>
      </div>
    </li>
  );
}

/** Поле поиска iOS (Searchbar): серая капсула, лупа слева, 17px. */
export const searchInputClass =
  "min-h-11 w-full rounded-xl border border-transparent bg-ink/[0.07] ps-10 pe-3 text-[17px] text-ink " +
  "placeholder:text-ink-3 focus:border-honey focus:bg-marble focus:outline-none focus:ring-[3px] focus:ring-honey/25 " +
  "aria-[invalid=true]:border-carnelian aria-[invalid=true]:ring-[3px] aria-[invalid=true]:ring-carnelian/15 " +
  "desk:min-h-9 desk:text-[15px]";

export function SearchIconSlot() {
  return (
    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-3">
      <SearchGlyph />
    </span>
  );
}

/** Крупная сумма по центру (К оплате / Продажа оформлена). */
export function BigAmount({
  label,
  amount,
  sub,
  className = "",
}: {
  label?: ReactNode;
  amount: ReactNode;
  sub?: ReactNode;
  className?: string;
}) {
  return (
    <div className={merge("mb-6 px-4 text-center", className)}>
      {label && <p className="text-[15px] text-ink-2">{label}</p>}
      <p className="tnum text-[40px] font-bold leading-tight tracking-tight text-ink">{amount}</p>
      {sub && <p className="mt-0.5 text-[17px] text-ink-2">{sub}</p>}
    </div>
  );
}

/** Кружок с инициалами клиента (как в контактах iOS; p3 «Mono»). */
export function Monogram({ name }: { name: string }) {
  const ini = name
    .replace(/["«»]/g, "")
    .split(/\s+/)
    .filter((w) => /^\p{L}/u.test(w) && !/^(ООО|OOO|MChJ|ИП|ЧП|XK|YaTT)$/i.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="grid size-10 shrink-0 place-items-center rounded-full bg-stone-100 text-[15px] font-semibold text-ink-2"
    >
      {ini || "·"}
    </span>
  );
}

/**
 * Свёрнутые фильтры списка: строка «Фильтры ⌄» (белая ячейка), под ней —
 * блок строк-полей. Нативный <details>: без JS, клавиатура и диктор из коробки.
 */
export function FilterDisclosure({
  title,
  open = false,
  count = 0,
  children,
}: {
  title: ReactNode;
  open?: boolean;
  /** Сколько фильтров задано (число справа). */
  count?: number;
  children: ReactNode;
}) {
  return (
    <details className="group/f mb-6" open={open || undefined}>
      <summary
        className={merge(
          "flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-card bg-marble px-4",
          "text-[17px] text-ink active:bg-ink/[0.06] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40",
          "[&::-webkit-details-marker]:hidden desk:min-h-10 desk:text-[15px]",
        )}
      >
        <span>{title}</span>
        <span className="flex items-center gap-2 text-ink-2">
          {count > 0 && <span className="tnum rounded-full bg-honey px-2 text-[13px] font-semibold text-on-gold">{count}</span>}
          <svg
            viewBox="0 0 14 8"
            width={14}
            height={8}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="opacity-40 transition-transform group-open/f:rotate-180"
          >
            <path d="m1 1 6 6 6-6" />
          </svg>
        </span>
      </summary>
      <ul className="k-list relative mt-2 overflow-hidden rounded-card bg-marble">{children}</ul>
    </details>
  );
}

/**
 * Ячейка inset-списка со свободным содержимым (строка истории с действиями):
 * отступы и «волосок» как у ListRow, но разметку внутри задаёт страница.
 */
export function Cell({
  children,
  className = "",
  id,
}: {
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <li id={id} className="group/row">
      <div className={merge(LIST_ITEM.content, "w-full items-stretch")}>
        <div className={merge(LIST_ITEM.inner, "min-w-0 group-last/row:hairline-transparent", className)}>
          {children}
        </div>
      </div>
    </li>
  );
}
