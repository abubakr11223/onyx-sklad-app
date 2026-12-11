"use server";

// T-17 — плиты поштучной партии: массовая правка (размер, толщина, место) и
// «Перевести в поштучный учёт». Запись — src/lib/slab-units.ts и
// src/lib/slab-tracking.ts (batch-lock, AuditLog в той же транзакции).
// Гейты — на сервере, первым делом: правка — склад (canManageWarehouse),
// перевод — владелец / зав. складом (canEditBatchQuantity).

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { currentActorId, getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { allOf, strOf } from "@/lib/form";
import { findUnknownLocations } from "@/lib/warehouse-grid";
import common from "@/i18n/common";
import slabsDict from "@/i18n/slabs";
import {
  parseSlabEditRows,
  SlabUnitError,
  updateTrackedSlabsInTx,
  type SlabEditRowRaw,
} from "@/lib/slab-units";
import { SlabTrackingError, trackBatchSlabsInTx } from "@/lib/slab-tracking";

export interface SlabsBulkState {
  errors: Record<string, string>;
  /** Сколько плит сохранено последним успешным вызовом (null — ещё не сохраняли). */
  saved: number | null;
}

export async function saveTrackedSlabs(
  _prev: SlabsBulkState,
  formData: FormData,
): Promise<SlabsBulkState> {
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const t = slabsDict[locale];
  if (!caps.canManageWarehouse) return { errors: { form: t.err.denied }, saved: null };

  const str = strOf(formData);
  const all = allOf(formData);
  const batchId = str("batchId");
  const ids = all("slabId");
  if (!batchId) return { errors: { form: t.err.stale }, saved: null };
  const len = all("lengthMm");
  const wid = all("widthMm");
  const th = all("thicknessMm");
  const blocks = all("block");
  const landmarks = all("landmark");
  const raw: SlabEditRowRaw[] = ids.map((slabId, i) => ({
    slabId,
    lengthMm: len[i] ?? "",
    widthMm: wid[i] ?? "",
    thicknessMm: th[i] ?? "",
    block: blocks[i] ?? "",
    landmark: landmarks[i] ?? "",
  }));
  const parsed = parseSlabEditRows(raw, locale);
  if (!parsed.ok) return { errors: { form: t.err.failed, ...parsed.errors }, saved: null };

  // ТЗ №17 §6 — место только из карты склада (как приёмка и перенос).
  const unknown = await findUnknownLocations(parsed.rows);
  if (unknown.length > 0) {
    const c = common[locale];
    const errors: Record<string, string> = { form: t.err.failed };
    for (const u of unknown) {
      if (u.reason === "block") errors[`row-${u.index}-block`] = c.locGridNoBlock(u.block);
      else errors[`row-${u.index}-landmark`] = c.locGridNoLandmark(u.block, u.landmark);
    }
    return { errors, saved: null };
  }

  const actorId = await currentActorId();
  try {
    const r = await db.$transaction(
      (tx) => updateTrackedSlabsInTx(tx, { batchId, rows: parsed.rows, actorId, locale }),
      { timeout: 30_000, maxWait: 10_000 },
    );
    revalidatePath(`/priemka/plity/${batchId}`);
    return { errors: {}, saved: r.changed };
  } catch (e) {
    if (e instanceof SlabUnitError) return { errors: { form: e.message }, saved: null };
    throw e;
  }
}

/** «Перевести в поштучный учёт» — владелец / зав. складом. */
export async function convertBatchToSlabs(formData: FormData): Promise<void> {
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const t = slabsDict[locale];
  const batchId = String(formData.get("batchId") ?? "").trim();
  const back = `/priemka/plity/${encodeURIComponent(batchId)}`;
  if (!caps.canEditBatchQuantity) {
    redirect(`${back}?convErr=${encodeURIComponent(t.err.deniedLead)}`);
  }
  if (!batchId) redirect(`/priemka?err=${encodeURIComponent(t.err.batchNotFound)}`);
  const actorId = await currentActorId();
  let created = 0;
  try {
    const r = await db.$transaction(
      (tx) => trackBatchSlabsInTx(tx, { batchId, actorId, source: "CONVERT", locale }),
      { timeout: 60_000, maxWait: 10_000 },
    );
    created = r.created;
  } catch (e) {
    if (e instanceof SlabTrackingError) {
      redirect(`${back}?convErr=${encodeURIComponent(e.message)}`);
    }
    throw e;
  }
  revalidatePath(back);
  redirect(`${back}?conv=${created}`);
}
