// Тендер ТЗ T-18/T-19/T-20 — чертёж формы (см) в SVG: контур, номера и длины
// сторон, линии разреза, части (одна подсвечена). Серверный компонент без
// состояния — годится и для миниатюры в поиске, и для живого эскиза в
// редакторе. Цвета — токены Onyx (тёмная тема работает сама). Ось y
// переворачивается: в геометрии y вверх, в SVG — вниз.

import type { Pt } from "@/lib/geometry";

export interface ShapeSvgPart {
  points: Pt[];
  label?: string;
  /** Подсветить (часть, которая уходит). */
  active?: boolean;
}

function fmt(n: number): string {
  return (Math.round(n * 10) / 10).toString().replace(".", ",");
}

export default function ShapeSvg({
  points,
  parts,
  lines,
  open = false,
  sideLabels = true,
  size = 320,
  title,
  className = "",
}: {
  /** Контур (или незамкнутая ломаная при open). */
  points: Pt[];
  /** Части после разреза (в тех же координатах). */
  parts?: ShapeSvgPart[];
  /** Линии разреза (бесконечные — обрезаются рамкой). */
  lines?: { a: Pt; b: Pt }[];
  /** Ломаная не замкнута — рисуем без последней стороны, конец помечен. */
  open?: boolean;
  /** Номер и длина у каждой стороны. */
  sideLabels?: boolean;
  /** Ширина viewBox, px. */
  size?: number;
  title: string;
  className?: string;
}) {
  if (points.length < 2) return null;
  const thumb = size < 200;
  const pad = sideLabels ? 34 : 6;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const bw = Math.max(1e-9, maxX - minX);
  const bh = Math.max(1e-9, maxY - minY);
  const maxH = size * 1.2;
  const s = Math.min((size - 2 * pad) / bw, (maxH - 2 * pad) / bh);
  const viewH = Math.max(sideLabels ? 120 : 24, bh * s + 2 * pad);
  const offX = (size - bw * s) / 2;
  const offY = (viewH - bh * s) / 2;
  const map = (p: Pt) => ({ x: offX + (p.x - minX) * s, y: viewH - (offY + (p.y - minY) * s) });
  const pts = points.map(map);
  const path = (ps: { x: number; y: number }[]) => ps.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
  const cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  const n = points.length;
  const sides = open ? n - 1 : n;

  // Линия разреза — отрезок через всю рамку (лишнее обрезает сам viewBox).
  const lineSeg = (l: { a: Pt; b: Pt }) => {
    const a = map(l.a);
    const b = map(l.b);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const k = (size + viewH) * 2;
    return {
      x1: a.x - (dx / len) * k,
      y1: a.y - (dy / len) * k,
      x2: a.x + (dx / len) * k,
      y2: a.y + (dy / len) * k,
    };
  };

  return (
    <svg
      viewBox={`0 0 ${size} ${viewH.toFixed(0)}`}
      // Миниатюра (size < 200) держит свою ширину — иначе в строке списка
      // растягивается на всю ширину и выдавливает текст.
      width={thumb ? size : undefined}
      className={(thumb ? "h-auto shrink-0" : "h-auto w-full") + " select-none rounded-field bg-travertine " + className}
      role="img"
      aria-label={title}
    >
      {open ? (
        <polyline points={path(pts)} className="fill-none stroke-ink" strokeWidth={2} strokeLinejoin="round" />
      ) : (
        <polygon
          points={path(pts)}
          className={parts && parts.length > 0 ? "fill-none stroke-ink" : "fill-honey/15 stroke-ink"}
          strokeWidth={2}
          strokeLinejoin="round"
        />
      )}
      {parts?.map((part, i) => {
        const pp = part.points.map(map);
        const mx = pp.reduce((a, p) => a + p.x, 0) / pp.length;
        const my = pp.reduce((a, p) => a + p.y, 0) / pp.length;
        return (
          <g key={i}>
            <polygon
              points={path(pp)}
              className={part.active ? "fill-honey/45 stroke-honey-ink" : "fill-honey/10 stroke-ink-3"}
              strokeWidth={1.5}
              strokeLinejoin="round"
            />
            {part.label && (
              <text
                x={mx}
                y={my}
                textAnchor="middle"
                dominantBaseline="middle"
                className="fill-ink stroke-travertine text-[13px] font-semibold"
                strokeWidth={4}
                paintOrder="stroke"
              >
                {part.label}
              </text>
            )}
          </g>
        );
      })}
      {lines?.map((l, i) => {
        const seg = lineSeg(l);
        return (
          <line
            key={i}
            {...seg}
            className="stroke-carnelian"
            strokeWidth={1.5}
            strokeDasharray="6 4"
          />
        );
      })}
      {sideLabels &&
        Array.from({ length: sides }, (_, i) => {
          const p = pts[i];
          const q = pts[(i + 1) % n];
          const mx = (p.x + q.x) / 2;
          const my = (p.y + q.y) / 2;
          const vx = mx - cx;
          const vy = my - cy;
          const vl = Math.hypot(vx, vy) || 1;
          const len = Math.hypot(points[(i + 1) % n].x - points[i].x, points[(i + 1) % n].y - points[i].y);
          return (
            <text
              key={i}
              x={mx + (vx / vl) * 16}
              y={my + (vy / vl) * 16}
              textAnchor="middle"
              dominantBaseline="middle"
              className="tnum fill-ink stroke-travertine text-[12px] font-semibold"
              strokeWidth={4}
              paintOrder="stroke"
            >
              {`${i + 1}: ${fmt(len)}`}
            </text>
          );
        })}
      {pts.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={thumb ? 1.5 : i === 0 ? 4 : 2.5} className={i === 0 ? "fill-honey-ink" : "fill-ink"} />
      ))}
      {open && (
        <circle cx={pts[pts.length - 1].x} cy={pts[pts.length - 1].y} r={5} className="fill-none stroke-carnelian" strokeWidth={2} />
      )}
    </svg>
  );
}
