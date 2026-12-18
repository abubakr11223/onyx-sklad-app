"use client";

// Правка 44 — «Сломанные углы»: плита-прямоугольник, 4 угла (A слева сверху,
// B справа сверху, C справа снизу, D слева снизу). Нажал угол → ввёл, сколько
// отбито по горизонтали и по вертикали (см). Чертёж и площадь — сразу.
// Значение — в скрытом поле `name` (тот же ShapeInput, что у «Изменить форму»).
// «Линия слома» — когда скол не прямоугольный (по диагонали, рваный): контур
// точками, которые двигают и добавляют (OutlineEditor, на фото — тоже).
import { useId, useState } from "react";
import { checkOutline, outlineAreaM2, outlineFromCuts, outlineShapeInput, type OPt, type OutlineError } from "@/lib/broken-outline";
import SegmentedControl from "@/components/ui/SegmentedControl";
import OutlineEditor from "./OutlineEditor";
import {
  CORNER_KEYS,
  brokenAreaM2,
  checkCorners,
  cornersPolygon,
  cornersShapeInput,
  remainingAreaM2,
  type CornerCuts,
  type CornerKey,
} from "@/lib/broken-corners";
import { useLocale } from "@/lib/i18n/client";
import PhotoCornerMarker from "./PhotoCornerMarker";

const TEXT = {
  ru: {
    hint: "Нажмите на сломанный угол и укажите, сколько отбито по горизонтали и по вертикали.",
    hintLine: "Перетащите точки по линии слома. «+» на линии или тап по чертежу — новая точка.",
    kinds: { corners: "Прямой скол", contour: "Линия слома" },
    kindLabel: "Как отбито",
    lineErrors: {
      SIZE: "Сначала укажите размер плиты.",
      TOO_FEW: "Нужно хотя бы 3 точки.",
      TOO_MANY: "Слишком много точек — уберите лишние.",
      CROSSING: "Линия пересекает сама себя — передвиньте точки.",
      EMPTY: "От плиты ничего не осталось — передвиньте точки.",
    },
    corner: { A: "A · слева сверху", B: "B · справа сверху", C: "C · справа снизу", D: "D · слева снизу" },
    dx: "По горизонтали, см",
    dy: "По вертикали, см",
    remove: "Угол целый",
    whole: "Плита целиком",
    broken: "Отбито",
    left: "Остаток",
    m2: "м²",
    errors: {
      SIZE: "Сначала укажите размер плиты.",
      TOO_BIG: "Отбитое больше самой плиты — проверьте цифры.",
      OVERLAP: "Соседние углы заходят друг на друга — проверьте цифры.",
    },
  },
  uz: {
    hint: "Singan burchakni bosing va gorizontal hamda vertikal bo‘yicha qancha singanini kiriting.",
    hintLine: "Nuqtalarni sinish chizig‘i bo‘ylab suring. Chiziqdagi «+» yoki chizmaga bosish — yangi nuqta.",
    kinds: { corners: "To‘g‘ri singan", contour: "Sinish chizig‘i" },
    kindLabel: "Qanday singan",
    lineErrors: {
      SIZE: "Avval plita o‘lchamini kiriting.",
      TOO_FEW: "Kamida 3 nuqta kerak.",
      TOO_MANY: "Nuqtalar juda ko‘p — ortiqchasini olib tashlang.",
      CROSSING: "Chiziq o‘zini kesib o‘tdi — nuqtalarni suring.",
      EMPTY: "Plitadan hech narsa qolmadi — nuqtalarni suring.",
    },
    corner: { A: "A · chap yuqori", B: "B · o‘ng yuqori", C: "C · o‘ng past", D: "D · chap past" },
    dx: "Gorizontal, sm",
    dy: "Vertikal, sm",
    remove: "Burchak butun",
    whole: "Butun plita",
    broken: "Singan",
    left: "Qoldiq",
    m2: "m²",
    errors: {
      SIZE: "Avval plita o‘lchamini kiriting.",
      TOO_BIG: "Singan qism plitadan katta — raqamlarni tekshiring.",
      OVERLAP: "Qo‘shni burchaklar bir-biriga kirib ketdi — tekshiring.",
    },
  },
} as const;

type Raw = Partial<Record<CornerKey, { dx: string; dy: string }>>;

