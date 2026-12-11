// Onyx UI — итог-KPI как ячейка iOS с крупной цифрой: подпись 13px ink-2
// сверху, цифра до 28px полужирная (кегль подгоняется под ширину карточки —
// fit.ts, без «…»), вторая валюта — отдельной строкой 15px.
// Валюты не складываются: строку formatCurrencySummaryLine («… сум  ·  $ …»)
// компонент лишь режет по разделителю «  ·  ». Без мини-графиков и «±%».

import type { ReactNode } from "react";
import { fitFontStyle } from "./fit";
import { merge } from "./ios";

export default function Kpi({
  label,
  line,
  danger = false,
  hint,
  className = "",
}: {
  label: ReactNode;
  /** Число или строка-сводка по валютам; null → «—». */
  line: string | number | null | undefined;
  /** Сердолик — долги, просрочка. */
  danger?: boolean;
  /** Необязательная строка-пояснение под цифрой (13px ink-2). */
  hint?: ReactNode;
  className?: string;
}) {
  const parts = line == null || line === "" ? [] : String(line).split("  ·  ");
  const tone = danger && parts.length > 0 ? "text-carnelian" : "text-ink";
  return (
    <div className={merge("min-w-0 rounded-card bg-marble px-4 py-3.5", className)}>
      <p className="text-[13px] font-medium text-ink-2">{label}</p>
      <div className="@container">
        {parts.length === 0 ? (
          <p className="mt-1 text-[28px] font-semibold leading-9 text-ink-2">—</p>
        ) : (
          parts.map((p, i) => (
            <p
              key={i}
              style={i === 0 ? fitFontStyle(p, 28) : undefined}
              className={
                i === 0
                  ? `tnum mt-1 break-words font-semibold tracking-tight ${tone}`
                  : `tnum break-words text-[15px] ${tone}`
              }
            >
              {p}
            </p>
          ))
        )}
      </div>
      {hint && <p className="mt-1 text-[13px] text-ink-2">{hint}</p>}
    </div>
  );
}
