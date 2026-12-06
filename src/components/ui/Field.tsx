// Onyx UI — Field (label + input + error) в виде поля списка iOS (Konsta
// ListInput): подпись над полем, поле — серая «таблетка» без рамки (как поля
// ввода iOS 26), фокус — кольцо мёда, ошибка — сердолик.
// Касание-first: 44px и 16px на телефоне и планшете (iOS не зумит поле),
// компактно (36px / 14px) только с мышью (`desk:`). Нативный контрол — без
// JS-виджетов (слабая сеть). Правильный inputMode прокидывается для числовых
// полей. Server-component-friendly.

import type { InputHTMLAttributes, ReactNode } from "react";

/**
 * Классы нативного поля/селекта/textarea — держат стиль ввода в одном месте.
 * Заполненное поле iOS: фон ink 6% (виден и на белой ячейке, и на
 * травертине), радиус 12px, без видимой рамки; фокус — рамка и кольцо мёда;
 * aria-invalid — рамка и кольцо сердолика.
 */
export const inputClass =
  "min-h-11 desk:min-h-9 w-full rounded-field border border-transparent bg-ink/[0.06] px-3 " +
  "text-base desk:text-sm text-ink placeholder:text-ink-3 " +
  "transition-[border-color,box-shadow,background-color] duration-150 " +
  "focus:border-honey focus:bg-marble focus:outline-none focus:ring-[3px] focus:ring-honey/25 " +
  "disabled:cursor-not-allowed disabled:opacity-40 " +
  "aria-[invalid=true]:border-carnelian aria-[invalid=true]:ring-[3px] aria-[invalid=true]:ring-carnelian/15";

/** Подпись над полем: 15px на касании (13px с мышью), ink-2 — как ListInput iOS. */
export const labelClass = "text-[15px] desk:text-[13px] font-medium text-ink-2";
/** Звёздочка обязательного поля после подписи (carnelian). */
export const requiredMark = "after:ml-0.5 after:text-carnelian after:content-['*']";
/** Подсказка под полем: 13px, ink-2. */
export const hintClass = "text-[13px] text-ink-2";
/** Ошибка под полем: 13px, carnelian. */
export const errorClass = "text-[13px] font-medium text-carnelian";

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: ReactNode;
  /** Текст ошибки — если задан, поле помечается aria-invalid. */
  error?: string;
  /** Подсказка под полем (когда ошибки нет). */
  hint?: string;
  /** Обёртка для собственного контрола (напр. <select>) вместо <input>. */
  children?: ReactNode;
  /** Единица измерения суффиксом внутри поля справа: «см», «м²», «плит». */
  suffix?: ReactNode;
};

export default function Field({
  label,
  error,
  hint,
  id,
  className = "",
  children,
  suffix,
  ...inputProps
}: FieldProps) {
  const controlId =
    id ?? (typeof label === "string" ? label : undefined);
  const describedBy = error
    ? `${controlId}-error`
    : hint
      ? `${controlId}-hint`
      : undefined;

  return (
    <div className="flex flex-col gap-1.5">
      {/* Обязательность — звёздочка carnelian после подписи (CSS-псевдоэлемент:
          не попадает в текст подписи и в её доступное имя). */}
      <label
        htmlFor={controlId}
        className={[labelClass, inputProps.required ? requiredMark : ""].filter(Boolean).join(" ")}
      >
        {label}
        {/* Единица видна суффиксом в поле; в подписи — только для
            скринридера (доступное имя «Длина, см» сохраняется). */}
        {typeof suffix === "string" && <span className="sr-only">, {suffix}</span>}
      </label>

      {children ?? (
        <div className={suffix ? "relative" : "contents"}>
          <input
            id={controlId}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            className={[inputClass, suffix ? "pr-12" : "", className]
              .filter(Boolean)
              .join(" ")}
            {...inputProps}
          />
          {suffix && (
            <span
              className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-[15px] text-ink-2"
              aria-hidden="true"
            >
              {suffix}
            </span>
          )}
        </div>
      )}

      {error ? (
        <p id={`${controlId}-error`} className={errorClass}>
          {error}
        </p>
      ) : hint ? (
        <p id={`${controlId}-hint`} className={hintClass}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}
