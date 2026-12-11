// Геометрия простого линейного графика (inline SVG) — чистые функции.
// Одна ось Y (одна валюта на график), от нуля; «круглый» максимум.

/** Ближайший «круглый» верх оси: 1, 2, 2.5, 5 × 10^n. */
export function niceMax(v: number): number {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

export type ChartSeries = { values: (number | null)[] };

export type ChartBox = { width: number; height: number; left: number; right: number; top: number; bottom: number };

export function chartScales(n: number, series: readonly ChartSeries[], box: ChartBox) {
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const min = Math.min(0, ...all);
  const max = niceMax(Math.max(0, ...all));
  const lo = min < 0 ? -niceMax(-min) : 0;
  const plotW = box.width - box.left - box.right;
  const plotH = box.height - box.top - box.bottom;
  const x = (i: number) => box.left + (n <= 1 ? plotW / 2 : (i * plotW) / (n - 1));
  const y = (v: number) => box.top + plotH - ((v - lo) / (max - lo)) * plotH;
  const ticks = [lo, ...(lo < 0 ? [0] : []), max / 2, max].filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
  return { x, y, ticks, max, min: lo };
}

/** Путь ломаной; null-точки разрывают линию. */
export function linePath(values: readonly (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  let d = "";
  let pen = false;
  values.forEach((v, i) => {
    if (v === null) {
      pen = false;
      return;
    }
    d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
    pen = true;
  });
  return d;
}

/** Какие подписи оси X показать (не больше max, всегда первая и последняя). */
export function labelIndexes(n: number, max = 6): number[] {
  if (n <= max) return Array.from({ length: n }, (_, i) => i);
  const step = (n - 1) / (max - 1);
  return [...new Set(Array.from({ length: max }, (_, i) => Math.round(i * step)))];
}
