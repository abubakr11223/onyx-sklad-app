"use client";

// Yagona qidiruv (navbar'dagi lupa, «Сегодня»dagi qidiruv qatori, ⌘K / «/»).
// Bitta qatorga nima yozilsa — hammasi birdan: klient (ism yoki telefonning
// istalgan qismi — «6669»), o'lcham («280×160» → shu o'lchamdagi partiya va
// plitalar + sig'adigan bo'laklar), tosh nomi, sotuv (xaridor), aniq ONX-kod.
// Qidiruv serverda (/api/search, src/lib/global-search.ts); bu yerda —
// kechiktirish (debounce), eski so'rovni bekor qilish va natijani chizish.
// Bo'sh bo'limlar ko'rinmaydi; mos kelgan joy qalin.

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import Badge from "@/components/ui/Badge";
import { ListRow, ListSection, RowIcon } from "@/components/ui/List";
import { QrIcon, SearchIcon } from "@/components/shell/hub-icons";
import { useLocale } from "@/lib/i18n/client";
import { MIN_QUERY_LENGTH, nameVariantsOf } from "@/lib/global-search-query";
import type { GlobalSearchResult } from "@/lib/global-search";
import hubsDict from "@/i18n/hubs";
import salesLabels from "@/i18n/sales-labels";
import slabsDict from "@/i18n/slabs";

const DEBOUNCE_MS = 220;
const RECENT_KEY = "onyx-search-recent";
const RECENT_MAX = 6;

/** Boshqa joydan (masalan «Сегодня»dagi qator) oynani ochish. */
export const OPEN_SEARCH_EVENT = "onyx:open-search";

export function openGlobalSearch() {
  window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));
}

// Telefon: butun ekran, maydon TEPADA (iOS qidiruvi kabi). Pastdan chiqadigan
// varaq (Modal) yaroqsiz edi: varaq siljib chiqayotganda maydonga fokus
// berilsa, iPhone klaviatura uchun sahifani noto'g'ri suradi va maydon ekran
// tepasidan chiqib ketadi (TestFlight'da oq ekran). Planshet/kompyuter —
// tepaga yaqin oyna (⌘K palitrasi kabi).
export default function SearchSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(<SearchPanel onClose={onClose} />, document.body);
}

function SearchPanel({ onClose }: { onClose: () => void }) {
  const t = hubsDict[useLocale()].search;
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Klaviatura balandligi: ro'yxat oxiri klaviatura ostida qolib ketmasin.
    const vv = window.visualViewport;
    const syncKb = () => {
      if (!vv || !panelRef.current) return;
      const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      panelRef.current.style.setProperty("--onyx-kb", `${Math.round(kb)}px`);
    };
    vv?.addEventListener("resize", syncKb);
    vv?.addEventListener("scroll", syncKb);
    syncKb();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      vv?.removeEventListener("resize", syncKb);
      vv?.removeEventListener("scroll", syncKb);
    };
  }, []);

  return (
    <div
      className="onyx-modal-layer fixed inset-0 z-[60] flex justify-center md:items-start md:p-6 md:pt-[10vh]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 hidden bg-black/40 md:block" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t.title}
        className="relative flex h-full w-full flex-col bg-travertine text-ink md:h-auto md:max-h-[75vh] md:max-w-[640px] md:rounded-card md:bg-marble md:shadow-pop"
      >
        <SearchBody onClose={onClose} />
      </div>
    </div>
  );
}

type Status = "idle" | "loading" | "ok" | "error";

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

function rememberQuery(q: string) {
  try {
    const next = [q, ...readRecent().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, RECENT_MAX);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // localStorage yo'q (maxfiy rejim) — tarixsiz ishlaymiz.
  }
}

