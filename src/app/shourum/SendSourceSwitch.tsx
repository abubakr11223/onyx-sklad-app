"use client";

// ТЗ №20 §8 «Шоу-рум»: источник отправки — сегмент-контрол «Из партии /
// Готовая плита / Бой». Переключатель только показывает одну из трёх
// серверных форм (поля, action приходят пропами; все шлют то же действие
// sendToShowroomAction). Все остаются в DOM (скрытые — атрибутом hidden).

import { useState, type ReactNode } from "react";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { useLocale } from "@/lib/i18n/client";
import shourum from "@/i18n/shourum";

type Source = "batch" | "slab" | "piece";

export default function SendSourceSwitch({
  batchForm,
  slabForm,
  pieceForm,
  initial = "batch",
}: {
  batchForm: ReactNode;
  slabForm: ReactNode;
  pieceForm: ReactNode;
  initial?: Source;
}) {
  const [source, setSource] = useState<Source>(initial);
  const t = shourum[useLocale()];
  return (
    <>
      <SegmentedControl
        className="mb-4"
        label={t.sourceLabel}
        value={source}
        onChange={setSource}
        options={[
          { value: "batch", label: t.srcBatch },
          { value: "slab", label: t.srcSlab },
          { value: "piece", label: t.srcPiece },
        ]}
        hint={source === "batch" ? t.srcBatchHint : undefined}
      />
      <div hidden={source !== "batch"}>{batchForm}</div>
      <div hidden={source !== "slab"}>{slabForm}</div>
      <div hidden={source !== "piece"}>{pieceForm}</div>
    </>
  );
}
