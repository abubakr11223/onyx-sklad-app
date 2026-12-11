// Тендер ТЗ §4.1 (T-03) — «Теги»: владелец сам заводит, переименовывает и
// удаляет теги видов камня (без разработчика). Тег ставится в карточке камня
// («Характеристики и теги»), по нему фильтруют каталог и поиск.
// Внизу — архив видов камня: отсюда вид можно открыть и вернуть из архива
// (в поиске и каталоге архивных видов нет).

import type { Metadata } from "next";
import { db } from "@/lib/db";
import { sortByNameCI } from "@/lib/tag-sort";
import { getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import specsDict from "@/i18n/specs";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import PageHeader from "@/components/ui/PageHeader";
import EmptyState from "@/components/ui/EmptyState";
import { ListRow, ListSection } from "@/components/ui/List";
import { LIST_BLOCK } from "@/components/ui/ios";
import { ChevronDownIcon } from "@/components/ui/Icons";
import { FORM_MAIN, MoreLink, SearchBar } from "@/app/_ui-office/ios";
import { hrefWithParams } from "@/lib/catalog-chips";
import { LIST_PAGE, pageRows, parseListLimit, parseListQuery } from "@/lib/list-paging";
import { deleteTag } from "./actions";
import { NewTagForm, RenameTagForm } from "./TagNameForm";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: specsDict[await getLocale()].tagsPage.metaTitle };
}

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function TagsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const t = specsDict[locale].tagsPage;
  if (!caps.canManageTags) {
    return (
      <main className={FORM_MAIN}>
        <NoAccess />
      </main>
    );
  }
  const sp = await searchParams;
  const ok = first(sp.ok);
  const error = first(sp.error);
  const q = parseListQuery(sp.q);
  const limit = parseListLimit(sp.limit);
  const alimit = parseListLimit(sp.alimit);
  const nameWhere = q ? { name: { contains: q, mode: "insensitive" as const } } : {};

  const [tagNames, tagTotal, archivedRows] = await Promise.all([
    db.tag.findMany({ where: nameWhere, select: { id: true, name: true } }),
    db.tag.count(),
    db.stoneType.findMany({
      where: { isArchived: true, ...nameWhere },
      orderBy: { name: "asc" },
      take: alimit + 1,
      select: { id: true, name: true, rockType: true, code: true },
    }),
  ]);
  // Порядок — по алфавиту без регистра (сортировка БД — байтовая); счётчик
  // вида считает только действующие камни: архивные в списках не показываются.
  const tagPage = sortByNameCI(tagNames, locale).slice(0, limit + 1);
  const tagCounts = new Map(
    (
      await db.tag.findMany({
        where: { id: { in: tagPage.map((x) => x.id) } },
        select: {
          id: true,
          _count: { select: { stoneTypes: { where: { stoneType: { isArchived: false } } } } },
        },
      })
    ).map((x) => [x.id, x._count.stoneTypes]),
  );
  const tags = pageRows(
    tagPage.map((x) => ({ ...x, _count: { stoneTypes: tagCounts.get(x.id) ?? 0 } })),
    limit,
  );
  const archived = pageRows(archivedRows, alimit);

  return (
    <main className={FORM_MAIN}>
      <PageHeader title={t.title} />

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

      <NewTagForm />

      {tagTotal > 0 && (
        <form method="get" action="/tegi" role="search" className="mb-4">
          <SearchBar defaultValue={q} placeholder={t.searchPh} label={t.searchPh} submitLabel={t.search} />
        </form>
      )}

      {tagTotal === 0 ? (
        <EmptyState title={t.emptyTitle} />
      ) : tags.rows.length === 0 ? (
        <EmptyState title={t.noMatch} />
      ) : (
        <section className="mb-6">
          <ul className={LIST_BLOCK} aria-label={t.listTitle}>
            {tags.rows.map((tag) => (
              <li key={tag.id} className="group/row">
                <details className="group/t">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-4 py-3 focus-visible:bg-ink/[0.06] focus-visible:outline-none active:bg-ink/[0.06] [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0 flex-1 truncate text-[17px] text-ink">{tag.name}</span>
                    <span className="tnum shrink-0 text-[15px] text-ink-2">{t.stones(tag._count.stoneTypes)}</span>
                    <ChevronDownIcon className="shrink-0 text-ink-2 transition-transform duration-150 group-open/t:rotate-180" />
                  </summary>
                  <div className="border-t border-line/60 bg-ink/[0.03] px-4 pb-4 pt-3">
                    <RenameTagForm id={tag.id} name={tag.name} />
                    <form action={deleteTag} className="mt-3">
                      <input type="hidden" name="id" value={tag.id} />
                      <ConfirmSubmitButton message={t.deleteConfirm} size="md">
                        {t.delete}
                      </ConfirmSubmitButton>
                    </form>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}
      {tags.hasMore && (
        <MoreLink href={hrefWithParams("/tegi", sp, { limit: String(limit + LIST_PAGE), ok: null, error: null })}>
          {t.showMore}
        </MoreLink>
      )}

      <ListSection title={t.archivedTitle}>
        {archived.rows.length === 0 ? (
          <ListRow title={<span className="text-ink-2">{q ? t.noMatch : t.archivedEmpty}</span>} />
        ) : (
          archived.rows.map((st) => (
            <ListRow
              key={st.id}
              href={`/kamen/${st.id}#archive`}
              title={st.name}
              subtitle={st.rockType}
              after={<span className="font-mono text-[13px]">{st.code}</span>}
            />
          ))
        )}
      </ListSection>
      {archived.hasMore && (
        <MoreLink href={hrefWithParams("/tegi", sp, { alimit: String(alimit + LIST_PAGE), ok: null, error: null })}>
          {t.showMore}
        </MoreLink>
      )}
    </main>
  );
}
