"use client";

// T-17 — «Учёт поштучно» на приёмке. Отдельный компонент: в IntakeForm
// вставлен одной строкой. Состояние своё (useState) — после ответа сервера
// (React 19 сбрасывает неконтролируемые поля) тумблер не теряется; в форму
// уходит скрытым полем trackSlabs = "1" / "".
import { useState } from "react";
import { FormGroup, SwitchRow } from "@/app/_components/ios-form";
import { useLocale } from "@/lib/i18n/client";
import slabsDict from "@/i18n/slabs";

export default function TrackSlabsToggle({ error }: { error?: string }) {
  const t = slabsDict[useLocale()];
  const [on, setOn] = useState(false);
  return (
    <FormGroup>
      <SwitchRow
        id="trackSlabs"
        label={t.trackToggle}
        checked={on}
        onChange={(ev) => setOn(ev.target.checked)}
        aria-describedby={error ? "trackSlabs-error" : undefined}
      />
      <input type="hidden" name="trackSlabs" value={on ? "1" : ""} />
      {/* Правка 44 — сломанные углы отмечаются у каждой плиты, значит — поштучно. */}
      <p className="px-4 pb-3 text-[13px] text-ink-2">
        {useLocale() === "uz"
          ? "Singan burchaklar bormi? Yoqing — saqlagandan so‘ng har bir plitada «Singan burchaklar» bo‘ladi."
          : "Есть сломанные углы? Включите — после сохранения у каждой плиты будет «Сломанные углы»."}
      </p>
      {error && (
        <p id="trackSlabs-error" role="alert" className="mt-1.5 text-[13px] text-carnelian">
          {error}
        </p>
      )}
    </FormGroup>
  );
}
