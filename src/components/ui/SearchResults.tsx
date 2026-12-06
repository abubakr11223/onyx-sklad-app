// Onyx UI — список результатов выпадающего поиска (iOS-меню, F1): блок,
// клиент, партия — один общий вид. Строки 44px на касании (36px с мышью), совпадение
// с запросом — полужирным. Сам поиск (запрос к серверу, задержка) остаётся у
// формы — компонент только рисует результаты.

import type { ReactNode } from "react";

/** Подсветка совпадения: часть `text`, совпавшая с `query`, — полужирная. */
export function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const i = text.toLocaleLowerCase("ru").indexOf(q.toLocaleLowerCase("ru"));
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <strong className="font-semibold text-ink">{text.slice(i, i + q.length)}</strong>
      {text.slice(i + q.length)}
    </>
  );
}

export type SearchResultItem = {
  key: string;
  onSelect: () => void;
  content: ReactNode;
};

export default function SearchResults({
  items,
  className = "",
}: {
  items: SearchResultItem[];
  className?: string;
}) {
  if (items.length === 0) return null;
  return (
    <ul
      className={[
        "max-h-72 overflow-y-auto rounded-2xl bg-marble py-1 shadow-pop",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {items.map((it) => (
        <li key={it.key}>
          <button
            type="button"
            onClick={it.onSelect}
            className="flex min-h-11 w-full items-center gap-1 px-4 text-left text-[17px] text-ink transition-colors duration-150 hover:bg-ink/[0.04] active:bg-ink/10 focus-visible:bg-ink/[0.06] focus-visible:outline-none desk:min-h-9 desk:px-3 desk:text-sm"
          >
            {it.content}
          </button>
        </li>
      ))}
    </ul>
  );
}
