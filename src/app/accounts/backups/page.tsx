// Резервные копии в собственном хранилище (cron/backup → src/lib/backup-storage).
// Только владелец. Файл отдаётся через /api/backups/[name] (проверка сессии),
// прямой ссылки на хранилище нет — оно закрытое.
import type { Metadata } from "next";
import PageHeader from "@/components/ui/PageHeader";
import { ListRow, ListSection } from "@/components/ui/List";
import { buttonClass } from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import NoAccess from "@/components/NoAccess";
import { FORM_MAIN } from "@/app/_ui-office/ios";
import { getRealSessionUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { formatTashkentDateTime } from "@/lib/datetime";
import { listBackups, resolveBackupDriver, type StoredBackup } from "@/lib/backup-storage";
import accountsDict from "@/i18n/accounts";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: accountsDict[await getLocale()].backups.metaTitle };
}

function sizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default async function BackupsPage() {
  const me = await getRealSessionUser();
  if (!me || me.role !== "OWNER") {
    return (
      <main className={FORM_MAIN}>
        <NoAccess />
      </main>
    );
  }
  const t = accountsDict[await getLocale()].backups;
  const configured = resolveBackupDriver() !== "none";
  let items: StoredBackup[] = [];
  let failed = false;
  if (configured) {
    try {
      items = await listBackups();
    } catch (e) {
      failed = true;
      console.error(`[accounts/backups] ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return (
    <main className={FORM_MAIN}>
      <PageHeader title={t.title} />
      {!configured ? (
        <Alert variant="warning">{t.notConfigured}</Alert>
      ) : failed ? (
        <Alert variant="danger">{t.loadFailed}</Alert>
      ) : items.length === 0 ? (
        <Alert variant="info">{t.empty}</Alert>
      ) : (
        <ListSection>
          {items.map((b) => (
            <ListRow
              key={b.name}
              title={<span className="break-all">{b.name}</span>}
              subtitle={`${formatTashkentDateTime(new Date(b.uploadedAt))} · ${sizeLabel(b.size)}`}
              after={
                <a
                  href={`/api/backups/${encodeURIComponent(b.name)}`}
                  download={b.name}
                  className={buttonClass("secondary", "sm")}
                >
                  {t.download}
                </a>
              }
            />
          ))}
        </ListSection>
      )}
    </main>
  );
}
