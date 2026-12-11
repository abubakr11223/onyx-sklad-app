"use client";

// Тендер ТЗ §4.1 (T-03) — форма «Характеристики и теги» (владелец).
// useActionState: ошибка показывается у своего поля, введённое не теряется
// (контролируемые поля и наборы чипов), кнопка блокируется на время отправки.
// Тегов может быть много — при длинном справочнике над чипами есть фильтр.

import Link from "next/link";
import { useActionState, useState } from "react";
import specsDict from "@/i18n/specs";
import { useLocale } from "@/lib/i18n/client";
import Alert from "@/components/ui/Alert";
import { chipClass } from "@/components/ui/Badge";
import SubmitButton from "@/components/ui/SubmitButton";
import { DisclosureChevron, summaryClass } from "@/components/ui/Icons";
import { EMPTY_FORM_STATE } from "@/lib/action-form-state";
import { STONE_APPLICATIONS } from "@/lib/stone-specs";
import { saveStoneSpecs } from "../specs-actions";
import { FORM_ROW, ROW_INPUT, ROWS } from "../_ui/ios-blocks";

const TAG_FILTER_INPUT =
  "mb-3 min-h-11 w-full rounded-[12px] bg-ink/[0.07] px-3 text-[17px] text-ink placeholder:text-ink-2 focus:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 desk:min-h-9 desk:text-[15px]";

/** Чип-переключатель (checkbox внутри). */
const CHECK_CHIP = chipClass(
  false,
  "cursor-pointer select-none has-[:checked]:bg-honey has-[:checked]:text-on-gold has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-honey/40",
);

/** С какого числа тегов показывать фильтр над чипами. */
const TAG_FILTER_FROM = 16;
/** Сколько неотмеченных тегов показывать сразу (остальные — через фильтр). */
const TAG_SHOWN_MAX = 24;

type SpecField = "country" | "density" | "water" | "frost" | "leadTime";
const SPEC_FIELDS = new Set<string>(["country", "density", "water", "frost", "leadTime"]);

export interface StoneSpecsFormValues {
  originCountry: string;
  densityGcm3: string;
  waterAbsorptionPct: string;
  frostResistanceCycles: string;
  leadTimeDays: string;
  applications: string[];
  tagIds: string[];
}

