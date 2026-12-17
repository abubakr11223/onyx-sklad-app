// Правка 47 — «Букматч» с карточки /k/<код>: 16 раскладок из фото камня
// (текстура вида — первой: это ровный скан плиты). Публично, как карточка:
// только фото, без цифр и наличия.
import type { Metadata } from "next";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { findByCode } from "@/lib/stone-code";
import { loadCardFacts, viewerForRole } from "@/lib/public-card";
import { DENY_ALL, capabilitiesForUser } from "@/lib/permissions";
import { loadTexturesForHit } from "@/lib/texture-store";
import { PUBLIC_LOCALE_COOKIE, htmlLangOf, publicDict, resolvePublicLocale } from "@/lib/public-i18n";
import BookMatch, { type BookMatchTexts } from "@/components/public/BookMatch";
import { buttonClass } from "@/components/ui/Button";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Букматч — Onyx",
  robots: { index: false, follow: false },
};

const TEXTS: Record<"ru" | "uz", BookMatchTexts & { empty: string }> = {
  ru: {
    title: "Букматч",
    hint: "Плиты ставятся зеркально друг к другу — получается рисунок. Нажмите на вариант, чтобы увеличить.",
    source: "Фото плиты",
    variant: "вариант",
    schemes: {
      book: "Книжка (2 плиты рядом)",
      bookV: "Книжка (одна над другой)",
      quad: "Квадро (4 плиты)",
      slip: "Подряд (без отражения)",
    },
    empty: "У этого камня пока нет фото — букматч покажем, когда фото появится.",
  },
  uz: {
    title: "Bukmatch",
    hint: "Plitalar bir-biriga ko‘zgudek qo‘yiladi — naqsh hosil bo‘ladi. Kattalashtirish uchun variantni bosing.",
    source: "Plita surati",
    variant: "variant",
    schemes: {
      book: "Kitob (2 plita yonma-yon)",
      bookV: "Kitob (biri ustida biri)",
      quad: "Kvadro (4 plita)",
      slip: "Ketma-ket (ko‘zgusiz)",
    },
    empty: "Bu toshning hozircha surati yo‘q.",
  },
};

export default async function BookMatchPage({ params }: { params: Promise<{ code: string }> }) {
  const [{ code }, user, cookieStore, h] = await Promise.all([
    params,
    getCurrentUser().catch(() => null),
    cookies(),
    headers(),
  ]);
  const viewer = viewerForRole(user?.role);
  const caps = user ? capabilitiesForUser(user) : DENY_ALL;
  const locale =
    viewer === "staff"
      ? await getLocale()
      : resolvePublicLocale({
          cookie: cookieStore.get(PUBLIC_LOCALE_COOKIE)?.value,
          acceptLanguage: h.get("accept-language"),
        });
  const t = publicDict(locale);
  const bt = TEXTS[locale === "uz" ? "uz" : "ru"];
  const hit = await findByCode(db, code);
  const back = hit ? `/k/${hit.code}` : "/katalog";

  const images: string[] = [];
  if (hit) {
    const [tex, facts] = await Promise.all([
      loadTexturesForHit(db, hit).catch(() => []),
      loadCardFacts(db, hit, { viewer, caps, actorId: user?.id ?? null, locale }),
    ]);
    for (const s of tex) images.push(s.previewUrl);
    for (const id of facts?.photoIds ?? []) images.push(`/api/photo/${id}`);
  }
  const unique = [...new Set(images)].slice(0, 12);

  return (
    <main lang={htmlLangOf(locale)} className="mx-auto w-full max-w-[1200px] px-4 pb-12 pt-4 md:p-6 xl:p-8">
      <div className="mb-3">
        <Link href={back} className="inline-flex min-h-11 items-center gap-1 text-[17px] text-honey-ink">
          ‹ {t.back}
        </Link>
      </div>
      <h1 className="mb-4 text-display font-bold text-ink">{bt.title}</h1>
      {unique.length === 0 ? (
        <div className="rounded-card bg-marble px-6 py-10 text-center">
          <p className="text-[17px] text-ink-2">{hit ? bt.empty : t.notFoundBody}</p>
          <Link href={back} className={buttonClass("secondary", "lg", "mt-5")}>
            {t.back}
          </Link>
        </div>
      ) : (
        <BookMatch images={unique} t={bt} />
      )}
    </main>
  );
}
