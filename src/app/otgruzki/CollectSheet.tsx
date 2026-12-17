"use client";

// Правка №40 — «Собрать» / «Собрать сегодня»: лист с камерой (тот же разбор
// QR, что у QR-листа: BarcodeDetector или jsQR) и ручным вводом кода. Скан
// отмечает плиту/бой в строке отгрузки; чужой код — понятная ошибка. Строку
// можно отметить и руками. Всё собрано → «Отгрузить» (та же форма ShipForm:
// фото факта, офлайн-очередь, mutationId) прямо в листе.
//
// Состояние — с сервера (collect-actions.ts); закрыли лист — список отгрузок
// перечитывается (router.refresh), карточки показывают «Собрано N из M».

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import { ListRow, ListSection } from "@/components/ui/List";
import { hintClass, inputClass, labelClass } from "@/components/ui/Field";
import { CameraIcon } from "@/components/ui/Icons";
import QrCamera from "@/components/stone-picker/QrCamera";
import { useLocale } from "@/lib/i18n/client";
import dict from "@/i18n/otgruzki-collect";
import ShipForm from "./ShipForm";
import {
  loadCollectAction,
  scanCollectAction,
  tickCollectAction,
  type CollectState,
} from "./collect-actions";

type Variant = "primary" | "secondary";

export default function CollectSheet({
  shipmentIds,
  label,
  variant = "secondary",
  size = "md",
  className = "",
  shipAction,
}: {
  shipmentIds: string[];
  label: string;
  variant?: Variant;
  size?: "md" | "lg";
  className?: string;
  shipAction: (formData: FormData) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const titleId = useId();
  const close = () => {
    setOpen(false);
    router.refresh();
  };
  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className}
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      <Modal open={open} onClose={close} title={label} labelledById={titleId} size="lg">
        {open && <CollectBody shipmentIds={shipmentIds} shipAction={shipAction} onDone={close} />}
      </Modal>
    </>
  );
}

/** Тот же код с камеры не засчитываем чаще раза в REPEAT_MS. */
const REPEAT_MS = 2500;
/** Время скана — только из обработчиков (камера, отправка формы). */
const clock = () => Date.now();

function CheckMark({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
        on ? "bg-malachite text-marble" : "border-2 border-line"
      }`}
    >
      {on && (
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={3}>
          <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </span>
  );
}

function CollectBody({
  shipmentIds,
  shipAction,
  onDone,
}: {
  shipmentIds: string[];
  shipAction: (formData: FormData) => Promise<void>;
  onDone: () => void;
}) {
  const locale = useLocale();
  const t = dict[locale];
  const inputId = useId();
  const [state, setState] = useState<CollectState | null>(null);
  const [pending, setPending] = useState(false);
  const [camera, setCamera] = useState(true);
  const [code, setCode] = useState("");
  const busyRef = useRef(false);
  const lastRef = useRef<{ raw: string; at: number } | null>(null);

  useEffect(() => {
    let alive = true;
    void loadCollectAction(shipmentIds).then((s) => {
      if (alive) setState(s);
    });
    return () => {
      alive = false;
    };
    // Список отгрузок задан при открытии листа.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = (job: () => Promise<CollectState>) => {
    busyRef.current = true;
    setPending(true);
    void (async () => {
      try {
        const next = await job();
        setState(next);
        if (next.message?.ok) navigator.vibrate?.(40);
        else if (next.message) navigator.vibrate?.([80, 60, 80]);
      } catch {
        setState((prev) => ({ shipments: prev?.shipments ?? [], message: { ok: false, text: t.fail.failed } }));
      } finally {
        busyRef.current = false;
        setPending(false);
      }
    })();
  };

  const scan = (raw: string): boolean => {
    const now = clock();
    const last = lastRef.current;
    if (busyRef.current) return false;
    if (last && last.raw === raw && now - last.at < REPEAT_MS) return false;
    lastRef.current = { raw, at: now };
    run(() => scanCollectAction(shipmentIds, raw));
    return false; // камера продолжает искать следующую плиту
  };

  const onManual = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const raw = code.trim();
    if (!raw || busyRef.current) return;
    lastRef.current = { raw, at: clock() };
    run(async () => {
      const next = await scanCollectAction(shipmentIds, raw);
      if (next.message?.ok) setCode("");
      return next;
    });
  };

  const tick = (lineId: string, on: boolean) => {
    if (busyRef.current) return;
    run(() => tickCollectAction(shipmentIds, lineId, on));
  };

  const ships = state?.shipments ?? [];

  return (
    <div className="flex flex-col gap-4" aria-busy={pending || undefined}>
      {state?.message && (
        <Alert variant={state.message.ok ? "success" : "danger"}>{state.message.text}</Alert>
      )}

      <div className="flex flex-col gap-2">
        {camera ? (
          <>
            <QrCamera onText={scan} noCameraLabel={t.noCamera} />
            <Button type="button" variant="secondary" className="w-full" onClick={() => setCamera(false)}>
              {t.cameraStop}
            </Button>
          </>
        ) : (
          <Button type="button" size="lg" className="w-full" onClick={() => setCamera(true)}>
            <CameraIcon className="h-5 w-5 shrink-0" />
            {t.camera}
          </Button>
        )}
      </div>

      <form onSubmit={onManual} className="flex flex-col gap-1">
        <label htmlFor={inputId} className={labelClass}>
          {t.codeLabel}
        </label>
        <div className="flex gap-2">
          <input
            id={inputId}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            placeholder={t.codeHint}
            className={`${inputClass} min-w-0 flex-1 font-mono`}
          />
          <Button type="submit" variant="secondary" pending={pending} disabled={!code.trim()}>
            {t.mark}
          </Button>
        </div>
      </form>

      {state && ships.length === 0 && <p className={hintClass}>{t.empty}</p>}

      {ships.map((s) => (
        <div key={s.id}>
          <ListSection
            title={s.client}
            titleAfter={
              <span className="tnum">
                {s.complete ? t.allCollected : t.progress(s.collected, s.target)}
              </span>
            }
            className="mb-0"
          >
            {s.lines.map((l) => {
              const done = l.collected >= l.target;
              return (
                <ListRow
                  key={l.id}
                  title={l.title}
                  subtitle={[l.code, l.location].filter(Boolean).join(" · ") || undefined}
                  onClick={() => tick(l.id, !done)}
                  chevron={false}
                  after={
                    <span className="inline-flex items-center gap-2">
                      {l.volume && (
                        <span className="tnum text-[15px] text-ink-2">
                          {l.collected}/{l.target}
                        </span>
                      )}
                      <CheckMark on={done} />
                      <span className="sr-only">{done ? t.untick : t.tick}</span>
                    </span>
                  }
                />
              );
            })}
          </ListSection>
          {s.complete && (
            <div className="px-1">
              <p className="mt-2 text-[15px] font-medium text-malachite">{t.readyToShip}</p>
              <ShipForm
                id={`collect-ship-${s.id}`}
                shipmentId={s.id}
                action={shipAction}
                label={s.client}
                allLines
              />
            </div>
          )}
        </div>
      ))}

      <Button type="button" variant="ghost" className="w-full" onClick={onDone}>
        {t.close}
      </Button>
    </div>
  );
}
