// ТЗ №20 J (§11.3) — 3D-просмотр камней подборки (переключение без
// перезагрузки). Закрытая подборка — та же заглушка, что и /podborka.
import type { Metadata } from "next";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { db } from "@/lib/db";
import { collectionPath, normalizeCollectionCode } from "@/lib/collections";
import { loadTexturesForTypes } from "@/lib/texture-store";
import {
  PUBLIC_LOCALE_COOKIE,
  htmlLangOf,
  publicDict,
  resolvePublicLocale,
} from "@/lib/public-i18n";
import { uniqueByTexture, viewerLabels } from "@/lib/viewer-labels";
import StoneViewer3D from "@/components/three/StoneViewer3D";
import { buttonClass } from "@/components/ui/Button";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "3D — Onyx",
  robots: { index: false, follow: false },
};

export default async function Collection3DPage({ params }: { params: Promise<{ code: string }> }) {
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
            select: { stoneTypeId: true },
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
    const tex = await loadTexturesForTypes(db, c.items.map((i) => i.stoneTypeId));
    const stones = uniqueByTexture(
      c.items.map((i) => tex.get(i.stoneTypeId)).filter((s) => s !== undefined),
    );
    body =
      stones.length === 0 ? (
        <div className="rounded-card bg-marble px-6 py-10 text-center">
          <p className="text-[17px] text-ink-2">{t.scene3dEmpty}</p>
          <Link href={back} className={buttonClass("secondary", "lg", "mt-5")}>
            {t.back}
          </Link>
        </div>
      ) : (
        <StoneViewer3D stones={stones} labels={viewerLabels(t)} />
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
