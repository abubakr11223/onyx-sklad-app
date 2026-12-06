// Onyx UI — сетка фото камня (F1): 2 колонки на телефоне, 3 на планшете,
// 4 на десктопе; квадратные плитки со скруглением iOS. Server-friendly.
//
//   <PhotoGrid>
//     {stones.map((s) => (
//       <PhotoTile key={s.id} href={`/kamen/${s.id}`} src={s.photo} alt={s.name}
//         title={s.name} subtitle="12 плит · 38 м²" />
//     ))}
//   </PhotoGrid>

import Link from "next/link";
import type { ReactNode } from "react";
import { merge } from "./ios";

export default function PhotoGrid({
  children,
  className = "",
  label,
}: {
  children: ReactNode;
  className?: string;
  /** Подпись списка для скринридера. */
  label?: string;
}) {
  return (
    <ul
      aria-label={label}
      className={merge("grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4", className)}
    >
      {children}
    </ul>
  );
}

export function PhotoTile({
  href,
  src,
  alt,
  title,
  subtitle,
  badge,
}: {
  href?: string;
  /** null — плитка-заглушка (нет фото). */
  src: string | null;
  alt: string;
  title?: ReactNode;
  subtitle?: ReactNode;
  /** В углу фото: статус, число. */
  badge?: ReactNode;
}) {
  const inner = (
    <>
      <span className="relative block aspect-square overflow-hidden rounded-2xl bg-stone-100">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={alt} loading="lazy" className="size-full object-cover" />
        ) : (
          <span className="grid size-full place-items-center text-[13px] text-ink-3">{alt}</span>
        )}
        {badge && <span className="absolute left-2 top-2">{badge}</span>}
      </span>
      {title && <span className="mt-1.5 block truncate text-[15px] font-semibold text-ink">{title}</span>}
      {subtitle && <span className="block truncate text-[13px] text-ink-2">{subtitle}</span>}
    </>
  );
  return (
    <li className="min-w-0">
      {href ? (
        <Link
          href={href}
          className="block rounded-2xl active:opacity-70 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40"
        >
          {inner}
        </Link>
      ) : (
        inner
      )}
    </li>
  );
}
