"use server";

// Правка №40 — «Собрать»: server actions листа сбора. Возвращают состояние
// (а не redirect): лист остаётся открытым, камера продолжает сканировать.
// Право — то же, что у подтверждения отгрузки (canConfirmShipment: склад,
// зав. складом, владелец); склад видит все отгрузки.

import { db } from "@/lib/db";
import { currentActorId, getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import {
  MAX_COLLECT_SHIPMENTS,
  applyCollectScan,
  loadCollectView,
  setLineCollected,
  type CollectViewShipment,
} from "@/lib/shipment-collect";
import dict from "@/i18n/otgruzki-collect";

export type CollectState = {
  shipments: CollectViewShipment[];
  /** Итог последнего действия (текст уже на языке интерфейса). */
  message: { ok: boolean; text: string } | null;
};

function cleanIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(
      raw
        .filter((x): x is string => typeof x === "string")
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && s.length <= 64),
    ),
  ].slice(0, MAX_COLLECT_SHIPMENTS);
}

async function gate(): Promise<boolean> {
  const caps = await getCapabilities();
  if (!caps.canConfirmShipment) return false;
  return Boolean(await currentActorId());
}

export async function loadCollectAction(shipmentIds: string[]): Promise<CollectState> {
  const locale = await getLocale();
  if (!(await gate())) {
    return { shipments: [], message: { ok: false, text: dict[locale].fail.denied } };
  }
  return { shipments: await loadCollectView(db, cleanIds(shipmentIds), locale), message: null };
}

export async function scanCollectAction(shipmentIds: string[], raw: string): Promise<CollectState> {
  const locale = await getLocale();
  const t = dict[locale];
  if (!(await gate())) return { shipments: [], message: { ok: false, text: t.fail.denied } };
  const ids = cleanIds(shipmentIds);
  let message: CollectState["message"];
  try {
    const res = await applyCollectScan(db, { shipmentIds: ids, raw: String(raw ?? "").slice(0, 300) }, locale);
    if (res.ok) {
      message = { ok: true, text: t.ok(res.title, res.collected, res.target) };
    } else {
      const reason = res.reason === "not_in_shipment" && ids.length > 1 ? "not_in_today" : res.reason;
      message = { ok: false, text: res.title ? `${res.title}: ${t.fail[reason]}` : t.fail[reason] };
    }
  } catch (e) {
    console.error("[collect] scan failed", e);
    message = { ok: false, text: t.fail.failed };
  }
  // Страницу не перерисовываем: иначе каждый скан ждёт перерисовки всех
  // отгрузок и кнопка «висит». Карточки перечитываются при закрытии листа.
  return { shipments: await loadCollectView(db, ids, locale), message };
}

export async function tickCollectAction(
  shipmentIds: string[],
  lineId: string,
  collected: boolean,
): Promise<CollectState> {
  const locale = await getLocale();
  const t = dict[locale];
  if (!(await gate())) return { shipments: [], message: { ok: false, text: t.fail.denied } };
  const ids = cleanIds(shipmentIds);
  let message: CollectState["message"] = null;
  try {
    const done = await setLineCollected(db, {
      shipmentIds: ids,
      lineId: String(lineId ?? ""),
      collected: collected === true,
    });
    if (!done) message = { ok: false, text: t.fail.failed };
  } catch (e) {
    console.error("[collect] tick failed", e);
    message = { ok: false, text: t.fail.failed };
  }
  // Страницу не перерисовываем: иначе каждый скан ждёт перерисовки всех
  // отгрузок и кнопка «висит». Карточки перечитываются при закрытии листа.
  return { shipments: await loadCollectView(db, ids, locale), message };
}
