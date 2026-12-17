"use client";

// п.25/26 — кнопка фоновой ИИ-задачи на карточке камня: «Сделать текстуру ИИ»
// (на узор/партию) и «Создать интерьеры ИИ» (на вид). Ставит задачу в
// /api/ai/job и опрашивает статус; страница не ждёт модель. Замена готового
// результата — после подтверждения (стоит денег).
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import { useLocale } from "@/lib/i18n/client";
import kamen from "@/i18n/kamen";

type Job = { status: "running" | "done" | "failed"; startedAt: string; finishedAt?: string; error?: string };

const POLL_MS = 5000;
/** Старую ошибку после перезагрузки показываем, только если она свежая. */
const RECENT_FAIL_MS = 60 * 60 * 1000;

export default function AiJobButton({
  kind,
  target,
  hasResult,
  disabled = false,
}: {
  kind: "texture" | "interiors";
  target: string;
  hasResult: boolean;
  disabled?: boolean;
}) {
  const m = kamen[useLocale()];
  const router = useRouter();
  const [job, setJob] = useState<Job | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const watching = useRef(false);

  const qs = `kind=${kind}&target=${encodeURIComponent(target)}`;

  const reason = useCallback(
    (code: string | undefined) => {
      if (!code) return m.aiErrReasons.save;
      return m.aiErrReasons[code] ?? code.slice(0, 160);
    },
    [m],
  );

  const apply = useCallback(
    (j: Job | null, fresh: boolean) => {
      setJob(j);
      if (!j) return;
      if (j.status === "running") {
        watching.current = true;
        return;
      }
      if (watching.current) {
        watching.current = false;
        if (j.status === "done") {
          setDone(true);
          router.refresh();
        } else {
          setError(reason(j.error));
        }
        return;
      }
      if (
        fresh &&
        j.status === "failed" &&
        j.finishedAt &&
        Date.now() - Date.parse(j.finishedAt) < RECENT_FAIL_MS
      ) {
        setError(reason(j.error));
      }
    },
    [reason, router],
  );

  // Статус при открытии страницы: задачу могли запустить раньше / с другого устройства.
  useEffect(() => {
    let alive = true;
    fetch(`/api/ai/job?${qs}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { job: Job | null } | null) => {
        if (alive && d) apply(d.job, true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [qs, apply]);

  const running = job?.status === "running";
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      fetch(`/api/ai/job?${qs}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { job: Job | null } | null) => {
          if (d) apply(d.job, false);
        })
        .catch(() => {});
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [running, qs, apply]);

  async function start() {
    setConfirming(false);
    setError(null);
    setDone(false);
    setSending(true);
    try {
      const r = await fetch("/api/ai/job", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, target }),
      });
      const d = (await r.json().catch(() => ({}))) as { job?: Job | null; error?: string; busy?: boolean };
      if (r.status === 202 || d.busy) {
        watching.current = true;
        setJob(d.job ?? { status: "running", startedAt: new Date().toISOString() });
      } else {
        setError(reason(d.error));
      }
    } catch {
      setError(m.aiErrReasons.network);
    } finally {
      setSending(false);
    }
  }

  const label =
    kind === "texture" ? (hasResult ? m.aiTexRemake : m.aiTexMake) : hasResult ? m.aiIntRemake : m.aiIntMake;

  if (disabled) {
    return <p className="text-[13px] text-ink-2">{m.aiIntNeedTexture}</p>;
  }

  return (
    <div className="flex flex-col gap-1">
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[15px] text-ink">{kind === "texture" ? m.aiTexConfirm : m.aiIntConfirm}</span>
          <Button type="button" size="md" variant="primary" onClick={() => void start()}>
            {m.aiYes}
          </Button>
          <Button type="button" size="md" variant="ghost" onClick={() => setConfirming(false)}>
            {m.aiCancel}
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          size="md"
          variant="secondary"
          className="w-full sm:w-auto sm:self-start"
          pending={sending || running}
          disabled={sending || running}
          onClick={() => (hasResult ? setConfirming(true) : void start())}
        >
          {label}
        </Button>
      )}
      {running && (
        <p role="status" className="text-[13px] text-ink-2">
          {m.aiRunning}
        </p>
      )}
      {done && !running && (
        <p role="status" className="text-[13px] text-success">
          {m.aiDone}
        </p>
      )}
      {error && !running && (
        <p role="alert" className="text-[13px] text-danger">
          {m.aiErr(error)}
        </p>
      )}
    </div>
  );
}
