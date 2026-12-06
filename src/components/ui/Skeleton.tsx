// Onyx UI — скелетон загрузки: плашка по форме контента (stone-100 —
// в тёмной теме темнеет вместе с ячейками) вместо спиннера на весь экран.
// Мягкая пульсация (отключается «уменьшить движение», globals.css).

export default function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={["onyx-skeleton animate-pulse", className].join(" ")} />;
}
