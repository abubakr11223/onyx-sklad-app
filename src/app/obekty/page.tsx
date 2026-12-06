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
import Card from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Field, { inputClass } from "@/components/ui/Field";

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
      <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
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
    <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-4">
        <h1 className="text-display font-semibold text-ink">{o.title}</h1>
      </header>

      <Card className="mb-4">
        <form className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          {/* Обёртка растягивает поиск (className у Field уходит не на
              обёртку): подсказка «Название, адрес, заказчик» видна целиком. */}
          <div className="sm:min-w-[16rem] sm:flex-1">
            <Field id="q" label={c.search}>
              <input
                id="q"
                name="q"
                defaultValue={q}
                placeholder={o.searchPlaceholder}
                className={inputClass}
              />
            </Field>
          </div>
          <Field id="status" label={c.status}>
            <select
              id="status"
              name="status"
              defaultValue={status}
              className={inputClass}
            >
              <option value="">{c.all}</option>
              <option value="ACTIVE">{o.siteStatus.ACTIVE}</option>
              <option value="COMPLETED">{o.siteStatus.COMPLETED}</option>
            </select>
          </Field>
          <Field id="type" label={k.type}>
            <select id="type" name="type" defaultValue={type} className={inputClass}>
              <option value="">{c.all}</option>
              <option value="RESIDENTIAL">{o.siteType.RESIDENTIAL}</option>
              <option value="COMMERCIAL">{o.siteType.COMMERCIAL}</option>
              <option value="OTHER">{o.siteType.OTHER}</option>
            </select>
          </Field>
          <Field id="clientId" label={o.customer}>
            <select
              id="clientId"
              name="clientId"
              defaultValue={clientId}
              className={inputClass}
            >
              <option value="">{c.all}</option>
              {clients.map((cl) => (
                <option key={cl.id} value={cl.id}>
                  {cl.name}
                </option>
              ))}
            </select>
          </Field>
          <Button type="submit">{k.find}</Button>
        </form>
      </Card>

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
          {/* ТЗ №20 §8: список — таблица; на телефоне — карточки (§9). */}
          <div className="onyx-table-wrap hidden lg:block">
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
        <ul className="flex flex-col gap-2 lg:hidden">
          {sites.map((s) => {
            const money = formatMoneyLineLoc(s.purchaseTotals, locale);
            const vol = formatVolumeLine(s.volume, locale);
            return (
              <li key={s.id}>
                <Link
                  href={`/obekty/${s.id}`}
                  className="block rounded-card border border-line bg-marble p-4 transition-colors duration-150 hover:border-line-strong"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-base font-medium text-ink">{s.name}</span>
                    <Badge
                      variant={s.status === "ACTIVE" ? "success" : "neutral"}
                    >
                      {o.siteStatus[s.status]}
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm text-ink-2">
                    {o.siteType[s.type]} · {s.clientName}
                  </p>
                  <p className="mt-1 text-sm text-ink-2">
                    {vol ?? o.volumeDash}
                    {money && (
                      <>
                        {" · "}
                        <span className="tnum font-medium text-ink">{money}</span>
                      </>
                    )}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
        </>
      )}
    </main>
  );
}
