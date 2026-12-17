// п.26 — ИИ-интерьеры камня крупно, с подписью сцены (вместо three.js-3D).
// Серверный компонент: картинки — через /api/photo (как остальные фото камня).
import Link from "next/link";
import { PhotoImg } from "@/components/ui/PhotoGrid";
import type { AiInteriorImage, InteriorSceneKey } from "@/lib/ai-interiors";

export interface InteriorGroup {
  key: string;
  /** Название камня над группой (когда камней несколько). */
  title?: string;
  /** Ссылка с названия — на карточку камня. */
  href?: string;
  code: string;
  images: AiInteriorImage[];
}

export default function AiInteriorGallery({
  groups,
  sceneLabels,
  alt,
}: {
  groups: InteriorGroup[];
  sceneLabels: Record<InteriorSceneKey, string>;
  alt: string;
}) {
  return (
    <div className="flex flex-col gap-8">
      {groups.map((g) => (
        <section key={g.key} aria-label={g.title ?? alt}>
          {g.title && (
            <h2 className="mb-3 text-[20px] font-semibold text-ink">
              {g.href ? (
                <Link href={g.href} className="text-honey-ink">
                  {g.title}
                </Link>
              ) : (
                g.title
              )}
            </h2>
          )}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {g.images.map((img, i) => {
              const label = img.scene ? sceneLabels[img.scene] : null;
              return (
                <figure key={img.id} className="overflow-hidden rounded-card bg-marble">
                  <a
                    href={`/api/photo/${img.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="block aspect-[4/3] bg-stone-100"
                  >
                    <PhotoImg
                      src={`/api/photo/${img.id}`}
                      alt={`${g.title ?? alt} — ${label ?? i + 1}`}
                      code={g.code}
                      loading={i < 2 ? "eager" : "lazy"}
                    />
                  </a>
                  {label && <figcaption className="px-4 py-3 text-[15px] text-ink-2">{label}</figcaption>}
                </figure>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
