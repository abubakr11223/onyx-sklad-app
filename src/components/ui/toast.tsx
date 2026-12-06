"use client";

// Toast — событийная модель без провайдера/контекста: `toast(msg, variant)`
// диспатчит CustomEvent, а <Toaster> (в layout) его показывает. Так вызвать тост
// может ЛЮБОЙ клиентский компонент (формы, модалки, мост флеш-параметров), не
// прокидывая контекст через серверные границы. Авто-скрытие ~4с.
//
// F1: вид — Konsta Toast iOS (стеклянная плашка по центру снизу, над нижней
// панелью). Необязательное действие — кнопка справа, напр. «Отменить»:
//   toast("Бронь снята", "success", { action: { label: t.undo, onClick: undo } })
// С действием тост живёт дольше (~6с), чтобы успеть нажать.

import { useEffect, useRef, useState } from "react";
import { Glass } from "konsta/react";

export type ToastVariant = "success" | "danger" | "info";
export type ToastAction = { label: string; onClick: () => void };
export type ToastOptions = { action?: ToastAction };
type ToastItem = {
  id: number;
  msg: string;
  variant: ToastVariant;
  action?: ToastAction;
  leaving?: boolean;
};

const EVENT = "onyx-toast";

/** Показать тост. Только на клиенте (использует window). */
export function toast(msg: string, variant: ToastVariant = "info", options: ToastOptions = {}) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(EVENT, { detail: { msg, variant, action: options.action } }),
  );
}

const ICON_COLOR: Record<ToastVariant, string> = {
  success: "text-malachite",
  danger: "text-carnelian",
  info: "text-honey-ink",
};

function Icon({ variant }: { variant: ToastVariant }) {
  const common = {
    viewBox: "0 0 24 24",
    width: 20,
    height: 20,
    fill: "none",
    stroke: "currentColor",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className: `shrink-0 ${ICON_COLOR[variant]}`,
  };
  if (variant === "success") {
    return (
      <svg {...common} strokeWidth={2.6}>
        <path d="M5 12l5 5L20 6" />
      </svg>
    );
  }
  if (variant === "danger") {
    return (
      <svg {...common} strokeWidth={2.2}>
        <path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
      </svg>
    );
  }
  return (
    <svg {...common} strokeWidth={2.2}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8h.01M11 12h1v4h1" />
    </svg>
  );
}

export default function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  useEffect(() => {
    function onToast(e: Event) {
      const detail = (e as CustomEvent).detail as {
        msg: string;
        variant: ToastVariant;
        action?: ToastAction;
      };
      const id = ++seq.current;
      const life = detail.action ? 6000 : 4000;
      setItems((xs) => [
        ...xs,
        { id, msg: detail.msg, variant: detail.variant, action: detail.action },
      ]);
      // Пометить «уходящим» перед удалением (анимация выхода).
      window.setTimeout(() => {
        setItems((xs) => xs.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
      }, life - 150);
      window.setTimeout(() => {
        setItems((xs) => xs.filter((t) => t.id !== id));
      }, life);
    }
    window.addEventListener(EVENT, onToast);
    return () => window.removeEventListener(EVENT, onToast);
  }, []);

  if (items.length === 0) return null;

  return (
    <div className="onyx-toaster onyx-shell-chrome" role="status" aria-live="polite">
      {items.map((t) => (
        <Glass
          key={t.id}
          highlight={false}
          className={`onyx-toast onyx-toast-${t.variant} pointer-events-auto flex max-w-lg items-center gap-3 rounded-2xl bg-ios-light-glass px-4 py-3 text-[15px] text-ink shadow-ios-light-glass dark:bg-ios-dark-glass dark:shadow-ios-dark-glass`}
          data-leaving={t.leaving ? "true" : undefined}
        >
          <Icon variant={t.variant} />
          <span className="min-w-0 flex-1">{t.msg}</span>
          {t.action && (
            <button
              type="button"
              className="-my-2 -me-2 min-h-11 shrink-0 rounded-full px-3 text-[15px] font-semibold text-honey-ink active:opacity-50"
              onClick={() => {
                t.action?.onClick();
                setItems((xs) => xs.filter((x) => x.id !== t.id));
              }}
            >
              {t.action.label}
            </button>
          )}
        </Glass>
      ))}
    </div>
  );
}
