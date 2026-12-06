// Onyx UI — Card = блок inset-списка iOS (Konsta `List strong inset`): белая
// ячейка (marble) на травертине, скругление 20px, без рамки и тени. Отступ
// 16px на телефоне, 20px шире. Композиционная: любой контент внутрь.
// Классы вызывающего побеждают (tailwind-merge): `p-0`, `p-6` и т.п.

import type { HTMLAttributes } from "react";
import { merge } from "./ios";

type CardProps = HTMLAttributes<HTMLDivElement>;

/** Классы карточки — для элементов, которые не <div> (section, form, a). */
export const cardClass = "rounded-card bg-marble p-4 md:p-5";

export default function Card({ className = "", ...props }: CardProps) {
  return <div className={merge(cardClass, className)} {...props} />;
}
