"use client";

// T-17 — «Учёт поштучно» на приёмке; правка 44 — «Есть плиты со сломанными
// углами». Состояние держит IntakeForm (контролируемые значения переживают ответ
// сервера и живут в черновике); в форму уходят скрытые поля trackSlabs и
// brokenCorners = "1" / "". Сломанные углы отмечаются у каждой плиты — значит,
// партия поштучно: второй тумблер включает первый (сервер делает то же).
import { SwitchRow } from "@/app/_components/ios-form";
import { useLocale } from "@/lib/i18n/client";
import slabsDict from "@/i18n/slabs";
import priemka from "@/i18n/priemka";

export default function TrackSlabsToggle({
  on,
  onChange,
  corners,
  onCornersChange,
  error,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  corners: boolean;
  onCornersChange: (on: boolean) => void;
  error?: string;
}) {
  const locale = useLocale();
  const t = slabsDict[locale];
  const c = priemka[locale].chk;
  return (
    <div className="-mx-4 mt-3 border-t border-line px-4 pt-2">
      <SwitchRow
        id="brokenCorners"
        label={c.brokenCorners}
        checked={corners}
        onChange={(ev) => onCornersChange(ev.target.checked)}
      />
      <SwitchRow
        id="trackSlabs"
        label={t.trackToggle}
        checked={on || corners}
        disabled={corners}
        onChange={(ev) => onChange(ev.target.checked)}
        aria-describedby={error ? "trackSlabs-error" : undefined}
      />
      <input type="hidden" name="trackSlabs" value={on || corners ? "1" : ""} />
      <input type="hidden" name="brokenCorners" value={corners ? "1" : ""} />
      {error && (
        <p id="trackSlabs-error" role="alert" className="mt-1.5 text-[13px] text-carnelian">
          {error}
        </p>
      )}
    </div>
  );
}
