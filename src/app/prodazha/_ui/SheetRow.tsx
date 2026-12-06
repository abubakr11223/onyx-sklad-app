"use client";

// F2-B — строка списка, которая по тапу открывает лист действий (iOS sheet):
// бронь, образец, долг. Вид строки — как ListRow (kit), содержимое листа
// рендерит сервер (формы с server actions приходят через children).
// `anchorId` — якорь строки (ссылки из Telegram «#debt-…»): совпал с hash
// при открытии страницы — лист открывается сразу.

import { useEffect, type ReactNode } from "react";
import Sheet, { useSheetState } from "./Sheet";
import { RowChevronIcon } from "@/components/ui/List";
import { LIST_ITEM, merge } from "@/components/ui/ios";

export default function SheetRow({
  title,
  subtitle,
  header,
  after,
  media,
  sheetTitle,
  children,
  anchorId,
  tone = "default",
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  header?: ReactNode;
  after?: ReactNode;
  media?: ReactNode;
  sheetTitle: ReactNode;
  /** Содержимое листа (детали + действия). */
  children: ReactNode;
  anchorId?: string;
  /** danger — строка-предупреждение (просрочка): заголовок сердоликом. */
  tone?: "default" | "danger";
}) {
  // Лист закрывается сам после редиректа server action (см. useSheetState).
  const { open, setOpen, close, show } = useSheetState();
  useEffect(() => {
    if (anchorId && window.location.hash === `#${anchorId}`) {
      setOpen(true);
    }
  }, [anchorId, setOpen]);
  return (
    <li id={anchorId} className="group/row scroll-mt-24 target:[&>button]:bg-honey/15">
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={show}
        className={merge(
          LIST_ITEM.contentLink,
          "w-full text-left focus-visible:bg-ink/[0.06] focus-visible:outline-none",
        )}
      >
        {media && <div className={merge(LIST_ITEM.media, "items-center")}>{media}</div>}
        <div className={merge(LIST_ITEM.inner, "min-w-0 group-last/row:hairline-transparent")}>
          {header && <div className={LIST_ITEM.header}>{header}</div>}
          <div className={merge(LIST_ITEM.titleWrap, "gap-2")}>
            <div className={merge("min-w-0 flex-1 leading-snug", tone === "danger" && "text-carnelian")}>
              {title}
            </div>
            {after != null && after !== false && (
              <div className={merge(LIST_ITEM.after, "tnum text-[17px]")}>{after}</div>
            )}
            <RowChevronIcon />
          </div>
          {subtitle && (
            <div className={merge(LIST_ITEM.text, "line-clamp-none text-[15px] leading-snug")}>{subtitle}</div>
          )}
        </div>
      </button>
      <Sheet open={open} onClose={close} title={sheetTitle} titleId={anchorId ? `${anchorId}-title` : undefined}>
        {children}
      </Sheet>
    </li>
  );
}
