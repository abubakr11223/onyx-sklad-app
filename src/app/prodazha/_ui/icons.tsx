// F2-B — иконки экранов продаж (линия как у lucide, 1,75; без новой
// зависимости). Цвет — currentColor; декоративные (aria-hidden), подпись
// даёт текст строки рядом.

import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement>;

function Base({ children, width = 22, height = 22, ...props }: P) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      width={width}
      height={height}
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

/** Купюра — наличные. */
export function CashIcon(p: P) {
  return (
    <Base {...p}>
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <circle cx="12" cy="12" r="2" />
      <path d="M6 12h.01M18 12h.01" />
    </Base>
  );
}

/** Карта. */
export function CardIcon(p: P) {
  return (
    <Base {...p}>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M2 10h20" />
    </Base>
  );
}

/** Банк — перечисление. */
export function BankIcon(p: P) {
  return (
    <Base {...p}>
      <path d="M3 21h18M3 10h18M5 6l7-3 7 3" />
      <path d="M4 10v11M20 10v11M8 14v3M12 14v3M16 14v3" />
    </Base>
  );
}

/** Рука с монетами — в долг. */
export function HandCoinsIcon(p: P) {
  return (
    <Base {...p}>
      <path d="M11 15h2a2 2 0 1 0 0-4h-3c-.6 0-1.1.2-1.4.6L3 17" />
      <path d="m7 21 1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a2 2 0 0 0-2.75-2.91l-4.2 3.9" />
      <path d="m2 16 6 6" />
      <circle cx="16" cy="9" r="2.9" />
      <circle cx="6" cy="5" r="3" />
    </Base>
  );
}

/** Две части — несколько способов. */
export function SplitIcon(p: P) {
  return (
    <Base {...p}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M12 4v16" />
    </Base>
  );
}

/** Галочка выбора (iOS checkmark). */
export function CheckIcon(p: P) {
  return (
    <Base strokeWidth={2.25} {...p}>
      <path d="M20 6 9 17l-5-5" />
    </Base>
  );
}

/** Фото (заглушка без снимка). */
export function PhotoIcon(p: P) {
  return (
    <Base {...p}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
    </Base>
  );
}

/** Человек с плюсом — выбрать / создать клиента. */
export function UserPlusIcon(p: P) {
  return (
    <Base {...p}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M19 8v6M22 11h-6" />
    </Base>
  );
}

/** Плюс. */
export function PlusIcon(p: P) {
  return (
    <Base {...p}>
      <path d="M12 5v14M5 12h14" />
    </Base>
  );
}

/** Шеврон назад (iOS). */
export function BackChevronIcon(p: P) {
  return (
    <Base strokeWidth={2.25} {...p}>
      <path d="m15 18-6-6 6-6" />
    </Base>
  );
}

/** Вверх-вниз — меню выбора (iOS pop-up button). */
export function UpDownIcon(p: P) {
  return (
    <Base width={14} height={14} strokeWidth={2} {...p}>
      <path d="m7 15 5 5 5-5M7 9l5-5 5 5" />
    </Base>
  );
}

/** Лупа. */
export function SearchGlyph(p: P) {
  return (
    <Base width={18} height={18} strokeWidth={2} {...p}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </Base>
  );
}

/** Грузовик — отгрузки. */
export function TruckIcon(p: P) {
  return (
    <Base {...p}>
      <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
      <path d="M15 18H9M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.62L18.3 9.38A1 1 0 0 0 17.52 9H14" />
      <circle cx="17" cy="18" r="2" />
      <circle cx="7" cy="18" r="2" />
    </Base>
  );
}

/** Часы — история. */
export function ClockIcon(p: P) {
  return (
    <Base {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </Base>
  );
}
