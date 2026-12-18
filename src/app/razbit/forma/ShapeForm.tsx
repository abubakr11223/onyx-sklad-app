"use client";

// Тендер ТЗ T-18 — «Изменить форму»: редактор формы + сохранение.
import { startTransition, useActionState, useState } from "react";
import ShapeEditor from "@/components/shape/ShapeEditor";
import { evaluateDraft, type ShapeDraft } from "@/components/shape/shape-draft";
import Button from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import BottomActionBar from "@/components/ui/BottomActionBar";
import { FormGroup } from "@/app/_components/ios-form";
import { useLocale } from "@/lib/i18n/client";
import shapeDict from "@/i18n/shape";
import { saveShapeAction, type ShapeFormState } from "../shape-actions";
import CornerEditor from "@/components/shape/CornerEditor";
import type { CornerCuts } from "@/lib/broken-corners";
import type { OPt } from "@/lib/broken-outline";

const initial: ShapeFormState = { errors: {} };

export default function ShapeForm({
  unitType,
  unitId,
  initialDraft,
  corners,
}: {
  unitType: "SLAB" | "PIECE";
  unitId: string;
  initialDraft: ShapeDraft;
  /** Правка 44 — «Сломанные углы» (плита с известным размером L × W). */
  corners?: { length: number; width: number; cuts: CornerCuts | null; outline?: OPt[] | null; open: boolean } | null;
}) {
  const [state, action, pending] = useActionState(saveShapeAction, initial);
  const t = shapeDict[useLocale()];
  // Черновик — в состоянии: после ответа сервера ничего не теряется.
  const [draft, setDraft] = useState<ShapeDraft>(initialDraft);
  const lk = useLocale() === "uz" ? "uz" : "ru";
  const [mode, setModeRaw] = useState<"corners" | "sides">(corners?.open ? "corners" : "sides");
  // Правка 44 — снимок плиты с отмеченными углами (сохраняется у плиты).
  const [photo, setPhoto] = useState<Blob | null>(null);
  const setMode = (m: "corners" | "sides") => {
    if (m !== mode) setPhoto(null); // вкладка «Сломанные углы» снимается вместе с фото
    setModeRaw(m);
  };
  const cornerMode = !!corners && mode === "corners";
  const ready = cornerMode ? true : evaluateDraft(draft).ok;

  return (
    <form
      // Без авто-сброса формы (как submitKeeping) + снимок плиты из памяти.
      onSubmit={(ev) => {
        ev.preventDefault();
        const fd = new FormData(ev.currentTarget);
        if (cornerMode && photo) fd.set("slabPhoto", photo, photo.type === "image/png" ? "slab.png" : "slab.jpg");
        startTransition(() => action(fd));
      }}
      className="flex flex-col gap-6"
    >
      <input type="hidden" name="unitType" value={unitType} />
      <input type="hidden" name="unitId" value={unitId} />
      {state.errors.form && <Alert variant="danger">{state.errors.form}</Alert>}
      {corners && (
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-marble p-1" role="tablist">
          {(["corners", "sides"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={
                "min-h-11 rounded-lg text-[15px] font-semibold " + (mode === m ? "bg-white text-ink shadow-sm" : "text-ink-2")
              }
            >
              {m === "corners" ? CORNERS_TAB[lk] : SIDES_TAB[lk]}
            </button>
          ))}
        </div>
      )}
      {cornerMode ? (
        <>
          <CornerEditor
            length={corners!.length}
            width={corners!.width}
            initial={corners!.cuts}
            initialOutline={corners!.outline ?? null}
            name="shape"
            onPhoto={setPhoto}
          />
          {state.errors.shape && <Alert variant="danger">{state.errors.shape}</Alert>}
        </>
      ) : (
        <FormGroup title={t.editor.modeLabel}>
          <ShapeEditor value={draft} onChange={setDraft} name="shape" error={state.errors.shape} />
        </FormGroup>
      )}
      <BottomActionBar>
        <Button type="submit" size="lg" className="flex-1" disabled={!ready} pending={pending}>
          {t.forma.save}
        </Button>
      </BottomActionBar>
    </form>
  );
}

const CORNERS_TAB = { ru: "Сломанные углы", uz: "Singan burchaklar" } as const;
const SIDES_TAB = { ru: "Стороны и углы", uz: "Tomonlar va burchaklar" } as const;
