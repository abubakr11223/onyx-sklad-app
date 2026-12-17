// п.26 правок — «Показать в интерьере» с карточки /k/<код>: фотореалистичные
// ИИ-интерьеры камня (кухня, ванная, гостиная, ресепшен) вместо three.js-3D.
// Адрес /k/<код>/3d сохранён — старые ссылки не ломаются. Интерьеры делает
// сотрудник кнопкой на карточке камня (фоновая задача), здесь — только показ.
// Публично (как карточка): ни цифр, ни цен — только картинки и названия.
import type { Metadata } from "next";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { findByCode } from "@/lib/stone-code";
import { viewerForRole } from "@/lib/public-card";
import { loadSimilarStones } from "@/lib/catalog";
import { loadAiInteriors, type AiInteriorImage } from "@/lib/ai-interiors";
import {
  PUBLIC_LOCALE_COOKIE,
  htmlLangOf,
  publicDict,
  resolvePublicLocale,
} from "@/lib/public-i18n";
import { interiorSceneLabels } from "@/lib/viewer-labels";
import LocaleSwitch from "@/components/public/LocaleSwitch";
import AiInteriorGallery from "@/components/public/AiInteriorGallery";
import { ListRow, ListSection } from "@/components/ui/List";
import { buttonClass } from "@/components/ui/Button";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "В интерьере — Onyx",
  robots: { index: false, follow: false },
};

export default async function StoneInteriorsPage({ params }: { params: Promise<{ code: string }> }) {
  const [{ code }, user, cookieStore, h] = await Promise.all([
    params,
    getCurrentUser().catch(() => null),
    cookies(),
    headers(),
  ]);
  const viewer = viewerForRole(user?.role);
  const locale =
    viewer === "staff"
      ? await getLocale()
      : resolvePublicLocale({
          cookie: cookieStore.get(PUBLIC_LOCALE_COOKIE)?.value,
          acceptLanguage: h.get("accept-language"),
        });
  const t = publicDict(locale);
  const hit = await findByCode(db, code);
  // Архивный вид клиенту и партнёру не показываем (как карточка /k).
  const st = hit
    ? await db.stoneType.findUnique({
        where: { id: hit.stoneTypeId },
        select: { id: true, name: true, code: true, isArchived: true },
      })
    : null;
  const visible = st && (viewer === "staff" || !st.isArchived) ? st : null;
  const back = hit ? `/k/${hit.code}` : "/katalog";

  let own: AiInteriorImage[] = [];
  let others: { code: string; name: string }[] = [];
  if (visible) {
    // Похожие — те же, что на карточке (правила видимости зрителя), с интерьерами.
    const items = await loadSimilarStones(db, visible.id, { viewer });
    const types = await db.stoneType.findMany({
      where: { code: { in: items.map((i) => i.code) } },
      select: { id: true, code: true, name: true },
    });
    const map = await loadAiInteriors(db, [visible.id, ...types.map((x) => x.id)]);
    own = map.get(visible.id) ?? [];
    const byCode = new Map(types.map((x) => [x.code, x]));
    others = items
      .map((i) => byCode.get(i.code))
      .filter((x): x is NonNullable<typeof x> => !!x && map.has(x.id))
      .map((x) => ({ code: x.code, name: x.name }));
  }

  return (
    <main lang={htmlLangOf(locale)} className="mx-auto w-full max-w-[1200px] px-4 pb-12 pt-4 md:p-6 xl:p-8">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Link href={back} className="inline-flex min-h-11 items-center gap-1 text-[17px] text-honey-ink">
          ‹ {t.back}
        </Link>
        {viewer !== "staff" && <LocaleSwitch locale={locale} back={`/k/${encodeURIComponent(code)}/3d`} t={t} />}
      </div>
      <h1 className="text-display font-bold text-ink [overflow-wrap:anywhere]">{t.show3d}</h1>
      {visible && <p className="mb-4 mt-1 text-[17px] text-ink-2">{visible.name}</p>}
      {own.length === 0 ? (
        <div className="mt-4 rounded-card bg-marble px-6 py-10 text-center">
          <p className="text-[17px] text-ink-2">{visible ? t.interiorsEmpty : t.notFoundBody}</p>
          <Link href={back} className={buttonClass("secondary", "lg", "mt-5")}>
            {t.back}
          </Link>
        </div>
      ) : (
        <AiInteriorGallery
          groups={[{ key: visible!.id, code: visible!.code, images: own }]}
          sceneLabels={interiorSceneLabels(t)}
          alt={visible!.name}
        />
      )}
      {others.length > 0 && (
        <ListSection title={t.interiorsOther} className="mt-8">
          {others.map((o) => (
            <ListRow key={o.code} href={`/k/${o.code}/3d`} title={o.name} />
          ))}
        </ListSection>
      )}
    </main>
  );
}
