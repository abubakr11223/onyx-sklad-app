"use client";

// T-17 — §4.2.2 «массовое добавление»: таблица плит поштучной партии. На
// телефоне — блок на плиту (две колонки полей), с 1280px — строка таблицы.
// Контракт форм (onyx-ui §4): значения в одном состоянии, ответ сервера их не
// сбрасывает; ошибки — под своим полем; успех — только из ответа сервера.

import { submitKeeping } from "@/lib/submit-keeping";
import Link from "next/link";
import { useActionState, useState } from "react";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import BottomActionBar from "@/components/ui/BottomActionBar";
import { errorClass, inputClass } from "@/components/ui/Field";
import { useLocale } from "@/lib/i18n/client";
import slabsDict from "@/i18n/slabs";
import { saveTrackedSlabs, type SlabsBulkState } from "./actions";

export interface BulkSlabRow {
  id: string;
  code: string;
  label: string;
  status: string;
  editable: boolean;
  lengthMm: string;
  widthMm: string;
  thicknessMm: string;
  block: string;
  landmark: string;
  areaText: string;
  defects: number;
}

type RowValues = Pick<BulkSlabRow, "lengthMm" | "widthMm" | "thicknessMm" | "block" | "landmark">;

const INITIAL: SlabsBulkState = { errors: {}, saved: null };

const cell = inputClass + " tnum px-2";

const FIELDS = ["lengthMm", "widthMm", "thicknessMm", "block", "landmark"] as const;

const valuesOf = (rows: BulkSlabRow[]): Record<string, RowValues> =>
  Object.fromEntries(
    rows.map((r) => [
      r.id,
      {
        lengthMm: r.lengthMm,
        widthMm: r.widthMm,
        thicknessMm: r.thicknessMm,
        block: r.block,
        landmark: r.landmark,
      },
    ]),
  );

