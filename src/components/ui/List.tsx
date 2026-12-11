// Onyx UI — списки iOS (F1): ListSection + ListRow = Konsta `List strong inset`
// + `ListItem`. Server-component-friendly: классы — из рецептов Konsta
// (src/components/ui/ios.ts), ссылки — next/link. Главный строительный блок
// экранов: разделы центра, карточки клиента/камня, настройки.
//
//   <ListSection title="Сегодня" footer="Обновлено в 9:40">
//     <ListRow href="/otgruzki" media={<TruckIcon/>} title="Отгрузить" after="3" />
//     <ListRow title="Телефон" after="+998 90 …" />
//   </ListSection>
//
// ListRow: media (иконка/фото слева), title, subtitle (вторая строка ink-2),
// header (мелко над заголовком), after (справа: число, статус, сумма),
// chevron (по умолчанию — у ссылок), href (next/link) | onClick (кнопка).
// Разделитель — «волосок» Konsta (hairline), у последней строки его нет.

import Link from "next/link";
import type { MouseEventHandler, ReactNode } from "react";
import { LIST_BLOCK, LIST_ITEM, merge } from "./ios";

/** Заголовок секции (BlockTitle iOS): 17px полужирный ink-2 (и с мышью — крупно, легко найти). */
export const sectionTitleClass =
  "flex items-center justify-between gap-3 px-4 pb-2 text-[17px] font-semibold text-ink-2";

export function ListSection({
  title,
  titleAfter,
  footer,
  children,
  className = "",
  listClassName = "",
  id,
  as: Tag = "section",
}: {
  /** Заголовок над блоком (BlockTitle). */
  title?: ReactNode;
  /** Справа от заголовка: ссылка «Все», число. */
  titleAfter?: ReactNode;
  /** Подпись под блоком (BlockFooter): 13px ink-2. */
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  listClassName?: string;
  id?: string;
  as?: "section" | "div";
}) {
  const titleId = id ? `${id}-title` : undefined;
  return (
    <Tag id={id} aria-labelledby={title && titleId ? titleId : undefined} className={merge("mb-6", className)}>
      {title && (
        // Длинный заголовок + широкое «справа» (итог в двух валютах): на узком
        // экране правая часть уходит на свою строку, а не сжимает заголовок
        // до слова в строке.
        <div className={merge(sectionTitleClass, "flex-wrap gap-y-1")}>
          <h2 id={titleId} className={titleAfter ? "min-w-[min(100%,11rem)] flex-1" : "min-w-0"}>
            {title}
          </h2>
          {titleAfter && <div className="ms-auto shrink-0 text-[15px] font-normal">{titleAfter}</div>}
        </div>
      )}
      <ul className={merge(LIST_BLOCK, listClassName)}>{children}</ul>
      {footer && <p className="px-4 pt-2 text-[13px] text-ink-2">{footer}</p>}
    </Tag>
  );
}

/** Шеврон строки-ссылки (как у Konsta ListItem). */
export function RowChevronIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 8 14"
      width={8}
      height={14}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={merge(LIST_ITEM.chevron, "text-ink", className)}
    >
      <path d="M1 1l6 6-6 6" />
    </svg>
  );
}

export type ListRowProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  header?: ReactNode;
  after?: ReactNode;
  media?: ReactNode;
  /** Шеврон справа; по умолчанию — у строк-ссылок. */
  chevron?: boolean;
  href?: string;
  /** Внешняя/статическая страница — обычный <a>. */
  external?: boolean;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  /** Активная строка (выбрана) — тон мёда (боковое меню, выбор). */
  active?: boolean;
  /** Компактнее с мышью (`desk:`): боковое меню, плотные списки. */
  dense?: boolean;
  /**
   * Строка «подпись — значение» (карточка клиента, реквизиты): подпись слева
   * не переносится и не сжимается, длинное значение переносится в остатке.
   */
  kv?: boolean;
  /** Тон заголовка: мёд (действие), сердолик (опасное). */
  tone?: "default" | "honey" | "danger";
  className?: string;
  "aria-current"?: "page" | undefined;
  /** Для next/link. */
  prefetch?: boolean;
};

