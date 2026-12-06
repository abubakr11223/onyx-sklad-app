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
import Badge from "@/components/ui/Badge";
import { buttonClass } from "@/components/ui/Button";
import PageHeader from "@/components/ui/PageHeader";
import EmptyState from "@/components/ui/EmptyState";
import { ListRow, ListSection } from "@/components/ui/List";
import { PhoneIcon } from "@/components/ui/Icons";
import { Avatar, FORM_MAIN, RichRow } from "@/app/_ui-office/ios";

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
      <main className={FORM_MAIN}>
        <NoAccess />
      </main>
    );
  }
  const [leads, manager] = await Promise.all([loadMyLeads(db, me.id, locale), loadMyManager(db, me.id)]);

  return (
    <main className={FORM_MAIN}>
      <PageHeader title={m.myTitle} />

      {manager && (
        <ListSection title={m.myManager.replace(/:\s*$/, "")}>
          {manager.phone ? (
            <ListRow
              href={`tel:${manager.phone.replace(/[^\d+]/g, "")}`}
              external
              chevron={false}
              media={<Avatar name={manager.name} />}
              title={<span className="font-semibold">{manager.name}</span>}
              subtitle={<span className="tnum text-honey-ink">{manager.phone}</span>}
              after={<PhoneIcon className="size-5 text-honey-ink" />}
            />
          ) : (
            <ListRow media={<Avatar name={manager.name} />} title={<span className="font-semibold">{manager.name}</span>} />
          )}
        </ListSection>
      )}

      {leads.length === 0 ? (
        <EmptyState
          title={m.myTitle}
          action={
            <Link href="/katalog" className={buttonClass("primary", "lg", "w-full px-8")}>
              {m.openCatalog}
            </Link>
          }
        >
          {m.myEmpty}
        </EmptyState>
      ) : (
        <ListSection>
          {leads.map((l) => (
            <RichRow
              key={l.id}
              href={l.stoneCode ? `/k/${l.stoneCode}` : undefined}
              title={<span className="font-semibold">{l.stoneName ?? l.stoneCode ?? m.stoneUnknown}</span>}
              after={<Badge variant={STATUS_VARIANT[l.status]}>{leadStatusLabel(l.status, locale)}</Badge>}
              subtitle={<span className="tnum">{m.fromDate(formatTashkentDate(l.createdAt))}</span>}
            >
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[15px]">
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
                    <dd className="whitespace-pre-line text-ink">{l.note}</dd>
                  </>
                )}
              </dl>
            </RichRow>
          ))}
        </ListSection>
      )}
    </main>
  );
}
