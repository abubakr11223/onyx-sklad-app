// F2-D — локальные примитивы iOS для экранов «Клиенты / Отчёты / Управление /
// Партнёр» (поверх кита src/components/ui/*, сам кит не трогаем).
//
//   SearchBar      — поле поиска iOS (серая «таблетка» с лупой) + «Найти»
//   FilterChips    — горизонтальные чипы-ссылки фильтра (Konsta Chip)
//   FormSection    — сгруппированная форма iOS: белый блок, строки с волоском
//   FormRow        — строка формы: подпись слева, поле справа (или под ней)
//   RichRow        — строка списка без обрезки текста (ListRow режет 2 строки)
//   Avatar         — инициалы в круге (как «РС» в p3)
//   ToggleRow      — переключатель iOS на checkbox (форма не меняется)
//
// Все — server-friendly (без хуков). Цвета — только токены Onyx.

import Link from "next/link";
import type { InputHTMLAttributes, ReactNode } from "react";
import { chipClass } from "@/components/ui/Badge";
import { LIST_BLOCK, LIST_ITEM, merge } from "@/components/ui/ios";
import { RowChevronIcon, sectionTitleClass } from "@/components/ui/List";
import { SearchIcon } from "@/components/ui/Icons";

/** Ширина колонки страницы-формы / карточки: ≤760 по центру (планшет, ПК). */
export const FORM_MAIN = "mx-auto w-full max-w-[760px] p-4 pb-12 md:p-6 xl:p-8";
/** Страница-список: вся колонка контента (≤1200 задаёт оболочка). */
export const LIST_MAIN = "w-full p-4 pb-12 md:p-6 xl:p-8";

// ── Поиск и фильтры ────────────────────────────────────────────────────────

/**
 * Поле поиска iOS внутри GET-формы вызывающего: лупа, серая «таблетка»,
 * справа — текстовая кнопка «Найти» (Enter тоже отправляет).
 */
export function SearchBar({
  name = "q",
  id,
  defaultValue,
  placeholder,
  label,
  submitLabel,
}: {
  name?: string;
  id?: string;
  defaultValue?: string;
  placeholder?: string;
  /** Доступное имя поля. */
  label: string;
  submitLabel: string;
}) {
  return (
    <div className="flex items-center gap-1">
      <div className="relative min-w-0 flex-1">
        <SearchIcon
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 size-[18px] -translate-y-1/2 text-ink-2"
        />
        <input
          id={id ?? name}
          name={name}
          type="search"
          enterKeyHint="search"
          defaultValue={defaultValue}
          placeholder={placeholder}
          aria-label={label}
          autoComplete="off"
          className={
            "min-h-11 w-full rounded-[12px] border border-transparent bg-ink/[0.07] pl-10 pr-3 text-[17px] text-ink " +
            "placeholder:text-ink-2 focus:border-honey focus:bg-marble focus:outline-none focus:ring-[3px] focus:ring-honey/25 " +
            "desk:min-h-9 desk:text-[15px] [&::-webkit-search-cancel-button]:appearance-none"
          }
        />
      </div>
      <button
        type="submit"
        className="min-h-11 shrink-0 rounded-full px-3 text-[17px] font-medium text-honey-ink active:bg-honey/15 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 desk:min-h-9 desk:text-[15px]"
      >
        {submitLabel}
      </button>
    </div>
  );
}

export type ChipLink = { href: string; label: ReactNode; active: boolean };

/** Чипы-ссылки фильтра в одну прокручиваемую строку (без переноса). */
export function FilterChips({
  items,
  label,
  className = "",
}: {
  items: ChipLink[];
  label: string;
  className?: string;
}) {
  return (
    <nav
      aria-label={label}
      className={merge(
        "-mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0",
        className,
      )}
    >
      {items.map((c) => (
        <Link
          key={c.href}
          href={c.href}
          aria-current={c.active ? "true" : undefined}
          className={chipClass(c.active, "min-h-11 shrink-0 whitespace-nowrap px-4 desk:min-h-8")}
        >
          {c.label}
        </Link>
      ))}
    </nav>
  );
}

