// ТЗ №20 I (§10.3) — публичная подборка /podborka/<код>.
//
// Права клиента без входа (таблица 9.1) для ВСЕХ, кто открыл ссылку, — даже
// для сотрудника: это страница «как видит клиент» (управление подборкой —
// /podborki/<id>). Камни — плитками каталога (вид «client»: без цифр, локаций,
// цен, клиентов, менеджеров), комментарий менеджера, «Нравится» и заявка на
// конкретный камень (поток H, источник «QR / каталог», в заявке — подборка).
//
// Закрытая подборка: только «Подборка закрыта, свяжитесь с менеджером».
// Вне login-gate (gated-request /podborka/), noindex — metadata + X-Robots-Tag.
import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { cookies, headers } from "next/headers";
import { db } from "@/lib/db";
import { collectionPath, loadPublicCollection } from "@/lib/collections";
import { loadAiInteriors } from "@/lib/ai-interiors";

import {
  PUBLIC_LOCALE_COOKIE,
  htmlLangOf,
  publicDict,
  resolvePublicLocale,
  type PublicDict,
} from "@/lib/public-i18n";
import { toggleLikeAction } from "@/app/k/actions";
import CardLeadForm from "@/app/k/[code]/CardLeadForm";
import LocaleSwitch from "@/components/public/LocaleSwitch";
import PublicShell from "@/components/public/PublicShell";
import { getCurrentUser } from "@/lib/session";
import ShareButtons from "@/components/public/ShareButtons";
import StoneTile from "@/components/public/StoneTile";
import { buttonClass } from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import PhotoGrid from "@/components/ui/PhotoGrid";
import { ListRow, ListSection } from "@/components/ui/List";
import { DisclosureChevron, summaryClass } from "@/components/ui/Icons";
import PendingSubmit from "@/app/_components/PendingSubmit";

async function typeIdsByCodes(codes: string[]): Promise<string[]> {
  if (codes.length === 0) return [];
  const rows = await db.stoneType.findMany({ where: { code: { in: codes } }, select: { id: true } });
  return rows.map((r) => r.id);
}

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const [cookieStore, h] = await Promise.all([cookies(), headers()]);
  const locale = resolvePublicLocale({
    cookie: cookieStore.get(PUBLIC_LOCALE_COOKIE)?.value,
    acceptLanguage: h.get("accept-language"),
  });
  return {
    title: publicDict(locale).collectionMetaTitle,
    robots: { index: false, follow: false },
  };
}

function leadTexts(t: PublicDict) {
  return {
    name: t.name,
    phone: t.phone,
    comment: t.comment,
    commentPlaceholder: t.commentPlaceholder,
    submit: t.submit,
    sending: t.sending,
    leadOk: t.leadOk,
    errName: t.errName,
    errPhone: t.errPhone,
    errPhoneInvalid: t.errPhoneInvalid,
    errDuplicate: t.errDuplicate,
    errRate: t.errRate,
    errFailed: t.errFailed,
  };
}

