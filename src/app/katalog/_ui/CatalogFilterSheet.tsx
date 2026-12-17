"use client";
// F2-A — «Фильтры» каталога в листе iOS (Modal: лист снизу на телефоне,
// диалог по центру шире). Внутри — та же GET-форма /katalog, что раньше была
// всегда раскрытой: порода, цвет, толщина, нужный размер L×W. Поля и имена
// параметров прежние (rock, color, t, l, w), остальные параметры адреса
// (q, stock, признаки ИИ) едут скрытыми полями — фильтр их не теряет.

import { useEffect, useState } from "react";
import { SOFT_SUBMIT_EVENT } from "@/lib/soft-nav";
import Modal from "@/components/ui/Modal";
import Button, { buttonClass } from "@/components/ui/Button";
import { chipClass } from "@/components/ui/Badge";
import { FORM_ROW, ROW_INPUT, ROW_SELECT, ROWS } from "@/app/kamen/_ui/ios-blocks";

export interface CatalogFilterLabels {
  filters: string;
  rockType: string;
  color: string;
  thicknesses: string;
  filterAny: string;
  filterSize: string;
  lengthPlaceholder: string;
  widthPlaceholder: string;
  applyFilters: string;
  resetFilters: string;
  cm: string;
  application: string;
  tag: string;
}

function SlidersGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      aria-hidden="true"
      className="size-[18px]"
    >
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </svg>
  );
}

export default function CatalogFilterSheet({
  labels: t,
  rocks,
  colors,
  thicknesses,
  apps,
  tags,
  values,
  hidden,
  activeCount,
  resetHref,
  defaultOpen = false,
}: {
  labels: CatalogFilterLabels;
  rocks: string[];
  colors: string[];
  /** [значение параметра t, подпись] */
  thicknesses: Array<[string, string]>;
  /** Тендер T-03 — применение: [код параметра app, подпись]. */
  apps: Array<[string, string]>;
  /** Тендер T-03 — справочник тегов (параметр tag — название). */
  tags: string[];
  values: { rock: string; color: string; t: string; l: string; w: string; app: string; tag: string };
  /** Прочие параметры адреса — скрытыми полями. */
  hidden: Record<string, string>;
  activeCount: number;
  resetHref: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  // Фильтр применяется переходом без перезагрузки (SoftNavigation) — лист
  // закрываем сами, как его раньше закрывала новая страница.
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener(SOFT_SUBMIT_EVENT, close);
    return () => window.removeEventListener(SOFT_SUBMIT_EVENT, close);
  }, [open]);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={chipClass(activeCount > 0, "min-h-11 shrink-0 gap-1.5 px-4 desk:min-h-9")}
      >
        <SlidersGlyph />
        {t.filters}
        {activeCount > 0 && (
          <span className="tnum grid h-5 min-w-5 place-items-center rounded-full bg-on-gold px-1.5 text-[12px] font-semibold leading-none text-honey">
            {activeCount}
          </span>
        )}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={t.filters} labelledById="katalog-filters-title">
        {/* Не закрывать лист в onSubmit: React снимет форму из DOM раньше,
            чем браузер отправит GET, и переход не случится. Лист закрывает
            событие SOFT_SUBMIT_EVENT (переход без перезагрузки) или сама
            навигация (без сети — обычная отправка). */}
        <form method="get" action="/katalog" className="flex flex-col gap-4">
          {Object.entries(hidden).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          <div className={"overflow-hidden rounded-card bg-ink/[0.04] " + ROWS}>
            <label className={FORM_ROW}>
              <span>{t.rockType}</span>
              <select name="rock" defaultValue={values.rock} className={ROW_SELECT}>
                <option value="">{t.filterAny}</option>
                {rocks.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <label className={FORM_ROW}>
              <span>{t.color}</span>
              <select name="color" defaultValue={values.color} className={ROW_SELECT}>
                <option value="">{t.filterAny}</option>
                {colors.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className={FORM_ROW}>
              <span>{t.thicknesses}</span>
              <select name="t" defaultValue={values.t} className={ROW_SELECT}>
                <option value="">{t.filterAny}</option>
                {thicknesses.map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className={FORM_ROW}>
              <span>{t.application}</span>
              <select name="app" defaultValue={values.app} className={ROW_SELECT}>
                <option value="">{t.filterAny}</option>
                {apps.map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {tags.length > 0 && (
              <label className={FORM_ROW}>
                <span>{t.tag}</span>
                <select name="tag" defaultValue={values.tag} className={ROW_SELECT}>
                  <option value="">{t.filterAny}</option>
                  {tags.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <fieldset>
            <legend className="px-4 pb-2 text-[15px] font-semibold text-ink-2">{t.filterSize}</legend>
            <div className={"overflow-hidden rounded-card bg-ink/[0.04] " + ROWS}>
              <label className={FORM_ROW}>
                <span>{t.lengthPlaceholder}</span>
                <input
                  name="l"
                  inputMode="numeric"
                  defaultValue={values.l}
                  placeholder={t.cm}
                  autoComplete="off"
                  className={ROW_INPUT + " tnum"}
                />
              </label>
              <label className={FORM_ROW}>
                <span>{t.widthPlaceholder}</span>
                <input
                  name="w"
                  inputMode="numeric"
                  defaultValue={values.w}
                  placeholder={t.cm}
                  autoComplete="off"
                  className={ROW_INPUT + " tnum"}
                />
              </label>
            </div>
          </fieldset>
          <div className="flex flex-col gap-2">
            <Button type="submit" size="lg" className="w-full">
              {t.applyFilters}
            </Button>
            {activeCount > 0 && (
              <a href={resetHref} className={buttonClass("ghost", "md", "w-full")}>
                {t.resetFilters}
              </a>
            )}
          </div>
        </form>
      </Modal>
    </>
  );
}
