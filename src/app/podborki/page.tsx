// ТЗ №20 I (§10.3) — «Мои подборки»: подборки камней для клиентов.
//
// Гейт: canManageCollections (OWNER / MANAGER), остальные → <NoAccess/>.
// Скоуп (§15): владелец — все подборки, менеджер — свои. Новая подборка —
// здесь (пустая) или кнопкой «В подборку» на карточке / в каталоге.
import type { Metadata } from "next";
import Link from "next/link";
import Tabs from "@/components/ui/Tabs";
import EmptyState from "@/components/ui/EmptyState";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { clientVisibleWhere } from "@/lib/clients";
import { collectionPath, listCollections, COLLECTION_TITLE_MAX } from "@/lib/collections";
import { formatTashkentDate } from "@/lib/datetime";
import { createCollectionAction } from "./actions";
import { collectionErrorText, collectionOkText } from "./messages";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import { ListRow, ListSection } from "@/components/ui/List";
import { FORM_ROW, ROW_INPUT, ROW_SELECT, ROWS, Section } from "@/app/kamen/_ui/ios-blocks";
import Badge from "@/components/ui/Badge";
import Alert from "@/components/ui/Alert";
import { buttonClass } from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";

import { getLocale } from "@/lib/i18n/server";
import podborki from "@/i18n/podborki";
import common from "@/i18n/common";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: podborki[await getLocale()].metaList };
}

export default async function CollectionsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string; status?: string }>;
}) {
  const caps = await getCapabilities();
  if (!caps.canManageCollections) {
    return (
      <main className="mx-auto w-full max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }
  const locale = await getLocale();
  const t = podborki[locale];
  const c = common[locale];
  const sp = await searchParams;
  const actorId = await currentActorId();
  const onlyOpen = sp.status !== "all";
  const okText = sp.ok ? collectionOkText(sp.ok, locale) : null;
  const [rows, clients] = await Promise.all([
    listCollections(db, { caps, actorId, onlyOpen }),
    db.client.findMany({
      where: clientVisibleWhere({ canSeeAllClients: caps.canSeeAllClients, actorId }),
      orderBy: [{ name: "asc" }],
      take: 500,
      select: { id: true, name: true, phone: true },
    }),
  ]);

  return (
    <main className="mx-auto w-full max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
      <PageHeader
        title={caps.canSeeAllCollections ? t.titleAll : t.titleMine}
        subtitle={
          <>
            {t.hintBefore}{" "}
            <Link href="/katalog" className="font-medium text-honey-ink">
              {t.hintLink}
            </Link>
            {t.hintAfter}
          </>
        }
      />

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

      <Section title={t.newTitle} flush className="md:max-w-[760px]">
        <form action={createCollectionAction}>
          <div className={ROWS}>
            <label className={FORM_ROW}>
              <span className="shrink-0">
                {t.name} <span className="sr-only">{t.required}</span>
              </span>
              <input
                name="title"
                required
                maxLength={COLLECTION_TITLE_MAX}
                placeholder={t.namePh}
                className={ROW_INPUT}
              />
            </label>
            <label className={FORM_ROW}>
              <span className="shrink-0">{t.clientOptional}</span>
              <select name="clientId" defaultValue="" className={ROW_SELECT}>
                <option value="">{t.noClient}</option>
                {clients.map((cl) => (
                  <option key={cl.id} value={cl.id}>
                    {cl.name} · {cl.phone}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="p-4 pt-3">
            <SubmitButton size="lg" className="w-full md:w-auto md:px-10">
              {t.create}
            </SubmitButton>
          </div>
        </form>
      </Section>

      <Tabs
        className="mb-3"
        label={c.tabs}
        items={[
          { href: "/podborki", label: t.tabOpen, active: onlyOpen },
          { href: "/podborki?status=all", label: c.all, active: !onlyOpen },
        ]}
      />

      {rows.length === 0 ? (
        <EmptyState title={t.emptyTitle}>{t.emptyBody}</EmptyState>
      ) : (
        <>
          {/* До 1280 — строками iOS; шире — таблица. */}
          <ListSection className="xl:hidden">
            {rows.map((r) => (
              <ListRow
                key={r.id}
                href={`/podborki/${r.id}`}
                title={
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{r.title}</span>
                    {r.closedAt && <Badge variant="neutral">{t.closedBadge}</Badge>}
                  </span>
                }
                subtitle={
                  <>
                    <span className="block">
                      {r.clientId ? r.clientName : "—"}
                      {caps.canSeeAllCollections && <> · {r.managerName}</>}
                    </span>
                    <span className="tnum block">
                      {t.colStones}: {r.items} · {t.colLikes}: {r.likes} · {formatTashkentDate(r.createdAt)}
                    </span>
                  </>
                }
              />
            ))}
          </ListSection>
          <div className="hidden onyx-table-wrap xl:block">
            <table className="onyx-table">
              <thead>
                <tr>
                  <th className="py-2 pl-3 font-medium">{t.colCollection}</th>
                  <th className="py-2 pl-3 font-medium">{c.client}</th>
                  {caps.canSeeAllCollections && <th className="py-2 pl-3 font-medium">{c.manager}</th>}
                  <th className="py-2 pl-3 text-right font-medium">{t.colStones}</th>
                  <th className="py-2 pl-3 text-right font-medium">{t.colLikes}</th>
                  <th className="py-2 pl-3 font-medium">{t.colCreated}</th>
                  <th className="py-2 px-3 font-medium">{t.colLink}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="py-2 pl-3">
                      <Link href={`/podborki/${r.id}`} className="font-semibold text-ink hover:text-honey-ink">
                        {r.title}
                      </Link>
                      {r.closedAt && (
                        <Badge className="ml-2" variant="neutral">
                          {t.closedBadge}
                        </Badge>
                      )}
                    </td>
                    <td className="py-2 pl-3 text-ink-2">
                      {r.clientId ? (
                        <Link href={`/klienty/${r.clientId}`} className="text-honey-ink">
                          {r.clientName}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    {caps.canSeeAllCollections && <td className="py-2 pl-3 text-ink-2">{r.managerName}</td>}
                    <td className="tnum py-2 pl-3 text-right">{r.items}</td>
                    <td className="tnum py-2 pl-3 text-right">{r.likes}</td>
                    <td className="tnum py-2 pl-3 text-ink-2">{formatTashkentDate(r.createdAt)}</td>
                    <td className="py-2 px-3">
                      <Link href={collectionPath(r.code)} className={buttonClass("ghost", "sm")}>
                        {t.open}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}