export default async function PublicCollectionPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const [{ code }, cookieStore, h, user] = await Promise.all([
    params,
    cookies(),
    headers(),
    getCurrentUser().catch(() => null),
  ]);
  // Гость — витрина PublicShell (шапка с языком); вошедший — как было.
  const guest = !user;
  const shell = (node: ReactNode) =>
    guest ? (
      <PublicShell locale={locale} back={back} t={t}>
        {node}
      </PublicShell>
    ) : (
      node
    );
  const locale = resolvePublicLocale({
    cookie: cookieStore.get(PUBLIC_LOCALE_COOKIE)?.value,
    acceptLanguage: h.get("accept-language"),
  });
  const t = publicDict(locale);
  const data = await loadPublicCollection(db, code);
  const back = data.status === "notfound" ? "/katalog" : collectionPath(data.code);

  const top = guest ? (
    <p className="pub-eyebrow mb-4">{t.collectionEyebrow}</p>
  ) : (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <p className="text-[15px] font-medium text-ink-2">{t.collectionEyebrow}</p>
      <LocaleSwitch locale={locale} back={back} t={t} />
    </div>
  );

  if (data.status !== "open") {
    const notFound = data.status === "notfound";
    return shell(
      <main
        lang={htmlLangOf(locale)}
        className={
          guest
            ? "mx-auto w-full max-w-[760px] px-5 pb-8 pt-10 md:pt-16"
            : "mx-auto w-full max-w-[760px] px-4 pb-12 pt-4 md:p-6 xl:p-8"
        }
      >
        {top}
        <EmptyState
          title={notFound ? t.collectionNotFoundTitle : t.collectionClosedTitle}
          action={
            <Link href="/katalog" className={buttonClass("secondary", "lg")}>
              {t.catalogLink}
            </Link>
          }
        >
          {!notFound && <span className="block">«{data.title}»</span>}
          {notFound ? t.collectionNotFoundBody : t.collectionClosedBody}
        </EmptyState>
      </main>
    );
  }

  const path = collectionPath(data.code);
  // п.26 — «Показать в интерьере», если хоть у одного камня есть ИИ-интерьеры.
  const has3d =
    (await loadAiInteriors(db, await typeIdsByCodes(data.items.map((i) => i.stone.code)))).size > 0;
  return shell(
    <main
      lang={htmlLangOf(locale)}
      className={
        guest
          ? "mx-auto w-full max-w-[1360px] px-5 pb-8 pt-10 md:px-10 md:pt-16"
          : "mx-auto w-full max-w-[1200px] px-4 pb-12 pt-4 md:p-6 xl:p-8"
      }
    >
      {top}
      <header className={guest ? "mb-12" : "mb-5"}>
        <h1
          className={
            guest
              ? "font-display text-[44px] font-medium leading-[1.02] text-ink [overflow-wrap:anywhere] md:text-[64px]"
              : "text-display font-bold text-ink [overflow-wrap:anywhere]"
          }
        >
          {data.title}
        </h1>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          {has3d && (
            <Link href={`${path}/3d`} className={buttonClass("primary", "md", "w-full sm:w-auto")}>
              {t.show3d}
            </Link>
          )}
          <ShareButtons
            path={path}
            title={data.title}
            t={{ copyLink: t.copyLink, linkCopied: t.linkCopied, share: t.share }}
          />
        </div>
      </header>

      {data.items.length === 0 ? (
        <EmptyState title={t.collectionEmpty} />
      ) : (
        <PhotoGrid className="grid-cols-1 gap-x-4 gap-y-8 min-[480px]:grid-cols-2 md:grid-cols-3">
          {data.items.map((it) => (
            <li key={it.id} id={`s-${it.id}`} className="flex min-w-0 flex-col">
              <StoneTile item={it.stone} t={t} locale={locale} href={`/k/${it.code}`}>
                {it.comment && (
                  <p className="rounded-field bg-honey-soft px-3 py-2 text-[15px] text-ink">
                    <span className="block text-[13px] font-semibold text-honey-ink">{t.managerComment}</span>
                    {it.comment}
                  </p>
                )}
                <form action={toggleLikeAction}>
                  <input type="hidden" name="collection" value={data.code} />
                  <input type="hidden" name="item" value={it.id} />
                  <PendingSubmit
                    aria-pressed={it.liked}
                    title={it.liked ? t.likeUndo : t.like}
                    className={buttonClass(it.liked ? "primary" : "secondary", "md", "w-full")}
                  >
                    {it.liked ? t.liked : t.like}
                  </PendingSubmit>
                </form>
                <details className="rounded-card bg-marble">
                  <summary
                    className={
                      summaryClass +
                      " min-h-11 justify-between px-3 py-2 text-[15px] font-medium text-honey-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
                    }
                  >
                    {t.requestThis}
                    <DisclosureChevron />
                  </summary>
                  <div className="px-3 pb-3">
                    <CardLeadForm
                      code={it.code}
                      collection={data.code}
                      idPrefix={`p-${it.id}`}
                      t={leadTexts(t)}
                    />
                  </div>
                </details>
              </StoneTile>
            </li>
          ))}
        </PhotoGrid>
      )}

      <ListSection className="mt-8 md:max-w-[760px]">
        <ListRow href="/katalog" title={t.catalogLink} tone="honey" />
      </ListSection>
    </main>
  );
}