const TONE_TITLE = {
  default: "",
  honey: "text-honey-ink",
  danger: "text-carnelian",
} as const;

export function ListRow({
  title,
  subtitle,
  header,
  after,
  media,
  chevron,
  href,
  external = false,
  onClick,
  active = false,
  tone = "default",
  dense = false,
  kv = false,
  className = "",
  prefetch,
  ...rest
}: ListRowProps) {
  const isLink = Boolean(href);
  const interactive = isLink || Boolean(onClick);
  const showChevron = chevron ?? isLink;
  const contentClass = merge(
    interactive ? LIST_ITEM.contentLink : LIST_ITEM.content,
    "w-full text-left focus-visible:outline-none focus-visible:bg-ink/[0.06]",
    active && "bg-honey/18 dark:bg-honey/22",
    dense && "desk:min-h-9",
    className,
  );
  const body = (
    <>
      {media && (
        <div className={merge(LIST_ITEM.media, "items-center", dense && "desk:me-3 desk:py-1.5")}>{media}</div>
      )}
      <div
        className={merge(LIST_ITEM.inner, "min-w-0 group-last/row:hairline-transparent", dense && "desk:py-2")}
      >
        {header && <div className={LIST_ITEM.header}>{header}</div>}
        <div className={merge(LIST_ITEM.titleWrap, "gap-2", dense && "desk:min-h-6 desk:text-[15px]")}>
          <div
            className={merge(
              kv ? "max-w-[55%] flex-none whitespace-nowrap leading-snug" : "min-w-0 flex-1 leading-snug",
              TONE_TITLE[tone],
              active && "font-semibold text-honey-ink",
            )}
          >
            {title}
          </div>
          {after != null && after !== false && (
            // «after» не шире 62 % строки: длинное значение (две валюты, e-mail,
            // @ник) переносится внутри своей колонки, а не наезжает на подпись.
            <div
              className={merge(
                LIST_ITEM.after,
                "tnum min-w-0 max-w-[62%] shrink justify-end text-right text-[17px] break-words [&>*]:min-w-0",
                kv && "max-w-none flex-1",
              )}
            >
              {after}
            </div>
          )}
          {showChevron && <RowChevronIcon />}
        </div>
        {subtitle && <div className={merge(LIST_ITEM.text, "text-[15px] leading-snug")}>{subtitle}</div>}
      </div>
    </>
  );
  let el: ReactNode;
  if (href && external) {
    el = (
      <a href={href} className={contentClass} aria-current={rest["aria-current"]}>
        {body}
      </a>
    );
  } else if (href) {
    el = (
      <Link href={href} prefetch={prefetch} className={contentClass} aria-current={rest["aria-current"]}>
        {body}
      </Link>
    );
  } else if (onClick) {
    el = (
      <button type="button" onClick={onClick} className={contentClass}>
        {body}
      </button>
    );
  } else {
    el = <div className={contentClass}>{body}</div>;
  }
  return <li className="group/row">{el}</li>;
}

/** Иконка-плашка строки (как в «Настройках» iOS): 30px, скругление 8px. */
export function RowIcon({
  children,
  tone = "honey",
}: {
  children: ReactNode;
  tone?: "honey" | "ink" | "danger" | "success";
}) {
  const cls = {
    honey: "bg-honey text-on-gold",
    ink: "bg-ink/80 text-marble",
    danger: "bg-carnelian text-marble",
    success: "bg-malachite text-marble",
  }[tone];
  return (
    <span
      aria-hidden="true"
      className={`grid size-[30px] place-items-center rounded-lg [&>svg]:size-[18px] ${cls}`}
    >
      {children}
    </span>
  );
}
