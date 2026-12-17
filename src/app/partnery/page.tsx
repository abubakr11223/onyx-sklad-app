// ТЗ №20 L (§13.1) — «Партнёры»: дизайнеры, прорабы, подрядчики. Заводит
// владелец или менеджер (самостоятельной регистрации нет — партнёр видит
// остатки). Тип нужен для отчётов и фильтра «Заявок», права у всех одинаковые.
// Закреплённый менеджер получает в Telegram заявки и интересы партнёра.
// F2-D: iOS — чипы типа, «Новый партнёр» строкой-раскрывашкой, партнёр —
// строка списка, по тапу раскрываются его настройки (те же формы и действия).
import type { Metadata } from "next";
import type { PartnerType } from "@prisma/client";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { MIN_PASSWORD_LENGTH } from "@/lib/accounts";
import {
  PARTNER_TYPES,
  isPartnerType,
  loadPartnerInterestHistory,
  type PartnerInterestItem,
} from "@/lib/partners";
import { formatTashkentDate } from "@/lib/datetime";
import { partnerTypeLabel } from "@/lib/partner-labels";
import { getLocale } from "@/lib/i18n/server";
import partnersDict from "@/i18n/partners";
import { createPartner, resetPartnerPassword, setPartnerActive, updatePartner } from "./actions";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import SubmitButton from "@/components/ui/SubmitButton";
import PageHeader from "@/components/ui/PageHeader";
import EmptyState from "@/components/ui/EmptyState";
import { ListRow } from "@/components/ui/List";
import { LIST_BLOCK } from "@/components/ui/ios";
import { ChevronDownIcon } from "@/components/ui/Icons";
import {
  Avatar,
  FORM_MAIN,
  FilterChips,
  FormRow,
  FormSection,
  RichRow,
  SelectChevrons,
  rowInputClass,
  rowInputWideClass,
  rowSelectClass,
} from "@/app/_ui-office/ios";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: partnersDict[await getLocale()].metaTitle };
}

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function PartnersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const m = partnersDict[locale];
  if (!caps.canManagePartners) {
    return (
      <main className={FORM_MAIN}>
        <NoAccess />
      </main>
    );
  }
  const sp = await searchParams;
  const ok = first(sp.ok);
  const error = first(sp.error);
  const typeRaw = first(sp.type) ?? "";
  const typeFilter: PartnerType | undefined = isPartnerType(typeRaw) ? typeRaw : undefined;

  const [partners, managers, reqCounts] = await Promise.all([
    db.user.findMany({
      where: { role: "PARTNER", ...(typeFilter ? { partnerType: typeFilter } : {}) },
      orderBy: [{ isActive: "desc" }, { name: "asc" }, { id: "asc" }],
      take: 500,
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        isActive: true,
        partnerType: true,
        partnerManagerId: true,
        telegramId: true,
      },
    }),
    db.user.findMany({
      where: { isActive: true, role: { in: ["OWNER", "MANAGER"] } },
      orderBy: [{ role: "asc" }, { name: "asc" }],
      select: { id: true, name: true, role: true, telegramId: true },
    }),
    db.lead.groupBy({
      by: ["createdById"],
      where: { kind: "REQUEST", createdBy: { role: "PARTNER" } },
      _count: { _all: true },
    }),
  ]);
  const requests = new Map(reqCounts.map((r) => [r.createdById, r._count._all]));
  // Правка 30 — просмотры и скачанные текстуры: тихая история, не заявки.
  const interests = await loadPartnerInterestHistory(
    db,
    partners.map((p) => p.id),
  );
  // Свежие сверху; камни одного дня — под одной датой: «17.12.2026 — A, B; 16.12.2026 — C».
  const interestList = (items: PartnerInterestItem[]) => {
    const days: { day: string; stones: string[] }[] = [];
    for (const i of items) {
      const day = formatTashkentDate(i.at);
      const last = days[days.length - 1];
      if (last && last.day === day) last.stones.push(i.stone);
      else days.push({ day, stones: [i.stone] });
    }
    return days.map((d) => `${d.day} — ${d.stones.join(", ")}`).join("; ");
  };
  const managerName = new Map(managers.map((m) => [m.id, m.name]));

  const managerOptions = (
    <>
      <option value="">{m.managerNone}</option>
      {managers.map((mg) => (
        <option key={mg.id} value={mg.id}>
          {mg.name}
          {mg.role === "OWNER" ? m.managerOwner : ""}
          {mg.telegramId ? "" : m.managerNoTelegram}
        </option>
      ))}
    </>
  );


  const typeHref = (t?: PartnerType) => (t ? `/partnery?type=${t}` : "/partnery");
  const noColon = (s: string) => s.replace(/:\s*$/, "");

  return (
    <main className={FORM_MAIN}>
      <PageHeader title={m.title} />

      {ok && m.ok[ok] && (
        <Alert variant="success" className="mb-4">
          {m.ok[ok]}
        </Alert>
      )}
      {error && (
        <Alert variant="danger" className="mb-4">
          {error === "password"
            ? m.errPassword(MIN_PASSWORD_LENGTH)
            : (m.err[error] ?? m.errFailed)}
        </Alert>
      )}

      {/* «Новый партнёр» — строка-раскрывашка; форма — сгруппированный список iOS. */}
      <details className="group/new mb-6" open={partners.length === 0}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-card bg-marble px-4 py-3 text-[17px] font-medium text-honey-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 active:bg-ink/[0.06] [&::-webkit-details-marker]:hidden">
          <PlusIcon />
          <span className="flex-1">{m.newPartner}</span>
          <ChevronDownIcon className="shrink-0 text-ink-2 transition-transform duration-150 group-open/new:rotate-180" />
        </summary>
        <form action={createPartner} className="mt-4">
          <FormSection>
            <FormRow label={m.fName} htmlFor="np-name" stacked required>
              <input id="np-name" name="name" required maxLength={120} className={rowInputWideClass} />
            </FormRow>
            <FormRow label={m.fType} htmlFor="np-type">
              <select id="np-type" name="partnerType" defaultValue="DESIGNER" className={rowSelectClass}>
                {PARTNER_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {partnerTypeLabel(t, locale)}
                  </option>
                ))}
              </select>
              <SelectChevrons />
            </FormRow>
            <FormRow label={m.fLogin} htmlFor="np-email" stacked required>
              <input
                id="np-email"
                name="email"
                type="email"
                required
                autoComplete="off"
                autoCapitalize="none"
                className={rowInputWideClass}
              />
            </FormRow>
            <FormRow label={m.fPassword(MIN_PASSWORD_LENGTH)} htmlFor="np-password" stacked required>
              <input
                id="np-password"
                name="password"
                type="text"
                required
                minLength={MIN_PASSWORD_LENGTH}
                autoComplete="new-password"
                className={rowInputWideClass}
              />
            </FormRow>
            <FormRow label={m.fPhone} htmlFor="np-phone" stacked>
              <input id="np-phone" name="phone" inputMode="tel" className={rowInputWideClass} />
            </FormRow>
            <FormRow label={m.fManager} htmlFor="np-manager" stacked>
              <select
                id="np-manager"
                name="managerId"
                defaultValue=""
                className={`${rowSelectClass} text-left text-ink [text-align-last:left]`}
              >
                {managerOptions}
              </select>
              <SelectChevrons />
            </FormRow>
          </FormSection>
          <SubmitButton size="lg" className="-mt-2 w-full">
            {m.create}
          </SubmitButton>
        </form>
      </details>

      <FilterChips
        className="mb-4"
        label={m.fType}
        items={[
          { href: typeHref(), label: m.all, active: !typeFilter },
          ...PARTNER_TYPES.map((t) => ({
            href: typeHref(t),
            label: partnerTypeLabel(t, locale),
            active: typeFilter === t,
          })),
        ]}
      />

      {partners.length === 0 ? (
        <EmptyState title={typeFilter ? m.emptyType : m.empty} />
      ) : (
        <ul className={`${LIST_BLOCK} mb-6`}>
          {partners.map((p) => (
            <li key={p.id} id={`p-${p.id}`} className="group/row scroll-mt-24">
              <details className="group/p">
                <summary className="flex cursor-pointer list-none items-center gap-3 ps-4 focus-visible:bg-ink/[0.06] focus-visible:outline-none active:bg-ink/[0.06] [&::-webkit-details-marker]:hidden">
                  <Avatar name={p.name} />
                  <div className="relative flex min-w-0 flex-1 items-center gap-2 py-3 pe-4 hairline-b group-last/row:hairline-transparent group-open/p:hairline-transparent">
                    <div className={`min-w-0 flex-1 ${p.isActive ? "" : "opacity-60"}`}>
                      <p className="break-words text-[17px] font-semibold leading-snug text-ink">{p.name}</p>
                      <p className="break-all text-[15px] leading-snug text-ink-2">
                        {[p.email, p.phone].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      {p.partnerType && <Badge variant="neutral">{partnerTypeLabel(p.partnerType, locale)}</Badge>}
                      {!p.isActive && <Badge variant="warning">{m.disabledBadge}</Badge>}
                    </span>
                    <ChevronDownIcon className="shrink-0 text-ink-2 transition-transform duration-150 group-open/p:rotate-180" />
                  </div>
                </summary>

                <div className="border-t border-line/60 bg-ink/[0.03] pb-4 pt-1">
                  <ul>
                    <ListRow
                      href={`/zayavki?partner=${encodeURIComponent(p.id)}`}
                      title={noColon(m.requests)}
                      after={requests.get(p.id) ?? 0}
                    />
                    {(() => {
                      const h = interests.get(p.id);
                      if (!h || (h.viewed.length === 0 && h.textures.length === 0)) return null;
                      return (
                        <RichRow
                          title={m.interestTitle}
                          subtitle={
                            <span className="tnum">
                              {[
                                h.viewed.length > 0 ? `${m.interestViewed} ${interestList(h.viewed)}` : null,
                                h.textures.length > 0 ? `${m.interestTextures} ${interestList(h.textures)}` : null,
                              ]
                                .filter(Boolean)
                                .join(" · ")
                                .replace(/^./, (c) => c.toUpperCase())}
                            </span>
                          }
                        />
                      );
                    })()}
                    <ListRow
                      title={noColon(m.manager)}
                      after={
                        p.partnerManagerId
                          ? (managerName.get(p.partnerManagerId) ?? m.managerDisabled)
                          : m.notAssigned
                      }
                    />
                  </ul>

                  <form action={updatePartner} className="mt-2">
                    <input type="hidden" name="id" value={p.id} />
                    <ul>
                      <FormRow label={m.fType} htmlFor={`pt-${p.id}`}>
                        <select
                          id={`pt-${p.id}`}
                          name="partnerType"
                          defaultValue={p.partnerType ?? "DESIGNER"}
                          className={rowSelectClass}
                        >
                          {PARTNER_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {partnerTypeLabel(t, locale)}
                            </option>
                          ))}
                        </select>
                        <SelectChevrons />
                      </FormRow>
                      <FormRow label={m.fManager} htmlFor={`pm-${p.id}`} stacked>
                        <select
                          id={`pm-${p.id}`}
                          name="managerId"
                          defaultValue={
                            p.partnerManagerId && managerName.has(p.partnerManagerId) ? p.partnerManagerId : ""
                          }
                          className={`${rowSelectClass} text-left text-ink [text-align-last:left]`}
                        >
                          {managerOptions}
                        </select>
                        <SelectChevrons />
                      </FormRow>
                    </ul>
                    <div className="px-4 pt-2">
                      <SubmitButton variant="secondary" className="w-full desk:w-auto">
                        {m.save}
                      </SubmitButton>
                    </div>
                  </form>

                  <form action={resetPartnerPassword} className="mt-3">
                    <input type="hidden" name="id" value={p.id} />
                    <ul>
                      <FormRow label={m.newPassword} htmlFor={`pp-${p.id}`}>
                        <input
                          id={`pp-${p.id}`}
                          name="password"
                          type="text"
                          required
                          minLength={MIN_PASSWORD_LENGTH}
                          autoComplete="new-password"
                          placeholder={m.passwordPlaceholder(MIN_PASSWORD_LENGTH)}
                          className={rowInputClass}
                        />
                      </FormRow>
                    </ul>
                    <div className="px-4 pt-2">
                      <SubmitButton variant="secondary" className="w-full desk:w-auto">
                        {m.change}
                      </SubmitButton>
                    </div>
                  </form>

                  <form action={setPartnerActive} className="px-4 pt-3">
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="active" value={p.isActive ? "0" : "1"} />
                    <SubmitButton variant={p.isActive ? "danger" : "primary"} className="w-full desk:w-auto">
                      {p.isActive ? m.disableLogin : m.enableLogin}
                    </SubmitButton>
                  </form>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function PlusIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width={22}
      height={22}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}
