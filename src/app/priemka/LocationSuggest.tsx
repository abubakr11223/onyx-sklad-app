"use client";

// Тендер ТЗ §4.3.1 (T-21) — чипы «Куда положить» в приёмке. Решение — чистая
// suggestLocations (src/lib/location-suggest.ts): сначала блоки, где уже лежит
// этот камень (того же размера — первыми), затем блоки, где есть место.
// Тап подставляет блок (и ориентир, если он известен) в первое место партии.
// Ничего не навязывается: поле можно выбрать руками.

import { chipClass } from "@/components/ui/Badge";
import { useLocale } from "@/lib/i18n/client";
import specsDict from "@/i18n/specs";
import { suggestLocations, type PlaceHints } from "@/lib/location-suggest";
import { formatLocation } from "@/lib/locations";

export default function LocationSuggest({
  hints,
  stoneTypeId,
  lengthCm,
  widthCm,
  currentBlock,
  currentLandmark,
  onPick,
}: {
  hints: PlaceHints | undefined;
  stoneTypeId: string;
  lengthCm?: string;
  widthCm?: string;
  currentBlock: string;
  currentLandmark: string;
  onPick: (block: string, landmark: string | null) => void;
}) {
  const locale = useLocale();
  const t = specsDict[locale].suggest;
  if (!hints) return null;
  const list = suggestLocations(hints, { stoneTypeId, lengthCm, widthCm });
  if (list.length === 0) return null;

  return (
    <div className="mb-4" role="group" aria-label={t.title}>
      <p className="mb-2 text-[15px] font-medium text-ink-2 desk:text-[13px]">{t.title}</p>
      <div className="flex flex-wrap gap-2">
        {list.map((s) => {
          const active =
            s.block === currentBlock && (s.landmark === null || s.landmark === currentLandmark);
          const place = formatLocation(s.block, s.landmark, locale);
          return (
            <button
              key={`${s.block}|${s.landmark ?? ""}`}
              type="button"
              aria-pressed={active}
              onClick={() => onPick(s.block, s.landmark)}
              className={chipClass(active, "h-auto min-h-11 flex-col items-start gap-0 py-1.5 text-left desk:min-h-9")}
            >
              <span className="text-[15px] font-semibold">{place}</span>
              <span className={"text-[13px] font-normal " + (active ? "text-on-gold" : "text-ink-2")}>
                {t[s.reason]}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
