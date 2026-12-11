"use client";

// Тендер ТЗ T-18 — «Изменить форму»: редактор формы + сохранение.
import { useActionState, useState } from "react";
import ShapeEditor from "@/components/shape/ShapeEditor";
import { evaluateDraft, type ShapeDraft } from "@/components/shape/shape-draft";
import SubmitButton from "@/components/ui/SubmitButton";
import Alert from "@/components/ui/Alert";
import BottomActionBar from "@/components/ui/BottomActionBar";
import { FormGroup } from "@/app/_components/ios-form";
import { useLocale } from "@/lib/i18n/client";
import shapeDict from "@/i18n/shape";
import { saveShapeAction, type ShapeFormState } from "../shape-actions";

const initial: ShapeFormState = { errors: {} };

export default function ShapeForm({
  unitType,
  unitId,
  initialDraft,
}: {
  unitType: "SLAB" | "PIECE";
  unitId: string;
  initialDraft: ShapeDraft;
}) {
  const [state, action] = useActionState(saveShapeAction, initial);
  const t = shapeDict[useLocale()];
  // Черновик — в состоянии: после ответа сервера ничего не теряется.
  const [draft, setDraft] = useState<ShapeDraft>(initialDraft);
  const ready = evaluateDraft(draft).ok;

  return (
    <form action={action} className="flex flex-col gap-6">
      <input type="hidden" name="unitType" value={unitType} />
      <input type="hidden" name="unitId" value={unitId} />
      {state.errors.form && <Alert variant="danger">{state.errors.form}</Alert>}
      <FormGroup title={t.editor.modeLabel}>
        <ShapeEditor value={draft} onChange={setDraft} name="shape" error={state.errors.shape} />
      </FormGroup>
      <BottomActionBar>
        <SubmitButton size="lg" className="flex-1" disabled={!ready}>
          {t.forma.save}
        </SubmitButton>
      </BottomActionBar>
    </form>
  );
}
