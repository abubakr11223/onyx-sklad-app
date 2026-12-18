"use client";

// Правка 44 (фото) — сломанные углы прямо на снимке плиты.
//  1. «Рамка»: 4 точки на углы плиты (как сканер документов). Отбитый угол —
//     точка там, где угол был бы (на продолжении краёв).
//  2. «Сколы»: тап по сколу — ближайший угол получает dx × dy до этой точки;
//     ручки на краях двигают каждую цифру отдельно (по горизонтали / вертикали).
//  3. «Линия»: линия слома точками (диагональ, рваный край) — тот же контур,
//     что на чертеже «Линия слома» (lib/broken-outline): точки тянут, «+» на
//     линии и тап по фото добавляют новую. Сохраняется ровно этот контур.
// Перевод «фото → см» — перспектива по рамке и размеру L × W. Все цифры
// уходят в те же поля CornerEditor, сохранение прежнее.

import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { shrinkImageFile } from "@/lib/client-image";
import PhotoSourceButtons from "@/components/ui/PhotoSourceButtons";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Button from "@/components/ui/Button";
import { useLocale } from "@/lib/i18n/client";
import { CORNER_KEYS, type CornerCut, type CornerCuts, type CornerKey } from "@/lib/broken-corners";
import { insertMidpoint, insertPoint, movePoint, rectOutline, removePoint, type OPt } from "@/lib/broken-outline";
import {
  cornerCm,
  cutAlong,
  cutFromPoint,
  defaultQuad,
  orderQuad,
  quadIsRotated,
  slabFrame,
  type Pt,
} from "@/lib/photo-corners";

const TEXT = {
  ru: {
    take: "Сфотографировать плиту",
    gallery: "Из галереи",
    busy: "Загружаю…",
    steps: { frame: "Рамка", cuts: "Сколы", outline: "Линия" },
    stepsLabel: "Разметка фото",
    rotate: "Длина ↔ ширина",
    undo: "Убрать точку",
    clear: "Сбросить",
    retake: "Другое фото",
    remove: "Без фото",
    badFrame: "Поставьте 4 точки на углы плиты.",
    photoAlt: "Фото плиты",
    bad: "Не получилось открыть фото.",
  },
  uz: {
    take: "Plitani suratga olish",
    gallery: "Galereyadan",
    busy: "Yuklanmoqda…",
    steps: { frame: "Ramka", cuts: "Singanlar", outline: "Chiziq" },
    stepsLabel: "Foto belgilash",
    rotate: "Uzunlik ↔ eni",
    undo: "Nuqtani olib tashlash",
    clear: "Tozalash",
    retake: "Boshqa foto",
    remove: "Fotosiz",
    badFrame: "Plita burchaklariga 4 nuqta qo‘ying.",
    photoAlt: "Plita fotosi",
    bad: "Fotoni ochib bo‘lmadi.",
  },
} as const;

type Step = "frame" | "cuts" | "outline";
type Drag =
  | { kind: "quad"; i: number }
  | { kind: "edge"; key: CornerKey; axis: "dx" | "dy" }
  | { kind: "inner"; key: CornerKey }
  | { kind: "pt"; i: number }
  | { kind: "mid"; i: number };

interface Img {
  url: string;
  w: number;
  h: number;
}

/** Снимок 1600 px — точности тапа хватает, запрос не тяжёлый. */
const SHRINK = { maxEdge: 1600, quality: 0.85 } as const;

async function imageSize(blob: Blob): Promise<{ w: number; h: number }> {
  if (typeof createImageBitmap === "function") {
    try {
      const b = await createImageBitmap(blob);
      const s = { w: b.width, h: b.height };
      b.close?.();
      if (s.w > 0 && s.h > 0) return s;
    } catch {
      // ниже через <img>
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image"));
    };
    img.src = url;
  });
}

