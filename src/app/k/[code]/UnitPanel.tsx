// T-17 — блок сотрудника на карточке плиты / куска: дефекты (список, добавить,
// удалить) и «Списать». Server component: дефекты грузятся здесь, формы —
// клиентские (UnitForms). Права: дефекты — склад, списание — владелец / зав. складом
// (те же гейты повторены в server actions).

import { db } from "@/lib/db";
import type { Capabilities } from "@/lib/permissions";
import type { Locale } from "@/lib/i18n/locale";
import { formatTashkentDate } from "@/lib/datetime";
import { WRITE_OFF_FROM, type UnitKind } from "@/lib/slab-units";
import slabsDict from "@/i18n/slabs";
import Alert from "@/components/ui/Alert";
import RevealOnMount from "@/components/RevealOnMount";
import Badge from "@/components/ui/Badge";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import { Section } from "@/app/kamen/_ui/ios-blocks";
import { removeDefect } from "../unit-actions";
import { DefectAddForm, SlabMoveForm, WriteOffForm } from "./UnitForms";
import { loadWarehouseGrid } from "@/lib/warehouse-grid";
import { isUnknownBlock, UNKNOWN_BLOCK } from "@/lib/locations";
import { SLAB_ON_PLACE_STATUSES } from "@/lib/warehouse-map";

export default async function UnitPanel({
  unitKind,
  unitId,
  code,
  status,
  caps,
  locale,
  notice,
  moveNotice = null,
}: {
  unitKind: UnitKind;
  unitId: string;
  code: string;
  status: string | null;
  caps: Pick<Capabilities, "canManageWarehouse" | "canEditBatchQuantity" | "canWriteOffStock">;
  locale: Locale;
  /** ?def= / ?defErr= после удаления дефекта. */
  notice: { ok: boolean; text: string } | null;
  /** ?locOk / ?locErr после «Переместить». */
  moveNotice?: { ok: boolean; text: string } | null;
}) {
  const t = slabsDict[locale];
  const defects = await db.slabDefect.findMany({
    where: unitKind === "SLAB" ? { slabId: unitId } : { pieceId: unitId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50,
    select: {
      id: true,
      kind: true,
      note: true,
      photoUrl: true,
      createdAt: true,
      createdBy: { select: { name: true } },
    },
  });
  // «Переместить» — плита, которая лежит на складе (не продана, не в шоу-руме).
  const canMove =
    unitKind === "SLAB" &&
    caps.canManageWarehouse &&
    status !== null &&
    (SLAB_ON_PLACE_STATUSES as readonly string[]).includes(status);
  const [place, grid] = canMove
    ? await Promise.all([
        db.slab.findUnique({ where: { id: unitId }, select: { block: true, landmark: true } }),
        loadWarehouseGrid(),
      ])
    : [null, []];
  const mayWriteOff = caps.canEditBatchQuantity || caps.canWriteOffStock;
  const canWriteOff =
    mayWriteOff && status !== null && (WRITE_OFF_FROM as readonly string[]).includes(status);
  // Только что списанный камень: блок остаётся на месте с итогом «Списано»
  // (сам блок решает, показываться ли: без свежего ответа формы его нет).
  const writtenOff = mayWriteOff && status === "WRITTEN_OFF";

  return (
    <>
      {(place || moveNotice) && (
        <Section title={t.moveTitle} id="move">
          {moveNotice && (
            // Форма возвращает на карточку сверху, а блок «Переместить» — под
            // сгибом: итог прокручивается в поле зрения.
            <RevealOnMount className="mb-3">
              <Alert variant={moveNotice.ok ? "success" : "danger"}>{moveNotice.text}</Alert>
            </RevealOnMount>
          )}
          {place && (
            <SlabMoveForm
              // Сохранили — форма берёт новое место как исходное.
              key={`${place.block}|${place.landmark}`}
              slabId={unitId}
              code={code}
              block={isUnknownBlock(place.block) ? "" : place.block}
              landmark={place.landmark === UNKNOWN_BLOCK ? "" : place.landmark}
              blocks={grid}
            />
          )}
        </Section>
      )}
      <Section
        title={t.defectsTitle}
        id="defects"
        titleAfter={defects.length > 0 ? <Badge variant="danger">{t.defectBadge(defects.length)}</Badge> : null}
        flush
      >
        {notice && (
          <RevealOnMount className="px-4 pt-3">
            <Alert variant={notice.ok ? "success" : "danger"}>{notice.text}</Alert>
          </RevealOnMount>
        )}
        {defects.length === 0 ? (
          <p className="px-4 py-3 text-[15px] text-ink-2">{t.defectsEmpty}</p>
        ) : (
          <ul>
            {defects.map((d) => (
              <li key={d.id} className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[17px] font-semibold text-ink desk:text-[15px]">{t.defectKind[d.kind]}</p>
                  {d.note && <p className="mt-0.5 text-[15px] text-ink [overflow-wrap:anywhere]">{d.note}</p>}
                  <p className="mt-0.5 text-[13px] text-ink-2">
                    {[formatTashkentDate(d.createdAt), d.createdBy.name].filter(Boolean).join(" · ")}
                    {d.photoUrl && (
                      <>
                        {" · "}
                        <a href={d.photoUrl} target="_blank" rel="noreferrer" className="text-honey-ink">
                          {t.defectPhotoOpen}
                        </a>
                      </>
                    )}
                  </p>
                </div>
                {caps.canManageWarehouse && (
                  <form data-offline-kind="defectDel" data-offline-label={code} action={removeDefect} className="shrink-0">
                    <input type="hidden" name="defectId" value={d.id} />
                    <input type="hidden" name="code" value={code} />
                    <ConfirmSubmitButton message={t.defectRemoveConfirm} variant="ghost" size="sm">
                      {t.defectRemove}
                    </ConfirmSubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {caps.canManageWarehouse && (
          <div className="px-4 py-4">
            <h3 className="mb-2 text-[15px] font-semibold text-ink-2">{t.defectAdd}</h3>
            <DefectAddForm unitKind={unitKind} unitId={unitId} code={code} />
          </div>
        )}
      </Section>

      {(canWriteOff || writtenOff) && (
        <WriteOffForm unitKind={unitKind} unitId={unitId} code={code} done={writtenOff} />
      )}
    </>
  );
}
