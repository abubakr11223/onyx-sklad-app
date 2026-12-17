// «Поставить бронь» по запросу партнёра (Lead kind = RESERVE).
//
// Менеджер видит, кто и что просит, и что сейчас свободно:
//   • конкретная плита / кусок свободна → одна кнопка «Поставить бронь»;
//   • занята → почему (продана, чужая бронь…) и «Отклонить: уже занят»;
//   • объём по виду / партии / узору → выбрать партию или узор со свободным
//     остатком и количество (подставлено из запроса).
// Бронь создаёт reservations.ts, запрос закрывается в той же транзакции
// (src/lib/partner-reserve.ts). Доступ: canSeeLeads И canReserve.
import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { getCapabilities, getCurrentUser } from "@/lib/session";
import { findByCode } from "@/lib/stone-code";
import { buildCardView, loadCardFacts } from "@/lib/public-card";
import { RESERVATION_DAYS_KEY, parseReservationDaysConfig } from "@/lib/reservations";
import { DECLINE_OCCUPIED, DECLINE_REASON_MAX, defaultReserveCustomer } from "@/lib/partner-reserve";
import { partnerTypeLabel } from "@/lib/partner-labels";
import { volumeText } from "@/lib/partners";
import { formatTashkentDate } from "@/lib/datetime";
import { getLocale } from "@/lib/i18n/server";
import leadsDict from "@/i18n/leads";
import kamen from "@/i18n/kamen";
import common from "@/i18n/common";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import { buttonClass } from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import EmptyState from "@/components/ui/EmptyState";
import PageHeader from "@/components/ui/PageHeader";
import { ListRow, ListSection } from "@/components/ui/List";
import { inputClass } from "@/components/ui/Field";
import { FORM_MAIN } from "@/app/_ui-office/ios";
import { Section } from "@/app/kamen/_ui/ios-blocks";
import { unitNote } from "@/app/k/[code]/staff-card-text";
import { declineLeadAction } from "../actions";
import ReserveLeadForm, { type ReserveOption } from "./ReserveLeadForm";

export const dynamic = "force-dynamic";

/** Сколько свободных плит показать на выбор (дальше — обычная «Бронь»). */
const SLAB_OPTIONS_MAX = 30;

export async function generateMetadata(): Promise<Metadata> {
  return { title: leadsDict[await getLocale()].rb.metaTitle };
}

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

