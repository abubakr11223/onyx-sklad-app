"use client";

// Очередь офлайн-записей (продажа, отгрузка, бой, разрез — src/lib/offline/*):
//  • при появлении сети, при возврате в приложение и раз в 30 секунд
//    отправляет сохранённое на сервер (POST /api/offline/replay);
//  • тост «отправлено» / «не принято»;
//  • плашка внизу «Не отправлено: N» → лист со списком (повторить, удалить).
// Записи и кэш справочников другого пользователя на этом телефоне не
// показываются и не отправляются; кэш справочников чужого входа удаляется.
import { useCallback, useEffect, useState } from "react";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import { toast } from "@/components/ui/toast";
import { useLocale } from "@/lib/i18n/client";
import offlineQueue from "@/i18n/offline-queue";
import type { OutboxItem } from "@/lib/offline/outbox";
import { readableRejectReason } from "@/lib/offline/reject-reason";
import {
  OUTBOX_EVENT,
  clearReadCacheExcept,
  currentUid,
  flushOutbox,
  isOffline,
  listOutbox,
  removeOutboxItem,
  retryOutboxItem,
} from "@/lib/offline/client";

const FLUSH_EVERY_MS = 30_000;

type OutboxEventDetail = { sent?: OutboxItem[]; rejected?: OutboxItem[] } | undefined;

export default function OutboxIndicator() {
  const locale = useLocale();
  const m = offlineQueue[locale];
  const [items, setItems] = useState<OutboxItem[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setItems(await listOutbox());
  }, []);

  const flush = useCallback(async () => {
    const r = await flushOutbox();
    if (r?.needsLogin) toast(m.needsLogin, "danger");
  }, [m]);

  useEffect(() => {
    const uid = currentUid();
    if (uid) void clearReadCacheExcept(uid);
    void listOutbox().then(setItems);
    void flush();

    const onEvent = (e: Event) => {
      void refresh();
      const d = (e as CustomEvent<OutboxEventDetail>).detail;
      if (d?.sent?.length) toast(m.sentToast(d.sent.length), "success");
      if (d?.rejected?.length) {
        toast(m.rejectedToast(d.rejected.length), "danger", {
          action: { label: m.open, onClick: () => setOpen(true) },
        });
      }
    };
    const onOnline = () => void flush();
    const onVisible = () => {
      if (document.visibilityState === "visible") void flush();
    };
    window.addEventListener(OUTBOX_EVENT, onEvent);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => {
      if (!isOffline()) void flush();
    }, FLUSH_EVERY_MS);
    return () => {
      window.removeEventListener(OUTBOX_EVENT, onEvent);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [flush, refresh, m]);

  if (items.length === 0 && !open) return null;

  const problems = items.filter((i) => i.status !== "pending").length;
  const dateFmt = new Intl.DateTimeFormat(locale === "uz" ? "uz-UZ" : "ru-RU", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

  async function sendNow() {
    setBusy(true);
    try {
      await flush();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {items.length > 0 && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={
            "fixed left-1/2 z-40 -translate-x-1/2 rounded-full px-4 py-2 text-sm font-medium shadow-lg " +
            (problems > 0 ? "bg-red-600 text-white" : "bg-amber-500 text-black")
          }
          style={{ bottom: "calc(env(safe-area-inset-bottom) + 5.5rem)" }}
          aria-live="polite"
        >
          {problems > 0 ? m.pillProblem(problems) : m.pill(items.length)}
        </button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={m.sheetTitle}>
        {items.length === 0 ? (
          <p className="py-4 text-sm">{m.sheetEmpty}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {items.map((it) => (
              <li key={it.id} className="rounded-xl border border-black/10 p-3 dark:border-white/10">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">{m.kind[it.kind]}</span>
                  <span className="text-xs opacity-60">
                    {m.savedAt} {dateFmt.format(new Date(it.createdAt))}
                  </span>
                </div>
                {it.label && <div className="mt-1 text-sm">{it.label}</div>}
                <div
                  className={
                    "mt-1 text-sm " + (it.status === "pending" ? "opacity-70" : "text-red-600 dark:text-red-400")
                  }
                >
                  {m.status[it.status]}
                  {(() => {
                    const why = readableRejectReason(it.message, m.reason);
                    return why ? `: ${why}` : "";
                  })()}
                </div>
                <div className="mt-2 flex gap-2">
                  {it.status !== "pending" && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        await retryOutboxItem(it.id);
                        await sendNow();
                      }}
                    >
                      {m.retry}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      if (!window.confirm(m.removeConfirm)) return;
                      await removeOutboxItem(it.id);
                    }}
                  >
                    {m.remove}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex gap-2">
          {items.some((i) => i.status === "pending") && (
            <Button variant="primary" pending={busy} onClick={sendNow}>
              {m.sendNow}
            </Button>
          )}
          <Button variant="secondary" onClick={() => setOpen(false)}>
            {m.close}
          </Button>
        </div>
      </Modal>
    </>
  );
}
