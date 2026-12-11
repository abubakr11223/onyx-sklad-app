"use client";

// Поле «камень» для любой формы: показывает текущий выбор (фото, название,
// ключевые факты), по тапу открывает единый выбор камня. В форму уходит то же
// скрытое поле, что слал прежний <select> (name / value задаёт вызывающий).
//
//   <StonePickerField context="reserve" level="unit" name="target"
//     value={pick} onChange={setPick} id="bron-target" />
//
// Управляемое (value / onChange) или само по себе (defaultValue) — для
// серверных форм. Значение переживает отказ сервера: оно в состоянии, а не в DOM.
import { useState } from "react";
import type { PickerContext, PickerType, PickerUnit } from "@/lib/stone-picker";
import { useLocale } from "@/lib/i18n/client";
import dict from "@/i18n/stone-picker";
import Badge from "@/components/ui/Badge";
import { LIST_ITEM, merge } from "@/components/ui/ios";
import StoneThumb from "@/app/prodazha/_ui/StoneThumb";
import StonePickerSheet from "./StonePickerSheet";

/** Что выбрано: вид и (для level="unit") его единица. */
export interface StonePick {
  type: Pick<PickerType, "id" | "name" | "rockType" | "photoId"> & Partial<PickerType>;
  unit: PickerUnit | null;
}

export function stonePickValue(pick: StonePick | null, level: "type" | "unit"): string {
  if (!pick) return "";
  return level === "unit" ? (pick.unit?.value ?? "") : pick.type.id;
}

export default function StonePickerField({
  context,
  level,
  name,
  value,
  defaultValue = null,
  onChange,
  id,
  placeholder,
  title,
  invalid = false,
  describedBy,
  required = false,
  variant = "field",
  typeValue = "id",
  initialQuery,
}: {
  context: PickerContext;
  level: "type" | "unit";
  /** Имя скрытого поля формы (без него поле в форму не уходит). */
  name?: string;
  value?: StonePick | null;
  defaultValue?: StonePick | null;
  onChange?: (pick: StonePick | null) => void;
  /** id кнопки поля — фокус при «не заполнено», htmlFor подписи. */
  id?: string;
  placeholder?: string;
  /** Заголовок листа. */
  title?: string;
  invalid?: boolean;
  describedBy?: string;
  /** Пустое поле блокирует отправку формы (нативная проверка браузера). */
  required?: boolean;
  /**
   * field — серая «таблетка» (Field); row — строка inset-списка (внутри <ul>);
   * plain — без фона, внутри готовой ячейки (FormRow).
   */
  variant?: "field" | "row" | "plain";
  /** Запрос, с которым открывается поиск, пока ничего не выбрано (?catalogQ=). */
  initialQuery?: string;
  /** Что слать для level="type": id вида или его код ONX. */
  typeValue?: "id" | "code";
}) {
  const t = dict[useLocale()];
  const [inner, setInner] = useState<StonePick | null>(defaultValue);
  const [open, setOpen] = useState(false);
  const pick = value !== undefined ? value : inner;
  const set = (p: StonePick | null) => {
    if (value === undefined) setInner(p);
    onChange?.(p);
  };
  const submitted =
    level === "type" && typeValue === "code" ? (pick?.type.code ?? "") : stonePickValue(pick, level);

  const unit = pick?.unit ?? null;
  const empty = placeholder ?? t.fieldEmpty;
  const body = pick ? (
    <>
      <StoneThumb photoId={unit?.photoId ?? pick.type.photoId} />
      <span className="min-w-0 flex-1 text-left">
        <span className="line-clamp-2 break-words text-[17px] font-medium leading-snug text-ink desk:text-[15px]">
          {unit ? `${pick.type.name} — ${unit.title}` : pick.type.name}
        </span>
        <span className="tnum line-clamp-2 break-words text-[15px] leading-snug text-ink-2 desk:text-[13px]">
          {unit ? [unit.subtitle, unit.code, unit.place].filter(Boolean).join(" · ") : pick.type.rockType}
        </span>
      </span>
      {unit?.badges.map((b) => (
        <Badge key={b.label} variant={b.tone} className="hidden shrink-0 sm:inline-flex">
          {b.label}
        </Badge>
      ))}
      <span className="shrink-0 text-[15px] text-honey-ink">{t.change}</span>
    </>
  ) : (
    <>
      <StoneThumb photoId={null} />
      <span className="min-w-0 flex-1 truncate text-left text-[17px] text-ink-3 desk:text-[15px]">{empty}</span>
      <svg viewBox="0 0 8 14" width={8} height={14} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 text-ink-3">
        <path d="M1 1l6 6-6 6" />
      </svg>
    </>
  );

  const button = (
    <button
      type="button"
      id={id}
      aria-haspopup="dialog"
      data-invalid={invalid || undefined}
      aria-describedby={describedBy}
      onClick={() => setOpen(true)}
      className={merge(
        "flex w-full min-w-0 items-center gap-3 text-left focus-visible:outline-none",
        variant === "field"
          ? "min-h-[60px] rounded-field border border-transparent bg-ink/[0.06] px-3 py-2 focus-visible:border-honey focus-visible:ring-[3px] focus-visible:ring-honey/25 data-[invalid=true]:border-carnelian data-[invalid=true]:ring-[3px] data-[invalid=true]:ring-carnelian/15"
          : variant === "plain"
            ? "min-h-[52px] rounded-lg py-1 focus-visible:ring-[3px] focus-visible:ring-honey/40"
            : merge(LIST_ITEM.contentLink, "min-h-[60px] py-2 pe-4 focus-visible:bg-ink/[0.06] data-[invalid=true]:bg-carnelian-bg/40"),
      )}
    >
      {body}
    </button>
  );

  const hidden = name ? (
    required ? (
      // Невидимое, но проверяемое браузером поле: пустой камень не отправится.
      <input
        tabIndex={-1}
        aria-hidden="true"
        name={name}
        value={submitted}
        required
        onChange={() => undefined}
        onFocus={() => setOpen(true)}
        className="pointer-events-none absolute bottom-0 left-8 h-px w-px opacity-0"
      />
    ) : (
      <input type="hidden" name={name} value={submitted} />
    )
  ) : null;

  const sheet = (
    <StonePickerSheet
      open={open}
      onClose={() => setOpen(false)}
      title={title}
      context={context}
      level={level}
      startTypeId={level === "unit" ? (pick?.type.id ?? null) : null}
      selectedValue={level === "unit" ? (unit?.value ?? null) : (pick?.type.id ?? null)}
      initialQuery={pick ? "" : initialQuery}
      onPickType={(type) => {
        set({ type, unit: null });
        setOpen(false);
      }}
      onPickUnit={(u, type) => {
        set({ type, unit: u });
        setOpen(false);
      }}
    />
  );

  if (variant === "row") {
    return (
      <li className="group/row relative">
        {button}
        {hidden}
        {sheet}
      </li>
    );
  }
  return (
    <div className="relative">
      {button}
      {hidden}
      {sheet}
    </div>
  );
}
