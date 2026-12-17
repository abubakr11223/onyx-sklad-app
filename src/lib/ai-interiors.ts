// п.26 — чтение ИИ-интерьеров (Photo INTERIOR_AI) для показа дизайнеру,
// в подборке и в шоу-руме вместо three.js-3D. Без зависимостей от модели:
// сцена берётся из пути в хранилище (`interiors/<вид>/<сцена>-<время>.<ext>`).
// Наружу — только id фото и сцена: ни остатков, ни цен.
import type { PrismaClient } from "@prisma/client";

/** Порядок сцен на странице (совпадает с INTERIOR_SCENES в interior-ai.ts). */
export const INTERIOR_SCENE_KEYS = ["kitchen", "bathroom", "living", "reception"] as const;
export type InteriorSceneKey = (typeof INTERIOR_SCENE_KEYS)[number];

export interface AiInteriorImage {
  id: string;
  scene: InteriorSceneKey | null;
}

export function interiorSceneOf(storageKey: string): InteriorSceneKey | null {
  const m = /interiors\/[^/]+\/([a-z]+)-\d+/.exec(storageKey);
  if (!m) return null;
  return (INTERIOR_SCENE_KEYS as readonly string[]).includes(m[1]) ? (m[1] as InteriorSceneKey) : null;
}

function sceneRank(s: InteriorSceneKey | null): number {
  return s === null ? INTERIOR_SCENE_KEYS.length : INTERIOR_SCENE_KEYS.indexOf(s);
}

/** Сортировка: по порядку сцен, неизвестные — в конце (порядок создания сохраняется). */
export function sortInteriors(list: readonly AiInteriorImage[]): AiInteriorImage[] {
  return list
    .map((x, i) => ({ x, i }))
    .sort((a, b) => sceneRank(a.x.scene) - sceneRank(b.x.scene) || a.i - b.i)
    .map((r) => r.x);
}

type Db = Pick<PrismaClient, "photo">;

/** ИИ-интерьеры по видам (вид без интерьеров в карту не попадает). */
export async function loadAiInteriors(
  db: Db,
  stoneTypeIds: readonly string[],
): Promise<Map<string, AiInteriorImage[]>> {
  const out = new Map<string, AiInteriorImage[]>();
  const ids = [...new Set(stoneTypeIds)];
  if (ids.length === 0) return out;
  const rows = await db.photo.findMany({
    where: { stoneTypeId: { in: ids }, kind: "INTERIOR_AI" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, stoneTypeId: true, storageKey: true },
  });
  for (const r of rows) {
    if (!r.stoneTypeId) continue;
    const list = out.get(r.stoneTypeId) ?? [];
    list.push({ id: r.id, scene: interiorSceneOf(r.storageKey) });
    out.set(r.stoneTypeId, list);
  }
  for (const [k, v] of out) out.set(k, sortInteriors(v));
  return out;
}
