"use client";

// Тендер ТЗ T-18 (§4.2.1) — редактор формы плиты / куска.
// Прямоугольник — длина × ширина (как сегодня); иначе — стороны и углы по
// порядку обхода, живой чертёж, незамкнутый контур — видимая ошибка (красная
// ломаная и текст с невязкой). Значение — JSON ShapeInput в скрытом поле
// `name` (пусто, пока контур не готов): сервер пересчитывает всё сам.
// Управляемый: состояние у родителя (правило форм onyx-ui №1 — ввод не
// теряется после ответа сервера).

import Field from "@/components/ui/Field";
import Button from "@/components/ui/Button";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { useLocale } from "@/lib/i18n/client";
import shapeDict from "@/i18n/shape";
import common from "@/i18n/common";
import ShapeSvg from "./ShapeSvg";
import InfoTip from "./InfoTip";
import {
  addSide,
  draftErrorText,
  draftFieldValue,
  evaluateDraft,
  removeSide,
  switchMode,
  type ShapeDraft,
} from "./shape-draft";

const fmt = (n: number, d = 1) => (Math.round(n * 10 ** d) / 10 ** d).toString().replace(".", ",");

export default function ShapeEditor({
  value,
  onChange,
  name,
  idPrefix = "shape",
  allowRect = true,
  hint,
  error,
}: {
  value: ShapeDraft;
  onChange: (next: ShapeDraft) => void;
  /** Имя скрытого поля формы (JSON ShapeInput). Нет — родитель сам шлёт значение. */
  name?: string;
  idPrefix?: string;
  allowRect?: boolean;
  /** Текст подсказки «i» (по умолчанию — про стороны и углы). */
  hint?: string;
  /** Ошибка от сервера (показывается, если своя проверка молчит). */
  error?: string;
}) {
  const locale = useLocale();
  const t = shapeDict[locale].editor;
  const c = common[locale];
  const ev = evaluateDraft(value);
  const localError = ev.error ? draftErrorText(ev.error, locale) : null;
  const n = value.sides.length;

  const setSide = (i: number, v: string) => {
    const sides = [...value.sides];
    sides[i] = v;
    onChange({ ...value, sides });
  };
  const setAngle = (i: number, v: string) => {
    const angles = [...value.angles];
    angles[i] = v;
    onChange({ ...value, angles });
  };

  return (
    <div className="flex flex-col gap-4">
      {name && <input type="hidden" name={name} value={draftFieldValue(ev)} />}
      {allowRect && (
        <SegmentedControl
          label={t.modeLabel}
          value={value.mode}
          onChange={(mode) => onChange(switchMode(value, mode))}
          options={[
            { value: "rect", label: t.rect },
            { value: "poly", label: t.poly },
          ]}
        />
      )}

      {value.mode === "rect" ? (
        <div className="grid grid-cols-2 gap-3">
          <Field
            id={`${idPrefix}-len`}
            label={t.length}
            inputMode="decimal"
            suffix={c.cm}
            value={value.length}
            onChange={(e) => onChange({ ...value, length: e.target.value })}
          />
          <Field
            id={`${idPrefix}-wid`}
            label={t.width}
            inputMode="decimal"
            suffix={c.cm}
            value={value.width}
            onChange={(e) => onChange({ ...value, width: e.target.value })}
          />
        </div>
      ) : (
        <>
          <div className="-my-2 flex justify-end">
            <InfoTip text={hint ?? t.hint} label={t.modeLabel} />
          </div>
          <ol className="flex flex-col gap-3">
            {value.sides.map((side, i) => {
              const last = i === n - 1;
              const sideErr =
                ev.error && ev.error.index === i && ev.error.code === "BAD_SIDE" ? localError ?? undefined : undefined;
              const angleErr =
                ev.error && ev.error.index === i && ev.error.code === "BAD_ANGLE" ? localError ?? undefined : undefined;
              return (
                <li key={i} className="grid grid-cols-2 gap-3">
                  <Field
                    id={`${idPrefix}-s${i}`}
                    label={t.side(i + 1)}
                    inputMode="decimal"
                    suffix={c.cm}
                    value={side}
                    onChange={(e) => setSide(i, e.target.value)}
                    error={sideErr}
                  />
                  {last ? (
                    <Field
                      id={`${idPrefix}-a${i}`}
                      label={t.closingAngle(n)}
                      suffix="°"
                      readOnly
                      value={ev.closingAngle !== null ? fmt(ev.closingAngle) : ""}
                      placeholder={t.closingAuto}
                    />
                  ) : (
                    <Field
                      id={`${idPrefix}-a${i}`}
                      label={t.angleAfter(i + 1)}
                      inputMode="decimal"
                      suffix="°"
                      value={value.angles[i] ?? ""}
                      onChange={(e) => setAngle(i, e.target.value)}
                      error={angleErr}
                    />
                  )}
                </li>
              );
            })}
          </ol>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => onChange(addSide(value))} disabled={n >= 20}>
              {t.addSide}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => onChange(removeSide(value))} disabled={n <= 3}>
              {t.removeSide}
            </Button>
          </div>
        </>
      )}

      {ev.path.length >= 2 && (
        <ShapeSvg
          points={ev.ok && ev.points ? ev.points : ev.path}
          open={!ev.ok}
          title={t.previewTitle}
          className="max-w-[420px]"
        />
      )}

      {ev.ok && ev.areaM2 !== null && ev.gabarit && (
        <p className="tnum text-[15px] text-ink-2">
          <span className="font-medium text-malachite">
            {ev.closureCm > 0.05 ? t.closedWithError(fmt(ev.closureCm)) : t.closed}
          </span>
          {" · "}
          {t.gabarit} {fmt(ev.gabarit.length)}×{fmt(ev.gabarit.width)} {c.cm} · {t.area} {fmt(ev.areaM2, 3)} {c.m2}
        </p>
      )}
      {(localError && !(ev.error?.code === "BAD_SIDE" || ev.error?.code === "BAD_ANGLE")) || (!localError && error) ? (
        <p role="alert" className="text-[13px] font-medium text-carnelian">
          {localError ?? error}
        </p>
      ) : null}
    </div>
  );
}
