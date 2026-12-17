// TZ №10+11 §7 — раздел «Клиенты». Список + фильтры.
// Access: canSeeClients; data scope: canSeeAllClients / manager own.

import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { type ClientType, type CurrencyMoney, type MoneyCurrency } from "@/lib/clients";
import { CLIENT_KINDS, isClientKind } from "@/lib/client-profile";
import clientProfile from "@/i18n/client-profile";
import { buttonClass } from "@/components/ui/Button";
import {
  CLIENTS_DIRECTORY_PAGE_SIZE,
  formatMoneyLineLoc,
  formatMoneyLoc,
  listClientsDirectoryPage,
} from "@/lib/clients-directory";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import common from "@/i18n/common";
import klienty from "@/i18n/klienty";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import EmptyState from "@/components/ui/EmptyState";
import Badge from "@/components/ui/Badge";
import PageHeader from "@/components/ui/PageHeader";
import { ListSection } from "@/components/ui/List";
import { Avatar, LIST_MAIN, MoreLink, RichRow, SearchBar } from "@/app/_ui-office/ios";
import FilterSelect from "@/app/_ui-office/FilterSelect";
import { pageSizeFor } from "@/lib/device";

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
      <main className={LIST_MAIN}>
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
  // T-02 — фильтр по подробному виду (вид по умолчанию из типа тоже считается).
  const kindRaw = first(sp.kind);
  const kind = isClientKind(kindRaw) ? kindRaw : "";
  const cp = clientProfile[locale];
  // W3-T5 — keyset-курсор страницы (name+id). Фильтры едут в ссылке вместе с ним.
  const after = first(sp.after) || null;
  const actorId = await currentActorId();

  const [page, managers] = await Promise.all([
    listClientsDirectoryPage(db, {
      q,
      type,
      kind,
      managerId: caps.canSeeAllClients ? managerId : undefined,
      canSeeAllClients: caps.canSeeAllClients,
      actorId,
      cursor: after,
      // Телефон: строка клиента — 4–5 строк текста, первая страница короче.
      pageSize: await pageSizeFor(CLIENTS_DIRECTORY_PAGE_SIZE, 15),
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
    if (kind) p.set("kind", kind);
    if (caps.canSeeAllClients && managerId) p.set("managerId", managerId);
    if (over.after) p.set("after", over.after);
    const s = p.toString();
    return "/klienty" + (s ? `?${s}` : "");
  };

  return (
    <main className={LIST_MAIN}>
      <PageHeader
        title={m.title}
        actions={
          <Link href="/klienty/new" className={buttonClass("primary", "md")}>
            {cp.addClient}
          </Link>
        }
      />

      {errText && (
        <Alert variant="danger" className="mb-4">
          {errText}
        </Alert>
      )}

      {/* GET-форма фильтров: поиск iOS + чипы-меню (выбор сразу ищет). */}
      <form role="search" className="mb-5 flex flex-col gap-3">
        <SearchBar
          id="q"
          defaultValue={q}
          placeholder={m.searchPlaceholder}
          label={c.search}
          submitLabel={m.find}
        />
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0">
          <FilterSelect id="type" name="type" label={m.type} defaultValue={type} active={Boolean(type)}>
            <option value="">{c.all}</option>
            <option value="B2C">{m.clientType.B2C}</option>
            <option value="B2B">{m.clientType.B2B}</option>
          </FilterSelect>
          <FilterSelect id="kind" name="kind" label={cp.kindFilter} defaultValue={kind} active={Boolean(kind)}>
            <option value="">{c.all}</option>
            {CLIENT_KINDS.map((k) => (
              <option key={k} value={k}>
                {cp.kinds[k]}
              </option>
            ))}
          </FilterSelect>
          {caps.canSeeAllClients && (
            <FilterSelect
              id="managerId"
              name="managerId"
              label={c.manager}
              defaultValue={managerId}
              active={Boolean(managerId)}
            >
              <option value="">{c.all}</option>
              {managers.map((mg) => (
                <option key={mg.id} value={mg.id}>
                  {mg.name}
                </option>
              ))}
            </FilterSelect>
          )}
        </div>
      </form>

      {clients.length === 0 ? (
        <AlertEmpty filtered={Boolean(q || type || kind || managerId)} locale={locale} />
      ) : (
        <>
          {/* ПК (≥1280): таблица; ниже — список iOS. */}
          <div className="onyx-table-wrap mb-6 hidden xl:block">
            <table className="onyx-table">
              <thead>
                <tr>
                  <th className="py-2 pl-3">{c.client}</th>
                  <th className="py-2 pl-3">{c.phone}</th>
                  <th className="py-2 pl-3 text-right">{m.colSales}</th>
                  {/* Правка №28 — покупки по валютам: $ и сум не смешиваются в одной ячейке. */}
                  <th className="whitespace-nowrap py-2 pl-3 text-right">{m.colPurchasesCur("$")}</th>
                  <th className="whitespace-nowrap py-2 pl-3 text-right">{m.colPurchasesCur(m.sum)}</th>
                  <th className="py-2 px-3 text-right">{m.colDebt}</th>
                  {caps.canSeeAllClients && <th className="py-2 px-3">{c.manager}</th>}
                </tr>
              </thead>
              <tbody>
                {clients.map((cl) => {
                  const usd = moneyIn(cl.purchaseTotals, "USD", locale);
                  const uzs = moneyIn(cl.purchaseTotals, "UZS", locale);
                  const debts = (["USD", "UZS"] as const)
                    .map((cur) => moneyIn(cl.activeDebtTotals, cur, locale))
                    .filter((x): x is string => x != null);
                  return (
                    <tr key={cl.id} className="align-top">
                      <td className="py-2.5 pl-3">
                        <Link
                          href={`/klienty/${cl.id}`}
                          className="font-medium text-ink hover:text-honey-ink hover:underline"
                        >
                          {cl.name}
                        </Link>
                        <span className="block text-[13px] text-ink-2">{cp.kinds[cl.kind]}</span>
                      </td>
                      <td className="tnum whitespace-nowrap py-2.5 pl-3 text-ink-2">{cl.phone}</td>
                      <td className="tnum py-2.5 pl-3 text-right">{cl.saleCount}</td>
                      <td className="tnum whitespace-nowrap py-2.5 pl-3 text-right">
                        {usd ?? <span className="text-ink-2">—</span>}
                      </td>
                      <td className="tnum whitespace-nowrap py-2.5 pl-3 text-right">
                        {uzs ?? <span className="text-ink-2">—</span>}
                      </td>
                      <td className="tnum whitespace-nowrap py-2.5 px-3 text-right">
                        {cl.hasActiveDebt ? (
                          <span className="flex flex-col items-end font-medium text-carnelian">
                            {debts.length > 0 ? debts.map((d) => <span key={d}>{d}</span>) : m.debtWord}
                          </span>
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
          <ListSection className="xl:hidden">
            {clients.map((cl) => {
              const money = formatMoneyLineLoc(cl.purchaseTotals, locale);
              const debt = formatMoneyLineLoc(cl.activeDebtTotals, locale);
              return (
                <RichRow
                  key={cl.id}
                  href={`/klienty/${cl.id}`}
                  media={<Avatar name={cl.name} />}
                  // Имя — своя строка во всю ширину (до 2 строк), долг — плашкой ниже:
                  // сумма справа сжимала длинные названия до слова в строке.
                  title={<span className="line-clamp-2 break-words font-semibold">{cl.name}</span>}
                  subtitle={
                    <>
                      {cl.hasActiveDebt && (
                        <span className="mb-1 mt-0.5 block">
                          <Badge variant="danger" className="tnum max-w-full whitespace-normal">
                            {m.colDebt}: {debt || m.debtWord}
                          </Badge>
                        </span>
                      )}
                      <span className="tnum">{cl.phone}</span> · {cp.kinds[cl.kind]}
                      <span className="block">
                        {m.salesCount} <span className="tnum">{cl.saleCount}</span>
                        {money && (
                          <>
                            {" · "}
                            <span className="tnum text-ink">{money}</span>
                          </>
                        )}
                      </span>
                      {caps.canSeeAllClients && (
                        <span className="block text-[13px]">
                          {c.manager}: {cl.managerName}
                        </span>
                      )}
                    </>
                  }
                />
              );
            })}
          </ListSection>
        </>
      )}

      {/* Инвариант /poisk: ссылка есть ровно тогда, когда есть следующая строка. */}
      {page.nextCursor && (
        <MoreLink href={buildHref({ after: page.nextCursor })}>{c.showMore}</MoreLink>
      )}
    </main>
  );
}

/** Сумма в одной валюте (или null, если в ней нет покупок / долга). */
function moneyIn(rows: ReadonlyArray<CurrencyMoney>, cur: MoneyCurrency, locale: Locale): string | null {
  const r = rows.find((x) => x.currency === cur && Number(x.amount) !== 0);
  return r ? formatMoneyLoc(r.amount, cur, locale) : null;
}

function AlertEmpty({ filtered, locale }: { filtered: boolean; locale: Locale }) {
  const m = klienty[locale];
  return filtered ? (
    <EmptyState title={m.nothingFoundTitle} />
  ) : (
    <EmptyState title={m.emptyTitle} />
  );
}
