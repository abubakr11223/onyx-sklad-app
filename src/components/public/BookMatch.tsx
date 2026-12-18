"use client";

// Правка 47 — «Букматч»: узорные плиты (оникс, мрамор) ставят зеркально друг к
// другу — получается рисунок, как в калейдоскопе. Показываем 16 раскладок из
// одного фото: 4 схемы × 4 положения исходной плиты. Только CSS-отражения
// одной картинки — без обработки на сервере и без новых данных.
import { useState } from "react";

type Flip = { x: boolean; y: boolean };
const ORIENTS: Flip[] = [
  { x: false, y: false },
  { x: true, y: false },
  { x: false, y: true },
  { x: true, y: true },
];
const xor = (a: Flip, b: Flip): Flip => ({ x: a.x !== b.x, y: a.y !== b.y });
const FX: Flip = { x: true, y: false };
const FY: Flip = { x: false, y: true };
const FXY: Flip = { x: true, y: true };
const NONE: Flip = { x: false, y: false };

type Scheme = { key: string; cols: number; cells: Flip[] };
/** Схема: сетка плит и отражение каждой относительно исходной. */
const SCHEMES: { key: string; cols: number; rel: Flip[] }[] = [
  { key: "book", cols: 2, rel: [NONE, FX] },
  { key: "bookV", cols: 1, rel: [NONE, FY] },
  { key: "quad", cols: 2, rel: [NONE, FX, FY, FXY] },
  { key: "slip", cols: 2, rel: [NONE, NONE] },
];

export interface BookMatchTexts {
  title: string;
  hint: string;
  source: string;
  schemes: Record<string, string>;
  variant: string;
}

function variants(): Scheme[] {
  const out: Scheme[] = [];
  for (const s of SCHEMES)
    for (const o of ORIENTS) out.push({ key: s.key, cols: s.cols, cells: s.rel.map((r) => xor(o, r)) });
  return out;
}
const ALL = variants();

function Layout({ src, v, big }: { src: string; v: Scheme; big?: boolean }) {
  return (
    // Плиты стык в стык — без полосы между ними (камни соединяются напрямую).
    // Каждая ячейка увеличена на 0,4 % и чуть заходит на соседнюю: при дробной
    // ширине экрана между ними не просвечивает фон тонкой линией.
    <div
      className={"grid overflow-hidden bg-ink " + (big ? "rounded-2xl" : "rounded-xl")}
      style={{ gridTemplateColumns: `repeat(${v.cols}, minmax(0, 1fr))`, gap: 0 }}
      data-testid="bookmatch-layout"
    >
      {v.cells.map((f, i) => (
        <div
          key={i}
          className="aspect-[3/2] bg-cover bg-center"
          style={{
            backgroundImage: `url("${src}")`,
            transform: `scale(${f.x ? -1.004 : 1.004}, ${f.y ? -1.004 : 1.004})`,
          }}
        />
      ))}
    </div>
  );
}

export default function BookMatch({ images, t }: { images: string[]; t: BookMatchTexts }) {
  const [img, setImg] = useState(0);
  const [sel, setSel] = useState(8); // по умолчанию — «квадро» (схема 3), самая наглядная
  const src = images[img]!;
  const cur = ALL[sel]!;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[15px] text-ink-2">{t.hint}</p>
      <figure className="mx-auto w-full max-w-[960px]">
        <Layout src={src} v={cur} big />
        <figcaption className="mt-2 text-center text-[15px] font-medium text-ink">
          {t.schemes[cur.key]} · {t.variant} {(sel % 4) + 1}
        </figcaption>
      </figure>

      {images.length > 1 && (
        <section>
          <h2 className="mb-2 px-1 text-[15px] font-semibold text-ink-2">{t.source}</h2>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {images.map((u, i) => (
              <button
                key={u}
                type="button"
                onClick={() => setImg(i)}
                aria-pressed={i === img}
                className={
                  "size-16 shrink-0 rounded-xl bg-cover bg-center ring-offset-2 focus-visible:outline-none " +
                  (i === img ? "ring-[3px] ring-honey" : "ring-1 ring-ink/10")
                }
                style={{ backgroundImage: `url("${u}")` }}
                aria-label={`${t.source} ${i + 1}`}
              />
            ))}
          </div>
        </section>
      )}

      {SCHEMES.map((s, si) => (
        <section key={s.key}>
          <h2 className="mb-2 px-1 text-[15px] font-semibold text-ink-2">{t.schemes[s.key]}</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {ALL.slice(si * 4, si * 4 + 4).map((v, oi) => {
              const idx = si * 4 + oi;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setSel(idx);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  aria-pressed={idx === sel}
                  aria-label={`${t.schemes[s.key]} · ${t.variant} ${oi + 1}`}
                  className={
                    "rounded-2xl p-1 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 " +
                    (idx === sel ? "bg-honey/20" : "active:bg-ink/[0.06]")
                  }
                >
                  <Layout src={src} v={v} />
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
