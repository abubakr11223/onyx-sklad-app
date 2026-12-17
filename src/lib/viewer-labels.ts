// Подписи сцен ИИ-интерьеров из публичного словаря (ru / uz). п.26: three.js-3D
// заменён ИИ-интерьерами; uniqueByTexture остался для списков текстур.
import type { PublicDict } from "./public-i18n";
import type { InteriorSceneKey } from "./ai-interiors";

export function interiorSceneLabels(t: PublicDict): Record<InteriorSceneKey, string> {
  return {
    kitchen: t.sceneKitchen,
    bathroom: t.sceneBathroom,
    living: t.sceneLiving,
    reception: t.sceneReception,
  };
}

/** Камни без повторов текстуры, в исходном порядке. */
export function uniqueByTexture<T extends { textureId: string }>(list: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const s of list) {
    if (seen.has(s.textureId)) continue;
    seen.add(s.textureId);
    out.push(s);
  }
  return out;
}