const num = (s: string): number => {
  const n = Number(s.trim().replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const fmt = (n: number) => (Math.round(n * 1000) / 1000).toString().replace(".", ",");

export function cutsFromRaw(raw: Raw): CornerCuts {
  const out: CornerCuts = {};
  for (const k of CORNER_KEYS) {
    const r = raw[k];
    if (!r) continue;
    const dx = num(r.dx);
    const dy = num(r.dy);
    if (dx > 0 && dy > 0) out[k] = { dx, dy };
  }
  return out;
}

export default function CornerEditor({
  length,
  width,
  initial,
  initialOutline,
  name,
  onPhoto,
}: {
  length: number;
  width: number;
  initial?: CornerCuts | null;
  /** Сохранённая форма — не «ступеньки» в углах: открывается «Линия слома». */
  initialOutline?: OPt[] | null;
  name: string;
  /** Есть — углы можно отметить на фото плиты; снимок уходит наверх для сохранения. */
  onPhoto?: (blob: Blob | null) => void;
}) {
  const t = TEXT[useLocale() === "uz" ? "uz" : "ru"];
  const id = useId();
  const [raw, setRaw] = useState<Raw>(() => {
    const r: Raw = {};
    for (const k of CORNER_KEYS) {
      const c = initial?.[k];
      if (c) r[k] = { dx: String(c.dx).replace(".", ","), dy: String(c.dy).replace(".", ",") };
    }
    return r;
  });
  const [sel, setSel] = useState<CornerKey>(() => CORNER_KEYS.find((k) => initial?.[k]) ?? "B");

  const [kind, setKindRaw] = useState<"corners" | "contour">(initialOutline ? "contour" : "corners");
  const [outline, setOutline] = useState<OPt[] | null>(initialOutline ?? null);
  const [selPt, setSelPt] = useState<number | null>(null);

  const cuts = cutsFromRaw(raw);
  const error = checkCorners(length, width, cuts);
  const input = error ? null : cornersShapeInput(length, width, cuts);
  const poly = error ? null : cornersPolygon(length, width, cuts);
  const contour = kind === "contour";
  // Линия слома начинается с того, что уже отмечено прямыми сколами.
  const line = outline ?? outlineFromCuts(length, width, error ? {} : cuts);
  const lineError: OutlineError | null = contour ? checkOutline(line, length, width) : null;
  const lineInput = contour && !lineError ? outlineShapeInput(line, length, width) : null;
  const setKind = (k: "corners" | "contour") => {
    if (k === "contour" && !outline) setOutline(line);
    setSelPt(null);
    setKindRaw(k);
  };
  const hidden = contour ? lineInput : input;

  // Чертёж: x вправо, y вниз (SVG). A — (0,0) слева сверху.
  const pad = Math.max(length, width) * 0.06;
  const vb = `${-pad} ${-pad} ${length + pad * 2} ${width + pad * 2}`;
  const svgPts = poly?.map((p) => `${p.x},${width - p.y}`).join(" ");
  const cornerXY: Record<CornerKey, [number, number]> = { A: [0, 0], B: [length, 0], C: [length, width], D: [0, width] };
  const notch = (k: CornerKey) => {
    const c = cuts[k];
    if (!c) return null;
    const [cx, cy] = cornerXY[k];
    const x = cx === 0 ? 0 : length - c.dx;
    const y = cy === 0 ? 0 : width - c.dy;
    return <rect key={k} x={x} y={y} width={c.dx} height={c.dy} className="fill-carnelian/25 stroke-carnelian" strokeWidth={pad * 0.08} />;
  };
  const r = (Math.min(length, width) || 100) * 0.09;
  const cur = raw[sel] ?? { dx: "", dy: "" };
  const setCur = (field: "dx" | "dy", v: string) => setRaw((prev) => ({ ...prev, [sel]: { ...cur, [field]: v } }));
  const str = (n: number) => String(n).replace(".", ",");

  return (
    <div className="flex flex-col gap-4">
      <input type="hidden" name={name} value={hidden ? JSON.stringify(hidden) : ""} />
      <SegmentedControl
        label={t.kindLabel}
        value={kind}
        onChange={setKind}
        options={(["corners", "contour"] as const).map((k) => ({ value: k, label: t.kinds[k] }))}
      />
      <p className="text-[15px] text-ink-2">{contour ? t.hintLine : t.hint}</p>
      {onPhoto && (
        <PhotoCornerMarker
          length={length}
          width={width}
          cuts={cuts}
          selected={sel}
          onSelect={setSel}
          onCut={(k, c) => setRaw((prev) => ({ ...prev, [k]: c ? { dx: str(c.dx), dy: str(c.dy) } : undefined }))}
          onPhoto={onPhoto}
          kind={kind}
          onKind={setKind}
          outline={line}
          onOutline={setOutline}
          selectedPoint={selPt}
          onSelectPoint={setSelPt}
        />
      )}
      {contour ? (
        <OutlineEditor length={length} width={width} outline={line} selected={selPt} onChange={setOutline} onSelect={setSelPt} />
      ) : (
        <>
      <svg viewBox={vb} className="w-full max-w-[520px] self-center" role="img" aria-label={t.left}>
        <rect x={0} y={0} width={length} height={width} className="fill-stone-100 stroke-ink/20" strokeWidth={pad * 0.06} />
        {svgPts && <polygon points={svgPts} className="fill-honey/20 stroke-ink" strokeWidth={pad * 0.1} />}
        {CORNER_KEYS.map(notch)}
        {CORNER_KEYS.map((k) => {
          const [cx, cy] = cornerXY[k];
          const on = sel === k;
          const broken = !!cuts[k];
          return (
            <g key={k} onClick={() => setSel(k)} className="cursor-pointer">
              <circle cx={cx} cy={cy} r={r} className={on ? "fill-honey" : broken ? "fill-carnelian" : "fill-white stroke-ink/40"} strokeWidth={pad * 0.06} />
              <text x={cx} y={cy} dy="0.35em" textAnchor="middle" fontSize={r * 1.1} fontWeight={700} className={on || broken ? "fill-white" : "fill-ink"}>
                {k}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4" role="group">
        {CORNER_KEYS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setSel(k)}
            aria-pressed={sel === k}
            className={
              "min-h-11 rounded-xl px-3 text-left text-[15px] font-medium focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 " +
              (sel === k ? "bg-honey text-white" : cuts[k] ? "bg-carnelian/10 text-carnelian" : "bg-marble text-ink")
            }
          >
            {t.corner[k]}
            {cuts[k] && <span className="tnum block text-[13px] opacity-80">{cuts[k]!.dx}×{cuts[k]!.dy}</span>}
          </button>
        ))}
      </div>

      <div className="rounded-card bg-marble p-4">
        <p className="mb-3 text-[17px] font-semibold text-ink">{t.corner[sel]}</p>
        <div className="grid grid-cols-2 gap-3">
          <label htmlFor={`${id}-dx`} className="flex flex-col gap-1 text-[15px] text-ink-2">
            {t.dx}
            <input id={`${id}-dx`} inputMode="decimal" value={cur.dx} onChange={(e) => setCur("dx", e.target.value)} placeholder="20" className="tnum min-h-11 rounded-xl bg-white px-3 text-[17px] text-ink" />
          </label>
          <label htmlFor={`${id}-dy`} className="flex flex-col gap-1 text-[15px] text-ink-2">
            {t.dy}
            <input id={`${id}-dy`} inputMode="decimal" value={cur.dy} onChange={(e) => setCur("dy", e.target.value)} placeholder="30" className="tnum min-h-11 rounded-xl bg-white px-3 text-[17px] text-ink" />
          </label>
        </div>
        {raw[sel] && (
          <button
            type="button"
            onClick={() => setRaw((prev) => ({ ...prev, [sel]: undefined }))}
            className="mt-3 min-h-11 text-[15px] font-semibold text-honey-ink"
          >
            {t.remove}
          </button>
        )}
      </div>
        </>
      )}

      {contour ? (
        lineError ? (
          <p role="alert" className="text-[15px] font-medium text-carnelian">
            {t.lineErrors[lineError]}
          </p>
        ) : (
          <Stats t={t} whole={(length * width) / 10_000} left={outlineAreaM2(line)} />
        )
      ) : error ? (
        <p role="alert" className="text-[15px] font-medium text-carnelian">
          {t.errors[error]}
        </p>
      ) : (
        <Stats t={t} whole={(length * width) / 10_000} broken={brokenAreaM2(cuts)} left={remainingAreaM2(length, width, cuts) ?? 0} />
      )}
    </div>
  );
}

function Stats({ t, whole, broken, left }: { t: { whole: string; broken: string; left: string; m2: string }; whole: number; broken?: number; left: number }) {
  const b = broken ?? Math.max(0, whole - left);
  return (
    <dl className="tnum grid grid-cols-3 gap-2 text-center">
      <div className="rounded-xl bg-marble p-2">
        <dt className="text-[13px] text-ink-2">{t.whole}</dt>
        <dd className="text-[17px] font-semibold text-ink">{fmt(whole)} {t.m2}</dd>
      </div>
      <div className="rounded-xl bg-marble p-2">
        <dt className="text-[13px] text-ink-2">{t.broken}</dt>
        <dd className="text-[17px] font-semibold text-carnelian">{fmt(b)} {t.m2}</dd>
      </div>
      <div className="rounded-xl bg-marble p-2">
        <dt className="text-[13px] text-ink-2">{t.left}</dt>
        <dd className="text-[17px] font-semibold text-malachite">{fmt(left)} {t.m2}</dd>
      </div>
    </dl>
  );
}
