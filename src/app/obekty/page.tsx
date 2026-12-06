// TZ №10+11 §7 — раздел «Объекты».

import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { clientVisibleWhere, type SiteStatus, type SiteType } from "@/lib/clients";
import {
  formatMoneyLineLoc,
  formatVolumeLine,
  listSitesDirectory,
} from "@/lib/clients-directory";
import { getLocale } from "@/lib/i18n/server";
import common from "@/i18n/common";
import klienty from "@/i18n/klienty";
import obekty from "@/i18n/obekty";
import NoAccess from "@/components/NoAccess";
import EmptyState from "@/components/ui/EmptyState";
import Badge from "@/components/ui/Badge";
import PageHeader from "@/components/ui/PageHeader";
import { ListSection } from "@/components/ui/List";
import { LIST_MAIN, RichRow, SearchBar } from "@/app/_ui-office/ios";
import FilterSelect from "@/app/_ui-office/FilterSelect";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: obekty[await getLocale()].metaTitle };
}

type SP = Record<string, string | string[] | undefined>;
function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

export default async function ObektyPage({
  searchParams,
}: {
  searchParams: Promise<SP>;
}) {
  const caps = await getCapabilities();
  if (!caps.canSeeClients) {
    return (
      <main className={LIST_MAIN}>
        <NoAccess />
      </main>
    );
  }

  const sp = await searchParams;
  const locale = await getLocale();
  const o = obekty[locale];
  const k = klienty[locale];
  const c = common[locale];
  const q = first(sp.q);
  const statusRaw = first(sp.status);
  const status =
    statusRaw === "ACTIVE" || statusRaw === "COMPLETED"
      ? (statusRaw as SiteStatus)
      : "";
  const typeRaw = first(sp.type);
  const type =
    typeRaw === "RESIDENTIAL" ||
    typeRaw === "COMMERCIAL" ||
    typeRaw === "OTHER"
      ? (typeRaw as SiteType)
      : "";
  const clientId = first(sp.clientId);
  const actorId = await currentActorId();

  const [sites, clients] = await Promise.all([
    listSitesDirectory(db, {
      q,
      status,
      type,
      clientId: clientId || undefined,
      canSeeAllClients: caps.canSeeAllClients,
      actorId,
    }),
    db.client.findMany({
      // Q1 — то же правило видимости, что у «Клиентов».
      where: clientVisibleWhere({ canSeeAllClients: caps.canSeeAllClients, actorId }),
      orderBy: { name: "asc" },
      take: 200,
      select: { id: true, name: true },
    }),
  ]);

  return (
    <main className={LIST_MAIN}>
      <PageHeader title={o.title} />

      {/* GET-форма фильтров: поиск iOS + чипы-меню (выбор сразу ищет). */}
      <form role="search" className="mb-5 flex flex-col gap-3">
        <SearchBar
          id="q"
          defaultValue={q}
          placeholder={o.searchPlaceholder}
          label={c.search}
          submitLabel={k.find}
        />
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
          <FilterSelect id="status" name="status" label={c.status} defaultValue={status} active={Boolean(status)}>
            <option value="">{c.all}</option>
            <option value="ACTIVE">{o.siteStatus.ACTIVE}</option>
            <option value="COMPLETED">{o.siteStatus.COMPLETED}</option>
          </FilterSelect>
          <FilterSelect id="type" name="type" label={k.type} defaultValue={type} active={Boolean(type)}>
            <option value="">{c.all}</option>
            <option value="RESIDENTIAL">{o.siteType.RESIDENTIAL}</option>
            <option value="COMMERCIAL">{o.siteType.COMMERCIAL}</option>
            <option value="OTHER">{o.siteType.OTHER}</option>
          </FilterSelect>
          <FilterSelect
            id="clientId"
            name="clientId"
            label={o.customer}
            defaultValue={clientId}
            active={Boolean(clientId)}
          >
            <option value="">{c.all}</option>
            {clients.map((cl) => (
              <option key={cl.id} value={cl.id}>
                {cl.name}
              </option>
            ))}
          </FilterSelect>
        </div>
      </form>

      {sites.length === 0 ? (
        q || status || type || clientId ? (
          <EmptyState title={k.nothingFoundTitle}>{k.changeFilters}</EmptyState>
        ) : (
          <EmptyState title={o.emptyTitle}>
            {o.emptyBody}
          </EmptyState>
        )
      ) : (
        <>
          {/* ПК (≥1280): таблица; ниже — список iOS. */}
          <div className="onyx-table-wrap mb-6 hidden xl:block">
            <table className="onyx-table">
              <thead>
                <tr>
                  <th className="py-2 pl-3">{o.colSite}</th>
                  <th className="py-2 pl-3">{k.type}</th>
                  <th className="py-2 pl-3">{o.customer}</th>
                  <th className="py-2 pl-3 text-right">{o.colVolume}</th>
                  <th className="py-2 pl-3 text-right">{c.sum}</th>
                  <th className="py-2 px-3">{c.status}</th>
                </tr>
              </thead>
              <tbody>
                {sites.map((s) => {
                  const money = formatMoneyLineLoc(s.purchaseTotals, locale);
                  const vol = formatVolumeLine(s.volume, locale);
                  return (
                    <tr key={s.id} className="align-top">
                      <td className="py-2.5 pl-3">
                        <Link
                          href={`/obekty/${s.id}`}
                          className="font-medium text-ink hover:text-honey-ink hover:underline"
                        >
                          {s.name}
                        </Link>
                      </td>
                      <td className="py-2.5 pl-3 text-ink-2">{o.siteType[s.type]}</td>
                      <td className="py-2.5 pl-3 text-ink-2">{s.clientName}</td>
                      <td className="tnum py-2.5 pl-3 text-right">{vol ?? <span className="text-ink-2">—</span>}</td>
                      <td className="tnum py-2.5 pl-3 text-right">{money || <span className="text-ink-2">—</span>}</td>
                      <td className="py-2.5 px-3">
                        <Badge variant={s.status === "ACTIVE" ? "success" : "neutral"}>
                          {o.siteStatus[s.status]}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        <ListSection className="xl:hidden">
          {sites.map((s) => {
            const money = formatMoneyLineLoc(s.purchaseTotals, locale);
            const vol = formatVolumeLine(s.volume, locale);
            return (
              <RichRow
                key={s.id}
                href={`/obekty/${s.id}`}
                title={<span className="font-semibold">{s.name}</span>}
                after={
                  <Badge variant={s.status === "ACTIVE" ? "success" : "neutral"}>
                    {o.siteStatus[s.status]}
                  </Badge>
                }
                subtitle={
                  <>
                    {o.siteType[s.type]} · {s.clientName}
                    <span className="block">
                      {vol ?? o.volumeDash}
                      {money && (
                        <>
                          {" · "}
                          <span className="tnum text-ink">{money}</span>
                        </>
                      )}
                    </span>
                  </>
                }
              />
            );
          })}
        </ListSection>
        </>
      )}
    </main>
  );
}
