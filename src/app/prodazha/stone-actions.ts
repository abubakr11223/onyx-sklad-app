"use server";

// Единый выбор камня в продаже и выдаче образца: вид выбран в StonePicker —
// подгружаем цели продажи ТОЛЬКО этого вида (плиты, куски, партии, узоры) тем
// же loadSaleCatalog, что раньше грузил весь каталог. Гейт — canSell.
import { getCapabilities, currentActorId } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { loadSaleCatalog } from "./sale-catalog";
import type { StoneTypeGroup } from "./SaleForm";

export async function loadSaleStone(stoneTypeId: string): Promise<StoneTypeGroup | null> {
  const caps = await getCapabilities();
  if (!caps.canSell) return null;
  const id = String(stoneTypeId ?? "").slice(0, 64);
  if (!id) return null;
  const [actorId, locale] = await Promise.all([currentActorId(), getLocale()]);
  const catalog = await loadSaleCatalog({
    caps,
    actorId,
    locale,
    catalogQ: "",
    now: new Date(),
    stoneTypeIds: [id],
    keepEmpty: true,
  });
  return catalog.stoneTypes[0] ?? null;
}
