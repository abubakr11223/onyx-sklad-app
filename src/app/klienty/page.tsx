// TZ №10+11 §7 — раздел «Клиенты». Список + фильтры.
// Access: canSeeClients; data scope: canSeeAllClients / manager own.

import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { type ClientType } from "@/lib/clients";
import {
  CLIENTS_DIRECTORY_PAGE_SIZE,
  formatMoneyLineLoc,
  listClientsDirectoryPage,
} from "@/lib/clients-directory";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import common from "@/i18n/common";
import klienty from "@/i18n/klienty";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/ui/EmptyState";
import Badge from "@/components/ui/Badge";
import Button, { buttonClass } from "@/components/ui/Button";
import Field, { inputClass } from "@/components/ui/Field";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: klienty[await getLocale()].metaTitle };
}

type SP = Record<string, string | string[] | undefined>;
function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

export default async function KlientyPage({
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
  const m = klienty[locale];
  const c = common[locale];
  // Ошибка из setClientLocaleAction по чужой / удалённой карточке.
  const errCode = first(sp.err);
  const errText =
    errCode === "denied" || errCode === "notfound" ? m.errors[errCode] : null;
  const q = first(sp.q);
  const typeRaw = first(sp.type);
  const type =
    typeRaw === "B2C" || typeRaw === "B2B" ? (typeRaw as ClientType) : "";
  const managerId = first(sp.managerId);
  // W3-T5 — keyset-курсор страницы (name+id). Фильтры едут в ссылке вместе с ним.
  const after = first(sp.after) || null;
  const actorId = await currentActorId();

  const [page, managers] = await Promise.all([
    listClientsDirectoryPage(db, {
      q,
      type,
      managerId: caps.canSeeAllClients ? managerId : undefined,
      canSeeAllClients: caps.canSeeAllClients,
      actorId,
      cursor: after,
      pageSize: CLIENTS_DIRECTORY_PAGE_SIZE,
    }),
    caps.canSeeAllClients
      ? db.user.findMany({
          where: {
            isActive: true,
            role: { in: ["OWNER", "MANAGER"] },
          },
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        })
      : Promise.resolve([] as { id: string; name: string }[]),
  ]);

  const clients = page.items;

  // Ссылка «Показать ещё» несёт текущие фильтры: страница 2 обязана быть
  // страницей 2 ТОГО ЖЕ списка, а не всего справочника.
  const buildHref = (over: { after?: string }) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (type) p.set("type", type);
    if (caps.canSeeAllClients && managerId) p.set("managerId", managerId);
    if (over.after) p.set("after", over.after);
    const s = p.toString();
    return "/klienty" + (s ? `?${s}` : "");
  };

  return (
    <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-4">
        <h1 className="text-display font-semibold text-ink">{m.title}</h1>
      </header>

      {errText && (
        <Alert variant="danger" className="mb-4">
          {errText}
        </Alert>
      )}

      <Card className="mb-4">
        <form className="grid grid-cols-2 gap-3 sm:flex sm:flex-row sm:flex-wrap sm:items-end">
          <div className="col-span-2 sm:min-w-[12rem] sm:flex-1">
          <Field id="q" label={c.search}>
            <input
              id="q"
              name="q"
              defaultValue={q}
              placeholder={m.searchPlaceholder}
              className={inputClass}
            />
          </Field>
          </div>
          <Field id="type" label={m.type}>
            <select
              id="type"
              name="type"
              defaultValue={type}
              className={inputClass}
            >
              <option value="">{c.all}</option>
              <option value="B2C">{m.clientType.B2C}</option>
              <option value="B2B">{m.clientType.B2B}</option>
            </select>
          </Field>
          {caps.canSeeAllClients && (
            <Field id="managerId" label={c.manager}>
              <select
                id="managerId"
                name="managerId"
                defaultValue={managerId}
                className={inputClass}
              >
                <option value="">{c.all}</option>
                {managers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Button type="submit" className="col-span-2 sm:mb-0.5">
            {m.find}
          </Button>
        </form>
      </Card>

      {clients.length === 0 ? (
        <AlertEmpty filtered={Boolean(q || type || managerId)} locale={locale} />
      ) : (
        <>
          {/* ТЗ №20 §8: список — таблица; на телефоне — карточки (§9). */}
          <div className="onyx-table-wrap hidden lg:block">
            <table className="onyx-table">
              <thead>
                <tr>
                  <th className="py-2 pl-3">{c.client}</th>
                  <th className="py-2 pl-3">{m.type}</th>
                  <th className="py-2 pl-3">{c.phone}</th>
                  <th className="py-2 pl-3 text-right">{m.colSales}</th>
                  <th className="py-2 pl-3 text-right">{m.colPurchases}</th>
                  <th className="py-2 pl-3 text-right">{m.colDebt}</th>
                  {caps.canSeeAllClients && <th className="py-2 px-3">{c.manager}</th>}
                </tr>
              </thead>
              <tbody>
                {clients.map((cl) => {
                  const money = formatMoneyLineLoc(cl.purchaseTotals, locale);
                  const debt = formatMoneyLineLoc(cl.activeDebtTotals, locale);
                  return (
                    <tr key={cl.id} className="align-top">
                      <td className="py-2.5 pl-3">
                        <Link
                          href={`/klienty/${cl.id}`}
                          className="font-medium text-ink hover:text-honey-ink hover:underline"
                        >
                          {cl.name}
                        </Link>
                      </td>
                      <td className="py-2.5 pl-3">
                        <Badge variant="neutral">{m.clientType[cl.type]}</Badge>
                      </td>
                      <td className="tnum whitespace-nowrap py-2.5 pl-3 text-ink-2">{cl.phone}</td>
                      <td className="tnum py-2.5 pl-3 text-right">{cl.saleCount}</td>
                      <td className="tnum py-2.5 pl-3 text-right">{money || <span className="text-ink-2">—</span>}</td>
                      <td className="tnum py-2.5 pl-3 text-right">
                        {cl.hasActiveDebt ? (
                          <span className="font-medium text-carnelian">{debt || m.debtWord}</span>
                        ) : (
                          <span className="text-ink-2">—</span>
                        )}
                      </td>
                      {caps.canSeeAllClients && (
                        <td className="py-2.5 px-3 text-ink-2">{cl.managerName}</td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        <ul className="flex flex-col gap-2 lg:hidden">
          {clients.map((cl) => {
            const money = formatMoneyLineLoc(cl.purchaseTotals, locale);
            const debt = formatMoneyLineLoc(cl.activeDebtTotals, locale);
            return (
              <li key={cl.id}>
                <Link
                  href={`/klienty/${cl.id}`}
                  className="block rounded-card border border-line bg-marble p-4 transition-colors duration-150 hover:border-line-strong"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant="neutral">{m.clientType[cl.type]}</Badge>
                    {cl.hasActiveDebt && (
                      <Badge variant="danger">{m.debtWord}{debt ? `: ${debt}` : ""}</Badge>
                    )}
                  </div>
                  <p className="mt-2 text-base font-medium text-ink">{cl.name}</p>
                  <p className="tnum text-sm text-ink-2">{cl.phone}</p>
                  <p className="mt-1 text-sm text-ink-2">
                    {m.salesCount} {cl.saleCount}
                    {money && (
                      <>
                        {" · "}
                        <span className="tnum font-medium text-ink">{money}</span>
                      </>
                    )}
                  </p>
                  {caps.canSeeAllClients && (
                    <p className="mt-0.5 text-xs text-ink-2">
                      {c.manager}: {cl.managerName}
                    </p>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
        </>
      )}

      {/* Инвариант /poisk: ссылка есть ровно тогда, когда есть следующая строка. */}
      {page.nextCursor && (
        <div className="mt-4">
          <Link
            href={buildHref({ after: page.nextCursor })}
            className={buttonClass("secondary", "sm")}
          >
            {c.showMore} →
          </Link>
        </div>
      )}
    </main>
  );
}

function AlertEmpty({ filtered, locale }: { filtered: boolean; locale: Locale }) {
  const m = klienty[locale];
  return filtered ? (
    <EmptyState title={m.nothingFoundTitle}>{m.changeFilters}</EmptyState>
  ) : (
    <EmptyState title={m.emptyTitle}>
      {m.emptyBody}
    </EmptyState>
  );
}
