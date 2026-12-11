// Тендер ТЗ T-02 — «Новый клиент» из раздела «Клиенты» (раньше клиент
// появлялся только в форме продажи). Доступ: canSeeClients; карточка
// записывается на того, кто её завёл (managerId).

import type { Metadata } from "next";
import { getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { clientFormValues } from "@/lib/client-profile";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import { FORM_MAIN } from "@/app/_ui-office/ios";
import clientProfile from "@/i18n/client-profile";
import ClientForm from "../ClientForm";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: clientProfile[await getLocale()].newMetaTitle };
}

export default async function NewClientPage() {
  const caps = await getCapabilities();
  if (!caps.canSeeClients) {
    return (
      <main className={FORM_MAIN}>
        <NoAccess />
      </main>
    );
  }
  const t = clientProfile[await getLocale()];
  return (
    <main className={FORM_MAIN}>
      <PageHeader title={t.newTitle} />
      <ClientForm initial={clientFormValues(null)} />
    </main>
  );
}