// ── Сгруппированная форма iOS ─────────────────────────────────────────────

/** Белый блок формы с заголовком секции и подписью снизу. */
export function FormSection({
  title,
  footer,
  children,
  className = "",
  id,
}: {
  title?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={merge("mb-6", className)}>
      {title && (
        <div className={sectionTitleClass}>
          <h2 className="min-w-0">{title}</h2>
        </div>
      )}
      <ul className={LIST_BLOCK}>{children}</ul>
      {footer && <div className="px-4 pt-2 text-[13px] text-ink-2">{footer}</div>}
    </section>
  );
}

/** Поле строки формы: без фона и рамки, текст справа (как «Настройки» iOS). */
export const rowInputClass =
  "min-h-11 w-full min-w-0 flex-1 bg-transparent text-right text-[17px] text-ink placeholder:text-ink-3 " +
  "focus:outline-none disabled:opacity-40 desk:min-h-9 desk:text-[15px]";
/** То же — во всю ширину под подписью (поле длинное: пароль, адрес). */
export const rowInputWideClass =
  "min-h-11 w-full min-w-0 bg-transparent text-[17px] text-ink placeholder:text-ink-3 focus:outline-none desk:min-h-9 desk:text-[15px]";
/** Выпадающий список строки: значение справа ink-2, стрелка ⌃⌄. */
export const rowSelectClass =
  "min-h-11 w-full min-w-0 cursor-pointer appearance-none bg-transparent pr-6 text-right text-[17px] text-ink-2 " +
  "focus:outline-none desk:min-h-9 desk:text-[15px] [text-align-last:right]";

/** Стрелка «вверх-вниз» у списка выбора (UIMenu iOS). */
export function SelectChevrons({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 10 16"
      width={10}
      height={16}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={merge("pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 text-ink-2", className)}
    >
      <path d="M1.5 5.5 5 2l3.5 3.5M1.5 10.5 5 14l3.5-3.5" />
    </svg>
  );
}

/** Строка формы: подпись слева + поле справа; `stacked` — поле под подписью. */
export function FormRow({
  label,
  htmlFor,
  children,
  stacked = false,
  hint,
  error,
  required = false,
}: {
  label: ReactNode;
  htmlFor?: string;
  children: ReactNode;
  stacked?: boolean;
  /** Мелкая строка под полем внутри ячейки. */
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
}) {
  const labelEl = (
    <label
      htmlFor={htmlFor}
      className={merge(
        stacked ? "block pt-2.5 text-[13px] font-medium text-ink-2" : "shrink-0 text-[17px] text-ink desk:text-[15px]",
        required && "after:ml-0.5 after:text-carnelian after:content-['*']",
      )}
    >
      {label}
    </label>
  );
  return (
    <li className="group/row focus-within:bg-honey/[0.08]">
      <div className="ps-4">
        <div className="relative pe-4 hairline-b group-last/row:hairline-transparent">
          {stacked ? (
            <>
              {labelEl}
              <div className="relative">{children}</div>
            </>
          ) : (
            <div className="flex min-h-11 items-center gap-3">
              {labelEl}
              <div className="relative flex min-w-0 flex-1 items-center justify-end">{children}</div>
            </div>
          )}
          {error ? (
            <p className="pb-2 text-[13px] font-medium text-carnelian">{error}</p>
          ) : hint ? (
            <p className="pb-2 text-[13px] text-ink-2">{hint}</p>
          ) : null}
        </div>
      </div>
    </li>
  );
}

/**
 * Переключатель iOS на обычном checkbox (name/value формы не меняются):
 * трек мёда во включённом состоянии, белая «ручка».
 */
