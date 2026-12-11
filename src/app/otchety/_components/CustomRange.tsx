"use client";

// «Свой период»: две даты; применяется сразу, как только обе даты верны
// (без кнопки «Показать»).

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { hrefWith, type QueryState } from "./href";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export default function CustomRange({
  path,
  query,
  from,
  to,
  labels,
}: {
  path: string;
  query: QueryState;
  from: string;
  to: string;
  labels: { from: string; to: string };
}) {
  const router = useRouter();
  const [range, setRange] = useState({ from, to });
  const [pending, start] = useTransition();
  const change = (patch: Partial<typeof range>) => {
    const next = { ...range, ...patch };
    setRange(next);
    if (ISO.test(next.from) && ISO.test(next.to) && next.from <= next.to) {
      start(() => router.replace(hrefWith(path, query, { p: "custom", from: next.from, to: next.to }), { scroll: false }));
    }
  };
  const input =
    "tnum h-10 min-w-0 flex-1 rounded-field bg-marble px-3 text-[15px] text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-honey/40 desk:h-9 desk:flex-none desk:text-[14px]";
  return (
    <div className={`flex items-center gap-2 transition-opacity ${pending ? "opacity-60" : ""}`}>
      <label className="sr-only" htmlFor="rep-from">
        {labels.from}
      </label>
      <input id="rep-from" type="date" value={range.from} max={range.to || undefined} onChange={(e) => change({ from: e.target.value })} className={input} />
      <span aria-hidden="true" className="text-ink-3">
        —
      </span>
      <label className="sr-only" htmlFor="rep-to">
        {labels.to}
      </label>
      <input id="rep-to" type="date" value={range.to} min={range.from || undefined} onChange={(e) => change({ to: e.target.value })} className={input} />
    </div>
  );
}
