// Onyx UI — Button на Konsta UI (iOS). Server-component-friendly (без
// "use client"): классы берутся из рецепта Konsta `ButtonClasses`
// (src/components/ui/ios.ts), поэтому `buttonClass()` работает и для <Link>
// в серверных страницах. API прежний: variant + size + pending.
//
// Размер решает указатель, не ширина (`desk:` = мышь): на касании (телефон и
// планшет) — крупно, с мышью — компактнее.
//   lg — главное действие экрана: 52px / 17px semibold (с мышью 44px)
//   md — 44px / 17px на касании, 36px / 15px с мышью (по умолчанию)
//   sm — действия в строках: 44px на касании, 32px с мышью
// Варианты (Konsta iOS, только цвета Onyx — как в прототипе p3):
//   primary   — fill: мёд, тёмный текст (одно главное действие экрана)
//   secondary — outline: рамка мёда, текст honey-ink
//   ghost     — clear: текст honey-ink без фона
//   danger    — tonal: сердолик (деструктивное; подтверждение — у вызывающего)

import type { ButtonHTMLAttributes, Ref } from "react";
import { iosButtonClass, merge } from "./ios";

/** Спиннер 14px внутри кнопки во время отправки (ТЗ №20 §7.1). */
export function ButtonSpinner() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={14}
      height={14}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      aria-hidden="true"
      className="shrink-0 animate-spin"
    >
      <path d="M21 12a9 9 0 1 1-6.2-8.6" />
    </svg>
  );
}

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "lg" | "md" | "sm";

// Konsta: стиль и размер кнопки; цвета Onyx — в ios.ts (BUTTON_COLORS).
const KONSTA: Record<ButtonVariant, string> = {
  primary: iosButtonClass("fill", "large"),
  secondary: iosButtonClass("outline", "large"),
  ghost: iosButtonClass("clear", "large"),
  danger: iosButtonClass("tonal", "large", {
    tonalTextIos: "text-carnelian",
    tonalBgIos: "bg-carnelian/12 active:bg-carnelian/20",
  }),
};

// Касание (телефон, планшет) / мышь (`desk:`). Высота — min-h (текст в две
// строки не обрезается), h-auto снимает фиксированную высоту Konsta.
const SIZES: Record<ButtonSize, string> = {
  lg: "h-auto min-h-13 px-6 text-[17px] font-semibold desk:min-h-11",
  md: "h-auto min-h-11 px-5 text-[17px] font-medium desk:min-h-9 desk:px-4 desk:text-[15px]",
  sm: "h-auto min-h-11 px-4 text-[15px] font-medium desk:min-h-8 desk:px-3 desk:text-sm",
};

// Общее: без z-10 Konsta (кнопка не должна перекрывать липкие шапки),
// gap для иконки, кольцо фокуса мёдом, неактивная — полупрозрачная.
const BASE =
  "z-auto gap-2 py-0 whitespace-normal leading-tight " +
  "disabled:opacity-40 disabled:cursor-not-allowed disabled:pointer-events-none " +
  "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40";

/**
 * Классы кнопки для случаев, когда сам элемент — не <button>
 * (напр. <Link>/<a> как кнопка). Держит стиль в одном месте.
 */
export function buttonClass(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  extra = "",
): string {
  return merge(KONSTA[variant], BASE, SIZES[size], variant === "secondary" ? "border-[1.5px]" : "", extra);
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  ref?: Ref<HTMLButtonElement>;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Идёт отправка: спиннер 14px + кнопка заблокирована (двойной тап). */
  pending?: boolean;
};

export default function Button({
  variant = "primary",
  size = "md",
  className = "",
  type = "button",
  pending = false,
  disabled,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClass(variant, size, className)}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      {...props}
    >
      {pending && <ButtonSpinner />}
      {children}
    </button>
  );
}
