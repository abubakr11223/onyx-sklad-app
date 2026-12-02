// ТЗ №22 A3/B2 — подсказка под полем площади: одна на приёмку и правку партии.
//  • «Авто»:    «Посчитано: 40 × 280 × 160 см = 179,20 м²» (узор — «авто»);
//  • «Вручную»: «Изменено вручную. По размерам выходит … · Пересчитать»
//               (узор — «вручную · пересчитать», формула во всплывающей подсказке);
//  • не из чего считать: «Укажите количество и размер — площадь посчитается сама».

import { autoAreaM2Text, sameAreaText } from "@/lib/dimensions";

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
}) {
  const auto = autoAreaM2Text(lengthCm, widthCm, slabs);
  if (auto === "") {
    if (compact || manual) return null;
    return (
      <p className="mt-2 text-xs text-ink-2">
        Укажите количество и размер — площадь посчитается сама
      </p>
    );
  }
  const formula = `${slabs.trim()} × ${lengthCm.trim()} × ${widthCm.trim()} см = ${auto} м²`;
  const isAuto = !manual || sameAreaText(value, auto);

  if (compact) {
    return isAuto ? (
      <span title={`Посчитано: ${formula}`} className="text-xs text-ink-2">
        авто
      </span>
    ) : (
      <span title={`Изменено вручную. По размерам выходит ${auto} м²`} className="text-xs text-ink-2">
        вручную ·{" "}
        <button type="button" onClick={onRecalc} className={linkClass}>
          пересчитать
        </button>
      </span>
    );
  }

  return isAuto ? (
    <p className="tnum mt-2 text-xs text-ink-2">Посчитано: {formula}</p>
  ) : (
    <p className="mt-2 flex flex-wrap items-center gap-x-1 text-xs text-ink-2">
      <span className="tnum">Изменено вручную. По размерам выходит {auto} м² ·</span>
      <button type="button" onClick={onRecalc} className={linkClass}>
        Пересчитать
      </button>
    </p>
  );
}
