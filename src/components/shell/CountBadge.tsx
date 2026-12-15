// Красная «капсула» с числом (как бейдж iOS) — колокольчик, пункты меню, вкладки.

import { badgeText } from "@/lib/shell-counts";

export default function CountBadge({ n, className = "" }: { n: number; className?: string }) {
  if (n <= 0) return null;
  return (
    <span
      className={`inline-grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#ff3b30] px-[5px] text-[11px] font-semibold leading-none text-white tabular-nums ${className}`}
    >
      {badgeText(n)}
    </span>
  );
}
