"use client";

// Галерея фото камня + лайтбокс. Миниатюры (сетка) — как раньше, через прокси
// /api/photo/[id]; клик по миниатюре открывает полноразмерное фото поверх
// страницы. Закрытие: Esc, клик по фону, кнопка «×». Ничего нового при монтаже
// не грузится — только уже переданные фото; полный размер запрашивает тот же
// прокси (без ?size=thumb) при открытии оверлея.
//
// Презентационный слой (BATCH-C): данные/логика «свежести» считаются на сервере
// и приходят готовыми (id/caption/stale) — здесь только показ и поведение.
//
// F2-A (iOS): variant="hero" — галерея на всю ширину вверху карточки
// (листается пальцем, точки + счётчик «1 / 4», тап — во весь экран); нет фото
// или фото не загрузилось — нейтральная заглушка с кодом камня.

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Badge from "@/components/ui/Badge";
import { PhotoImg, PhotoPlaceholder } from "@/components/ui/PhotoGrid";
import { AlertTriangleIcon } from "@/components/ui/Icons";
import { useLocale } from "@/lib/i18n/client";
import common from "@/i18n/common";
import kamen from "@/i18n/kamen";

export interface LightboxPhoto {
  id: string;
  /** Уже отформатированная подпись «Снято …». */
  caption: string;
  /** TZ §5.3 — фото старше N месяцев: «возможно, переснять». */
  stale: boolean;
}

// Стрелка галереи hero: 44px (палец), 40px с мышью; светлый круг с тенью —
// видна на любом фото.
const HERO_ARROW =
  "absolute top-1/2 z-[1] grid size-11 -translate-y-1/2 place-items-center rounded-full bg-marble/90 text-ink shadow-pop " +
  "active:opacity-70 hover:bg-marble focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-honey desk:size-10";

