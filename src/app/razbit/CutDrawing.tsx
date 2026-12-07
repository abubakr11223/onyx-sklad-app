"use client";

// «Разбить» — чертёж ИИ-обреза: контур камня с подписями сторон, сторона-мерка
// подсвечена мёдом (нажатие на другую сторону делает мерку ею), поверх —
// предложенные куски с номерами и размерами. Только отрисовка: всё состояние
// — в BreakForm. Цвета — токены (тёмная тема работает сама).

import type { KeyboardEvent } from "react";
import type { Pt } from "@/lib/razbit-cut";

export interface DrawingPiece {
  /** Углы куска в тех же единицах, что и контур. */
  corners: Pt[];
  /** Подпись внутри: «1 · 98×58». */
  label: string;
  kept: boolean;
}

const VIEW_W = 340;
const PAD = 36;

export default function CutDrawing({
  poly,
  sideLabels,
  selected,
  onSelectSide,
  sideName,
  pieces,
  title,
}: {
  /** Контур (любые единицы — масштабируется в рамку). */
  poly: Pt[];
  sideLabels: string[];
  selected: number | null;
  onSelectSide: (i: number) => void;
  /** Подпись стороны для экранного диктора: «Сторона 2». */
  sideName: (n: number) => string;
  pieces: DrawingPiece[];
  title: string;
}) {
  if (poly.length < 3) return null;
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const bw = Math.max(1e-9, Math.max(...xs) - minX);
  const bh = Math.max(1e-9, Math.max(...ys) - minY);
  const s = Math.min((VIEW_W - 2 * PAD) / bw, (420 - 2 * PAD) / bh);
  const viewH = Math.max(160, bh * s + 2 * PAD);
  const offX = (VIEW_W - bw * s) / 2;
  const offY = (viewH - bh * s) / 2;
  const map = (p: Pt) => ({ x: offX + (p.x - minX) * s, y: offY + (p.y - minY) * s });
  const pts = poly.map(map);
  const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
  const cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  const path = (ps: { x: number; y: number }[]) => ps.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  const onKey = (i: number) => (ev: KeyboardEvent<SVGLineElement>) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      onSelectSide(i);
    }
  };

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${viewH.toFixed(0)}`}
      className="h-auto w-full max-w-[420px] select-none rounded-field bg-travertine"
      role="img"
      aria-label={title}
    >
      <polygon
        points={path(pts)}
        className="fill-honey/15 stroke-ink"
        strokeWidth={2}
        strokeLinejoin="round"
      />
      {pieces.map((pc, i) => {
        const c = pc.corners.map(map);
        const mx = c.reduce((a, p) => a + p.x, 0) / c.length;
        const my = c.reduce((a, p) => a + p.y, 0) / c.length;
        return (
          <g key={i}>
            <polygon
              points={path(c)}
              className={pc.kept ? "fill-honey/45 stroke-honey-ink" : "fill-marble/60 stroke-ink-3"}
              strokeWidth={1.5}
              strokeDasharray={pc.kept ? undefined : "5 4"}
            />
            <text
              x={mx}
              y={my}
              textAnchor="middle"
              dominantBaseline="middle"
              className="fill-ink stroke-marble text-[12px] font-semibold tabular-nums"
              strokeWidth={3}
              paintOrder="stroke"
            >
              {pc.label}
            </text>
          </g>
        );
      })}
      {pts.map((p, i) => {
        const q = pts[(i + 1) % pts.length];
        const active = i === selected;
        const mx = (p.x + q.x) / 2;
        const my = (p.y + q.y) / 2;
        // Подпись снаружи стороны: сдвиг по нормали от центра фигуры.
        const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        let nx = -(q.y - p.y) / len;
        let ny = (q.x - p.x) / len;
        if (nx * (mx - cx) + ny * (my - cy) < 0) {
          nx = -nx;
          ny = -ny;
        }
        return (
          <g key={`s${i}`}>
            {active && (
              <line
                x1={p.x}
                y1={p.y}
                x2={q.x}
                y2={q.y}
                className="stroke-honey"
                strokeWidth={6}
                strokeLinecap="round"
              />
            )}
            <text
              x={mx + nx * 15}
              y={my + ny * 15}
              textAnchor="middle"
              dominantBaseline="middle"
              className={
                (active ? "fill-honey-ink " : "fill-ink ") +
                "stroke-travertine text-[13px] font-semibold tabular-nums"
              }
              strokeWidth={4}
              paintOrder="stroke"
            >
              {sideLabels[i] ?? String(i + 1)}
            </text>
            {/* Широкая невидимая полоса — по ней удобно попасть пальцем. */}
            <line
              x1={p.x}
              y1={p.y}
              x2={q.x}
              y2={q.y}
              stroke="transparent"
              strokeWidth={26}
              strokeLinecap="round"
              className="cursor-pointer outline-none focus-visible:stroke-honey/40"
              role="button"
              tabIndex={0}
              aria-label={sideName(i + 1)}
              aria-pressed={active}
              onClick={() => onSelectSide(i)}
              onKeyDown={onKey(i)}
            />
          </g>
        );
      })}
      {pts.map((p, i) => (
        <circle key={`v${i}`} cx={p.x} cy={p.y} r={3} className="fill-honey-ink" />
      ))}
    </svg>
  );
}