export default function PhotoCornerMarker({
  length,
  width,
  cuts,
  selected,
  onSelect,
  onCut,
  onPhoto,
  kind,
  onKind,
  outline,
  onOutline,
  selectedPoint,
  onSelectPoint,
}: {
  length: number;
  width: number;
  cuts: CornerCuts;
  selected: CornerKey;
  onSelect: (k: CornerKey) => void;
  onCut: (k: CornerKey, cut: CornerCut | null) => void;
  /** Снимок для сохранения у плиты (null — без фото). */
  onPhoto: (blob: Blob | null) => void;
  /** «Прямой скол» (cuts) или «Линия слома» (контур точками). */
  kind: "corners" | "contour";
  onKind: (k: "corners" | "contour") => void;
  /** Линия слома, см плиты (A = 0,0; y вниз). */
  outline: OPt[];
  onOutline: (o: OPt[]) => void;
  selectedPoint: number | null;
  onSelectPoint: (i: number | null) => void;
}) {
  const t = TEXT[useLocale() === "uz" ? "uz" : "ru"];
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [img, setImg] = useState<Img | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [quad, setQuad] = useState<Pt[]>([]);
  const [rotOverride, setRotOverride] = useState<boolean | null>(null);
  const [marking, setMarking] = useState(false); // false — «Рамка»
  const step: Step = !marking ? "frame" : kind === "contour" ? "outline" : "cuts";
  const setStep = (s: Step) => {
    setMarking(s !== "frame");
    if (s !== "frame") onKind(s === "outline" ? "contour" : "corners");
  };
  const [drag, setDrag] = useState<Drag | null>(null);
  const [cursor, setCursor] = useState<Pt | null>(null);
  // Сколько пикселей снимка в одном пикселе экрана — ручки одного размера на любом экране.
  const [ppx, setPpx] = useState(2);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !img || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const r = svg.getBoundingClientRect();
      if (r.width > 0) setPpx(img.w / r.width);
    });
    ro.observe(svg);
    return () => ro.disconnect();
  }, [img]);

  useEffect(() => () => {
    if (img) URL.revokeObjectURL(img.url);
  }, [img]);

  const rotated = rotOverride ?? (quad.length === 4 ? quadIsRotated(quad, length, width) : false);
  const frame = useMemo(
    () => (quad.length === 4 ? slabFrame(quad, length, width, rotated) : null),
    [quad, length, width, rotated],
  );

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setErr("");
    try {
      const blob = await shrinkImageFile(file, SHRINK);
      const size = await imageSize(blob);
      setImg({ url: URL.createObjectURL(blob), w: size.w, h: size.h });
      setQuad(defaultQuad(size.w, size.h));
      setRotOverride(null);
      setMarking(false);
      onPhoto(blob);
    } catch {
      setErr(t.bad);
    } finally {
      setBusy(false);
    }
  };

  const fileInputs = (
    <>
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="corner-photo-camera"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          void pick(f);
        }}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="corner-photo-gallery"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          void pick(f);
        }}
      />
    </>
  );

  if (!img) {
    return (
      <div className="flex flex-col gap-2">
        {fileInputs}
        <PhotoSourceButtons
          takeLabel={t.take}
          galleryLabel={t.gallery}
          busyLabel={t.busy}
          busy={busy}
          onTake={() => cameraRef.current?.click()}
          onGallery={() => galleryRef.current?.click()}
        />
        {err && <p className="text-[13px] font-medium text-carnelian">{err}</p>}
      </div>
    );
  }

  const u = ppx; // 1 пиксель экрана в пикселях снимка
  const handleR = 9 * u;
  const hitR = 22 * u;
  const stroke = 2 * u;

  const toImgPt = (e: { clientX: number; clientY: number }): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * img.w) / r.width, y: ((e.clientY - r.top) * img.h) / r.height };
  };

  const setCutPart = (key: CornerKey, part: Partial<CornerCut>) => {
    const cur = cuts[key] ?? { dx: 0, dy: 0 };
    const next = { ...cur, ...part };
    onCut(key, next.dx > 0 || next.dy > 0 ? next : null);
  };

  /** Точка контура: у края рамки (≤ 12 px экрана) — прилипает к краю (у угла — к обоим). */
  const outlinePoint = (p: Pt): Pt => {
    if (!frame) return p;
    const cm = frame.toCm(p);
    let x = Math.min(length, Math.max(0, cm.x));
    let y = Math.min(width, Math.max(0, cm.y));
    const snapPx = 12 * u;
    const far = (q: Pt) => {
      const ip = frame.toImg(q);
      return Math.hypot(ip.x - p.x, ip.y - p.y) > snapPx;
    };
    const sx = !far({ x: 0, y }) ? 0 : !far({ x: length, y }) ? length : x;
    const sy = !far({ x, y: 0 }) ? 0 : !far({ x, y: width }) ? width : y;
    x = sx;
    y = sy;
    return { x, y };
  };


  const moveTo = (d: Drag, p: Pt) => {
    if (d.kind === "quad") {
      setQuad((q) => q.map((v, i) => (i === d.i ? { x: Math.min(img.w, Math.max(0, p.x)), y: Math.min(img.h, Math.max(0, p.y)) } : v)));
      return;
    }
    if (!frame) return;
    if (d.kind === "edge") {
      setCutPart(d.key, { [d.axis]: cutAlong(frame.toCm(p), d.key, d.axis, length, width) });
    } else if (d.kind === "inner") {
      const c = cornerCm(d.key, length, width);
      const cm = frame.toCm(p);
      const dx = Math.round(Math.min(length, Math.abs(Math.min(length, Math.max(0, cm.x)) - c.x)) * 10) / 10;
      const dy = Math.round(Math.min(width, Math.abs(Math.min(width, Math.max(0, cm.y)) - c.y)) * 10) / 10;
      onCut(d.key, dx > 0 || dy > 0 ? { dx, dy } : null);
    } else {
      onOutline(movePoint(outline, d.i, outlinePoint(p), length, width));
    }
  };

  const onDown = (e: RPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const p = toImgPt(e);
    const hit = (e.target as Element).closest<SVGElement>("[data-drag]");
    let d: Drag | null = null;
    if (hit?.dataset.drag) d = JSON.parse(hit.dataset.drag) as Drag;
    if (!d) {
      if (step === "frame") {
        // Тап мимо ручки — ближайший угол рамки переезжает сюда.
        let best = 0;
        quad.forEach((q, i) => {
          if (Math.hypot(q.x - p.x, q.y - p.y) < Math.hypot(quad[best]!.x - p.x, quad[best]!.y - p.y)) best = i;
        });
        d = { kind: "quad", i: best };
        moveTo(d, p);
      } else if (step === "cuts" && frame) {
        const c = cutFromPoint(frame.toCm(p), length, width);
        onSelect(c.key);
        d = { kind: "inner", key: c.key };
        moveTo(d, p);
      } else if (step === "outline" && frame) {
        // Тап по фото — новая точка в ближайшей стороне линии, сразу тянется.
        const res = insertPoint(outline, outlinePoint(p), length, width);
        if (!res) return;
        onOutline(res.outline);
        onSelectPoint(res.index);
        d = { kind: "pt", i: res.index };
      }
    } else if (d.kind === "edge" || d.kind === "inner") {
      onSelect(d.key);
    } else if (d.kind === "mid") {
      const res = insertMidpoint(outline, d.i);
      if (!res) return;
      onOutline(res.outline);
      onSelectPoint(res.index);
      d = { kind: "pt", i: res.index };
    } else if (d.kind === "pt") {
      onSelectPoint(d.i);
    }
    if (!d) return;
    e.preventDefault();
    svgRef.current?.setPointerCapture?.(e.pointerId);
    setDrag(d);
    setCursor(p);
  };
  const onMove = (e: RPointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const p = toImgPt(e);
    setCursor(p);
    moveTo(drag, p);
  };
  const onUp = () => {
    if (drag?.kind === "quad") setQuad((q) => orderQuad(q));
    setDrag(null);
    setCursor(null);
  };

  const ptStr = (ps: Pt[]) => ps.map((p) => `${p.x},${p.y}`).join(" ");
  const notch = (k: CornerKey): Pt[] | null => {
    const c = cuts[k];
    if (!c || !frame) return null;
    const o = cornerCm(k, length, width);
    const sx = o.x === 0 ? 1 : -1;
    const sy = o.y === 0 ? 1 : -1;
    return [o, { x: o.x + sx * c.dx, y: o.y }, { x: o.x + sx * c.dx, y: o.y + sy * c.dy }, { x: o.x, y: o.y + sy * c.dy }].map(frame.toImg);
  };
  const dragAttr = (d: Drag) => JSON.stringify(d);
  const handle = (p: Pt, d: Drag, tone: "honey" | "carnelian" | "white", key: string) => (
    <g key={key} data-drag={dragAttr(d)} className="cursor-grab">
      <circle cx={p.x} cy={p.y} r={hitR} fill="transparent" />
      <circle
        cx={p.x}
        cy={p.y}
        r={handleR}
        strokeWidth={stroke}
        className={tone === "honey" ? "fill-honey stroke-marble" : tone === "carnelian" ? "fill-carnelian stroke-marble" : "fill-marble stroke-ink"}
      />
    </g>
  );

  // Лупа: при перетаскивании — увеличенный кусок снимка в верхнем углу (палец не закрывает точку).
  const loupeR = 56 * u;
  const zoom = 3;
  const loupeAt: Pt | null = cursor
    ? { x: cursor.x < img.w / 2 ? img.w - loupeR - 8 * u : loupeR + 8 * u, y: loupeR + 8 * u }
    : null;

  return (
    <div className="flex flex-col gap-3">
      {fileInputs}
      <SegmentedControl
        label={t.stepsLabel}
        value={step}
        onChange={setStep}
        options={(["frame", "cuts", "outline"] as const).map((s) => ({ value: s, label: t.steps[s] }))}
      />
      <div className="relative self-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={img.url}
          alt={t.photoAlt}
          className="block max-h-[70vh] w-auto max-w-full select-none rounded-field"
          draggable={false}
        />
        <svg
          ref={svgRef}
          viewBox={`0 0 ${img.w} ${img.h}`}
          className="absolute inset-0 h-full w-full touch-none select-none"
          data-testid="corner-photo-svg"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          {quad.length === 4 && (
            <polygon points={ptStr(quad)} fill="none" strokeWidth={stroke} strokeDasharray={step === "frame" ? `${6 * u} ${4 * u}` : undefined} className="stroke-honey" />
          )}
          {kind === "corners" && CORNER_KEYS.map((k) => {
            const n = notch(k);
            return n ? <polygon key={k} points={ptStr(n)} strokeWidth={stroke} className="fill-carnelian/35 stroke-carnelian" /> : null;
          })}
          {kind === "contour" && frame && outline.length > 2 && (
            <polygon points={ptStr(outline.map(frame.toImg))} strokeWidth={stroke} className="fill-malachite/20 stroke-malachite" />
          )}
          {step === "outline" && frame && outline.length > 2 && (
            <>
              {outline.map((a, i) => {
                const b = outline[(i + 1) % outline.length]!;
                const m = frame.toImg({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
                const pa = frame.toImg(a);
                const pb = frame.toImg(b);
                if (Math.hypot(pb.x - pa.x, pb.y - pa.y) < 44 * u) return null;
                return (
                  <g key={`m${i}`} data-drag={dragAttr({ kind: "mid", i })} className="cursor-copy">
                    <circle cx={m.x} cy={m.y} r={hitR * 0.8} fill="transparent" />
                    <circle cx={m.x} cy={m.y} r={handleR * 0.75} strokeWidth={stroke} className="fill-marble stroke-honey" />
                    <path d={`M${m.x - 4 * u} ${m.y}H${m.x + 4 * u}M${m.x} ${m.y - 4 * u}V${m.y + 4 * u}`} strokeWidth={stroke} className="stroke-honey" />
                  </g>
                );
              })}
              {outline.map((p, i) => {
                const ip = frame.toImg(p);
                return (
                  <g key={`o${i}`}>
                    {handle(ip, { kind: "pt", i }, i === selectedPoint ? "honey" : "white", `oh${i}`)}
                    <text x={ip.x} y={ip.y} dy={4 * u} textAnchor="middle" fontSize={10 * u} fontWeight={700} className="pointer-events-none fill-ink">
                      {i + 1}
                    </text>
                  </g>
                );
              })}
            </>
          )}
          {step === "cuts" &&
            frame &&
            CORNER_KEYS.map((k) => {
              const c = cuts[k];
              if (!c) return null;
              const o = cornerCm(k, length, width);
              const sx = o.x === 0 ? 1 : -1;
              const sy = o.y === 0 ? 1 : -1;
              const on = k === selected;
              return (
                <g key={`e${k}`}>
                  {handle(frame.toImg({ x: o.x + sx * c.dx, y: o.y }), { kind: "edge", key: k, axis: "dx" }, on ? "honey" : "carnelian", `h${k}`)}
                  {handle(frame.toImg({ x: o.x, y: o.y + sy * c.dy }), { kind: "edge", key: k, axis: "dy" }, on ? "honey" : "carnelian", `v${k}`)}
                </g>
              );
            })}
          {quad.map((q, i) => {
            const key = frame?.keys[i];
            const broken = key && kind === "corners" ? !!cuts[key] : false;
            const on = key === selected && step === "cuts";
            return (
              <g key={`q${i}`}>
                {step === "frame" ? (
                  handle(q, { kind: "quad", i }, "honey", `qh${i}`)
                ) : (
                  <circle cx={q.x} cy={q.y} r={handleR * 0.6} className={broken ? "fill-carnelian" : "fill-honey"} />
                )}
                {key && (
                  <text
                    x={q.x}
                    y={q.y}
                    dx={(q.x < img.w / 2 ? -1 : 1) * 16 * u}
                    dy={(q.y < img.h / 2 ? -1 : 1) * 12 * u + 5 * u}
                    textAnchor="middle"
                    fontSize={16 * u}
                    fontWeight={700}
                    className={"pointer-events-none " + (on ? "fill-honey" : broken ? "fill-carnelian" : "fill-marble")}
                    stroke="rgba(0,0,0,0.55)"
                    strokeWidth={3 * u}
                    paintOrder="stroke"
                  >
                    {key}
                  </text>
                )}
              </g>
            );
          })}
          {loupeAt && cursor && (
            <g className="pointer-events-none">
              <clipPath id="corner-loupe">
                <circle cx={loupeAt.x} cy={loupeAt.y} r={loupeR} />
              </clipPath>
              <g clipPath="url(#corner-loupe)">
                <rect x={loupeAt.x - loupeR} y={loupeAt.y - loupeR} width={loupeR * 2} height={loupeR * 2} className="fill-stone-100" />
                <image
                  href={img.url}
                  width={img.w}
                  height={img.h}
                  transform={`translate(${loupeAt.x - cursor.x * zoom} ${loupeAt.y - cursor.y * zoom}) scale(${zoom})`}
                />
              </g>
              <circle cx={loupeAt.x} cy={loupeAt.y} r={loupeR} fill="none" strokeWidth={stroke} className="stroke-marble" />
              <path
                d={`M${loupeAt.x - 10 * u} ${loupeAt.y}H${loupeAt.x + 10 * u}M${loupeAt.x} ${loupeAt.y - 10 * u}V${loupeAt.y + 10 * u}`}
                strokeWidth={1.5 * u}
                className="stroke-carnelian"
              />
            </g>
          )}
        </svg>
      </div>
      {!frame && <p className="text-[13px] font-medium text-carnelian">{t.badFrame}</p>}
      <div className="flex flex-wrap gap-x-4">
        {step === "frame" && (
          <Button variant="ghost" size="sm" className="px-0" onClick={() => setRotOverride(!rotated)}>
            {t.rotate}
          </Button>
        )}
        {step === "outline" && (
          <>
            {selectedPoint !== null && outline.length > 3 && (
              <Button
                variant="ghost"
                size="sm"
                className="px-0"
                onClick={() => {
                  onOutline(removePoint(outline, selectedPoint));
                  onSelectPoint(null);
                }}
              >
                {t.undo}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="px-0"
              onClick={() => {
                onOutline(rectOutline(length, width));
                onSelectPoint(null);
              }}
            >
              {t.clear}
            </Button>
          </>
        )}
        <Button variant="ghost" size="sm" className="px-0" onClick={() => cameraRef.current?.click()}>
          {t.retake}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="px-0 text-carnelian"
          onClick={() => {
            setImg(null);
            setQuad([]);
            setMarking(false);
            onPhoto(null);
          }}
        >
          {t.remove}
        </Button>
      </div>
    </div>
  );
}
