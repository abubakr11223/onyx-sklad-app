"use client";

// «Excel» / «PDF» текущего раздела: /api/report/<name> с теми же фильтрами,
// что на экране — раздел, валюта, период, разбивка — и сортировкой таблицы
// (DataTable пишет её в URL; берём в момент нажатия). Excel — скачивание,
// PDF — печатная страница в новой вкладке (там «Сохранить как PDF»).

import type { MouseEvent } from "react";
import { buttonClass } from "@/components/ui/Button";

function DownloadIcon() {
  return (
    <svg viewBox="0 0 16 16" width={15} height={15} fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden="true">
      <path d="M8 2.5v8M4.8 7.5 8 10.7l3.2-3.2M3 13.5h10" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function ExportButtons({
  name,
  params,
  labels,
}: {
  name: string;
  params: Record<string, string | null | undefined>;
  labels: { excel: string; pdf: string };
}) {
  const href = (format: "xlsx" | "pdf", live?: URLSearchParams) => {
    const q = new URLSearchParams({ format });
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    for (const k of ["sort", "dir"]) {
      const v = live?.get(k);
      if (v) q.set(k, v);
    }
    return `/api/report/${name}?${q.toString()}`;
  };
  const refresh = (format: "xlsx" | "pdf") => (e: MouseEvent<HTMLAnchorElement>) => {
    e.currentTarget.href = href(format, new URLSearchParams(window.location.search));
  };
  const cls = buttonClass("secondary", "sm", "gap-1.5");
  return (
    <div className="flex gap-2 print:hidden">
      <a href={href("xlsx")} download onClick={refresh("xlsx")} className={cls}>
        <DownloadIcon />
        {labels.excel}
      </a>
      <a href={href("pdf")} target="_blank" rel="noopener" onClick={refresh("pdf")} className={cls}>
        <DownloadIcon />
        {labels.pdf}
      </a>
    </div>
  );
}