export default function StoneSpecsForm({
  stoneTypeId,
  back,
  initial,
  allTags,
}: {
  stoneTypeId: string;
  back: string;
  initial: StoneSpecsFormValues;
  allTags: ReadonlyArray<{ id: string; name: string }>;
}) {
  const t = specsDict[useLocale()];
  const [state, action] = useActionState(saveStoneSpecs, EMPTY_FORM_STATE);
  const [v, setV] = useState(initial);
  const [tagQuery, setTagQuery] = useState("");
  // React 19 после каждого вызова действия делает form.reset(): у управляемых
  // чекбоксов DOM-галочка откатывается к состоянию на момент монтирования, а
  // React-состояние — нет (чип выглядит снятым, следующее «Сохранить» теряет
  // выбор). Перемонтируем чипы на каждый ответ сервера — их «исходное»
  // состояние снова совпадает с выбранным.
  const [seenState, setSeenState] = useState(state);
  const [epoch, setEpoch] = useState(0);
  if (seenState !== state) {
    setSeenState(state);
    setEpoch((n) => n + 1);
  }

  const errField = state.error && SPEC_FIELDS.has(state.error) ? (state.error as SpecField) : null;
  const errText = state.error ? (t.edit.err[state.error] ?? t.edit.err.failed) : undefined;
  const errId = `spec-${errField}-err`;
  const fieldError = (f: SpecField) =>
    errField === f ? (
      <p id={errId} role="alert" className="px-4 pb-2 text-[13px] text-carnelian">
        {errText}
      </p>
    ) : null;
  const invalid = (f: SpecField) =>
    errField === f ? { "aria-invalid": true as const, "aria-describedby": errId } : {};

  const toggle = (k: "applications" | "tagIds", id: string) =>
    setV((prev) => ({
      ...prev,
      [k]: prev[k].includes(id) ? prev[k].filter((x) => x !== id) : [...prev[k], id],
    }));
  const text = (
    k: "originCountry" | "densityGcm3" | "waterAbsorptionPct" | "frostResistanceCycles" | "leadTimeDays",
  ) =>
    ({
      name: k,
      value: v[k],
      onChange: (e: { target: { value: string } }) => setV((prev) => ({ ...prev, [k]: e.target.value })),
    }) as const;

  const q = tagQuery.trim().toLowerCase();
  // Выбранные теги видны всегда — иначе фильтр «спрятал» бы отмеченное.
  // Длинный справочник не вываливаем стеной чипов: отмеченные + первые
  // TAG_SHOWN_MAX подходящих, остальное — через фильтр.
  const picked = allTags.filter((tag) => v.tagIds.includes(tag.id));
  const others = allTags.filter(
    (tag) => !v.tagIds.includes(tag.id) && (!q || tag.name.toLowerCase().includes(q)),
  );
  const shownIds = new Set([...picked, ...others.slice(0, TAG_SHOWN_MAX)].map((tag) => tag.id));
  const shownTags = allTags.filter((tag) => shownIds.has(tag.id));
  const hiddenTags = Math.max(0, others.length - TAG_SHOWN_MAX);

  return (
    <section id="specs" className="mb-6 scroll-mt-20">
      {errText && !errField && (
        <Alert variant="danger" className="mb-3">
          {errText}
        </Alert>
      )}
      {state.ok && (
        <Alert variant="success" className="mb-3">
          {t.edit.ok}
        </Alert>
      )}
      <details className="rounded-card bg-marble">
        <summary className={`${summaryClass} min-h-11 justify-between px-4 py-3 text-[17px] text-honey-ink`}>
          {t.edit.open}
          <DisclosureChevron />
        </summary>
        <form action={action} className="border-t border-line">
          <input type="hidden" name="stoneTypeId" value={stoneTypeId} />
          <input type="hidden" name="next" value={back} />
          <div className={ROWS}>
            <div>
              <label className={FORM_ROW}>
                <span className="shrink-0">{t.specs.country}</span>
                <input
                  {...text("originCountry")}
                  {...invalid("country")}
                  placeholder={t.edit.countryPh}
                  maxLength={80}
                  className={ROW_INPUT}
                />
              </label>
              {fieldError("country")}
            </div>
            <div>
              <label className={FORM_ROW}>
                <span className="shrink-0">
                  {t.specs.density}, {t.specs.densityUnit}
                </span>
                <input
                  {...text("densityGcm3")}
                  {...invalid("density")}
                  inputMode="decimal"
                  placeholder={t.edit.densityPh}
                  className={ROW_INPUT + " tnum"}
                />
              </label>
              {fieldError("density")}
            </div>
            <div>
              <label className={FORM_ROW}>
                <span className="shrink-0">{t.specs.water}, %</span>
                <input
                  {...text("waterAbsorptionPct")}
                  {...invalid("water")}
                  inputMode="decimal"
                  placeholder={t.edit.waterPh}
                  className={ROW_INPUT + " tnum"}
                />
              </label>
              {fieldError("water")}
            </div>
            <div>
              <label className={FORM_ROW}>
                <span className="shrink-0">{t.specs.frost}</span>
                <input
                  {...text("frostResistanceCycles")}
                  {...invalid("frost")}
                  inputMode="numeric"
                  placeholder={t.edit.frostPh}
                  className={ROW_INPUT + " tnum"}
                />
              </label>
              {fieldError("frost")}
            </div>
            <div>
              <label className={FORM_ROW}>
                <span className="shrink-0">{t.edit.leadTime}</span>
                <input
                  {...text("leadTimeDays")}
                  {...invalid("leadTime")}
                  inputMode="numeric"
                  maxLength={3}
                  placeholder={t.edit.leadTimePh}
                  className={ROW_INPUT + " tnum"}
                />
              </label>
              {fieldError("leadTime")}
            </div>
            <fieldset className="px-4 py-3">
              <legend className="mb-2 text-[15px] text-ink-2">{t.specs.applications}</legend>
              <div key={epoch} className="flex flex-wrap gap-2">
                {STONE_APPLICATIONS.map((a) => (
                  <label key={a} className={CHECK_CHIP}>
                    <input
                      type="checkbox"
                      name="applications"
                      value={a}
                      checked={v.applications.includes(a)}
                      onChange={() => toggle("applications", a)}
                      className="sr-only"
                    />
                    {t.app[a]}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset className="min-w-0 px-4 py-3">
              <legend className="mb-2 text-[15px] text-ink-2">{t.specs.tags}</legend>
              {allTags.length >= TAG_FILTER_FROM && (
                <input
                  type="search"
                  value={tagQuery}
                  onChange={(e) => setTagQuery(e.target.value)}
                  placeholder={t.edit.tagFilterPh}
                  aria-label={t.edit.tagFilterPh}
                  autoComplete="off"
                  className={TAG_FILTER_INPUT}
                />
              )}
              {allTags.length === 0 ? (
                <p className="text-[15px] text-ink-2">{t.edit.noTags}</p>
              ) : shownTags.length === 0 ? (
                <p className="text-[15px] text-ink-2">{t.tagsPage.noMatch}</p>
              ) : (
                <div key={epoch} className="flex flex-wrap gap-2">
                  {shownTags.map((tag) => (
                    <label key={tag.id} className={CHECK_CHIP + " max-w-full"}>
                      <input
                        type="checkbox"
                        name="tagIds"
                        value={tag.id}
                        checked={v.tagIds.includes(tag.id)}
                        onChange={() => toggle("tagIds", tag.id)}
                        className="sr-only"
                      />
                      <span className="truncate">{tag.name}</span>
                    </label>
                  ))}
                </div>
              )}
              {hiddenTags > 0 && <p className="mt-2 text-[13px] text-ink-2">{t.edit.tagsMore(hiddenTags)}</p>}
              {/* Отмеченные, но скрытые фильтром теги всё равно уходят формой. */}
              {v.tagIds
                .filter((id) => !shownTags.some((tag) => tag.id === id))
                .map((id) => (
                  <input key={id} type="hidden" name="tagIds" value={id} />
                ))}
              <Link
                href="/tegi"
                className="mt-3 inline-flex min-h-11 items-center text-[15px] font-medium text-honey-ink desk:min-h-8"
              >
                {t.edit.manageTags}
              </Link>
            </fieldset>
          </div>
          <div className="border-t border-line p-4">
            <SubmitButton className="w-full sm:w-auto">{t.edit.save}</SubmitButton>
          </div>
        </form>
      </details>
    </section>
  );
}
