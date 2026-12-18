// ТЗ №20 J (§11.3) / п.26 правок — режим шоу-рума для планшета: камни, которые
// сейчас стоят в «Шоу-руме», в фотореалистичных ИИ-интерьерах (вместо
// three.js-3D). Адрес /showroom-3d сохранён. Без входа.
//
// Наружу уходят только картинки и названия камней: ни локаций, ни
// сотрудников, ни остатков из «Шоу-рума» здесь нет.
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { db } from "@/lib/db";
import { loadAiInteriors } from "@/lib/ai-interiors";
import {
  PUBLIC_LOCALE_COOKIE,
  htmlLangOf,
  publicDict,
  resolvePublicLocale,
} from "@/lib/public-i18n";
import { interiorSceneLabels } from "@/lib/viewer-labels";
import AiInteriorGallery, { type InteriorGroup } from "@/components/public/AiInteriorGallery";
import Link from "next/link";
import PublicShell from "@/components/public/PublicShell";
import { buttonClass } from "@/components/ui/Button";
import { getCurrentUser } from "@/lib/session";
import { capabilitiesForUser } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const [cookieStore, h] = await Promise.all([cookies(), headers()]);
  const locale = resolvePublicLocale({
    cookie: cookieStore.get(PUBLIC_LOCALE_COOKIE)?.value,
    acceptLanguage: h.get("accept-language"),
  });
  return {
    title: publicDict(locale).showroom3dMetaTitle,
    robots: { index: false, follow: false },
  };
}

const MAX_UNITS = 100;

async function showroomGroups(): Promise<InteriorGroup[]> {
  const rows = await db.showroomPlacement.findMany({
    where: { closedAt: null },
    orderBy: [{ sentAt: "desc" }, { id: "desc" }],
    take: MAX_UNITS,
    select: {
      slab: { select: { status: true, stoneTypeId: true } },
      piece: { select: { status: true, stoneTypeId: true } },
    },
  });
  const typeIds: string[] = [];
  for (const r of rows) {
    const u = r.slab ?? r.piece;
    if (u && u.status === "SHOWROOM" && !typeIds.includes(u.stoneTypeId)) typeIds.push(u.stoneTypeId);
  }
  const [map, types] = await Promise.all([
    loadAiInteriors(db, typeIds),
    db.stoneType.findMany({
      where: { id: { in: typeIds }, isArchived: false },
      select: { id: true, code: true, name: true },
    }),
  ]);
  const byId = new Map(types.map((x) => [x.id, x]));
  const out: InteriorGroup[] = [];
  for (const id of typeIds) {
    const s = byId.get(id);
    const images = map.get(id);
    if (s && images) out.push({ key: id, title: s.name, code: s.code, images });
  }
  return out;
}

export default async function ShowroomInteriorsPage() {
  const [cookieStore, h] = await Promise.all([cookies(), headers()]);
  const locale = resolvePublicLocale({
    cookie: cookieStore.get(PUBLIC_LOCALE_COOKIE)?.value,
    acceptLanguage: h.get("accept-language"),
  });
  const t = publicDict(locale);
  const [groups, user] = await Promise.all([showroomGroups(), getCurrentUser().catch(() => null)]);
  // Q1 — выход назад: сотрудник — в «Шоу-рум» (оттуда открывают этот режим),
  // гость на планшете — в публичный каталог.
  const back = { href: user && capabilitiesForUser(user).canSeeShowroom ? "/shourum" : "/katalog", label: t.back };

  // Гость — витрина PublicShell; сотрудник (режим планшета) — как было.
  if (!user) {
    return (
      <PublicShell locale={locale} back="/showroom-3d" t={t} current="showroom">
        <main lang={htmlLangOf(locale)} className="mx-auto w-full max-w-[1360px] px-5 pb-8 pt-10 md:px-10 md:pt-16">
          <p className="pub-eyebrow">{t.navShowroom3d}</p>
          <h1 className="mb-10 mt-3 font-display text-[44px] font-medium leading-[1.02] text-ink md:mb-14 md:text-[64px]">
            {t.showroom3dTitle}
          </h1>
          {groups.length === 0 ? (
            <div className="border-y border-line py-16 text-center">
              <p className="font-display text-[24px] text-ink-2">{t.interiorsEmpty}</p>
              <Link
                href="/katalog"
                className="mt-6 inline-flex min-h-11 items-center gap-2 text-[12px] font-medium uppercase tracking-[0.22em] text-honey-ink transition-colors hover:text-ink"
              >
                {t.catalogLink} <span aria-hidden>→</span>
              </Link>
            </div>
          ) : (
            <AiInteriorGallery groups={groups} sceneLabels={interiorSceneLabels(t)} alt={t.interiorTitle} />
          )}
        </main>
      </PublicShell>
    );
  }

  return (
    <main lang={htmlLangOf(locale)} className="min-h-[100dvh] bg-travertine">
      {groups.length === 0 ? (
        <div className="flex min-h-[100dvh] items-center justify-center p-8 text-center">
          <div>
            <h1 className="text-display font-bold text-ink">{t.showroom3dTitle}</h1>
            <p className="mt-2 text-[17px] text-ink-2">{t.interiorsEmpty}</p>
            <Link href={back.href} className={buttonClass("secondary", "lg", "mt-5")}>
              {back.label}
            </Link>
          </div>
        </div>
      ) : (
        <div className="mx-auto w-full max-w-[1400px] px-4 pb-12 pt-4 md:p-6 xl:p-8">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-display font-bold text-ink">{t.showroom3dTitle}</h1>
            <Link href={back.href} className={buttonClass("secondary", "lg")}>
              {back.label}
            </Link>
          </div>
          <AiInteriorGallery groups={groups} sceneLabels={interiorSceneLabels(t)} alt={t.interiorTitle} />
        </div>
      )}
    </main>
  );
}
