"use client";

// Импорт из Excel — поток на одной странице:
//   вид → «Скачать шаблон» → файл → «Проверить» (ничего не пишет, таблица
//   строк) → «Загрузить N строк» (запись одной транзакцией) → итог.
//
// Файл держим в состоянии и отправляем FormData вручную (не <form action>):
// React 19 сбрасывает поля формы после action, а файл нужен второй раз —
// на запись. Успех показываем только по ответу сервера.

import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { useLocale } from "@/lib/i18n/client";
import importDict from "@/i18n/import";
import Alert from "@/components/ui/Alert";
import Badge, { type BadgeVariant } from "@/components/ui/Badge";
import Button, { buttonClass } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { labelClass, hintClass } from "@/components/ui/Field";
import {
  IMPORT_KINDS,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS_BY_KIND,
  type ImportKind,
} from "@/lib/import/columns";
import type { RowReport, RowStatus } from "@/lib/import/validate";
import type { ImportReport } from "@/lib/import/run";
import { checkImportAction, commitImportAction } from "./actions";

/** Больше строк таблица не рисует (10 000 строк — тяжело для телефона). */
const MAX_SHOWN = 500;

const STATUS_VARIANT: Record<RowStatus, BadgeVariant> = {
  add: "success",
  exists: "neutral",
  error: "danger",
};

const SECTION_HREF: Record<ImportKind, string> = {
  stones: "/poisk",
  stock: "/poisk",
  clients: "/klienty",
};

type Phase = "idle" | "checked" | "done";

export default function ImportForm() {
  const locale = useLocale();
  const m = importDict[locale];
  const [kind, setKind] = useState<ImportKind>("stones");
  const [file, setFile] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [pending, startTransition] = useTransition();
  const [action, setAction] = useState<"check" | "load" | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const reset = (nextKind: ImportKind = kind) => {
    setKind(nextKind);
    setFile(null);
    setLocalError(null);
    setReport(null);
    setPhase("idle");
    if (fileInput.current) fileInput.current.value = "";
  };

  const send = (which: "check" | "load") => {
    if (!file) {
      setLocalError(m.fileErr.noFile);
      return;
    }
    const fd = new FormData();
    fd.set("kind", kind);
    fd.set("file", file);
    setAction(which);
    startTransition(async () => {
      const res = which === "check" ? await checkImportAction(fd) : await commitImportAction(fd);
      setReport(res);
      if (which === "load" && !res.fileError) {
        setPhase("done");
        setProblemsOnly(true);
      } else {
        setPhase("checked");
        setProblemsOnly(res.summary.error > 0);
      }
      setAction(null);
    });
  };

  const onFile = (f: File | null) => {
    setReport(null);
    setPhase("idle");
    setLocalError(null);
    if (f && f.size > MAX_IMPORT_BYTES) {
      setFile(null);
      setLocalError(m.fileErr.tooBig);
      return;
    }
    setFile(f);
  };

  const rows = useMemo(() => {
    const all = report?.rows ?? [];
    return problemsOnly || phase === "done" ? all.filter((r) => r.status !== "add") : all;
  }, [report, problemsOnly, phase]);

  const s = report?.summary;
  const canLoad = phase === "checked" && !!report && !report.fileError && (s?.add ?? 0) > 0;

  return (
    <div className="space-y-4">
      {/* Шаг 1 — вид и шаблон */}
      <Card className="space-y-4">
        <div>
          <p className={labelClass}>{m.kindLabel}</p>
          <SegmentedControl<ImportKind>
            className="mt-1.5 max-w-md"
            label={m.kindLabel}
            value={kind}
            onChange={(k) => reset(k)}
            options={IMPORT_KINDS.map((k) => ({ value: k, label: m.kinds[k] }))}
            hint={m.kindHint[kind]}
          />
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
          <p className="text-sm font-medium text-ink">{m.step1}</p>
          <a
            href={`/import/template?type=${kind}`}
            download
            className={buttonClass("secondary", "md", "sm:ml-auto")}
          >
            {m.downloadTemplate}
          </a>
        </div>
      </Card>

      {/* Шаг 2 — файл и проверка */}
      <Card className="space-y-3">
        <p className="text-sm font-medium text-ink">{m.step2}</p>
        <div className="flex flex-col gap-1">
          <p className={labelClass}>{m.fileLabel}</p>
          {/* Свой вид выбора файла: у нативного подпись на языке браузера. */}
          <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
            <input
              ref={fileInput}
              id="import-file"
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => onFile(e.target.files?.[0] ?? null)}
              className="peer sr-only"
            />
            <label
              htmlFor="import-file"
              className={buttonClass(
                "secondary",
                "md",
                "cursor-pointer peer-focus-visible:border-honey peer-focus-visible:ring-[3px] peer-focus-visible:ring-honey-soft",
              )}
            >
              {m.chooseFile}
            </label>
            <span className={`min-w-0 truncate text-sm ${file ? "text-ink" : "text-ink-3"}`}>
              {file ? file.name : m.noFileChosen}
            </span>
          </div>
          <p className={hintClass}>{m.fileHint(MAX_IMPORT_ROWS_BY_KIND[kind])}</p>
        </div>
        {localError && <Alert variant="danger">{localError}</Alert>}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button
            type="button"
            variant={canLoad ? "secondary" : "primary"}
            disabled={!file || pending}
            pending={pending && action === "check"}
            onClick={() => send("check")}
          >
            {pending && action === "check" ? m.checking : m.check}
          </Button>
          <p className={hintClass}>{m.checkNote}</p>
        </div>
      </Card>

      {/* Итог проверки / загрузки */}
      {report && (
        <section className="space-y-3" aria-live="polite">
          {report.fileError ? (
            <Alert variant="danger">{report.fileError}</Alert>
          ) : (
            <>
              {phase === "done" && (
                <Alert variant="success" title={m.resultOk(report.written)}>
                  {(s!.exists > 0 || s!.error > 0) && (
                    <p>{m.resultSkipped(s!.exists, s!.error)}</p>
                  )}
                  <Link
                    href={SECTION_HREF[report.kind]}
                    className="mt-1 inline-block font-medium text-honey-ink underline-offset-4 hover:underline"
                  >
                    {m.openSection[report.kind]}
                  </Link>
                </Alert>
              )}

              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <SummaryTile label={m.sumTotal} value={s!.total} />
                <SummaryTile
                  label={phase === "done" ? m.sumAdded : m.sumAdd}
                  value={phase === "done" ? report.written : s!.add}
                  tone="success"
                />
                <SummaryTile label={m.sumExists} value={s!.exists} />
                <SummaryTile label={m.sumError} value={s!.error} tone={s!.error > 0 ? "danger" : undefined} />
              </dl>

              {phase === "checked" && s!.add === 0 && (
                <Alert variant="warning">{m.nothingToLoad}</Alert>
              )}

              {phase === "checked" && (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button
                    type="button"
                    disabled={!canLoad || pending}
                    pending={pending && action === "load"}
                    onClick={() => send("load")}
                  >
                    {pending && action === "load" ? m.loading : m.load(s!.add)}
                  </Button>
                </div>
              )}
              {phase === "done" && (
                <Button type="button" variant="secondary" onClick={() => reset()}>
                  {m.again}
                </Button>
              )}

              <RowsTable
                rows={rows}
                total={report.rows.length}
                phase={phase}
                problemsOnly={problemsOnly}
                onFilter={setProblemsOnly}
              />
            </>
          )}
        </section>
      )}
    </div>
  );
}

function SummaryTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "success" | "danger";
}) {
  const color = tone === "danger" ? "text-carnelian" : tone === "success" ? "text-malachite" : "text-ink";
  return (
    <div className="rounded-card border border-line bg-marble px-4 py-3">
      <dt className="text-xs font-medium text-ink-2">{label}</dt>
      <dd className={`tnum mt-1 text-2xl font-medium ${color}`}>{value}</dd>
    </div>
  );
}

function RowsTable({
  rows,
  total,
  phase,
  problemsOnly,
  onFilter,
}: {
  rows: RowReport[];
  total: number;
  phase: Phase;
  problemsOnly: boolean;
  onFilter: (v: boolean) => void;
}) {
  const m = importDict[useLocale()];
  const shown = rows.slice(0, MAX_SHOWN);
  const hasProblems = total > 0;

  return (
    <div className="space-y-2">
      {phase === "done" ? (
        rows.length > 0 && <h2 className="text-base font-semibold text-ink">{m.notLoadedTitle}</h2>
      ) : (
        hasProblems && (
          <SegmentedControl<"all" | "problems">
            className="max-w-sm"
            label={m.colStatus}
            value={problemsOnly ? "problems" : "all"}
            onChange={(v) => onFilter(v === "problems")}
            options={[
              { value: "all", label: m.filterAll },
              { value: "problems", label: m.filterProblems },
            ]}
          />
        )
      )}

      {rows.length === 0 ? (
        phase === "checked" && problemsOnly && <p className="text-sm text-ink-2">{m.noProblemRows}</p>
      ) : (
        <>
          {/* Телефон — строки карточками; десктоп — таблица. */}
          <ul className="divide-y divide-line rounded-card border border-line bg-marble md:hidden">
            {shown.map((r) => (
              <li key={r.row} className="px-4 py-3 text-sm">
                <div className="flex items-center gap-2">
                  <span className="tnum font-mono text-xs text-ink-2">
                    {m.colRow} {r.row}
                  </span>
                  <Badge variant={STATUS_VARIANT[r.status]}>{m.status[r.status]}</Badge>
                </div>
                <p className="mt-1 break-words text-ink">{r.label}</p>
                {r.reason && (
                  <p className={`mt-0.5 break-words ${r.status === "error" ? "text-carnelian" : "text-ink-2"}`}>
                    {r.reason}
                  </p>
                )}
              </li>
            ))}
          </ul>
          <div className="onyx-table-wrap hidden md:block">
            <table className="onyx-table">
              <thead>
                <tr>
                  <th className="w-20 py-2 pl-3 text-right">{m.colRow}</th>
                  <th className="py-2 pl-3 text-left">{m.colStatus}</th>
                  <th className="py-2 pl-3 text-left">{m.colData}</th>
                  <th className="py-2 px-3 text-left">{m.colReason}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.row} className="align-top">
                    <td className="tnum py-2 pl-3 text-right font-mono text-ink-2">{r.row}</td>
                    <td className="whitespace-nowrap py-2 pl-3">
                      <Badge variant={STATUS_VARIANT[r.status]}>{m.status[r.status]}</Badge>
                    </td>
                    <td className="py-2 pl-3 text-ink">{r.label}</td>
                    <td className={`py-2 px-3 ${r.status === "error" ? "text-carnelian" : "text-ink-2"}`}>
                      {r.reason ?? ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > MAX_SHOWN && (
            <p className={hintClass}>{m.shownFirst(MAX_SHOWN, rows.length)}</p>
          )}
        </>
      )}
    </div>
  );
}
