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
import { ListRow, ListSection, sectionTitleClass } from "@/components/ui/List";
import { ROWS, Section } from "@/app/kamen/_ui/ios-blocks";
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
      <main className="mx-auto w-full max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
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
    <main className="mx-auto w-full max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-5">
        <p className="text-[13px] font-medium text-ink-2">{t.eyebrow}</p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="text-display font-bold text-ink [overflow-wrap:anywhere]">{c.title}</h1>
          <Badge variant={open ? "success" : "neutral"}>{open ? t.openBadge : t.closedBadge}</Badge>
        </div>
        <p className="mt-1 text-[15px] text-ink-2">
          {c.clientId ? (
            <>
              {t.clientLabel}{" "}
              <Link href={`/klienty/${c.clientId}`} className="font-medium text-honey-ink">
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

      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start xl:gap-8">
        <section className="mb-6 min-w-0" aria-labelledby="stones-title">
          <div className={sectionTitleClass + " flex-wrap"}>
            <h2 id="stones-title">
              {t.stones} <span className="tnum font-normal">({c.items.length})</span>
            </h2>
            <span className="text-[15px] font-normal">
              {t.likedByClient} <span className="tnum font-semibold text-ink">{likes}</span>
            </span>
          </div>
          {c.items.length === 0 ? (
            <div className="rounded-card bg-marble p-6 text-center">
              <p className="text-[17px] text-ink-2">
                {t.noStonesBefore}{" "}
                <Link href="/katalog" className="font-medium text-honey-ink">
                  {t.openCatalog}
                </Link>{" "}
                {t.noStonesAfter}
              </p>
            </div>
          ) : (
            <>
              {/* До 1280 — строками; шире — таблица. */}
              <ul className={"overflow-hidden rounded-card bg-marble xl:hidden " + ROWS}>
                {c.items.map((i) => (
                  <li key={i.id} className="flex items-start gap-2 px-4 py-3">
                    <Link href={`/k/${i.stoneCode}`} className="min-w-0 flex-1 active:opacity-70">
                      <span className="block text-[17px] font-semibold text-ink">{i.stoneName}</span>
                      <span className="block text-[15px] text-ink-2">
                        {[i.rockType, i.color].filter(Boolean).join(" · ")}
                      </span>
                      <span className="block font-mono text-[13px] text-ink-2">{i.stoneCode}</span>
                      {i.comment && <span className="mt-1 block text-[15px] text-ink">{i.comment}</span>}
                      {i.likedAt && (
                        <Badge variant="success" className="mt-1">
                          {t.likedYes} · <span className="tnum">{formatTashkentDateTime(i.likedAt)}</span>
                        </Badge>
                      )}
                    </Link>
                    {open && (
                      <form data-offline-kind="collRemove" action={removeCollectionItemAction} className="shrink-0">
                        <input type="hidden" name="collectionId" value={c.id} />
                        <input type="hidden" name="itemId" value={i.id} />
                        <ConfirmSubmitButton message={t.removeConfirm(i.stoneName)} variant="ghost" size="md">
                          {t.remove}
                        </ConfirmSubmitButton>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
              <div className="hidden onyx-table-wrap xl:block">
                <table className="onyx-table">
                  <thead>
                    <tr>
                      <th className="py-2 pl-3 font-medium">{cm.stone}</th>
                      <th className="py-2 pl-3 font-medium">{cm.code}</th>
                      <th className="py-2 pl-3 font-medium">{cm.comment}</th>
                      <th className="py-2 pl-3 font-medium">{t.colLikes}</th>
                      {open && (
                        <th className="relative py-2 px-3 font-medium">
                          <span className="sr-only">{t.colAction}</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {c.items.map((i) => (
                      <tr key={i.id} className="align-top">
                        <td className="py-2 pl-3">
                          <Link href={`/k/${i.stoneCode}`} className="font-semibold text-ink hover:text-honey-ink">
                            {i.stoneName}
                          </Link>
                          <span className="block text-xs text-ink-2">
                            {[i.rockType, i.color].filter(Boolean).join(" · ")}
                          </span>
                        </td>
                        <td className="tnum whitespace-nowrap py-2 pl-3 font-mono tracking-wide">{i.stoneCode}</td>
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
                            <form data-offline-kind="collRemove" action={removeCollectionItemAction}>
                              <input type="hidden" name="collectionId" value={c.id} />
                              <input type="hidden" name="itemId" value={i.id} />
                              <ConfirmSubmitButton message={t.removeConfirm(i.stoneName)} variant="ghost">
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
            </>
          )}
          {open && c.items.length > 0 && (
            <ListSection className="mt-3">
              <ListRow href="/katalog" title={t.addFromCatalog} tone="honey" />
            </ListSection>
          )}
        </section>

        <div className="min-w-0">
          <Section title={t.linkTitle} hint={t.linkHint}>
            <p className="tnum break-all text-[17px] font-medium text-ink">{path}</p>
            <div className="mt-3">
              <ShareButtons
                path={path}
                title={c.title}
                t={{ copyLink: t.copyLink, linkCopied: t.linkCopied, share: t.share }}
              />
            </div>
          </Section>
          <ListSection>
            <ListRow href={path} title={t.openAsClient} tone="honey" />
            <ListRow href="/podborki" title={t.backAll.replace(/^[←\s]+/, "")} />
          </ListSection>

          <Section title={open ? undefined : t.closedTitle}>
            <form data-offline-kind="collClose" action={setCollectionClosedAction}>
              <input type="hidden" name="collectionId" value={c.id} />
              <input type="hidden" name="closed" value={open ? "1" : "0"} />
              {open ? (
                <ConfirmSubmitButton
                  message={t.closeConfirm(c.title)}
                  variant="danger"
                  size="md"
                  className="w-full md:w-auto"
                >
                  {t.closeTitle}
                </ConfirmSubmitButton>
              ) : (
                <SubmitButton variant="secondary" className="w-full md:w-auto">
                  {t.reopen}
                </SubmitButton>
              )}
            </form>
          </Section>
        </div>
      </div>
    </main>
  );
}
