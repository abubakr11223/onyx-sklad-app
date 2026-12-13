// Офлайн-очередь — какие server actions зовёт /api/offline/replay для форм,
// которые поставил в очередь общий перехват submit (OfflineSubmitGuard).
//
// Здесь ТОЛЬКО ссылки на те же функции, что стоят в формах: права, остатки,
// брони и цены проверяет сам action, повтор ничего «доверенного» с телефона
// не принимает. Квитанцию от двойной записи держит route.ts (по mutationId).
//
// Новая форма → вид в GUARD_KINDS (src/lib/offline/outbox.ts), строка здесь,
// подпись в src/i18n/offline-queue.ts и атрибут data-offline-kind на <form>.
import type { GuardKind } from "@/lib/offline/outbox";
import {
  addLocation,
  moveQty,
  setMinStock,
  setNeedsCheck,
  setPriceHint,
  updateLocation,
  updateSlabLocation,
} from "@/app/kamen/actions";
import { deleteBatchPhoto, uploadBatchPhotos } from "@/app/kamen/batch-photo-actions";
import { writeOffBatch } from "@/app/kamen/write-off-actions";
import { saveTraitsAction } from "@/app/kamen/traits-actions";
import { requestLead } from "@/app/kamen/[id]/lead-actions";
import { addDefect, removeDefect, writeOffUnit } from "@/app/k/unit-actions";
import { convertBatchToSlabs, saveTrackedSlabs } from "@/app/priemka/plity/actions";
import { submitBatchEdit } from "@/app/priemka/edit-actions";
import { setBatchSupplier, uploadBatchDocuments } from "@/app/priemka/batch-extra-actions";
import {
  returnFromShowroomAction,
  sampleFromShowroomAction,
  sellFromShowroomAction,
  sendToShowroomAction,
} from "@/app/shourum/actions";
import { closePhotoRequest, uploadRequestPhoto } from "@/app/fotozapros/actions";
import { requestPhoto } from "@/app/poisk/actions";
import {
  acceptSaleReturnAction,
  toggleShipmentUrgentAction,
  updateShipmentPlanAction,
} from "@/app/otgruzki/actions";
import { cancelReservationAction, createReservation, extendReservationAction } from "@/app/bron/actions";
import { confirmReturnAction, returnSaleAction, returnSalePartialState } from "@/app/prodazha/actions";
import { extendSampleAction, returnSampleAction, sellSampleAction } from "@/app/obraztsy/actions";
import { addDebtPaymentAction, applyClientPaymentAction } from "@/app/dolzhniki/actions";
import { deleteTaskAction, toggleTaskDoneAction } from "@/app/zadachi/actions";
import { completeSiteAction } from "@/app/obekty/actions";
import { advanceLead } from "@/app/zayavki/actions";
import { declineLeadAction } from "@/app/zayavki/bron/actions";
import {
  addToCollectionAction,
  createCollectionAction,
  removeCollectionItemAction,
  setCollectionClosedAction,
} from "@/app/podborki/actions";

/**
 * Начальное состояние для actions вида (prev, formData). Формы начинают с
 * разных форм — здесь объединение их полей: action читает из prev только
 * okSeq (счётчик успехов), остальное ему не нужно.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const PREV: any = { okSeq: 0, error: null, ok: null, at: 0, errors: {}, conflict: null };

type Run = (fd: FormData) => Promise<unknown>;

export const GUARD_ACTIONS: Record<GuardKind, Run> = {
  slabs: (fd) => saveTrackedSlabs(PREV, fd),
  slabsConvert: (fd) => convertBatchToSlabs(fd),
  batchEdit: (fd) => submitBatchEdit(PREV, fd),
  batchSupplier: (fd) => setBatchSupplier(PREV, fd),
  batchDocs: (fd) => uploadBatchDocuments(fd),
  loc: (fd) => updateLocation(fd),
  locAdd: (fd) => addLocation(fd),
  move: (fd) => moveQty(fd),
  slabLoc: (fd) => updateSlabLocation(fd),
  check: (fd) => setNeedsCheck(fd),
  minStock: (fd) => setMinStock(fd),
  priceHint: (fd) => setPriceHint(fd),
  traits: (fd) => saveTraitsAction(fd),
  batchPhoto: (fd) => uploadBatchPhotos(fd),
  batchPhotoDel: (fd) => deleteBatchPhoto(fd),
  writeOff: (fd) => writeOffBatch(PREV, fd),
  defectAdd: (fd) => addDefect(PREV, fd),
  defectDel: (fd) => removeDefect(fd),
  unitWriteOff: (fd) => writeOffUnit(PREV, fd),
  showroomSend: (fd) => sendToShowroomAction(fd),
  showroomReturn: (fd) => returnFromShowroomAction(fd),
  showroomSample: (fd) => sampleFromShowroomAction(fd),
  showroomSell: (fd) => sellFromShowroomAction(PREV, fd),
  photoShot: (fd) => uploadRequestPhoto(fd),
  photoClose: (fd) => closePhotoRequest(fd),
  photoRequest: (fd) => requestPhoto(fd),
  leadRequest: (fd) => requestLead(fd),
  shipReturn: (fd) => acceptSaleReturnAction(fd),
  shipUrgent: (fd) => toggleShipmentUrgentAction(fd),
  shipPlan: (fd) => updateShipmentPlanAction(fd),
  reserve: (fd) => createReservation(PREV, fd),
  reserveExtend: (fd) => extendReservationAction(fd),
  reserveCancel: (fd) => cancelReservationAction(fd),
  saleReturn: (fd) => returnSaleAction(fd),
  saleReturnConfirm: (fd) => confirmReturnAction(fd),
  saleReturnPartial: (fd) => returnSalePartialState(PREV, fd),
  sampleReturn: (fd) => returnSampleAction(fd),
  sampleExtend: (fd) => extendSampleAction(fd),
  sampleSell: (fd) => sellSampleAction(PREV, fd),
  debtPay: (fd) => addDebtPaymentAction(PREV, fd),
  clientPay: (fd) => applyClientPaymentAction(PREV, fd),
  taskToggle: (fd) => toggleTaskDoneAction(fd),
  taskDelete: (fd) => deleteTaskAction(fd),
  siteDone: (fd) => completeSiteAction(fd),
  leadAdvance: (fd) => advanceLead(fd),
  leadDecline: (fd) => declineLeadAction(fd),
  collAdd: (fd) => addToCollectionAction(fd),
  collRemove: (fd) => removeCollectionItemAction(fd),
  collCreate: (fd) => createCollectionAction(fd),
  collClose: (fd) => setCollectionClosedAction(fd),
};