export function Toggle({
  className = "",
  ...input
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  return (
    <span className={merge("relative inline-flex h-[31px] w-[51px] shrink-0", className)}>
      <input type="checkbox" className="peer absolute inset-0 z-10 m-0 cursor-pointer opacity-0" {...input} />
      <span
        aria-hidden="true"
        className="absolute inset-0 rounded-full bg-ink/15 transition-colors duration-200 peer-checked:bg-honey peer-focus-visible:ring-[3px] peer-focus-visible:ring-honey/40"
      />
      <span
        aria-hidden="true"
        className="absolute left-[2px] top-[2px] size-[27px] rounded-full bg-marble shadow-[0_3px_8px_rgba(0,0,0,0.15),0_1px_1px_rgba(0,0,0,0.16)] transition-transform duration-200 peer-checked:translate-x-5"
      />
    </span>
  );
}

/** Строка-кнопка внутри блока (действие формы): текст мёда/сердолика. */
export const rowButtonClass = (tone: "honey" | "danger" = "honey") =>
  merge(
    "flex min-h-11 w-full items-center justify-center px-4 text-[17px] font-medium",
    "focus-visible:outline-none focus-visible:bg-ink/[0.06] active:bg-ink/[0.06] disabled:opacity-40 desk:min-h-9 desk:text-[15px]",
    tone === "danger" ? "text-carnelian" : "text-honey-ink",
  );

// ── Строки списка ─────────────────────────────────────────────────────────

/**
 * Строка списка, как ListRow, но текст под заголовком не обрезается и можно
 * положить свой контент (`children`) — несколько строк деталей, кнопки.
 */
export function RichRow({
  title,
  header,
  subtitle,
  after,
  media,
  href,
  chevron,
  children,
  className = "",
  id,
}: {
  title: ReactNode;
  header?: ReactNode;
  subtitle?: ReactNode;
  after?: ReactNode;
  media?: ReactNode;
  href?: string;
  chevron?: boolean;
  children?: ReactNode;
  className?: string;
  id?: string;
}) {
  const showChevron = chevron ?? Boolean(href);
  const head = (
    <>
      {header && <div className={LIST_ITEM.header}>{header}</div>}
      <div className="flex min-h-7 items-start justify-between gap-2 text-[17px]">
        <div className="min-w-0 flex-1 leading-snug text-ink">{title}</div>
        {after != null && after !== false && (
          <div className="tnum flex shrink-0 items-center gap-1 ps-1 text-[17px] text-ink-2">{after}</div>
        )}
        {showChevron && <RowChevronIcon className="mt-1.5" />}
      </div>
      {subtitle && <div className="mt-0.5 text-[15px] leading-snug text-ink-2">{subtitle}</div>}
    </>
  );
  return (
    <li id={id} className="group/row">
      <div className={merge("flex ps-4", className)}>
        {media && <div className="me-3 flex shrink-0 items-start py-3">{media}</div>}
        <div className="min-w-0 flex-1 py-3 pe-4 hairline-b group-last/row:hairline-transparent relative">
          {href ? (
            <Link
              href={href}
              className="-my-1 block rounded-[10px] py-1 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 active:opacity-60"
            >
              {head}
            </Link>
          ) : (
            head
          )}
          {children}
        </div>
      </div>
    </li>
  );
}

/** Инициалы в круге (аватар клиента/сотрудника, как в p3). */
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const initials =
    name
      .replace(/[«»"'()]/g, " ")
      .split(/\s+/)
      .filter((w) => w && !/^(ООО|ОАО|ЗАО|ИП|MChJ|XK|AJ|LLC)$/i.test(w))
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "·";
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className="grid shrink-0 place-items-center rounded-full bg-ink/[0.12] text-[15px] font-semibold text-ink-2"
    >
      {initials}
    </span>
  );
}

/** Вторичная ссылка-строка «Показать ещё» под списком (на всю ширину блока). */
export function MoreLink({
  href,
  children,
  scroll,
}: {
  href: string;
  children: ReactNode;
  /** false — дорисовка на месте: прокрутка не прыгает наверх. */
  scroll?: boolean;
}) {
  return (
    <div className="-mt-3 mb-6">
      <Link
        href={href}
        scroll={scroll}
        className="flex min-h-11 items-center justify-center rounded-card bg-marble text-[17px] font-medium text-honey-ink active:bg-ink/[0.06] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 desk:min-h-9 desk:text-[15px]"
      >
        {children}
      </Link>
    </div>
  );
}
