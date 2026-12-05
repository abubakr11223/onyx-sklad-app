// ТЗ №20 L (§13.2) — «Мои заявки» партнёра: свои заявки на объём и статус
// (Новая / Менеджер связался / Закрыта). Интересы (просмотры, скачивания)
// партнёру не показываются — это сигнал для менеджера.
// Только PARTNER (requestsRouteToManager); остальным — «Нет доступа».
import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { getCapabilities, getCurrentUser } from "@/lib/session";
import { loadMyLeads, loadMyManager } from "@/lib/partners";
import { leadStatusLabel } from "@/lib/leads";
import { getLocale } from "@/lib/i18n/server";
import leadsDict from "@/i18n/leads";
import { formatTashkentDate } from "@/lib/datetime";
import NoAccess from "@/components/NoAccess";
import Card from "@/components/ui/Card";
import Badge from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: leadsDict[await getLocale()].myMetaTitle };
}

const STATUS_VARIANT = {
  NEW: "warning",
  CONTACTED: "neutral",
  CLOSED: "success",
} as const;

export default async function MyLeadsPage() {
  const [caps, me, locale] = await Promise.all([getCapabilities(), getCurrentUser(), getLocale()]);
  const m = leadsDict[locale];
  if (!caps.requestsRouteToManager || !me) {
    return (
      <main className="max-w-5xl p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }
  const [leads, manager] = await Promise.all([loadMyLeads(db, me.id, locale), loadMyManager(db, me.id)]);

  return (
    <main className="max-w-5xl p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-6">
        <h1 className="text-display font-semibold text-ink">{m.myTitle}</h1>
        {manager && (
          <p className="mt-1 text-sm text-ink-2">
            {m.myManager} <span className="font-medium text-ink">{manager.name}</span>
            {manager.phone && (
              <>
                {" · "}
                <a
                  href={`tel:${manager.phone.replace(/[^\d+]/g, "")}`}
                  className="tnum font-medium text-gold-deep underline"
                >
                  {manager.phone}
                </a>
              </>
            )}
          </p>
        )}
      </header>

      {leads.length === 0 ? (
        <Card>
          <p className="text-sm text-ink-2">
            {m.myEmpty}
          </p>
          <Link href="/katalog" className={buttonClass("secondary", "md", "mt-3")}>
            {m.openCatalog}
          </Link>
        </Card>
      ) : (
        <ul className="space-y-3">
          {leads.map((l) => (
            <li key={l.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">
                      {l.stoneCode ? (
                        <Link href={`/k/${l.stoneCode}`} className="text-gold-deep hover:underline">
                          {l.stoneName ?? l.stoneCode}
                        </Link>
                      ) : (
                        (l.stoneName ?? m.stoneUnknown)
                      )}
                    </p>
                    <p className="text-sm text-ink-2">{m.fromDate(formatTashkentDate(l.createdAt))}</p>
                  </div>
                  <Badge variant={STATUS_VARIANT[l.status]}>{leadStatusLabel(l.status, locale)}</Badge>
                </div>
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                  <dt className="text-ink-2">{m.dVolume}</dt>
                  <dd className="tnum text-ink">{l.volume}</dd>
                  {l.siteText && (
                    <>
                      <dt className="text-ink-2">{m.dSite}</dt>
                      <dd className="text-ink">{l.siteText}</dd>
                    </>
                  )}
                  {l.due && (
                    <>
                      <dt className="text-ink-2">{m.dDue}</dt>
                      <dd className="tnum text-ink">{l.due}</dd>
                    </>
                  )}
                  {l.managerName && (
                    <>
                      <dt className="text-ink-2">{m.dManager}</dt>
                      <dd className="text-ink">{l.managerName}</dd>
                    </>
                  )}
                  {l.note && (
                    <>
                      <dt className="text-ink-2">{m.dComment}</dt>
                      <dd className="text-ink">{l.note}</dd>
                    </>
                  )}
                </dl>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
