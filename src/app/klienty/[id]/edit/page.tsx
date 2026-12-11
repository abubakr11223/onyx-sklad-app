// Тендер ТЗ T-02 — «Изменить клиента». Правит автор карточки или владелец
// (то же правило проверяет saveClientAction → lib/client-save.ts).

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { canAccessDirectoryRecord } from "@/lib/clients-directory";
import { clientFormValues } from "@/lib/client-profile";
import type { ClientType } from "@/lib/clients";
import NoAccess from "@/components/NoAccess";
import EmptyState from "@/components/ui/EmptyState";
import PageHeader from "@/components/ui/PageHeader";
import { buttonClass } from "@/components/ui/Button";
import { FORM_MAIN } from "@/app/_ui-office/ios";
import clientProfile from "@/i18n/client-profile";
import klienty from "@/i18n/klienty";
import ClientForm from "../../ClientForm";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: clientProfile[await getLocale()].editMetaTitle };
}

export default async function EditClientPage({ params }: { params: Promise<{ id: string }> }) {
  const caps = await getCapabilities();
  if (!caps.canSeeClients) {
    return (
      <main className={FORM_MAIN}>
        <NoAccess />
      </main>
    );
  }
  const { id } = await params;
  const locale = await getLocale();
  const t = clientProfile[locale];
  const row = await db.client.findUnique({
    where: { id },
    select: {
      id: true,
      managerId: true,
      name: true,
      type: true,
      phone: true,
      kind: true,
      email: true,
      extraContacts: true,
      comment: true,
      source: true,
      sourceNote: true,
      messengers: true,
      requisites: true,
    },
  });
  if (!row) notFound();
  const actorId = await currentActorId();
  if (
    !canAccessDirectoryRecord({
      canSeeAllClients: caps.canSeeAllClients,
      actorId,
      recordManagerId: row.managerId,
    })
  ) {
    return (
      <main className={FORM_MAIN}>
        <EmptyState
          title={t.errors.forbidden}
          action={
            <Link href={`/klienty/${row.id}`} className={buttonClass("secondary", "md")}>
              {klienty[locale].back}
            </Link>
          }
        />
      </main>
    );
  }
  return (
    <main className={FORM_MAIN}>
      <PageHeader title={t.editTitle} subtitle={row.name} />
      <ClientForm clientId={row.id} initial={clientFormValues({ ...row, type: row.type as ClientType })} />
    </main>
  );
}
