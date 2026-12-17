// T-14 — «Сотрудники» → «Роли»: список настраиваемых ролей. ТОЛЬКО владелец
// (реальная сессия, canManageAccounts — право владельца, ролью не выдаётся).
// Список рассчитан на большие объёмы: поиск по названию, фильтр
// «Активные | Архив», сортировка по названию, «Показать ещё» (фильтры в URL).

import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { capabilitiesForUser, isCustomBaseRole } from "@/lib/permissions";
import { roleLabel } from "@/lib/role-labels";
import { mapFlashCode, mapOkFlash } from "@/lib/form-errors";
import customRoles from "@/i18n/custom-roles";
import common from "@/i18n/common";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import Alert from "@/components/ui/Alert";
import EmptyState from "@/components/ui/EmptyState";
import SubmitButton from "@/components/ui/SubmitButton";
import { chipClass } from "@/components/ui/Badge";
import { ListRow, ListSection } from "@/components/ui/List";
import { buttonClass } from "@/components/ui/Button";
import { FORM_MAIN, SearchBar } from "@/app/_ui-office/ios";
import AccountsTabs from "./AccountsTabs";
import { archiveRole } from "./actions";

export const dynamic = "force-dynamic";

const PAGE = 50;
const MAX = 2000;

export async function generateMetadata(): Promise<Metadata> {
  return { title: customRoles[await getLocale()].metaTitle };
}

export default async function RolesPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string; q?: string; archived?: string; limit?: string }>;
}) {
  const me = await getRealSessionUser();
  if (!me || !capabilitiesForUser(me).canManageAccounts) {
    return (
      <main className={FORM_MAIN}>
        <NoAccess />
      </main>
    );
  }
  const sp = await searchParams;
  const locale = await getLocale();
  const t = customRoles[locale];
  const c = common[locale];
  const okMsg = mapOkFlash(sp.ok, t.ok, t.okFallback);
  const errMsg = mapFlashCode(sp.error, t.errors, t.errorFallback);

  const q = (sp.q ?? "").trim().slice(0, 60);
  const archived = sp.archived === "1";
  const limit = Math.min(MAX, Math.max(PAGE, Number.parseInt(sp.limit ?? "", 10) || PAGE));
  const where = {
    isArchived: archived,
    // Правка №41 — личные роли сотрудников («Тонкая настройка») здесь не списком.
    personalUserId: null,
    ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}),
  };
  const [roles, total, activeCount, archivedCount] = await Promise.all([
    db.roleDefinition.findMany({
      where,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      take: limit,
      select: { id: true, name: true, baseRole: true, _count: { select: { users: true } } },
    }),
    db.roleDefinition.count({ where }),
    db.roleDefinition.count({ where: { isArchived: false, personalUserId: null } }),
    db.roleDefinition.count({ where: { isArchived: true, personalUserId: null } }),
  ]);
  const base = (b: string) => t.basedOn(isCustomBaseRole(b) ? roleLabel(b, locale) : b);
  const href = (p: { archived?: boolean; limit?: number }) => {
    const u = new URLSearchParams();
    if (q) u.set("q", q);
    if (p.archived ?? archived) u.set("archived", "1");
    if (p.limit) u.set("limit", String(p.limit));
    const s = u.toString();
    return s ? `/accounts/roles?${s}` : "/accounts/roles";
  };

  return (
    <main className={FORM_MAIN}>
      <PageHeader
        title={t.title}
        actions={
          <Link href="/accounts/roles/new" className={buttonClass("primary", "md")}>
            {t.newRole}
          </Link>
        }
      />
      <AccountsTabs active="roles" locale={locale} />
      {okMsg && (
        <Alert variant="success" className="mb-4">
          {okMsg}
        </Alert>
      )}
      {errMsg && (
        <Alert variant="danger" className="mb-4">
          {errMsg}
        </Alert>
      )}

      <form method="get" action="/accounts/roles" className="mb-3">
        {archived && <input type="hidden" name="archived" value="1" />}
        <SearchBar defaultValue={q} placeholder={t.searchPlaceholder} label={t.searchPlaceholder} submitLabel={c.search} />
      </form>
      <div className="mb-4 flex gap-2">
        <Link href={href({ archived: false })} className={chipClass(!archived)} aria-current={!archived || undefined}>
          {t.tabRoles} <span className="tnum ml-1">{activeCount}</span>
        </Link>
        <Link
          href={q ? `/accounts/roles?q=${encodeURIComponent(q)}&archived=1` : "/accounts/roles?archived=1"}
          className={chipClass(archived)}
          aria-current={archived || undefined}
        >
          {t.archivedSection} <span className="tnum ml-1">{archivedCount}</span>
        </Link>
      </div>

      {roles.length === 0 ? (
        <EmptyState
          title={q ? t.nothingFound : t.empty}
          action={
            !q && !archived ? (
              <Link href="/accounts/roles/new" className={buttonClass("secondary", "md")}>
                {t.newRole}
              </Link>
            ) : undefined
          }
        />
      ) : (
        <ListSection>
          {roles.map((r) =>
            archived ? (
              <ListRow
                key={r.id}
                title={<span className="text-ink-2">{r.name}</span>}
                subtitle={base(r.baseRole)}
                chevron={false}
                after={
                  <form action={archiveRole}>
                    <input type="hidden" name="roleId" value={r.id} />
                    <input type="hidden" name="value" value="unarchive" />
                    <SubmitButton variant="ghost" size="sm">
                      {t.unarchive}
                    </SubmitButton>
                  </form>
                }
              />
            ) : (
              <ListRow
                key={r.id}
                href={`/accounts/roles/${r.id}`}
                title={r.name}
                subtitle={base(r.baseRole)}
                after={<span className="tnum">{t.usersCount(r._count.users)}</span>}
              />
            ),
          )}
        </ListSection>
      )}

      {total > roles.length && limit < MAX && (
        <Link href={href({ limit: limit + PAGE })} scroll={false} className={buttonClass("secondary", "md", "w-full")}>
          {t.showMore}
        </Link>
      )}
    </main>
  );
}
