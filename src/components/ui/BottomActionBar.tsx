// Onyx UI — липкая панель главного действия внизу экрана (Konsta Toolbar,
// как «Продать» / «Оплата» в прототипе p3). На телефоне стоит НАД нижней
// панелью вкладок (--onyx-tabbar-h) с учётом безопасной зоны; от 768px
// вкладок нет — у нижнего края колонки контента. Фон — размытый травертин,
// поэтому список под ней читается. Server-friendly.
//
//   <BottomActionBar>
//     <SubmitButton size="lg" className="flex-1">Оформить</SubmitButton>
//   </BottomActionBar>

import type { ReactNode } from "react";
import { merge } from "./ios";

export default function BottomActionBar({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={merge(
        "sticky z-10 -mx-4 mt-4 flex items-center gap-2 px-4 pb-3 pt-3 md:-mx-6 md:px-6 xl:-mx-8 xl:px-8",
        "bottom-[calc(var(--onyx-tabbar-h)+env(safe-area-inset-bottom))] md:bottom-[env(safe-area-inset-bottom)]",
        "bg-travertine/85 backdrop-blur-md [&>*]:min-w-0",
        // Две кнопки в ряд: ширина — по подписи (длинная «Забронировать» не
        // режется рядом с короткой «Продать»), поля поуже.
        "[&>*:not(:only-child)]:flex-auto [&>*:not(:only-child)]:px-3",
        className,
      )}
    >
      {children}
    </div>
  );
}