export default async function ReserveLeadPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ err?: string }>;
}) {
  const [{ id }, sp, caps, me, locale] = await Promise.all([
    params,
    searchParams,
    getCapabilities(),
    getCurrentUser(),
    getLocale(),
  ]);
  const m = leadsDict[locale];
  const t = m.rb;
  const c = common[locale];
  if (!caps.canSeeLeads || !caps.canReserve || !me) {
    return (
      <main className={FORM_MAIN}>
        <NoAccess />
      </main>
    );
  }

  const lead = await db.lead.findUnique({
    where: { id },
    select: {
      id: true,
      kind: true,
      status: true,
      stoneCode: true,
      requestedSlabs: true,
      requestedAreaM2: true,
      contact: true,
      note: true,
      closeReason: true,
      reservation: { select: { status: true, expiresAt: true } },
      stoneType: { select: { id: true, name: true, code: true } },
      createdBy: { select: { name: true, phone: true, role: true, partnerType: true } },
    },
  });
  const backLink = (
    <Link href="/zayavki" className={buttonClass("secondary", "md")}>
      {t.back}
    </Link>
  );
  // Правка 36 — и заявка на объём («Есть — забронировать»), не только запрос брони.
  if (
    !lead ||
    (lead.kind !== "RESERVE" && lead.kind !== "REQUEST") ||
    !lead.stoneType ||
    lead.createdBy?.role !== "PARTNER"
  ) {
    return (
      <main className={FORM_MAIN}>
        <EmptyState title={t.gone} action={backLink} />
      </main>
    );
  }
  if (lead.status === "CLOSED" || lead.reservation) {
    return (
      <main className={FORM_MAIN}>
        <EmptyState title={t.handled} action={backLink}>
          {lead.reservation?.status === "ACTIVE"
            ? m.reservedUntil(formatTashkentDate(lead.reservation.expiresAt))
            : lead.closeReason
              ? `${m.declined} ${lead.closeReason === DECLINE_OCCUPIED ? m.occupied : lead.closeReason}`
              : null}
        </EmptyState>
      </main>
    );
  }

  const code = lead.stoneCode ?? lead.stoneType.code;
  const hit = await findByCode(db, code);
  const facts =
    hit && hit.stoneTypeId === lead.stoneType.id
      ? await loadCardFacts(db, hit, { viewer: "staff", caps, actorId: me.id, locale })
      : null;
  const view = facts ? buildCardView(facts, "staff", caps, locale) : null;
  const staff = view?.viewer === "staff" ? view : null;
  const cfg = await db.appConfig.findUnique({ where: { key: RESERVATION_DAYS_KEY }, select: { value: true } });
  const defaultDays = parseReservationDaysConfig(cfg?.value);

  const isUnit = hit?.kind === "SLAB" || hit?.kind === "PIECE";
  const unitId = hit?.kind === "SLAB" ? hit.ids.slabId : hit?.kind === "PIECE" ? hit.ids.pieceId : null;
  const unitFree = isUnit && facts?.unitStatus === "AVAILABLE" && !facts.unitNeedsCheck;
  const km = kamen[locale].card;
  // Камень учтён поштучно (есть свободные плиты-единицы) — бронируем конкретную
  // плиту: объёмная бронь держит только нераспределённый остаток партии.
  const scope =
    hit?.kind === "PATTERN"
      ? { batchPatternId: hit.ids.batchPatternId! }
      : hit?.kind === "BATCH"
        ? { batchId: hit.ids.batchId! }
        : {};
  const freeSlabs =
    isUnit || !hit
      ? []
      : await db.slab.findMany({
          where: { stoneTypeId: lead.stoneType.id, status: "AVAILABLE", needsCheck: false, ...scope },
          orderBy: [{ batchId: "asc" }, { label: "asc" }, { id: "asc" }],
          take: SLAB_OPTIONS_MAX,
          select: { id: true, label: true, code: true, lengthMm: true, widthMm: true, areaM2: true },
        });
  const options: ReserveOption[] = isUnit
    ? []
    : freeSlabs.length > 0
      ? freeSlabs.map((sl) => ({
          value: `SLAB:${sl.id}`,
          label: [sl.label, sl.lengthMm && sl.widthMm ? `${sl.lengthMm} × ${sl.widthMm} ${c.cm}` : null]
            .filter(Boolean)
            .join(" · "),
          free: sl.code,
          freeSlabs: 1,
        }))
      : (staff?.rows ?? [])
        .filter((r) => r.freeSlabs > 0 || r.freeAreaM2 > 0.0005)
        .map((r) => ({
          value: `${r.id === r.batchId ? "BATCH" : "PATTERN"}:${r.id}`,
          label: [r.label, r.format].filter(Boolean).join(" · "),
          free: `${km.slabsAbbr(Math.max(0, Math.floor(r.freeSlabs)))} · ${m2Fmt.format(Math.max(0, r.freeAreaM2))} ${c.m2}`,
          freeSlabs: Math.max(0, Math.floor(r.freeSlabs)),
          unitAreaM2: r.unitAreaM2 ?? null,
        }));
  const bySlab = freeSlabs.length > 0;
  const canReserveNow = isUnit ? unitFree : options.length > 0;
  const busyNote = isUnit && staff && !unitFree ? unitNote(staff, locale) : null;
  const reqArea = lead.requestedAreaM2 == null ? null : Number(lead.requestedAreaM2);
  const preferred = bySlab
    ? null
    : hit?.kind === "PATTERN"
      ? `PATTERN:${hit.ids.batchPatternId}`
      : hit?.kind === "BATCH"
        ? `BATCH:${hit.ids.batchId}`
        : null;
  const firstOption = options.find((o) => o.value === preferred) ?? options[0];
  const partner = lead.createdBy;
  // Отклонить с причиной — только запрос брони; на заявку объёма отвечают
  // «Нет — предложить похожий» в карточке заявки.
  const canDecline = lead.kind === "RESERVE";

  return (
    <main className={FORM_MAIN}>
      <PageHeader title={t.title} />

      <ListSection>
        <ListRow
          header={t.partner}
          title={partner.name}
          subtitle={partner.partnerType ? partnerTypeLabel(partner.partnerType, locale) : undefined}
        />
        {partner.phone && (
          <ListRow
            href={`tel:${partner.phone.replace(/[^\d+]/g, "")}`}
            external
            chevron={false}
            title={m.phone.replace(/:\s*$/, "")}
            after={<span className="tnum text-honey-ink">{partner.phone}</span>}
          />
        )}
        <ListRow
          href={`/k/${code}`}
          header={t.stone}
          title={lead.stoneType.name}
          subtitle={view?.detail ?? undefined}
          after={<span className="font-mono text-[15px] text-ink-2">{code}</span>}
        />
        {(lead.requestedSlabs !== null || reqArea !== null) && (
          <ListRow
            title={t.requested}
            after={<span className="tnum font-semibold text-ink">{volumeText(lead.requestedSlabs, reqArea, locale)}</span>}
          />
        )}
        {lead.contact && <ListRow header={m.reserveFor.replace(/:\s*$/, "")} title={lead.contact} />}
        {lead.note && <ListRow title={m.comment.replace(/:\s*$/, "")} subtitle={lead.note} />}
      </ListSection>

      {canReserveNow ? (
        <ReserveLeadForm
          leadId={lead.id}
          unitTarget={isUnit && unitId ? `${hit!.kind}:${unitId}` : null}
          options={options}
          bySlab={bySlab}
          note={
            bySlab && (lead.requestedSlabs ?? 1) > 1 ? (
              <>
                {t.oneSlab}{" "}
                <Link href="/bron" className="font-medium text-honey-ink">
                  {t.moreInBron}
                </Link>
              </>
            ) : undefined
          }
          initial={{
            target: firstOption?.value ?? "",
            customerName: defaultReserveCustomer(lead.contact, partner.name),
            qtySlabs: lead.requestedSlabs !== null ? String(lead.requestedSlabs) : "",
            qtyAreaM2: reqArea !== null ? String(reqArea).replace(".", ",") : "",
          }}
          t={{
            unit: t.unit,
            free: t.free,
            client: t.client,
            days: t.days,
            daysPh: t.daysPh(defaultDays),
            qtySlabs: t.qtySlabs,
            qtyArea: t.qtyArea,
            submit: t.submit,
          }}
        />
      ) : (
        <>
          <Alert variant="warning" className="mb-4">
            {busyNote?.text ?? t.notFree}
          </Alert>
          {canDecline ? (
            <form data-offline-kind="leadDecline" action={declineLeadAction} className="mb-6">
              <input type="hidden" name="leadId" value={lead.id} />
              <input type="hidden" name="reason" value={DECLINE_OCCUPIED} />
              <SubmitButton size="lg" className="w-full">
                {t.declineOccupied}
              </SubmitButton>
            </form>
          ) : (
            <div className="mb-6">{backLink}</div>
          )}
        </>
      )}

      {canDecline && (
      <Section title={t.declineTitle} id="otkaz">
        <form data-offline-kind="leadDecline" action={declineLeadAction} className="flex flex-col gap-3">
          <input type="hidden" name="leadId" value={lead.id} />
          <input
            name="reason"
            maxLength={DECLINE_REASON_MAX}
            placeholder={t.reasonPh}
            aria-label={t.reason}
            aria-invalid={sp.err === "reason" ? true : undefined}
            autoComplete="off"
            className={inputClass}
          />
          {sp.err === "reason" && (
            <p role="alert" className="text-[13px] text-carnelian">
              {t.err.reason}
            </p>
          )}
          <SubmitButton variant="danger" className="w-full sm:w-auto">
            {t.declineSubmit}
          </SubmitButton>
        </form>
      </Section>
      )}
    </main>
  );
}