function ChevronSvg({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={22}
      height={22}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

export default function PhotoLightbox({
  photos,
  variant = "grid",
  code,
}: {
  photos: LightboxPhoto[];
  /** grid — сетка миниатюр с датами; hero — галерея на всю ширину. */
  variant?: "grid" | "hero";
  /** Код камня — для заглушки «нет фото». */
  code?: string;
}) {
  const locale = useLocale();
  const m = kamen[locale];
  const c = common[locale];
  // Индекс открытого фото; null — оверлей закрыт.
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  // Контейнер оверлея — для ловушки фокуса (Tab не уходит на страницу под ним).
  const dialogRef = useRef<HTMLDivElement>(null);
  // Куда вернуть фокус после закрытия (миниатюра, с которой открыли).
  const lastTriggerRef = useRef<HTMLButtonElement | null>(null);
  // Галерея hero: текущий слайд (по прокрутке ленты).
  const stripRef = useRef<HTMLDivElement>(null);
  const [slide, setSlide] = useState(0);

  const close = useCallback(() => {
    setOpenIndex(null);
    // Возврат фокуса на миниатюру-триггер (доступность).
    lastTriggerRef.current?.focus();
  }, []);

  // Навигация по фото внутри оверлея. Индекс зажат в [0, длина-1] — на краях
  // ничего не делает (кнопки на краях к тому же не рендерятся).
  const goPrev = useCallback(() => {
    setOpenIndex((i) => (i === null ? i : Math.max(0, i - 1)));
  }, []);
  const goNext = useCallback(() => {
    setOpenIndex((i) => (i === null ? i : Math.min(photos.length - 1, i + 1)));
  }, [photos.length]);

  // Esc закрывает оверлей; Tab/Shift+Tab циклится ВНУТРИ диалога (ловушка
  // фокуса — не уходит на страницу под оверлеем). Слушатель — только когда открыт.
  useEffect(() => {
    if (openIndex === null) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        close();
        return;
      }
      // ←/→ листают фото (на краях зажимаются — no-op). Esc/Tab не трогаем.
      if (ev.key === "ArrowLeft") {
        goPrev();
        return;
      }
      if (ev.key === "ArrowRight") {
        goNext();
        return;
      }
      if (ev.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = dialog.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) {
        ev.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (ev.shiftKey) {
        if (active === first || !dialog.contains(active)) {
          ev.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialog.contains(active)) {
        ev.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [openIndex, close, goPrev, goNext]);

  // При открытии — фокус на кнопку закрытия (клавиатурная навигация) и блокировка
  // прокрутки фона (body-scroll-lock); при закрытии/размонтаже — точный возврат
  // предыдущего значения overflow (без утечки).
  useEffect(() => {
    if (openIndex === null) return;
    closeButtonRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [openIndex]);

  const open = photos[openIndex ?? -1] ?? null;
  // Показ навигации только когда есть что листать (> 1 фото).
  const hasMultiple = photos.length > 1;
  const atFirst = openIndex === 0;
  const atLast = openIndex === photos.length - 1;

  const openAt = (i: number, el: HTMLButtonElement) => {
    lastTriggerRef.current = el;
    setOpenIndex(i);
  };
  const goSlide = (i: number) => {
    const el = stripRef.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  };

  const hero = (
    <div className="relative">
      <div className="relative -mx-4 overflow-hidden md:mx-0 md:rounded-card">
        <div
          ref={stripRef}
          onScroll={(ev) => {
            const el = ev.currentTarget;
            if (el.clientWidth > 0) setSlide(Math.round(el.scrollLeft / el.clientWidth));
          }}
          className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {photos.length === 0 ? (
            <div className="aspect-[4/3] w-full shrink-0 bg-stone-100">
              <PhotoPlaceholder code={code} label={m.noPhotos} />
            </div>
          ) : (
            photos.map((p, i) => (
              <button
                key={p.id}
                type="button"
                onClick={(ev) => openAt(i, ev.currentTarget)}
                aria-label={`${m.lbOpen} · ${i + 1} / ${photos.length}`}
                className="block aspect-[4/3] w-full shrink-0 snap-center bg-stone-100 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-honey/60"
              >
                <PhotoImg
                  src={"/api/photo/" + p.id}
                  alt={m.lbStoneAlt}
                  code={code}
                  loading={i === 0 ? "eager" : "lazy"}
                />
              </button>
            ))
          )}
        </div>
        {photos.length > 1 && (
          <span
            aria-hidden="true"
            className="tnum pointer-events-none absolute right-3 top-3 rounded-full bg-ink/55 px-2.5 py-1 text-[13px] font-semibold text-travertine"
          >
            {slide + 1} / {photos.length}
          </span>
        )}
        {/* Правка 3 — листание стрелками (мышью ленту не прокрутить):
            светлые круглые кнопки поверх фото, внутри рамки — не обрезаются. */}
        {photos.length > 1 && slide > 0 && (
          <button
            type="button"
            onClick={() => goSlide(slide - 1)}
            aria-label={m.lbPrev}
            className={HERO_ARROW + " left-3"}
          >
            <ChevronSvg d="m15 18-6-6 6-6" />
          </button>
        )}
        {photos.length > 1 && slide < photos.length - 1 && (
          <button
            type="button"
            onClick={() => goSlide(slide + 1)}
            aria-label={m.lbNext}
            className={HERO_ARROW + " right-3"}
          >
            <ChevronSvg d="m9 18 6-6-6-6" />
          </button>
        )}
      </div>
      {photos.length > 1 && (
        <div className="flex justify-center">
          {photos.map((p, i) => (
            <button
              key={p.id}
              type="button"
              onClick={() => goSlide(i)}
              aria-label={`${i + 1} / ${photos.length}`}
              aria-current={i === slide ? "true" : undefined}
              className="grid h-11 w-6 place-items-center focus-visible:outline-none"
            >
              <span
                className={
                  "size-[7px] rounded-full transition-colors " + (i === slide ? "bg-ink" : "bg-ink/20")
                }
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <>
      {variant === "hero" ? hero : (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {photos.map((p, i) => (
          <figure key={p.id} className="text-xs">
            <button
              type="button"
              onClick={(ev) => openAt(i, ev.currentTarget)}
              className="block aspect-square w-full overflow-hidden rounded-2xl bg-stone-100 active:opacity-70
                         focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40"
              aria-label={m.lbOpen}
            >
              <PhotoImg src={"/api/photo/" + p.id} alt={m.lbStoneAlt} code={code} />
            </button>
            <figcaption className="mt-1 text-[13px] text-ink-2">{p.caption}</figcaption>
            {p.stale && (
              <Badge variant="warning" className="mt-1">
                <AlertTriangleIcon width={12} height={12} />
                {m.maybeRetake}
              </Badge>
            )}
          </figure>
        ))}
      </div>
      )}

      {/* Правка 3/5 — оверлей выносится в <body> (портал): внутри липкой
          колонки фото (sticky = свой слой) он оказывался ПОД правой колонкой
          и боковой панелью — кнопки и «Свободно» лежали поверх фото. */}
      {open && createPortal(
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={m.lbDialog}
          onClick={close}
          className="onyx-modal-layer fixed inset-0 z-[60] flex items-center justify-center bg-travertine p-4"
        >
          <button
            ref={closeButtonRef}
            type="button"
            onClick={close}
            aria-label={c.close}
            className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-field
                       bg-stone-100 text-ink transition-colors duration-150 hover:bg-ink/20
                       focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
          >
            <svg
              viewBox="0 0 24 24"
              width={24}
              height={24}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>

          {/* Навигация «предыдущее / следующее» — только при > 1 фото. Кнопки —
              настоящие <button> внутри диалога, поэтому попадают в ловушку фокуса.
              stopPropagation: клик по кнопке не всплывает к фону и не закрывает
              оверлей. На краях кнопка не рендерится (нечего листать в ту сторону). */}
          {hasMultiple && !atFirst && (
            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                goPrev();
              }}
              aria-label={m.lbPrev}
              className="absolute left-4 top-1/2 flex h-11 min-h-11 w-11 -translate-y-1/2
                         items-center justify-center rounded-full bg-marble text-ink shadow-pop
                         transition-colors duration-150 hover:text-honey-ink
                         focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
            >
              <svg
                viewBox="0 0 24 24"
                width={24}
                height={24}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>
          )}
          {hasMultiple && !atLast && (
            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                goNext();
              }}
              aria-label={m.lbNext}
              className="absolute right-4 top-1/2 flex h-11 min-h-11 w-11 -translate-y-1/2
                         items-center justify-center rounded-full bg-marble text-ink shadow-pop
                         transition-colors duration-150 hover:text-honey-ink
                         focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
            >
              <svg
                viewBox="0 0 24 24"
                width={24}
                height={24}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
          )}
          {hasMultiple && (
            <div
              aria-live="polite"
              className="absolute left-4 top-4 rounded-field bg-ink/15 px-2 py-1
                         text-sm text-ink"
            >
              {(openIndex ?? 0) + 1} / {photos.length}
            </div>
          )}

          {/* Клик по самому фото не закрывает — стоп всплытия к фону. */}
          <figure
            onClick={(ev) => ev.stopPropagation()}
            className="flex max-h-full max-w-full flex-col items-center gap-3"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={"/api/photo/" + open.id}
              alt={m.lbStoneAlt}
              className="max-h-[80vh] max-w-full rounded-card object-contain"
            />
            <figcaption className="text-sm text-ink">
              {open.caption}
              {open.stale && (
                <Badge variant="warning" className="ml-2 align-middle">
                  <AlertTriangleIcon width={12} height={12} />
                  {m.maybeRetake}
                </Badge>
              )}
            </figcaption>
          </figure>
        </div>,
        document.body,
      )}
    </>
  );
}
