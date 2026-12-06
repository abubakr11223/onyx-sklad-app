// Onyx UI — Alert. Единый flash-баннер (аудит: был переизобретён ~10× по
// страницам). F1: блок iOS — скругление 20px, тонированный фон без рамки,
// иконка + текст (не только цвет). success/warning/info ⇒ role="status";
// danger ⇒ role="alert" (озвучивается сразу).

import type { ReactNode } from "react";
import { AlertTriangleIcon } from "./Icons";
import { merge } from "./ios";

export type AlertVariant = "success" | "danger" | "warning" | "info";

const TONE: Record<AlertVariant, { box: string; mark: ReactNode }> = {
  success: {
    box: "bg-malachite-bg text-malachite",
    mark: <CheckMark />,
  },
  danger: {
    box: "bg-carnelian-bg text-carnelian",
    mark: <AlertTriangleIcon className="mt-0.5 shrink-0" />,
  },
  warning: {
    box: "bg-amber-bg text-amber",
    mark: <AlertTriangleIcon className="mt-0.5 shrink-0" />,
  },
  info: {
    box: "bg-marble text-ink",
    mark: null,
  },
};

function CheckMark() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={18}
      height={18}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="mt-0.5 shrink-0"
    >
      <path d="m20 6-11 11-5-5" />
    </svg>
  );
}

type AlertProps = {
  variant?: AlertVariant;
  /** Жирная первая строка (напр. «Партия принята»). */
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
};

export default function Alert({
  variant = "info",
  title,
  children,
  className = "",
}: AlertProps) {
  const tone = TONE[variant];
  return (
    <div
      role={variant === "danger" ? "alert" : "status"}
      className={merge(
        "flex gap-2.5 rounded-card px-4 py-3 text-[15px] leading-snug desk:text-sm",
        tone.box,
        className,
      )}
    >
      {tone.mark}
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? "mt-0.5" : ""}>{children}</div>}
      </div>
    </div>
  );
}
