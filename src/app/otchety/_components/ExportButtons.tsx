// Кнопки «Excel» / «PDF» отчёта: ведут в /api/report/<name> с текущими
// фильтрами (период, разбивка). Excel — скачивание файла, PDF — печатная
// страница в новой вкладке (там «Сохранить как PDF»). Server component.

import { buttonClass } from "@/components/ui/Button";
import type { OtchetyT } from "@/i18n/otchety";

export default function ExportButtons({
  name,
  params,
  t,
}: {
  name: string;
  params: Record<string, string | null | undefined>;
  t: OtchetyT;
}) {
  const href = (format: "xlsx" | "pdf") => {
    const q = new URLSearchParams({ format });
    for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
    return `/api/report/${name}?${q.toString()}`;
  };
  return (
    <div className="flex gap-2 print:hidden">
      <a href={href("xlsx")} download className={buttonClass("secondary", "sm")}>
        {t.excel}
      </a>
      <a href={href("pdf")} target="_blank" rel="noopener" className={buttonClass("secondary", "sm")}>
        {t.pdf}
      </a>
    </div>
  );
}
