// F2-A — локальные iOS-блоки экранов «Камни» (/kamen, /k, /katalog, /poisk,
// /shourum, /podborki, /karta-sklada, /q …). Не кит: собраны из рецептов кита
// (sectionTitleClass, токены) для свободного содержимого, которое не строки
// ListRow — формы, сетки фото, длинные пояснения.
//
//   <Section title="Цена" footer="Видят только сотрудники">
//     …свободное содержимое в белом блоке…
//   </Section>
//
//   <Section title="Партии" flush>
//     <ul className={ROWS}><li className={ROW}>…</li></ul>
//   </Section>
//
// Server-friendly.

import type { ReactNode } from "react";
import { sectionTitleClass } from "@/components/ui/List";
import { merge } from "@/components/ui/ios";
import InfoHint from "@/components/InfoHint";

/** Секция iOS: заголовок НАД белым блоком (не внутри), подпись — под ним. */
export function Section({
  title,
  titleAfter,
  footer,
  hint,
  id,
  children,
  className = "",
  bodyClassName = "",
  flush = false,
}: {
  /** Короткая подсказка за значком «i» у заголовка (вместо абзаца под блоком). */
  hint?: string;
  title?: ReactNode;
  /** Справа от заголовка: статус, ссылка «Все», кнопка. */
  titleAfter?: ReactNode;
  /** Пояснение под блоком (13px ink-2). */
  footer?: ReactNode;
  id?: string;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  /** Без внутренних полей — для строк ROW на всю ширину блока. */
  flush?: boolean;
}) {
  const titleId = id ? `${id}-title` : undefined;
  return (
    <section
      id={id}
      aria-labelledby={title && titleId ? titleId : undefined}
      className={merge("mb-6 min-w-0 scroll-mt-20", className)}
    >
      {title && (
        <div className={merge(sectionTitleClass, "flex-wrap")}>
          <h2 id={titleId} className="min-w-0">
            {title}
          </h2>
          {(titleAfter || hint) && (
            <div className="flex shrink-0 items-center gap-2 text-[15px] font-normal">
              {titleAfter}
              {hint && <InfoHint text={hint} className="-my-2.5 -me-2.5 desk:-my-1 desk:-me-1" />}
            </div>
          )}
        </div>
      )}
      <div
        className={merge(
          "min-w-0 overflow-hidden rounded-card bg-marble",
          !flush && "p-4 md:p-5",
          bodyClassName,
        )}
      >
        {children}
      </div>
      {footer && <div className="px-4 pt-2 text-[13px] leading-snug text-ink-2">{footer}</div>}
    </section>
  );
}

/** Список строк внутри белого блока: тонкие разделители с отступом слева. */
export const ROWS = "divide-y divide-line";

/** Строка свободного содержимого (не ListRow): поля iOS, ≥44px. */
export const ROW = "min-h-11 px-4 py-3 text-[17px] text-ink";

/** Строка «подпись — значение» (как ListRow без ссылки), для <div>/<li>. */
export function KeyRow({
  label,
  value,
  sub,
  className = "",
}: {
  label: ReactNode;
  value?: ReactNode;
  sub?: ReactNode;
  className?: string;
}) {
  return (
    <div className={merge("flex min-h-11 items-start justify-between gap-3 px-4 py-3", className)}>
      <div className="min-w-0 text-[17px] leading-snug text-ink">
        {label}
        {sub && <div className="mt-0.5 text-[15px] text-ink-2">{sub}</div>}
      </div>
      {value != null && value !== false && (
        <div className="tnum min-w-0 shrink text-right text-[17px] leading-snug text-ink-2 [overflow-wrap:anywhere]">
          {value}
        </div>
      )}
    </div>
  );
}

/**
 * Строка формы iOS: подпись слева, поле справа без рамки (как «Настройки»).
 * Для <label> — клик по подписи ставит фокус в поле.
 */
export const FORM_ROW =
  "flex min-h-11 items-center justify-between gap-3 px-4 py-0.5 text-[17px] text-ink";

/** Поле внутри FORM_ROW: прозрачное, справа, 16px+ (без зума iOS). */
export const ROW_INPUT =
  "min-h-11 min-w-0 flex-1 bg-transparent text-right text-[17px] text-ink placeholder:text-ink-3 focus:outline-none desk:text-[15px]";

/** <select> внутри FORM_ROW. */
export const ROW_SELECT =
  "min-h-11 min-w-0 max-w-[60%] cursor-pointer appearance-none bg-transparent pe-1 text-right text-[17px] text-ink-2 focus:outline-none desk:text-[15px]";

/** Поле на всю ширину внутри блока (многострочный текст, длинное значение). */
export const BLOCK_INPUT =
  "block w-full min-h-11 bg-transparent px-4 py-3 text-[17px] text-ink placeholder:text-ink-3 focus:outline-none desk:text-[15px]";

/** Белая «пилюля» поиска на травертине (как в прототипе p3). */
export const SEARCH_INPUT =
  "h-12 w-full rounded-full bg-marble ps-11 pe-4 text-[17px] text-ink placeholder:text-ink-3 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 desk:h-11 desk:text-[15px]";

/** Ряд чипов с горизонтальной прокруткой (на телефоне — до края экрана). */
export const CHIP_SCROLLER =
  "-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:-mx-0 md:flex-wrap md:overflow-visible md:px-0 [&::-webkit-scrollbar]:hidden";

/** Значок лупы для SEARCH_INPUT (абсолютный слева). */
export function SearchGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      aria-hidden="true"
      className="pointer-events-none absolute start-4 top-1/2 size-5 -translate-y-1/2 text-ink-3"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}
