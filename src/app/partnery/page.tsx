// ТЗ №20 L (§13.1) — «Партнёры»: дизайнеры, прорабы, подрядчики. Заводит
// владелец или менеджер (самостоятельной регистрации нет — партнёр видит
// остатки). Тип нужен для отчётов и фильтра «Заявок», права у всех одинаковые.
// Закреплённый менеджер получает в Telegram заявки и интересы партнёра.
import type { Metadata } from "next";
import Link from "next/link";
import type { PartnerType } from "@prisma/client";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { MIN_PASSWORD_LENGTH } from "@/lib/accounts";
import { PARTNER_TYPES, isPartnerType } from "@/lib/partners";
import { partnerTypeLabel } from "@/lib/partner-labels";
import { getLocale } from "@/lib/i18n/server";
import partnersDict from "@/i18n/partners";
import { createPartner, resetPartnerPassword, setPartnerActive, updatePartner } from "./actions";
import NoAccess from "@/components/NoAccess";
import Card from "@/components/ui/Card";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import SubmitButton from "@/components/ui/SubmitButton";
import { inputClass } from "@/components/ui/Field";
import { DisclosureChevron, summaryClass } from "@/components/ui/Icons";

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
      <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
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

  return (
    <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-6">
        <h1 className="text-display font-semibold text-ink">{m.title}</h1>
        <p className="mt-1 text-sm text-ink-2">
          {m.subtitle}
        </p>
      </header>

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

      <details className="mb-6 rounded-card border border-line bg-marble p-4" open={partners.length === 0}>
        <summary className={`${summaryClass} font-semibold text-ink`}>
          {m.newPartner}
          <DisclosureChevron />
        </summary>
        <form action={createPartner} className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-2">
            {m.fName}
            <input name="name" required maxLength={120} className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-2">
            {m.fType}
            <select name="partnerType" defaultValue="DESIGNER" className={inputClass}>
              {PARTNER_TYPES.map((t) => (
                <option key={t} value={t}>
                  {partnerTypeLabel(t, locale)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-2">
            {m.fLogin}
            <input name="email" type="email" required autoComplete="off" className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-2">
            {m.fPassword(MIN_PASSWORD_LENGTH)}
            <input
              name="password"
              type="text"
              required
              minLength={MIN_PASSWORD_LENGTH}
              autoComplete="new-password"
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-2">
            {m.fPhone}
            <input name="phone" inputMode="tel" className={inputClass} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-2">
            {m.fManager}
            <select name="managerId" defaultValue="" className={inputClass}>
              {managerOptions}
            </select>
          </label>
          <div className="sm:col-span-2">
            <SubmitButton>{m.create}</SubmitButton>
          </div>
        </form>
      </details>

      <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-sm text-ink-2">
          {m.fType}
          <select name="type" defaultValue={typeFilter ?? ""} className={inputClass}>
            <option value="">{m.all}</option>
            {PARTNER_TYPES.map((t) => (
              <option key={t} value={t}>
                {partnerTypeLabel(t, locale)}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="secondary" size="sm">
          {m.show}
        </Button>
      </form>

      {partners.length === 0 ? (
        <Card>
          <p className="text-sm text-ink-2">
            {typeFilter ? m.emptyType : m.empty}
          </p>
        </Card>
      ) : (
        <ul className="space-y-3">
          {partners.map((p) => (
            <li key={p.id} id={`p-${p.id}`}>
              <Card className={p.isActive ? "" : "opacity-70"}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{p.name}</p>
                    <p className="text-sm text-ink-2">
                      {[p.email, p.phone].filter(Boolean).join(" · ")}
                    </p>
                    <p className="mt-1 text-xs text-ink-2">
                      <Link
                        href={`/zayavki?partner=${encodeURIComponent(p.id)}`}
                        className="text-gold-deep underline"
                      >
                        {m.requests} <span className="tnum">{requests.get(p.id) ?? 0}</span>
                      </Link>
                      {" · "}
                      {m.manager}{" "}
                      {p.partnerManagerId
                        ? (managerName.get(p.partnerManagerId) ?? m.managerDisabled)
                        : m.notAssigned}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {p.partnerType && <Badge variant="neutral">{partnerTypeLabel(p.partnerType, locale)}</Badge>}
                    {!p.isActive && <Badge variant="warning">{m.disabledBadge}</Badge>}
                  </div>
                </div>

                <form action={updatePartner} className="mt-3 grid gap-2 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
                  <input type="hidden" name="id" value={p.id} />
                  <label className="flex flex-col gap-1 text-xs font-semibold text-ink-2">
                    {m.fType}
                    <select name="partnerType" defaultValue={p.partnerType ?? "DESIGNER"} className={inputClass}>
                      {PARTNER_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {partnerTypeLabel(t, locale)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold text-ink-2">
                    {m.fManager}
                    <select
                      name="managerId"
                      defaultValue={p.partnerManagerId && managerName.has(p.partnerManagerId) ? p.partnerManagerId : ""}
                      className={inputClass}
                    >
                      {managerOptions}
                    </select>
                  </label>
                  <SubmitButton variant="secondary" size="sm">
                    {m.save}
                  </SubmitButton>
                </form>

                <div className="mt-3 flex flex-wrap items-start gap-2">
                  <form action={setPartnerActive}>
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="active" value={p.isActive ? "0" : "1"} />
                    <SubmitButton variant={p.isActive ? "ghost" : "secondary"} size="sm">
                      {p.isActive ? m.disableLogin : m.enableLogin}
                    </SubmitButton>
                  </form>
                  <details>
                    <summary className={`${summaryClass} w-fit py-1.5 text-sm font-semibold text-honey-ink`}>
                      {m.newPassword}
                      <DisclosureChevron />
                    </summary>
                    <form action={resetPartnerPassword} className="mt-2 flex flex-wrap gap-2">
                      <input type="hidden" name="id" value={p.id} />
                      <input
                        name="password"
                        type="text"
                        required
                        minLength={MIN_PASSWORD_LENGTH}
                        autoComplete="new-password"
                        placeholder={m.passwordPlaceholder(MIN_PASSWORD_LENGTH)}
                        className={inputClass}
                      />
                      <SubmitButton size="sm">
                        {m.change}
                      </SubmitButton>
                    </form>
                  </details>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
