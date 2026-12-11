// Тендер ТЗ §4.3.1 (T-21) — справочник «Поставщики»: список, новый,
// правка, архив. Ведут владелец и зав. складом (canManageSuppliers).
// В приёмке поставщика выбирают из этого списка (или заводят «+ новый»).

import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import specsDict from "@/i18n/specs";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import SubmitButton from "@/components/ui/SubmitButton";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import PageHeader from "@/components/ui/PageHeader";
import EmptyState from "@/components/ui/EmptyState";
import { buttonClass } from "@/components/ui/Button";
import { LIST_BLOCK } from "@/components/ui/ios";
import { ChevronDownIcon } from "@/components/ui/Icons";
import { FORM_MAIN, MoreLink, SearchBar } from "@/app/_ui-office/ios";
import { hrefWithParams } from "@/lib/catalog-chips";
import { LIST_PAGE, pageRows, parseListLimit, parseListQuery } from "@/lib/list-paging";
import { setSupplierArchived } from "./actions";
import SupplierForm from "./SupplierForm";
import { supplierListWhere } from "@/lib/suppliers";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: specsDict[await getLocale()].suppliers.metaTitle };
}

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function SuppliersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const t = specsDict[locale].suppliers;
  if (!caps.canManageSuppliers) {
    return (
      <main className={FORM_MAIN}>
        <NoAccess />
      </main>
    );
  }
  const sp = await searchParams;
  const ok = first(sp.ok);
  const error = first(sp.error);
  const showArchived = first(sp.archived) === "1";
  const q = parseListQuery(sp.q);
  const limit = parseListLimit(sp.limit);

  const [rows, total] = await Promise.all([
    db.supplier.findMany({
      where: supplierListWhere(q, showArchived),
      orderBy: [{ isArchived: "asc" }, { name: "asc" }],
      take: limit + 1,
      select: {
        id: true,
        name: true,
        country: true,
        phone: true,
        contact: true,
        comment: true,
        isArchived: true,
        _count: { select: { batches: true } },
      },
    }),
    db.supplier.count({ where: showArchived ? undefined : { isArchived: false } }),
  ]);
  const page = pageRows(rows, limit);

  return (
    <main className={FORM_MAIN}>
      <PageHeader
        title={t.title}
        actions={
          <Link
            href={hrefWithParams("/postavshchiki", sp, {
              archived: showArchived ? null : "1",
              limit: null,
              ok: null,
              error: null,
            })}
            className={buttonClass("ghost", "md", "-mx-3 px-3")}
          >
            {showArchived ? t.hideArchived : t.showArchived}
          </Link>
        }
      />

      {ok && t.ok[ok] && (
        <Alert variant="success" className="mb-4">
          {t.ok[ok]}
        </Alert>
      )}
      {error && (
        <Alert variant="danger" className="mb-4">
          {t.err[error] ?? t.err.failed}
        </Alert>
      )}

      <details className="group/new mb-6" open={total === 0 || undefined}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-card bg-marble px-4 py-3 text-[17px] font-medium text-honey-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 active:bg-ink/[0.06] [&::-webkit-details-marker]:hidden">
          <span aria-hidden="true" className="text-[22px] leading-none">
            +
          </span>
          <span className="flex-1">{t.newTitle}</span>
          <ChevronDownIcon className="shrink-0 text-ink-2 transition-transform duration-150 group-open/new:rotate-180" />
        </summary>
        <SupplierForm />
      </details>

      {total > 0 && (
        <form method="get" action="/postavshchiki" role="search" className="mb-4">
          {showArchived && <input type="hidden" name="archived" value="1" />}
          <SearchBar defaultValue={q} placeholder={t.searchPh} label={t.searchPh} submitLabel={t.search} />
        </form>
      )}

      {total === 0 ? (
        <EmptyState title={t.emptyTitle} />
      ) : page.rows.length === 0 ? (
        <EmptyState title={t.noMatch} />
      ) : (
        <ul className={`${LIST_BLOCK} mb-6`} aria-label={t.listTitle}>
          {page.rows.map((s) => (
            <li key={s.id} id={`s-${s.id}`} className="group/row scroll-mt-24">
              <details className="group/s">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-4 py-3 focus-visible:bg-ink/[0.06] focus-visible:outline-none active:bg-ink/[0.06] [&::-webkit-details-marker]:hidden">
                  <div className={`min-w-0 flex-1 ${s.isArchived ? "opacity-60" : ""}`}>
                    <p className="break-words text-[17px] font-semibold leading-snug text-ink">{s.name}</p>
                    {(s.country || s.phone || s.contact) && (
                      <p className="break-words text-[15px] leading-snug text-ink-2">
                        {[s.country, s.contact, s.phone].filter(Boolean).join(" · ")}
                      </p>
                    )}
                  </div>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="tnum text-[15px] text-ink-2">{t.batches(s._count.batches)}</span>
                    {s.isArchived && <Badge variant="neutral">{t.archivedBadge}</Badge>}
                  </span>
                  <ChevronDownIcon className="shrink-0 text-ink-2 transition-transform duration-150 group-open/s:rotate-180" />
                </summary>
                <div className="border-t border-line/60 bg-ink/[0.03] px-0 pb-4 pt-3">
                  <SupplierForm
                    supplierId={s.id}
                    initial={{
                      name: s.name,
                      country: s.country ?? "",
                      phone: s.phone ?? "",
                      contact: s.contact ?? "",
                      comment: s.comment ?? "",
                    }}
                  />
                  <form action={setSupplierArchived} className="mt-3 px-4">
                    <input type="hidden" name="id" value={s.id} />
                    <input type="hidden" name="archived" value={s.isArchived ? "0" : "1"} />
                    {s.isArchived ? (
                      <SubmitButton variant="ghost" size="md">
                        {t.unarchive}
                      </SubmitButton>
                    ) : (
                      <ConfirmSubmitButton message={`${t.archive}: «${s.name}»?`} size="md">
                        {t.archive}
                      </ConfirmSubmitButton>
                    )}
                  </form>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
      {page.hasMore && (
        <MoreLink href={hrefWithParams("/postavshchiki", sp, { limit: String(limit + LIST_PAGE), ok: null, error: null })}>
          {t.showMore}
        </MoreLink>
      )}
    </main>
  );
}