function SearchBody({ onClose }: { onClose: () => void }) {
  const locale = useLocale();
  const t = hubsDict[locale].search;
  const typeLabels = salesLabels[locale].clientType as Record<string, string>;
  const router = useRouter();
  const inputId = useId();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [res, setRes] = useState<GlobalSearchResult | null>(null);
  // Lista faqat ochilganda (brauzerda) chiziladi — SSR'da localStorage'ga tegmaydi.
  const [recent] = useState<string[]>(readRecent);
  const [attempt, setAttempt] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Клавиатура (десктоп): ↓ из поля — в первый результат, ↑/↓ — по строкам,
  // ↑ с первой строки — обратно в поле. Enter на строке — обычный клик кнопки.
  const onArrow = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = Array.from(listRef.current?.querySelectorAll<HTMLElement>("button, a[href]") ?? []);
    if (rows.length === 0) return;
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const next = e.key === "ArrowDown" ? at + 1 : at - 1;
    e.preventDefault();
    if (next < 0) inputRef.current?.focus();
    else rows[Math.min(next, rows.length - 1)].focus();
  };

  const trimmed = q.trim();
  const tooShort = trimmed.length < MIN_QUERY_LENGTH;

  useEffect(() => {
    if (tooShort) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      setStatus("loading");
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
          signal: ctrl.signal,
          cache: "no-store",
          headers: { accept: "application/json" },
        });
        if (!r.ok) throw new Error(String(r.status));
        const data = (await r.json()) as GlobalSearchResult;
        setRes(data);
        setStatus("ok");
      } catch (e) {
        if ((e as Error).name !== "AbortError") setStatus("error");
      }
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [trimmed, tooShort, attempt]);

  const go = useCallback(
    (href: string) => {
      if (trimmed.length >= MIN_QUERY_LENGTH) rememberQuery(trimmed);
      onClose();
      router.push(href);
    },
    [onClose, router, trimmed],
  );

  // Natija joriy so'rovga tegishli bo'lsagina ko'rsatiladi (eski javob «sakramaydi»).
  const shown = !tooShort && res && res.q === trimmed.replace(/\s+/g, " ") ? res : null;
  const first = shown ? firstHref(shown) : null;
  const total = shown ? countHits(shown) : 0;
  const variants = nameVariantsOf(trimmed);

  return (
    <>
      {/* Qidiruv maydoni — doim tepada; ro'yxat uning ostida aylanadi. */}
      <form
        role="search"
        className="shrink-0 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 md:px-5 md:pt-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (first) go(first);
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          {t.placeholder}
        </label>
        <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-ink-3" />
          <input
            ref={inputRef}
            id={inputId}
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={80}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") onArrow(e);
            }}
            placeholder={t.placeholder}
            className="min-h-11 w-full rounded-field border border-transparent bg-ink/[0.06] pr-11 pl-10 text-base text-ink placeholder:text-ink-3 focus:border-honey focus:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 desk:min-h-10 desk:text-[15px] [&::-webkit-search-cancel-button]:hidden"
          />
          {q !== "" && (
            <button
              type="button"
              aria-label={t.clear}
              title={t.clear}
              onClick={() => {
                setQ("");
                setRes(null);
                setStatus("idle");
                inputRef.current?.focus();
              }}
              className="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center rounded-full text-ink-3 active:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40"
            >
              <svg viewBox="0 0 20 20" width={18} height={18} aria-hidden="true">
                <circle cx="10" cy="10" r="9" fill="currentColor" opacity={0.35} />
                <path d="m7 7 6 6M13 7l-6 6" stroke="var(--color-marble)" strokeWidth={1.8} strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 shrink-0 px-1 text-[17px] text-honey-ink active:opacity-50 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 desk:min-h-10 desk:text-[15px]"
          >
            {t.cancel}
          </button>
        </div>
        <div aria-live="polite" className="min-h-5 pt-1.5 text-[13px] text-ink-2">
          {tooShort ? (trimmed === "" ? t.hint : t.typeMore) : status === "loading" ? t.loading : ""}
        </div>
      </form>

      <div ref={listRef} onKeyDown={onArrow} className="[&_button:focus-visible]:bg-honey/18 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-[calc(var(--onyx-kb,0px)+env(safe-area-inset-bottom)+1.5rem)] md:px-5 md:pb-5">
        {tooShort && trimmed === "" && recent.length > 0 && (
          <div className="flex flex-wrap gap-2 pb-4">
            {recent.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setQ(r)}
                className="min-h-9 rounded-full bg-ink/[0.06] px-3.5 text-[15px] text-ink active:opacity-60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40"
              >
                {r}
              </button>
            ))}
          </div>
        )}

        {!tooShort && status === "error" && (
          <div className="py-6 text-center">
            <p className="text-[15px] text-ink-2">{t.error}</p>
            <button
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
              className="mt-3 min-h-11 rounded-full px-4 text-[17px] font-medium text-honey-ink active:opacity-60"
            >
              {t.retry}
            </button>
          </div>
        )}

        {shown && status !== "error" && total === 0 && (
          <div className="py-8 text-center">
            <p className="text-[17px] font-semibold text-ink">{t.nothing(trimmed)}</p>
            <p className="mt-1 text-[15px] text-ink-2">{t.nothingHint}</p>
          </div>
        )}

        {shown && total > 0 && (
          <div className={status === "loading" ? "opacity-60 transition-opacity" : "transition-opacity"}>
            {shown.codeHref && (
              <Section title={t.code}>
                <ListRow
                  media={
                    <RowIcon tone="honey">
                      <QrIcon width={18} height={18} />
                    </RowIcon>
                  }
                  title={<span className="font-mono">{t.codeOpen(shown.codeHref.replace("/k/", ""))}</span>}
                  onClick={() => go(shown.codeHref!)}
                  chevron
                />
              </Section>
            )}

            {shown.clients.length > 0 && (
              <Section title={t.clients}>
                {shown.clients.map((c) => (
                  <ListRow
                    key={c.id}
                    title={<Mark text={c.name} variants={variants} />}
                    subtitle={
                      c.email ? (
                        <>
                          {c.phone} · <Mark text={c.email} variants={[trimmed]} />
                        </>
                      ) : (
                        <PhoneMark phone={c.phone} query={trimmed} />
                      )
                    }
                    after={<span className="text-[15px] text-ink-2">{typeLabels[c.type] ?? ""}</span>}
                    onClick={() => go(`/klienty/${c.id}`)}
                    chevron
                  />
                ))}
                {shown.more.clients && <MoreRow label={t.showAll} onClick={() => go(shown.more.clients!)} />}
              </Section>
            )}

            {shown.sizes.length > 0 && (
              <Section title={t.sizes}>
                {shown.sizes.map((s) => (
                  <ListRow
                    key={s.key}
                    title={s.stoneName}
                    subtitle={
                      <>
                        {s.kind === "batch" ? t.batch : t.slab}
                        {s.count !== null && <> · {t.slabsFree(s.count)}</>}
                        {(s.defects ?? 0) > 0 && (
                          <>
                            {" "}
                            <Badge variant="danger">{slabsDict[locale].defectBadge(s.defects ?? 0)}</Badge>
                          </>
                        )}
                      </>
                    }
                    after={
                      <span className={s.exact ? "font-mono text-ink" : "font-mono text-ink-2"}>
                        {dims(s.length, s.width, s.thickness)}
                      </span>
                    }
                    onClick={() => go(s.href)}
                    chevron
                  />
                ))}
                {shown.more.sizes && shown.pieces.length === 0 && (
                  <MoreRow label={t.showAll} onClick={() => go(shown.more.sizes!)} />
                )}
              </Section>
            )}

            {shown.pieces.length > 0 && (
              <Section title={t.pieces}>
                {shown.pieces.map((p) => (
                  <ListRow
                    key={p.id}
                    title={p.stoneName}
                    after={<span className="font-mono text-ink-2">{dims(p.length, p.width, null)}</span>}
                    onClick={() => go(p.href)}
                    chevron
                  />
                ))}
                {shown.more.sizes && <MoreRow label={t.showAll} onClick={() => go(shown.more.sizes!)} />}
              </Section>
            )}

            {shown.stones.length > 0 && (
              <Section title={t.stones}>
                {shown.stones.map((s) => (
                  <ListRow
                    key={s.id}
                    title={<Mark text={s.name} variants={variants} />}
                    subtitle={s.rockType || undefined}
                    after={s.freeSlabs !== null ? <span className="text-ink-2">{t.slabsFree(s.freeSlabs)}</span> : undefined}
                    onClick={() => go(`/kamen/${s.id}`)}
                    chevron
                  />
                ))}
                {shown.more.stones && <MoreRow label={t.showAll} onClick={() => go(shown.more.stones!)} />}
              </Section>
            )}

            {shown.sales.length > 0 && (
              <Section title={t.sales}>
                {shown.sales.map((s) => (
                  <ListRow
                    key={s.id}
                    title={<Mark text={s.customerName} variants={variants} />}
                    subtitle={[s.stoneName, formatDate(s.soldAt, locale)].filter(Boolean).join(" · ")}
                    after={
                      s.returned ? (
                        <Badge variant="neutral">{t.returned}</Badge>
                      ) : s.priceLabel ? (
                        <span className="text-ink">{s.priceLabel}</span>
                      ) : undefined
                    }
                    onClick={() => go(s.href)}
                    chevron
                  />
                ))}
                {shown.more.sales && <MoreRow label={t.showAll} onClick={() => go(shown.more.sales!)} />}
              </Section>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ListSection as="div" title={title} className="mb-5" listClassName="md:bg-travertine">
      {children}
    </ListSection>
  );
}

function MoreRow({ label, onClick }: { label: string; onClick: () => void }) {
  return <ListRow title={label} tone="honey" onClick={onClick} chevron={false} />;
}

function dims(l: number, w: number, th: number | null): string {
  const base = `${l}×${w}`;
  return th !== null && th > 0 ? `${base}×${String(th).replace(".", ",")}` : base;
}

function formatDate(iso: string, locale: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(locale === "uz" ? "uz-Latn-UZ" : "ru-RU", {
    day: "numeric",
    month: "short",
    year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  });
}

/** Matndagi birinchi mos kelgan variant — qalin. */
function Mark({ text, variants }: { text: string; variants: string[] }) {
  const low = text.toLocaleLowerCase("ru");
  for (const v of variants) {
    const i = low.indexOf(v.toLocaleLowerCase("ru"));
    if (i >= 0) {
      return (
        <>
          {text.slice(0, i)}
          <strong className="font-semibold text-ink">{text.slice(i, i + v.length)}</strong>
          {text.slice(i + v.length)}
        </>
      );
    }
  }
  return <>{text}</>;
}

/** Telefon: so'rovdagi raqamlar formatlangan raqam ichida (bo'shliq, chiziqcha bilan) qalin. */
function PhoneMark({ phone, query }: { phone: string; query: string }) {
  const qd = query.replace(/\D/g, "");
  if (qd.length < 2 || !/^[+\d\s()\-.]+$/.test(query.trim())) return <>{phone}</>;
  const pos: number[] = [];
  let digits = "";
  for (let i = 0; i < phone.length; i++) {
    if (phone[i] >= "0" && phone[i] <= "9") {
      pos.push(i);
      digits += phone[i];
    }
  }
  // Oxiridan qidiramiz: «6669» odatda raqamning oxiri.
  const at = digits.lastIndexOf(qd);
  if (at < 0) return <>{phone}</>;
  const from = pos[at];
  const to = pos[at + qd.length - 1] + 1;
  return (
    <>
      {phone.slice(0, from)}
      <strong className="font-semibold text-ink">{phone.slice(from, to)}</strong>
      {phone.slice(to)}
    </>
  );
}

function countHits(r: GlobalSearchResult): number {
  return (
    (r.codeHref ? 1 : 0) + r.clients.length + r.sizes.length + r.pieces.length + r.stones.length + r.sales.length
  );
}

/** Enter — birinchi natijaga (kod bo'lsa — kodga). */
function firstHref(r: GlobalSearchResult): string | null {
  if (r.codeHref) return r.codeHref;
  if (r.clients[0]) return `/klienty/${r.clients[0].id}`;
  if (r.sizes[0]) return r.sizes[0].href;
  if (r.stones[0]) return `/kamen/${r.stones[0].id}`;
  if (r.pieces[0]) return r.pieces[0].href;
  if (r.sales[0]) return r.sales[0].href;
  return null;
}
