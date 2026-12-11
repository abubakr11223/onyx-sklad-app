// Onyx UI — «цифра KPI всегда читается целиком». Одно правило на все
// KPI-карточки (Kpi, StatCard отчётов, сводка, должники, образцы):
// карточка — контейнер (`@container`), размер шрифта цифры считается от
// ширины карточки и длины строки: clamp(min, 100cqi / (n × 0.64), max).
// Короткая цифра остаётся крупной, длинная уменьшается до min, а если и
// этого мало — переносится по пробелам. Никаких «…».

import type { CSSProperties } from "react";

/** Средняя ширина знака Inter/SF semibold в долях кегля (цифры — табличные). */
const EM_PER_CHAR = 0.64;

/** «Вес» строки в знаках: пробелы и знаки препинания уже букв и цифр. */
export function fitWeight(text: string): number {
  let n = 0;
  for (const ch of text) n += /[\s.,·:'’]/.test(ch) ? 0.45 : 1;
  return Math.max(n, 1);
}

/** Стиль цифры KPI: кегль под ширину контейнера (от `min` до `max` px). */
export function fitFontStyle(text: string, max: number, min = 15): CSSProperties {
  const n = Math.round(fitWeight(text) * EM_PER_CHAR * 100) / 100;
  return { fontSize: `clamp(${min}px, calc(100cqi / ${n}), ${max}px)`, lineHeight: 1.3 };
}
