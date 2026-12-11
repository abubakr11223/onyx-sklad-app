"use client";

// Тендер ТЗ T-20 — «Форма заказа» в форме поиска: стороны и углы детали с
// живым чертежом. Готовый контур уходит скрытым полем ?fs= (poisk-shape.ts);
// пусто — обычный поиск по L × W, как раньше.

import { useState } from "react";
import ShapeEditor from "@/components/shape/ShapeEditor";
import InfoTip from "@/components/shape/InfoTip";
import { emptyDraft, evaluateDraft, parseNum, type ShapeDraft } from "@/components/shape/shape-draft";
import Button from "@/components/ui/Button";
import { encodeOrderShape, splitOrderShapeParam } from "@/lib/poisk-shape";
import { useLocale } from "@/lib/i18n/client";
import shapeDict from "@/i18n/shape";
import common from "@/i18n/common";

function draftFromParam(fs: string): ShapeDraft {
  const sa = splitOrderShapeParam(fs);
  if (!sa) return emptyDraft("poly");
  const s = (n: number) => String(n).replace(".", ",");
  return { mode: "poly", length: "", width: "", sides: sa.sides.map(s), angles: sa.angles.map(s) };
}

export default function OrderShapeField({ initial }: { initial: string }) {
  const locale = useLocale();
  const t = shapeDict[locale].poisk;
  const [draft, setDraft] = useState<ShapeDraft>(() => draftFromParam(initial));
  const ev = evaluateDraft(draft);
  const value = ev.ok
    ? encodeOrderShape(
        draft.sides.map((v) => parseNum(v) ?? 0),
        draft.angles.map((v) => parseNum(v) ?? 0),
      )
    : "";

  return (
    <details open={initial !== "" || undefined} className="rounded-card bg-marble">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 py-3 text-[17px] text-ink [&::-webkit-details-marker]:hidden">
        {t.orderShape}
        {value && <span className="text-[13px] text-malachite">✓</span>}
      </summary>
      <div className="flex flex-col gap-3 px-4 pb-4">
        <div className="-mt-2 flex justify-end">
          <InfoTip text={t.orderShapeHint} label={t.orderShape} />
        </div>
        <input type="hidden" name="fs" value={value} />
        <ShapeEditor value={draft} onChange={setDraft} idPrefix="fs" allowRect={false} />
        <Button type="button" variant="ghost" size="sm" onClick={() => setDraft(emptyDraft("poly"))}>
          {common[locale].reset}
        </Button>
      </div>
    </details>
  );
}
