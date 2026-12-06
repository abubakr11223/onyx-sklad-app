// ТЗ №20 I (§10.3) — подборка глазами менеджера: камни, комментарии,
// отметки «Нравится» клиента, ссылка (скопировать / поделиться), закрыть.
// Гейт: canManageCollections; менеджер — только свои (иначе «не найдена»).
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { collectionPath, loadStaffCollection } from "@/lib/collections";
import { formatTashkentDate, formatTashkentDateTime } from "@/lib/datetime";
import { removeCollectionItemAction, setCollectionClosedAction } from "../actions";
import { collectionErrorText, collectionOkText } from "../messages";
import NoAccess from "@/components/NoAccess";
import ShareButtons from "@/components/public/ShareButtons";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import Alert from "@/components/ui/Alert";
import SubmitButton from "@/components/ui/SubmitButton";
import { getLocale } from "@/lib/i18n/server";
import podborki from "@/i18n/podborki";
import common from "@/i18n/common";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: podborki[await getLocale()].metaOne };
}

export default async function CollectionStaffPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const caps = await getCapabilities();
  if (!caps.canManageCollections) {
    return (
      <main className="max-w-5xl p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }
  const [{ id }, sp, actorId, locale] = await Promise.all([
    params,
    searchParams,
    currentActorId(),
    getLocale(),
  ]);
  const t = podborki[locale];
  const cm = common[locale];
  const c = await loadStaffCollection(db, { id, caps, actorId });
  if (!c) notFound();
  const path = collectionPath(c.code);
  const likes = c.items.filter((i) => i.likedAt).length;
  const open = !c.closedAt;
  const okText = sp.ok ? collectionOkText(sp.ok, locale) : null;

  return (
    <main className="max-w-5xl p-4 pb-12 md:p-6 xl:p-8">
      <p className="mb-2 text-sm">
        <Link href="/podborki" className="text-gold-deep underline">
          {t.backAll}
        </Link>
      </p>
      <header className="mb-4">
        <p className="text-xs font-medium text-ink-2">
          {t.eyebrow}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-display font-semibold text-ink">{c.title}</h1>
          <Badge variant={open ? "success" : "neutral"}>{open ? t.openBadge : t.closedBadge}</Badge>
        </div>
        <p className="mt-1 text-sm text-ink-2">
          {c.clientId ? (
            <>
              {t.clientLabel}{" "}
              <Link href={`/klienty/${c.clientId}`} className="font-semibold text-ink underline">
                {c.clientName}
              </Link>{" "}
              ·{" "}
            </>
          ) : null}
          {t.managerLabel} {c.managerName} · {formatTashkentDate(c.createdAt)}
          {c.closedAt && <> · {t.closedOn(formatTashkentDate(c.closedAt))}</>}
        </p>
      </header>

      {okText && (
        <Alert variant="success" className="mb-4">
          {okText}
        </Alert>
      )}
      {sp.err && (
        <Alert variant="danger" className="mb-4">
          {collectionErrorText(sp.err, locale) ?? t.errFallback}
        </Alert>
      )}

      <Card className="mb-4">
        <h2 className="text-base font-semibold text-ink">{t.linkTitle}</h2>
        <p className="mt-1 text-sm text-ink-2">
          {t.linkHint}{" "}
          <Link href={path} className="font-semibold text-gold-deep underline">
            {t.openAsClient}
          </Link>
        </p>
        <p className="tnum mt-2 break-all text-sm font-semibold text-ink">{path}</p>
        <div className="mt-3">
          <ShareButtons
            path={path}
            title={c.title}
            t={{ copyLink: t.copyLink, linkCopied: t.linkCopied, share: t.share }}
          />
        </div>
      </Card>

      <section className="mb-4">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold text-ink">
            {t.stones} <span className="tnum">({c.items.length})</span>
          </h2>
          <p className="flex flex-wrap items-baseline gap-x-4 text-sm text-ink-2">
            <span>
              {t.likedByClient} <span className="tnum font-semibold text-ink">{likes}</span>
            </span>
            {open && c.items.length > 0 && (
              <Link href="/katalog" className="font-semibold text-gold-deep underline">
                {t.addFromCatalog}
              </Link>
            )}
          </p>
        </div>
        {c.items.length === 0 ? (
          <div className="rounded-card border border-line bg-marble p-6 text-center">
            <p className="text-sm text-ink-2">
              {t.noStonesBefore}{" "}
              <Link href="/katalog" className="font-semibold text-gold-deep underline">
                {t.openCatalog}
              </Link>{" "}
              {t.noStonesAfter}
            </p>
          </div>
        ) : (
          <div className="onyx-table-wrap">
            <table className="onyx-table">
              <thead>
                <tr>
                  <th className="py-2 pl-3 font-medium">{cm.stone}</th>
                  <th className="py-2 pl-3 font-medium">{cm.code}</th>
                  <th className="py-2 pl-3 font-medium">{cm.comment}</th>
                  <th className="py-2 pl-3 font-medium">{t.colLikes}</th>
                  {open && <th className="relative py-2 px-3 font-medium"><span className="sr-only">{t.colAction}</span></th>}
                </tr>
              </thead>
              <tbody>
                {c.items.map((i) => (
                  <tr key={i.id} className="align-top">
                    <td className="py-2 pl-3">
                      <Link href={`/k/${i.stoneCode}`} className="font-semibold text-ink underline decoration-gold/50">
                        {i.stoneName}
                      </Link>
                      <span className="block text-xs text-ink-2">
                        {[i.rockType, i.color].filter(Boolean).join(" · ")}
                      </span>
                    </td>
                    <td className="tnum py-2 pl-3 tracking-wide">{i.stoneCode}</td>
                    <td className="py-2 pl-3 text-ink-2">{i.comment ?? "—"}</td>
                    <td className="py-2 pl-3">
                      {i.likedAt ? (
                        <Badge variant="success">
                          {t.likedYes} · <span className="tnum">{formatTashkentDateTime(i.likedAt)}</span>
                        </Badge>
                      ) : (
                        <span className="text-ink-2">—</span>
                      )}
                    </td>
                    {open && (
                      <td className="py-2 px-3">
                        <form action={removeCollectionItemAction}>
                          <input type="hidden" name="collectionId" value={c.id} />
                          <input type="hidden" name="itemId" value={i.id} />
                          <ConfirmSubmitButton
                            message={t.removeConfirm(i.stoneName)}
                            variant="ghost"
                          >
                            {t.remove}
                          </ConfirmSubmitButton>
                        </form>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Card>
        <h2 className="text-base font-semibold text-ink">
          {open ? t.closeTitle : t.closedTitle}
        </h2>
        <p className="mt-1 text-sm text-ink-2">
          {open ? t.closeHint : t.closedHint}
        </p>
        <form action={setCollectionClosedAction} className="mt-3">
          <input type="hidden" name="collectionId" value={c.id} />
          <input type="hidden" name="closed" value={open ? "1" : "0"} />
          {open ? (
            <ConfirmSubmitButton message={t.closeConfirm(c.title)} variant="danger" size="md">
              {t.closeTitle}
            </ConfirmSubmitButton>
          ) : (
            <SubmitButton variant="secondary">
              {t.reopen}
            </SubmitButton>
          )}
        </form>
      </Card>
    </main>
  );
}
