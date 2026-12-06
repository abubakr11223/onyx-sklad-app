// ТЗ №22 A3/B2 — подсказка под полем площади: одна на приёмку и правку партии.
//  • «Авто»:    «Посчитано: 40 × 280 × 160 см = 179,20 м² · можно поправить
//               вручную» (узор — «авто»); само число стоит в поле подсказкой
//               (placeholder), поле пустое = авто (W7-A B1);
//  • «Вручную»: «Изменено вручную. По размерам выходит … · Пересчитать»
//               (узор — «вручную · пересчитать», формула во всплывающей подсказке);
//  • не из чего считать: «Укажите количество и размер — площадь посчитается сама».

import { autoAreaM2Text, sameAreaText } from "@/lib/dimensions";
import {
  autoAreaFromRowsText,
  parseSlabSizeRows,
  slabSizesText,
  type SlabSizeRaw,
} from "@/lib/slab-sizes";
import { useLocale } from "@/lib/i18n/client";
import priemka from "@/i18n/priemka";
import common from "@/i18n/common";

const linkClass =
  "rounded-badge font-medium text-honey-ink underline-offset-2 hover:underline " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold";

export default function AreaHint({
  slabs,
  lengthCm,
  widthCm,
  manual,
  value,
  onRecalc,
  compact = false,
  sizes,
}: {
  slabs: string;
  lengthCm: string;
  widthCm: string;
  /** Поле в состоянии «Вручную». */
  manual: boolean;
  /** Текущее значение поля (для «совпало с расчётом»). */
  value: string;
  onRecalc: () => void;
  /** Узкое поле м² в строке узора — короткая подпись. */
  compact?: boolean;
  /** W11-A — у каждой плиты свой размер: м² = сумма плит (вместо плит × L × W). */
  sizes?: SlabSizeRaw[];
}) {
  const locale = useLocale();
  const m = priemka[locale];
  const c = common[locale];
  const parsedSizes = sizes ? parseSlabSizeRows(sizes) : null;
  const auto = sizes
    ? autoAreaFromRowsText(sizes)
    : autoAreaM2Text(lengthCm, widthCm, slabs);
  if (auto === "") {
    if (compact || manual) return null;
    return (
      <p className="mt-2 text-xs text-ink-2">
        {m.hintNeedQty}
      </p>
    );
  }
  const formula = parsedSizes
    ? `${slabSizesText(parsedSizes, " + ")} ${c.cm} = ${auto} ${c.m2}`
    : `${slabs.trim()} × ${lengthCm.trim()} × ${widthCm.trim()} ${c.cm} = ${auto} ${c.m2}`;
  const isAuto = !manual || sameAreaText(value, auto);

  if (compact) {
    return isAuto ? (
      <span title={m.counted(formula)} className="text-xs text-ink-2">
        {m.auto}
      </span>
    ) : (
      <span title={m.manualTitle(auto)} className="text-xs text-ink-2">
        {m.manualShort} ·{" "}
        <button type="button" onClick={onRecalc} className={linkClass}>
          {m.recalcLower}
        </button>
      </span>
    );
  }

  return isAuto ? (
    // W7-A — короткое напоминание: пустое поле = авто, но число можно вписать.
    <p className="mt-2 text-xs text-ink-2">
      <span className="tnum">{m.counted(formula)}</span> · {m.canFixByHand}
    </p>
  ) : (
    <p className="mt-2 flex flex-wrap items-center gap-x-1 text-xs text-ink-2">
      <span className="tnum">{m.manualLine(auto)}</span>
      <button type="button" onClick={onRecalc} className={linkClass}>
        {m.recalc}
      </button>
    </p>
  );
}
