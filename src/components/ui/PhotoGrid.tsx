"use client";
// Onyx UI — сетка фото камня (F1): 2 колонки на телефоне, 3 на планшете,
// 4 на десктопе; квадратные плитки со скруглением iOS.
//
//   <PhotoGrid>
//     {stones.map((s) => (
//       <PhotoTile key={s.id} href={`/kamen/${s.id}`} src={s.photo} alt={s.name}
//         code={s.code} title={s.name} subtitle="12 плит · 38 м²" />
//     ))}
//   </PhotoGrid>
//
// F2-A: фото не загрузилось (404, нет файла в хранилище) → та же нейтральная
// заглушка, что и «нет фото»: код камня + значок камеры. Никаких «битых»
// картинок и alt-текста на экране. `PhotoImg` — то же самое для любых <img>
// камня вне сетки (галерея карточки, миниатюры строк).

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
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

function CameraGlyph({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="13" r="3.2" />
    </svg>
  );
}

/** Нейтральная заглушка фото: значок камеры + код камня (моноширинный). */
export function PhotoPlaceholder({
  code,
  label,
  className = "",
  small = false,
}: {
  /** Код камня ONX-… (или любой короткий опознавательный текст). */
  code?: string | null;
  /** Скринридеру: что за фото (alt). */
  label?: string;
  className?: string;
  /** Миниатюра (строка списка): только значок. */
  small?: boolean;
}) {
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      className={merge(
        "flex size-full flex-col items-center justify-center gap-1 bg-stone-100 px-2 text-center text-ink-3",
        className,
      )}
    >
      <CameraGlyph className={small ? "size-5" : "size-7"} />
      {!small && code && (
        <span className="max-w-full truncate font-mono text-[13px] font-medium text-ink-2">{code}</span>
      )}
    </span>
  );
}

/**
 * <img> камня с заглушкой: нет src или ошибка загрузки → PhotoPlaceholder.
 * className — для <img> и для заглушки (размеры, скругление).
 */
export function PhotoImg({
  src,
  alt,
  code,
  className = "",
  small = false,
  loading = "lazy",
}: {
  src: string | null | undefined;
  alt: string;
  code?: string | null;
  className?: string;
  small?: boolean;
  loading?: "lazy" | "eager";
}) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // Ошибка могла случиться ДО гидратации (SSR-разметка грузится раньше JS) —
  // тогда onError уже не сработает: проверяем состояние картинки сами.
  useEffect(() => {
    const el = ref.current;
    if (el && el.complete && el.naturalWidth === 0) setFailed(true);
  }, [src]);
  if (!src || failed) {
    return <PhotoPlaceholder code={code} label={alt} small={small} className={className} />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={src}
      alt={alt}
      loading={loading}
      onError={() => setFailed(true)}
      className={merge("size-full object-cover", className)}
    />
  );
}

export function PhotoTile({
  href,
  src,
  alt,
  code,
  title,
  subtitle,
  badge,
  footer,
}: {
  href?: string;
  /** null — плитка-заглушка (нет фото). */
  src: string | null;
  alt: string;
  /** Код камня для заглушки (нет фото / не загрузилось). */
  code?: string | null;
  title?: ReactNode;
  subtitle?: ReactNode;
  /** В углу фото: статус, число. */
  badge?: ReactNode;
  /** Под подписью, вне ссылки: кнопки действий («В подборку», «Заявка»). */
  footer?: ReactNode;
}) {
  const inner = (
    <>
      <span className="relative block aspect-square overflow-hidden rounded-2xl bg-stone-100">
        <PhotoImg src={src} alt={alt} code={code} />
        {badge && <span className="absolute left-2 top-2">{badge}</span>}
      </span>
      {title && (
        <span className="mt-2 block truncate text-[17px] font-semibold leading-snug text-ink">{title}</span>
      )}
      {subtitle && <span className="block text-[15px] leading-snug text-ink-2">{subtitle}</span>}
    </>
  );
  return (
    <li className="flex min-w-0 flex-col">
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
      {footer && <div className="mt-2 flex flex-col gap-2">{footer}</div>}
    </li>
  );
}
