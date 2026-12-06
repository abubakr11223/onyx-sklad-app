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
import Button from "@/components/ui/Button";
import BottomActionBar from "@/components/ui/BottomActionBar";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { hintClass } from "@/components/ui/Field";
import { sectionTitleClass } from "@/components/ui/List";
import { LIST_BLOCK } from "@/components/ui/ios";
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
    <div>
      {/* Шаг 1 — вид и шаблон */}
      <section className="mb-6">
        <h2 className={sectionTitleClass}>{m.step1}</h2>
        <div className="rounded-card bg-marble p-4">
          <p className="mb-2 text-[13px] font-medium text-ink-2">{m.kindLabel}</p>
          <SegmentedControl<ImportKind>
            label={m.kindLabel}
            value={kind}
            onChange={(k) => reset(k)}
            options={IMPORT_KINDS.map((k) => ({ value: k, label: m.kinds[k] }))}
            hint={m.kindHint[kind]}
          />
        </div>
        <ul className={`${LIST_BLOCK} mt-3`}>
          <li>
            <a
              href={`/import/template?type=${kind}`}
              download
              className="flex min-h-11 items-center gap-3 px-4 text-[17px] font-medium text-honey-ink active:bg-ink/[0.06] focus-visible:bg-ink/[0.06] focus-visible:outline-none desk:min-h-9 desk:text-[15px]"
            >
              <DownloadGlyph />
              {m.downloadTemplate}
            </a>
          </li>
        </ul>
      </section>

      {/* Шаг 2 — файл и проверка */}
      <section className="mb-6">
        <h2 className={sectionTitleClass}>{m.step2}</h2>
        <ul className={LIST_BLOCK}>
          <li>
            {/* Свой вид выбора файла: у нативного подпись на языке браузера. */}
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
              className="flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2 active:bg-ink/[0.06] peer-focus-visible:bg-ink/[0.06] desk:min-h-9"
            >
              <span className="shrink-0 text-[17px] text-ink desk:text-[15px]">{m.fileLabel}</span>
              <span
                className={`min-w-0 flex-1 truncate text-right text-[17px] desk:text-[15px] ${file ? "text-ink" : "text-honey-ink"}`}
              >
                {file ? file.name : m.chooseFile}
              </span>
            </label>
          </li>
        </ul>
        <p className={`${hintClass} px-4 pt-2`}>
          {file ? null : <span className="block">{m.noFileChosen}</span>}
          {m.fileHint(MAX_IMPORT_ROWS_BY_KIND[kind])}
        </p>
        {localError && (
          <Alert variant="danger" className="mt-3">
            {localError}
          </Alert>
        )}
        <div className="mt-3 flex flex-col gap-2">
          <Button
            type="button"
            size="lg"
            variant={canLoad ? "secondary" : "primary"}
            disabled={!file || pending}
            pending={pending && action === "check"}
            onClick={() => send("check")}
            className="w-full desk:w-auto desk:self-start"
          >
            {pending && action === "check" ? m.checking : m.check}
          </Button>
          <p className={`${hintClass} px-4`}>{m.checkNote}</p>
        </div>
      </section>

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

              <dl className={`${LIST_BLOCK} grid grid-cols-2 md:grid-cols-4`}>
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
                <BottomActionBar className="mt-0">
                  <Button
                    type="button"
                    size="lg"
                    className="flex-1 desk:flex-none"
                    disabled={!canLoad || pending}
                    pending={pending && action === "load"}
                    onClick={() => send("load")}
                  >
                    {pending && action === "load" ? m.loading : m.load(s!.add)}
                  </Button>
                </BottomActionBar>
              )}
              {phase === "done" && (
                <Button type="button" variant="secondary" size="lg" className="w-full desk:w-auto" onClick={() => reset()}>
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
    <div className="px-4 py-3">
      <dt className="text-[13px] font-medium text-ink-2">{label}</dt>
      <dd className={`tnum mt-1 text-[28px] font-semibold leading-9 ${color}`}>{value}</dd>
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
        rows.length > 0 && <h2 className={sectionTitleClass}>{m.notLoadedTitle}</h2>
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
        phase === "checked" && problemsOnly && <p className="rounded-card bg-marble px-4 py-4 text-[15px] text-ink-2">{m.noProblemRows}</p>
      ) : (
        <>
          {/* До 1280px — список iOS; шире — таблица. */}
          <ul className={`${LIST_BLOCK} xl:hidden`}>
            {shown.map((r) => (
              <li key={r.row} className="relative px-4 py-3 text-[15px] hairline-b last:hairline-transparent">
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
          <div className="onyx-table-wrap hidden xl:block">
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

function DownloadGlyph() {
  return (
    <svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
    </svg>
  );
}
