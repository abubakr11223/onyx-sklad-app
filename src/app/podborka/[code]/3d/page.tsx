// п.26 правок — ИИ-интерьеры камней подборки (вместо three.js-3D). Адрес
// /podborka/<код>/3d сохранён. Закрытая подборка — та же заглушка, что и /podborka.
import type { Metadata } from "next";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { db } from "@/lib/db";
import { collectionPath, normalizeCollectionCode } from "@/lib/collections";
import { loadAiInteriors } from "@/lib/ai-interiors";
import {
  PUBLIC_LOCALE_COOKIE,
  htmlLangOf,
  publicDict,
  resolvePublicLocale,
} from "@/lib/public-i18n";
import { interiorSceneLabels } from "@/lib/viewer-labels";
import AiInteriorGallery, { type InteriorGroup } from "@/components/public/AiInteriorGallery";
import { buttonClass } from "@/components/ui/Button";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "В интерьере — Onyx",
  robots: { index: false, follow: false },
};

export default async function CollectionInteriorsPage({ params }: { params: Promise<{ code: string }> }) {
  const [{ code: raw }, cookieStore, h] = await Promise.all([params, cookies(), headers()]);
  const locale = resolvePublicLocale({
    cookie: cookieStore.get(PUBLIC_LOCALE_COOKIE)?.value,
    acceptLanguage: h.get("accept-language"),
  });
  const t = publicDict(locale);
  const code = normalizeCollectionCode(raw);
  const c = code
    ? await db.collection.findUnique({
        where: { code },
        select: {
          code: true,
          closedAt: true,
          items: {
            orderBy: [{ sort: "asc" }, { createdAt: "asc" }],
            select: { stoneType: { select: { id: true, code: true, name: true } } },
          },
        },
      })
    : null;
  const back = c ? collectionPath(c.code) : "/katalog";

  let body: React.ReactNode;
  if (!c || c.closedAt) {
    body = (
      <div className="rounded-card bg-marble px-6 py-10 text-center">
        <h2 className="text-[20px] font-semibold text-ink">
          {!c ? t.collectionNotFoundTitle : t.collectionClosedTitle}
        </h2>
        <p className="mt-2 text-[17px] text-ink-2">
          {!c ? t.collectionNotFoundBody : t.collectionClosedBody}
        </p>
      </div>
    );
  } else {
    const map = await loadAiInteriors(db, c.items.map((i) => i.stoneType.id));
    const seen = new Set<string>();
    const groups: InteriorGroup[] = [];
    for (const { stoneType: s } of c.items) {
      const images = map.get(s.id);
      if (!images || seen.has(s.id)) continue;
      seen.add(s.id);
      groups.push({ key: s.id, title: s.name, href: `/k/${s.code}`, code: s.code, images });
    }
    body =
      groups.length === 0 ? (
        <div className="rounded-card bg-marble px-6 py-10 text-center">
          <p className="text-[17px] text-ink-2">{t.interiorsEmpty}</p>
          <Link href={back} className={buttonClass("secondary", "lg", "mt-5")}>
            {t.back}
          </Link>
        </div>
      ) : (
        <AiInteriorGallery groups={groups} sceneLabels={interiorSceneLabels(t)} alt={t.interiorTitle} />
      );
  }

  return (
    <main lang={htmlLangOf(locale)} className="mx-auto w-full max-w-[1200px] px-4 pb-12 pt-4 md:p-6 xl:p-8">
      <Link href={back} className="inline-flex min-h-11 items-center gap-1 text-[17px] text-honey-ink">
        ‹ {t.back}
      </Link>
      <h1 className="mb-4 mt-2 text-display font-bold text-ink">{t.show3d}</h1>
      {body}
    </main>
  );
}
