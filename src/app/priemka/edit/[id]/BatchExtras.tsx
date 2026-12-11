// Тендер ТЗ §4.3.1 (T-21) — на странице правки партии, под основной формой:
//   «Поставщик» — выбор из справочника (старое свободное поле остаётся в форме
//    выше как «Документ / примечание»);
//   «Документы поставки» — список, скачать, приложить PDF/фото, удалить.
// Server component: грузит своё сам, формы — batch-extra-actions.ts.

import { db } from "@/lib/db";
import type { Locale } from "@/lib/i18n/locale";
import specsDict from "@/i18n/specs";
import Alert from "@/components/ui/Alert";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import { formatTashkentDate } from "@/lib/datetime";
import { formatDocSize } from "@/lib/batch-documents";
import { Section } from "@/app/kamen/_ui/ios-blocks";
import { deleteBatchDocument } from "../../batch-extra-actions";
import BatchSupplierForm from "./BatchSupplierForm";
import BatchDocUpload from "./BatchDocUpload";

export interface BatchExtrasFlags {
  docOk: number;
  docDel: boolean;
  docErr: string;
}

export default async function BatchExtras({
  batchId,
  locale,
  flags,
}: {
  batchId: string;
  locale: Locale;
  flags: BatchExtrasFlags;
}) {
  const t = specsDict[locale] ?? specsDict.ru;
  const [batch, suppliers] = await Promise.all([
    db.batch.findUnique({
      where: { id: batchId },
      select: {
        supplierId: true,
        supplierNote: true,
        supplier: { select: { id: true, name: true, isArchived: true } },
        documents: {
          orderBy: { createdAt: "desc" },
          take: 50,
          select: {
            id: true,
            fileName: true,
            mimeType: true,
            sizeBytes: true,
            createdAt: true,
            uploadedBy: { select: { name: true } },
          },
        },
      },
    }),
    db.supplier.findMany({
      where: { isArchived: false },
      orderBy: { name: "asc" },
      take: 2000,
      select: { id: true, name: true },
    }),
  ]);
  if (!batch) return null;
  // Поставщик в архиве всё равно виден у своей партии (в списке выбора — тоже).
  const options =
    batch.supplier && batch.supplier.isArchived
      ? [{ id: batch.supplier.id, name: batch.supplier.name }, ...suppliers]
      : suppliers;
  return (
    <div className="mt-8">
      <Section id="supplier" title={t.picker.sectionTitle}>
        {batch.supplierNote && (
          <p className="mb-3 text-[15px] text-ink-2">
            {t.picker.legacy}: <span className="text-ink">{batch.supplierNote}</span>
          </p>
        )}
        <BatchSupplierForm batchId={batchId} suppliers={options} currentId={batch.supplierId ?? ""} />
      </Section>

      <Section id="docs" title={t.docs.title} flush>
        {(flags.docOk > 0 || flags.docDel || flags.docErr) && (
          <div className="px-4 pt-3">
            {flags.docOk > 0 && <Alert variant="success">{t.docs.added(flags.docOk)}</Alert>}
            {flags.docDel && <Alert variant="success">{t.docs.deleted}</Alert>}
            {flags.docErr && (
              <Alert variant="danger">{t.docs.err[flags.docErr] ?? t.docs.err.failed}</Alert>
            )}
          </div>
        )}
        {batch.documents.length === 0 ? (
          <p className="px-4 py-3 text-[15px] text-ink-2">{t.docs.empty}</p>
        ) : (
          <ul className="divide-y divide-line">
            {batch.documents.map((d) => (
              <li key={d.id} className="flex min-h-11 items-center gap-3 px-4 py-2">
                <a
                  href={`/api/batch-doc/${d.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="min-w-0 flex-1 py-1 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40"
                >
                  <span className="block truncate text-[17px] text-honey-ink">{d.fileName}</span>
                  <span className="tnum block text-[13px] text-ink-2">
                    {[
                      formatTashkentDate(d.createdAt),
                      d.uploadedBy?.name,
                      formatDocSize(d.sizeBytes, { kb: t.docs.kb, mb: t.docs.mb }),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </a>
                <form action={deleteBatchDocument} className="shrink-0">
                  <input type="hidden" name="batchId" value={batchId} />
                  <input type="hidden" name="documentId" value={d.id} />
                  <ConfirmSubmitButton message={t.docs.deleteConfirm} size="sm" variant="ghost" className="text-carnelian">
                    {t.docs.delete}
                  </ConfirmSubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}
        <BatchDocUpload batchId={batchId} />
      </Section>
    </div>
  );
}
