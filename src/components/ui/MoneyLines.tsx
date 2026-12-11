// Onyx UI — сводка по валютам столбиком. Строка formatCurrencySummaryLine
// («… сум  ·  $ …») режется по разделителю: каждая валюта — своя строка без
// переноса внутри суммы. Валюты не складываются (docs/tz-audit §3).

export default function MoneyLines({
  line,
  empty = "0",
  className = "",
}: {
  line: string | null | undefined;
  /** Что показать, когда сумм нет. */
  empty?: string;
  className?: string;
}) {
  const parts = line ? line.split("  ·  ") : [];
  if (parts.length === 0) return <span className={className}>{empty}</span>;
  return (
    <span className={`flex flex-col items-end ${className}`}>
      {parts.map((p) => (
        <span key={p} className="tnum whitespace-nowrap">
          {p}
        </span>
      ))}
    </span>
  );
}
