"use server";

// Тендер ТЗ §4.3.1 (T-21) — со страницы правки партии:
//   • setBatchSupplier — поставщик партии (из справочника или «+ новый»);
//   • uploadBatchDocuments / deleteBatchDocument — документы поставки.
// Право — как у правки партии (canManageWarehouse), сервер проверяет сам.
// Изменение + AuditLog (SUPPLIER_EDIT / BATCH_DOCUMENT) — одной транзакцией;
// файл кладётся в хранилище ДО транзакции (запись файла не транзакционна).

import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { currentActorId, getCapabilities } from "@/lib/session";
import { parseSupplierChoice, resolveSupplierChoice } from "@/lib/suppliers";
import {
  BATCH_DOC_MAX_FILES,
  batchDocStoragePath,
  safeDocFileName,
  validateBatchDocument,
} from "@/lib/batch-documents";
import { putStorageFile } from "@/lib/storage/photo-storage";
import { formError, formOk, type ActionFormState } from "@/lib/action-form-state";

function editHref(batchId: string, query: string, hash: string): string {
  const safe = batchId.replace(/[^A-Za-z0-9_-]/g, "");
  return `/priemka/edit/${safe}?${query}#${hash}`;
}

/** Поставщик партии (useActionState): ошибка — у поля выбора, выбор не теряется. */
export async function setBatchSupplier(_prev: ActionFormState, formData: FormData): Promise<ActionFormState> {
  const batchId = String(formData.get("batchId") ?? "").trim();
  const caps = await getCapabilities();
  if (!caps.canManageWarehouse) return formError("denied");

  const choice = parseSupplierChoice(
    String(formData.get("supplierId") ?? ""),
    String(formData.get("newSupplierName") ?? ""),
  );
  if (!choice.ok) return formError("name");

  const batch = batchId
    ? await db.batch.findUnique({
        where: { id: batchId },
        select: { id: true, supplierId: true, supplier: { select: { name: true } }, stoneType: { select: { name: true } } },
      })
    : null;
  if (!batch) return formError("notfound");

  const actorId = await currentActorId();
  let result: "gone" | "same" | "ok";
  try {
    result = await db.$transaction(async (tx) => {
      const sup = await resolveSupplierChoice(tx, choice.value);
      if (sup === null) return "gone" as const;
      const supplierId = sup?.id ?? null;
      if (supplierId === batch.supplierId) return "same" as const;
      const to = supplierId
        ? await tx.supplier.findUnique({ where: { id: supplierId }, select: { name: true } })
        : null;
      await tx.batch.update({ where: { id: batch.id }, data: { supplierId } });
      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: "SUPPLIER_EDIT",
          entityType: "Batch",
          entityId: batch.id,
          payload: {
            kind: "batch.supplier",
            stoneName: batch.stoneType.name,
            name: to?.name ?? null,
            from: batch.supplier?.name ?? null,
            to: to?.name ?? null,
            supplierId,
            created: sup?.created ?? false,
          },
        },
      });
      return "ok" as const;
    });
  } catch (e) {
    console.error("[priemka] batch supplier:", e);
    return formError("failed");
  }
  if (result === "gone") return formError("gone");

  revalidatePath(`/priemka/edit/${batch.id}`);
  return formOk("saved");
}

export async function uploadBatchDocuments(formData: FormData): Promise<void> {
  const batchId = String(formData.get("batchId") ?? "").trim();
  const back = (q: string) => editHref(batchId, q, "docs");
  const caps = await getCapabilities();
  if (!caps.canManageWarehouse) redirect(back("docErr=denied"));
  const actorId = await currentActorId();
  // BatchDocument.uploadedById NOT NULL — без автора документ не записать.
  if (!actorId) redirect(back("docErr=denied"));

  const files = formData
    .getAll("files")
    .filter((f): f is File => typeof f === "object" && f !== null && "size" in f && f.size > 0);
  if (files.length === 0) redirect(back("docErr=empty"));
  if (files.length > BATCH_DOC_MAX_FILES) redirect(back("docErr=tooMany"));

  // Сначала проверяем ВСЕ файлы: один плохой — ничего не грузим.
  const checked = files.map((f) => ({ file: f, v: validateBatchDocument(f) }));
  const bad = checked.find((c) => !c.v.ok);
  if (bad && !bad.v.ok) redirect(back(`docErr=${bad.v.error}`));

  const batch = batchId
    ? await db.batch.findUnique({
        where: { id: batchId },
        select: { id: true, stoneType: { select: { name: true } } },
      })
    : null;
  if (!batch) redirect(back("docErr=notfound"));

  const stored: Array<{ url: string; fileName: string; mimeType: string; sizeBytes: number }> = [];
  try {
    for (const { file, v } of checked) {
      if (!v.ok) continue;
      const bytes = Buffer.from(await file.arrayBuffer());
      const path = batchDocStoragePath(batch.id, v.ext, Date.now(), randomBytes(8).toString("hex"));
      const put = await putStorageFile({ path, bytes, contentType: v.mimeType });
      stored.push({
        url: put.storageKey,
        fileName: safeDocFileName(file.name, v.ext),
        mimeType: v.mimeType,
        sizeBytes: file.size,
      });
    }
  } catch (err) {
    console.error("[priemka] batch document put:", err);
    redirect(back("docErr=failed"));
  }

  await db.$transaction(async (tx) => {
    for (const d of stored) {
      const doc = await tx.batchDocument.create({
        data: { batchId: batch.id, uploadedById: actorId, ...d },
        select: { id: true },
      });
      await tx.auditLog.create({
        data: {
          userId: actorId,
          action: "BATCH_DOCUMENT",
          entityType: "Batch",
          entityId: batch.id,
          payload: {
            kind: "batch.document.add",
            stoneName: batch.stoneType.name,
            documentId: doc.id,
            fileName: d.fileName,
            mimeType: d.mimeType,
            sizeBytes: d.sizeBytes,
          },
        },
      });
    }
  });

  revalidatePath(`/priemka/edit/${batch.id}`);
  redirect(back(`docOk=${stored.length}`));
}

export async function deleteBatchDocument(formData: FormData): Promise<void> {
  const batchId = String(formData.get("batchId") ?? "").trim();
  const back = (q: string) => editHref(batchId, q, "docs");
  const caps = await getCapabilities();
  if (!caps.canManageWarehouse) redirect(back("docErr=denied"));
  const id = String(formData.get("documentId") ?? "").trim();
  const doc = id
    ? await db.batchDocument.findUnique({
        where: { id },
        select: { id: true, batchId: true, fileName: true, batch: { select: { stoneType: { select: { name: true } } } } },
      })
    : null;
  if (!doc || doc.batchId !== batchId) redirect(back("docErr=notfound"));
  const actorId = await currentActorId();
  await db.$transaction(async (tx) => {
    await tx.batchDocument.delete({ where: { id: doc.id } });
    await tx.auditLog.create({
      data: {
        userId: actorId,
        action: "BATCH_DOCUMENT",
        entityType: "Batch",
        entityId: doc.batchId,
        payload: {
          kind: "batch.document.delete",
          stoneName: doc.batch.stoneType.name,
          documentId: doc.id,
          fileName: doc.fileName,
        },
      },
    });
  });
  revalidatePath(`/priemka/edit/${doc.batchId}`);
  redirect(back("docDel=1"));
}
