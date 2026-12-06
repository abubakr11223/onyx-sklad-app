// Onyx UI — Badge и Chip (Konsta Chip iOS). Статус-метка: не полагается ТОЛЬКО
// на цвет — рядом всегда текст (WCAG). warning = янтарный, danger = красный.
//
// Badge — статус в строке/карточке: тонированная «таблетка» (iOS), 13px.
// Chip  — фильтр/метка-переключатель (Konsta Chip): 44px на касании (32px мышью; метка-span — 32px), скругление full;
//         active — мёд (выбран), иначе серый ink 6%. Может быть ссылкой или
//         кнопкой — вызывающий выбирает элемент через chipClass().

import type { HTMLAttributes } from "react";
import { CHIP_BASE, merge } from "./ios";

export type BadgeVariant =
  | "success"
  | "warning"
  | "danger"
  | "neutral"
  | "info"
  // Тип задачи (Отгрузки) — рамка вместо заливки, чтобы не путать со статусом.
  | "type-sale"
  | "type-sample"
  | "type-showroom";

// Пара «текст + тонированный фон» из «камневых» оттенков (тёмная тема —
// те же имена, другие значения).
const VARIANTS: Record<BadgeVariant, string> = {
  success: "bg-malachite-bg text-malachite",
  warning: "bg-amber-bg text-amber",
  danger: "bg-carnelian-bg text-carnelian",
  info: "bg-slate-bg text-slate",
  neutral: "bg-neutral-bg text-neutral",
  "type-sale": "border border-ink text-ink",
  "type-sample": "border border-slate text-slate",
  "type-showroom": "border border-honey-ink text-honey-ink",
};

type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
  variant?: BadgeVariant;
};

export default function Badge({
  variant = "neutral",
  className = "",
  ...props
}: BadgeProps) {
  return (
    <span
      className={merge(
        "inline-flex min-h-6 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[13px] font-semibold",
        VARIANTS[variant],
        className,
      )}
      {...props}
    />
  );
}

/** Классы чипа Konsta (для <Link>/<button>/<label> вызывающего). */
export function chipClass(active = false, extra = ""): string {
  return merge(
    CHIP_BASE,
    "min-h-11 rounded-full px-3.5 text-[15px] font-medium desk:min-h-8 desk:text-sm",
    "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40",
    active ? "bg-honey text-on-gold" : "bg-ink/[0.06] text-ink active:bg-ink/15",
    extra,
  );
}

type ChipProps = HTMLAttributes<HTMLSpanElement> & { active?: boolean };

/** Чип-метка (не интерактивный). Для фильтра — chipClass() на ссылке/кнопке. */
export function Chip({ active = false, className = "", ...props }: ChipProps) {
  return <span className={chipClass(active, merge("min-h-8", className))} {...props} />;
}