export default function SlabsBulkForm({
  batchId,
  rows,
  canEdit,
}: {
  batchId: string;
  rows: BulkSlabRow[];
  canEdit: boolean;
}) {
  const locale = useLocale();
  const t = slabsDict[locale];
  const cornersLabel = locale === "uz" ? "Singan burchaklar" : "Сломанные углы";
  const [state, action, pending] = useActionState(saveTrackedSlabs, INITIAL);
  const [values, setValues] = useState<Record<string, RowValues>>(() => valuesOf(rows));
  // Сервер прислал строку с другими значениями (сохранили: блок «b» → «B»,
  // «280,0» → «280») — поле показывает записанное, а не набранное. Строки,
  // которые сервер не менял, остаются как набраны (контракт форм).
  const [seenRows, setSeenRows] = useState(rows);
  if (rows !== seenRows) {
    setSeenRows(rows);
    const before = valuesOf(seenRows);
    const fresh = valuesOf(rows);
    const changed = rows.filter((r) => {
      const a = before[r.id];
      const b = fresh[r.id];
      return !a || FIELDS.some((f) => a[f] !== b[f]);
    });
    if (changed.length > 0) {
      setValues((x) => {
        const out = { ...x };
        for (const r of changed) out[r.id] = fresh[r.id];
        return out;
      });
    }
  }
  const editable = rows.filter((r) => r.editable);
  // Уходят только изменённые строки: у старых плит бывает пустой размер или
  // место не с карты — нетронутая строка не должна мешать сохранить соседнюю.
  const isDirty = (r: BulkSlabRow): boolean => {
    const v = values[r.id];
    return (
      !!v &&
      (v.lengthMm.trim() !== r.lengthMm ||
        v.widthMm.trim() !== r.widthMm ||
        v.thicknessMm.trim() !== r.thicknessMm ||
        v.block.trim().toUpperCase() !== r.block ||
        v.landmark.trim() !== r.landmark)
    );
  };
  const sent = canEdit ? editable.filter(isDirty) : [];
  // Индекс строки в отправке = индекс среди изменённых (ключи ошибок row-{i}-…).
  const sendIndex = new Map(sent.map((r, i) => [r.id, i]));
  const e = state.errors;

  const set = (id: string, field: keyof RowValues) => (ev: React.ChangeEvent<HTMLInputElement>) => {
    const v = ev.target.value;
    setValues((x) => ({ ...x, [id]: { ...x[id], [field]: v } }));
  };
  const applyFirstToAll = () => {
    const first = editable[0];
    if (!first) return;
    const src = values[first.id];
    setValues((x) => {
      const out = { ...x };
      for (const r of editable) {
        out[r.id] = { ...out[r.id], lengthMm: src.lengthMm, widthMm: src.widthMm, thicknessMm: src.thicknessMm };
      }
      return out;
    });
  };

  const input = (
    r: BulkSlabRow,
    field: keyof RowValues,
    errKey: string,
    label: string,
    mode: "numeric" | "decimal" | "text",
  ) => {
    const i = sendIndex.get(r.id);
    const err = i === undefined ? undefined : e[`row-${i}-${errKey}`];
    const id = `${r.id}-${field}`;
    return (
      <label className="flex min-w-0 flex-col gap-1" htmlFor={id}>
        <span className="text-[13px] font-medium text-ink-2 xl:sr-only">{label}</span>
        <input
          id={id}
          name={sendIndex.has(r.id) ? field : undefined}
          inputMode={mode === "text" ? undefined : mode}
          autoComplete="off"
          value={values[r.id]?.[field] ?? ""}
          onChange={set(r.id, field)}
          disabled={!r.editable || !canEdit}
          aria-invalid={err ? true : undefined}
          aria-describedby={err ? `${id}-error` : undefined}
          className={cell}
        />
        {err && (
          <span id={`${id}-error`} className={errorClass}>
            {err}
          </span>
        )}
      </label>
    );
  };

  return (
    <form data-offline-kind="slabs" onSubmit={submitKeeping(action)} noValidate>
      <input type="hidden" name="batchId" value={batchId} />
      {state.saved !== null && Object.keys(e).length === 0 && (
        <Alert variant="success" className="mb-3">
          {t.savedN(state.saved)}
        </Alert>
      )}
      {e.form && (
        <Alert variant="danger" className="mb-3">
          {e.form}
        </Alert>
      )}
      {canEdit && editable.length > 1 && (
        <div className="mb-3 flex justify-end">
          <Button type="button" variant="ghost" size="md" onClick={applyFirstToAll} title={t.applyAllHint}>
            {t.applyAll}
          </Button>
        </div>
      )}

      {/* Заголовок колонок — только в табличном виде (≥1280). */}
      <div
        aria-hidden
        className="hidden grid-cols-[minmax(160px,1.4fr)_repeat(5,minmax(0,1fr))_minmax(90px,auto)] gap-2 px-4 pb-2 text-[13px] font-medium text-ink-2 xl:grid"
      >
        <span>{t.colSlab}</span>
        <span>{t.colLength}</span>
        <span>{t.colWidth}</span>
        <span>{t.colThickness}</span>
        <span>{t.colBlock}</span>
        <span>{t.colLandmark}</span>
        <span>{t.colDefects}</span>
      </div>

      <ul className="overflow-hidden rounded-card bg-marble">
        {rows.map((r) => (
          <li
            key={r.id}
            className="grid grid-cols-2 gap-x-3 gap-y-2 border-b border-line px-4 py-3 last:border-b-0 xl:grid-cols-[minmax(160px,1.4fr)_repeat(5,minmax(0,1fr))_minmax(90px,auto)] xl:items-center xl:gap-2"
          >
            <div className="col-span-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 xl:col-span-1">
              <Link href={`/k/${r.code}`} className="text-[17px] font-semibold text-honey-ink desk:text-[15px]">
                {r.label}
              </Link>
              <span className="font-mono text-[13px] text-ink-2">{r.code}</span>
              {r.status !== "AVAILABLE" && (
                <span title={r.editable ? undefined : t.notEditableRow}>
                  <Badge variant={r.status === "WRITTEN_OFF" || r.status === "SOLD" ? "neutral" : "warning"}>
                    {(t.status as Record<string, string>)[r.status] ?? r.status}
                  </Badge>
                </span>
              )}
              {r.areaText && <span className="tnum text-[13px] text-ink-2">{r.areaText}</span>}
              {/* Правка 44 — сломанные углы этой плиты. */}
              {canEdit && r.editable && (
                <Link
                  href={`/razbit/forma?slab=${encodeURIComponent(r.id)}&mode=ugly`}
                  className="text-[15px] font-medium text-honey-ink desk:text-[13px]"
                >
                  {cornersLabel}
                </Link>
              )}
              {sendIndex.has(r.id) && <input type="hidden" name="slabId" value={r.id} />}
            </div>
            {input(r, "lengthMm", "length", t.colLength, "numeric")}
            {input(r, "widthMm", "width", t.colWidth, "numeric")}
            {input(r, "thicknessMm", "thickness", t.colThickness, "decimal")}
            {input(r, "block", "block", t.colBlock, "text")}
            {input(r, "landmark", "landmark", t.colLandmark, "text")}
            <div className="flex items-center xl:justify-end">
              {r.defects > 0 ? (
                <Link href={`/k/${r.code}#defects`}>
                  <Badge variant="danger">{t.defectBadge(r.defects)}</Badge>
                </Link>
              ) : canEdit ? (
                <Link href={`/k/${r.code}#defects`} className="text-[15px] text-honey-ink desk:text-[13px]">
                  {t.defectAdd}
                </Link>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      {canEdit && editable.length > 0 && (
        <BottomActionBar>
          <Button type="submit" size="lg" className="flex-1" disabled={sent.length === 0} pending={pending}>
            {t.save}
          </Button>
        </BottomActionBar>
      )}
    </form>
  );
}
