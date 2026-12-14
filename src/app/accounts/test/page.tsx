// «Тестовые роли» — владелец создаёт набор тестовых учёток (менеджер, склад,
// зав. складом, дизайнер) и получает для каждой ссылку входа, чтобы пройти
// её сценарии. Только OWNER по реальной сессии; ссылки — /login/test.
import type { Metadata } from "next";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { getRealSessionUser } from "@/lib/session";
import { capabilitiesForUser } from "@/lib/permissions";
import type { Role } from "@/lib/permissions";
import { getLocale } from "@/lib/i18n/server";
import { roleLabel } from "@/lib/role-labels";
import { signTestLoginToken } from "@/lib/auth";
import { mapFlashCode, mapOkFlash } from "@/lib/form-errors";
import { TEST_EMAILS, TEST_LINK_TTL_MS, TEST_ROLES, testLoginPath } from "@/lib/test-roles";
import testRolesDict from "@/i18n/test-roles";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import PageHeader from "@/components/ui/PageHeader";
import SubmitButton from "@/components/ui/SubmitButton";
import { ListSection } from "@/components/ui/List";
import { FORM_MAIN } from "@/app/_ui-office/ios";
import AccountsTabs from "../roles/AccountsTabs";
import CopyLink from "./CopyLink";
import { addTestStones, disableTestRoles, ensureTestRoles, renewTestLinks } from "./actions";
import { TEST_PREFIX } from "@/lib/test-stones";

export const dynamic = "force-dynamic";
// Кнопка «Добавить тестовые камни» — 24 приёмки и загрузка фото за раз.
export const maxDuration = 300;

export async function generateMetadata(): Promise<Metadata> {
  return { title: testRolesDict[await getLocale()].metaTitle };
}

/** Срок ссылок, выданных при этом показе страницы. */
function linkExpiry(): number {
  return Date.now() + TEST_LINK_TTL_MS;
}

async function requestOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

export default async function TestRolesPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string; n?: string; c?: string }>;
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
  const t = testRolesDict[locale];
  const okMsg =
    sp.ok === "stones" ? t.stonesAdded(Number(sp.n) || 0, Number(sp.c) || 0) : mapOkFlash(sp.ok, t.ok, t.okFallback);
  const errMsg = mapFlashCode(sp.error, t.errors, t.errorFallback);

  const users = await db.user.findMany({
    where: { email: { in: [...TEST_EMAILS] } },
    select: { id: true, email: true, isActive: true, tokenVersion: true },
  });
  const byEmail = new Map(users.map((u) => [u.email, u]));
  const allActive = TEST_ROLES.every((r) => byEmail.get(r.email)?.isActive);
  const anyActive = users.some((u) => u.isActive);
  const [testStones, testClients] = await Promise.all([
    db.stoneType.count({ where: { name: { startsWith: TEST_PREFIX } } }),
    db.client.count({ where: { name: { startsWith: TEST_PREFIX } } }),
  ]);

  const origin = await requestOrigin();
  const expiresAtMs = linkExpiry();
  const until = new Date(expiresAtMs).toLocaleDateString(locale === "uz" ? "uz-UZ" : "ru-RU", {
    day: "numeric",
    month: "long",
  });

  const rows = await Promise.all(
    TEST_ROLES.map(async (spec) => {
      const u = byEmail.get(spec.email);
      const token = u?.isActive ? await signTestLoginToken(u.id, u.tokenVersion, expiresAtMs) : "";
      return { spec, user: u, url: token ? origin + testLoginPath(token) : "" };
    }),
  );
  const noSecret = anyActive && rows.every((r) => !r.url);

  return (
    <main className={FORM_MAIN}>
      <PageHeader title={t.title} />
      <AccountsTabs active="test" locale={locale} />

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
      {noSecret && (
        <Alert variant="danger" className="mb-4">
          {t.noSecret}
        </Alert>
      )}

      <p className="mb-4 px-1 text-sm text-ink-muted">{t.intro}</p>

      <ListSection>
        <div className="px-4 py-3" data-test-stones>
          <div className="font-semibold">{t.stonesTitle}</div>
          <div className="text-sm text-ink-muted">{t.stonesCount(testStones, testClients)}</div>
          <form action={addTestStones} className="mt-3">
            <SubmitButton variant="secondary" className="w-full">
              {testStones ? t.stonesMore : t.stonesAdd}
            </SubmitButton>
          </form>
        </div>
      </ListSection>
      <div className="mb-6" />

      {!allActive && (
        <form action={ensureTestRoles} className="mb-6">
          <SubmitButton className="w-full">{users.length ? t.recreate : t.create}</SubmitButton>
        </form>
      )}

      {users.length > 0 && (
        <div className="space-y-4" data-test-roles>
          {rows.map(({ spec, user, url }) => (
            <ListSection key={spec.key}>
              <div className="px-4 py-3" data-test-role={spec.key}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold">{spec.name[locale]}</div>
                    <div className="text-sm text-ink-muted">{roleLabel(spec.role as Role, locale)}</div>
                  </div>
                  {!user?.isActive && <Badge variant="neutral">{t.off}</Badge>}
                </div>
                {url && (
                  <>
                    <input
                      readOnly
                      value={url}
                      aria-label={spec.name[locale]}
                      className="mt-2 w-full truncate rounded-lg bg-ink/[0.05] px-3 py-2 font-mono text-xs text-ink-muted"
                    />
                    <div className="mt-2 flex items-center gap-2">
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="rounded-lg bg-honey px-4 py-1.5 text-sm font-semibold text-white"
                        data-test-login={spec.key}
                      >
                        {t.open}
                      </a>
                      <CopyLink url={url} label={t.copy} done={t.copied} />
                    </div>
                  </>
                )}
                <details className="mt-2">
                  <summary className="cursor-pointer text-sm font-medium">{t.tasks}</summary>
                  <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
                    {t.scenarios[spec.key].map((task) => (
                      <li key={task}>{task}</li>
                    ))}
                  </ol>
                </details>
              </div>
            </ListSection>
          ))}
          {anyActive && <p className="px-1 text-xs text-ink-muted">{t.validUntil(until)}</p>}
        </div>
      )}

      {anyActive && (
        <div className="mt-6 flex flex-col gap-3">
          <form action={renewTestLinks}>
            <SubmitButton variant="secondary" className="w-full" title={t.renewHint}>
              {t.renew}
            </SubmitButton>
          </form>
          <form action={disableTestRoles}>
            <SubmitButton variant="ghost" className="w-full">
              {t.disable}
            </SubmitButton>
          </form>
        </div>
      )}
    </main>
  );
}
