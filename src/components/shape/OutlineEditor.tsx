"use client";

// «Сломанные углы» → «Линия слома» на чертеже: плита L × W, остаток —
// контур точками. Точку тянут пальцем (у края прилипает к нему), «+» на линии
// и тап по пустому месту добавляют точку, у выбранной точки — точные цифры
// «от левого / от верхнего края». Чистая логика — lib/broken-outline.
import { useEffect, useId, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import {
  MAX_OUTLINE_POINTS,
  insertMidpoint,
  insertPoint,
  movePoint,
  outlineSides,
  removePoint,
  rectOutline,
  snapToEdges,
  type OPt,
} from "@/lib/broken-outline";
import Button from "@/components/ui/Button";
import { useLocale } from "@/lib/i18n/client";

const TEXT = {
  ru: {
    point: (n: number) => `Точка ${n}`,
    x: "От левого края, см",
    y: "От верхнего края, см",
    remove: "Убрать точку",
    reset: "Сбросить линию",
    full: "Больше точек поставить нельзя.",
    label: "Линия слома",
  },
  uz: {
    point: (n: number) => `Nuqta ${n}`,
    x: "Chap chetidan, sm",
    y: "Yuqori chetidan, sm",
    remove: "Nuqtani olib tashlash",
    reset: "Chiziqni tozalash",
    full: "Boshqa nuqta qo‘yib bo‘lmaydi.",
    label: "Sinish chizig‘i",
  },
} as const;

type Drag = { i: number };

const num = (s: string): number | null => {
  const t = s.trim().replace(",", ".");
  if (t === "" || !/^\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
const str = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

export default function OutlineEditor({
  length,
  width,
  outline,
  selected,
  onChange,
  onSelect,
}: {
  length: number;
  width: number;
  outline: OPt[];
  selected: number | null;
  onChange: (outline: OPt[]) => void;
  onSelect: (i: number | null) => void;
}) {
  const t = TEXT[useLocale() === "uz" ? "uz" : "ru"];
  const id = useId();
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  // Сколько см чертежа в одном пикселе экрана — ручки одного размера на любом экране.
  const [u, setU] = useState(Math.max(length, width) / 340);
  // Цифры выбранной точки перечитываются после перетаскивания.
  const [gen, setGen] = useState(0);
  const [full, setFull] = useState(false);

  const pad = Math.max(length, width) * 0.11;
  const vbW = length + pad * 2;
  const vbH = width + pad * 2;

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const r = svg.getBoundingClientRect();
      if (r.width > 0) setU(vbW / r.width);
    });
    ro.observe(svg);
    return () => ro.disconnect();
  }, [vbW]);

  const toCm = (e: { clientX: number; clientY: number }): OPt => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: -pad + ((e.clientX - r.left) * vbW) / r.width, y: -pad + ((e.clientY - r.top) * vbH) / r.height };
  };
  const snap = (p: OPt) => snapToEdges(p, length, width, 10 * u);

  const begin = (e: RPointerEvent<SVGSVGElement>, i: number) => {
    e.preventDefault();
    svgRef.current?.setPointerCapture?.(e.pointerId);
    setDrag({ i });
    onSelect(i);
  };

  const onDown = (e: RPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const p = toCm(e);
    const hit = (e.target as Element).closest<SVGElement>("[data-pt],[data-mid]");
    if (hit?.dataset.pt !== undefined) {
      begin(e, Number(hit.dataset.pt));
      return;
    }
    const res = hit?.dataset.mid !== undefined ? insertMidpoint(outline, Number(hit.dataset.mid)) : insertPoint(outline, snap(p), length, width);
    if (!res) {
      setFull(true);
      return;
    }
    setFull(false);
    onChange(res.outline);
    begin(e, res.index);
  };
  const onMove = (e: RPointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    onChange(movePoint(outline, drag.i, snap(toCm(e)), length, width));
  };
  const onUp = () => {
    if (drag) setGen((g) => g + 1);
    setDrag(null);
  };

  const handleR = 9 * u;
  const hitR = 22 * u;
  const stroke = 2 * u;
  const sides = outlineSides(outline);
  const corners: [string, number, number][] = [
    ["A", 0, 0],
    ["B", length, 0],
    ["C", length, width],
    ["D", 0, width],
  ];
  const sel = selected !== null && selected < outline.length ? outline[selected]! : null;
  const setCoord = (axis: "x" | "y", raw: string) => {
    const n = num(raw);
    if (n === null || selected === null || !sel) return;
    onChange(movePoint(outline, selected, { ...sel, [axis]: n }, length, width));
  };

  return (
    <div className="flex flex-col gap-3">
      <svg
        ref={svgRef}
        viewBox={`${-pad} ${-pad} ${vbW} ${vbH}`}
        className="w-full max-w-[520px] touch-none select-none self-center"
        role="img"
        aria-label={t.label}
        data-testid="outline-svg"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <rect x={0} y={0} width={length} height={width} className="fill-carnelian/15 stroke-ink/25" strokeWidth={stroke} strokeDasharray={`${5 * u} ${4 * u}`} />
        <polygon points={outline.map((p) => `${p.x},${p.y}`).join(" ")} className="fill-honey/25 stroke-ink" strokeWidth={stroke} strokeLinejoin="round" />
        {corners.map(([k, x, y]) => (
          <text
            key={k}
            x={x}
            y={y}
            dx={(x === 0 ? -1 : 1) * 14 * u}
            dy={(y === 0 ? -1 : 1) * 10 * u + 4 * u}
            textAnchor="middle"
            fontSize={13 * u}
            fontWeight={700}
            className="pointer-events-none fill-ink-2"
          >
            {k}
          </text>
        ))}
        {outline.map((a, i) => {
          const b = outline[(i + 1) % outline.length]!;
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;
          const segPx = Math.hypot(b.x - a.x, b.y - a.y) / u;
          // Подпись длины — снаружи стороны (нормаль от центра плиты).
          const nx = -(b.y - a.y);
          const ny = b.x - a.x;
          const nl = Math.hypot(nx, ny) || 1;
          const sgn = (mx - length / 2) * nx + (my - width / 2) * ny >= 0 ? 1 : -1;
          return (
            <g key={`s${i}`}>
              {segPx > 70 && (
                <text
                  x={mx + (sgn * nx * 13 * u) / nl}
                  y={my + (sgn * ny * 13 * u) / nl}
                  dy={4 * u}
                  textAnchor="middle"
                  fontSize={11 * u}
                  className="tnum pointer-events-none fill-ink-2"
                >
                  {str(sides[i]!)}
                </text>
              )}
              {segPx > 44 && outline.length < MAX_OUTLINE_POINTS && (
                <g data-mid={i} className="cursor-copy">
                  <circle cx={mx} cy={my} r={hitR * 0.8} fill="transparent" />
                  <circle cx={mx} cy={my} r={handleR * 0.75} className="fill-marble stroke-honey" strokeWidth={stroke} />
                  <path d={`M${mx - 4 * u} ${my}H${mx + 4 * u}M${mx} ${my - 4 * u}V${my + 4 * u}`} className="stroke-honey" strokeWidth={stroke} />
                </g>
              )}
            </g>
          );
        })}
        {outline.map((p, i) => (
          <g key={`p${i}`} data-pt={i} className="cursor-grab">
            <circle cx={p.x} cy={p.y} r={hitR} fill="transparent" />
            <circle cx={p.x} cy={p.y} r={handleR} strokeWidth={stroke} className={i === selected ? "fill-honey stroke-marble" : "fill-carnelian stroke-marble"} />
            <text x={p.x} y={p.y} dy={4 * u} textAnchor="middle" fontSize={10 * u} fontWeight={700} className="pointer-events-none fill-white">
              {i + 1}
            </text>
          </g>
        ))}
      </svg>
      {full && <p className="text-[13px] font-medium text-carnelian">{t.full}</p>}

      {sel && selected !== null && (
        <div className="rounded-card bg-marble p-4" key={`${selected}-${gen}-${outline.length}`}>
          <p className="mb-3 text-[17px] font-semibold text-ink">{t.point(selected + 1)}</p>
          <div className="grid grid-cols-2 gap-3">
            <label htmlFor={`${id}-x`} className="flex flex-col gap-1 text-[15px] text-ink-2">
              {t.x}
              <input id={`${id}-x`} inputMode="decimal" defaultValue={str(sel.x)} onChange={(e) => setCoord("x", e.target.value)} className="tnum min-h-11 rounded-xl bg-white px-3 text-[17px] text-ink" />
            </label>
            <label htmlFor={`${id}-y`} className="flex flex-col gap-1 text-[15px] text-ink-2">
              {t.y}
              <input id={`${id}-y`} inputMode="decimal" defaultValue={str(sel.y)} onChange={(e) => setCoord("y", e.target.value)} className="tnum min-h-11 rounded-xl bg-white px-3 text-[17px] text-ink" />
            </label>
          </div>
          {outline.length > 3 && (
            <button
              type="button"
              onClick={() => {
                onChange(removePoint(outline, selected));
                onSelect(null);
                setFull(false);
              }}
              className="mt-3 min-h-11 text-[15px] font-semibold text-carnelian"
            >
              {t.remove}
            </button>
          )}
        </div>
      )}
      <Button
        variant="ghost"
        size="sm"
        className="self-start px-0"
        onClick={() => {
          onChange(rectOutline(length, width));
          onSelect(null);
          setFull(false);
        }}
      >
        {t.reset}
      </Button>
    </div>
  );
}
