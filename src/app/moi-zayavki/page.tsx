// ТЗ №20 L (§13.2) — «Мои заявки» партнёра: свои заявки на объём, запросы
// брони и вопросы о сроке со статусом. Запрос брони: «Отправлена» → «Бронь до
// …» / «Отклонена» (с причиной менеджера) / «Уже занят». Интересы (просмотры,
// скачивания) партнёру не показываются — это сигнал для менеджера.
// Только PARTNER (requestsRouteToManager); остальным — «Нет доступа».
import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { getCapabilities, getCurrentUser } from "@/lib/session";
import { loadMyLeads, loadMyManager, type MyLeadRow } from "@/lib/partners";
import { leadKindLabel } from "@/lib/leads";
import { leadTimeAbout } from "@/lib/lead-time";
import type { LeadsMessages } from "@/i18n/leads";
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

/** Статус глазами партнёра → подпись и тон метки. */
function stateBadge(
  l: MyLeadRow,
  m: LeadsMessages,
): { text: string; variant: "warning" | "neutral" | "success" | "danger" } {
  const s = l.state;
  switch (s.kind) {
    case "sent":
      return { text: m.myState.sent, variant: "warning" };
    case "contacted":
      return { text: m.myState.contacted, variant: "neutral" };
    case "occupied":
      return { text: m.myState.occupied, variant: "danger" };
    case "reserved":
      return { text: m.myReservedUntil(formatTashkentDate(s.until)), variant: "success" };
    case "reserveEnded":
      return { text: m.myState[s.how], variant: "neutral" };
    case "declined":
      return { text: m.myState.declined, variant: "danger" };
    case "answered":
      return {
        text: m.myAnswer[s.answer],
        variant: s.answer === "AVAILABLE" ? "success" : s.answer === "ALTERNATIVE" ? "warning" : "neutral",
      };
    default:
      return { text: m.myState.closed, variant: "neutral" };
  }
}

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
          title={m.myEmpty}
          action={
            <Link href="/katalog" className={buttonClass("primary", "lg", "w-full px-8")}>
              {m.openCatalog}
            </Link>
          }
        />
      ) : (
        <ListSection>
          {leads.map((l) => {
            const badge = stateBadge(l, m);
            // Ответ менеджера про срок важнее срока из карточки вида.
            const about = l.state.kind === "answered" ? null : leadTimeAbout(l.leadTimeDays, locale);
            return (
            <RichRow
              key={l.id}
              href={l.stoneCode ? `/k/${l.stoneCode}` : undefined}
              title={<span className="font-semibold">{l.stoneName ?? l.stoneCode ?? m.stoneUnknown}</span>}
              after={<Badge variant={badge.variant}>{badge.text}</Badge>}
              subtitle={
                <span className="tnum">
                  {l.kind !== "REQUEST" && <>{leadKindLabel(l.kind, locale)} · </>}
                  {m.fromDate(formatTashkentDate(l.createdAt))}
                </span>
              }
            >
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[15px] empty:hidden">
                {l.answerText && (
                  <>
                    <dt className="text-ink-2">{m.dAnswer}</dt>
                    <dd className="font-semibold text-ink">{l.answerText}</dd>
                  </>
                )}
                {l.similar && (
                  <>
                    <dt className="text-ink-2">{m.dSimilar}</dt>
                    <dd>
                      <Link
                        href={`/k/${l.similar.code}`}
                        className="relative z-10 font-semibold text-honey-ink underline-offset-4 hover:underline"
                      >
                        {l.similar.name}
                      </Link>
                    </dd>
                  </>
                )}
                {l.volume && (
                  <>
                    <dt className="text-ink-2">{m.dVolume}</dt>
                    <dd className="tnum text-ink">{l.volume}</dd>
                  </>
                )}
                {l.reservedUnit && (
                  <>
                    <dt className="text-ink-2">{m.dReserved}</dt>
                    <dd className="text-ink">{l.reservedUnit}</dd>
                  </>
                )}
                {about && (
                  <>
                    <dt className="text-ink-2">{m.dLeadTime}</dt>
                    <dd className="tnum font-semibold text-ink">{about}</dd>
                  </>
                )}
                {l.clientText && (
                  <>
                    <dt className="text-ink-2">{m.dClient}</dt>
                    <dd className="text-ink">{l.clientText}</dd>
                  </>
                )}
                {l.state.kind === "declined" && (
                  <>
                    <dt className="text-ink-2">{m.dReason}</dt>
                    <dd className="text-ink">{l.state.reason}</dd>
                  </>
                )}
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
            );
          })}
        </ListSection>
      )}
    </main>
  );
}
