// Тендер ТЗ T-11 — «Новая задача». ?clientId= — из карточки клиента
// («+ задача»), ?date= — из дня календаря. Менеджер ставит задачу себе,
// владелец выбирает исполнителя.

import type { Metadata } from "next";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { todayTashkentISO } from "@/lib/datetime";
import { clientVisibleWhere } from "@/lib/clients";
import { isYmd } from "@/lib/manager-tasks";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import { FORM_MAIN } from "@/app/_ui-office/ios";
import zadachi from "@/i18n/zadachi";
import TaskForm from "../TaskForm";
import { loadTaskFormOptions } from "../task-page-data";
import { taskBackPath } from "../task-form-state";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: zadachi[await getLocale()].newMetaTitle };
}

type SP = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

export default async function NewTaskPage({ searchParams }: { searchParams: Promise<SP> }) {
  const caps = await getCapabilities();
  const actorId = await currentActorId();
  if (!caps.canSeeClients || !actorId) {
    return (
      <main className={FORM_MAIN}>
        <NoAccess />
      </main>
    );
  }
  const sp = await searchParams;
  const t = zadachi[await getLocale()];
  const actor = { canSeeAllClients: caps.canSeeAllClients, actorId };
  // Клиент из ссылки — только если автор его видит.
  const wantedClient = first(sp.clientId);
  const clientId =
    wantedClient &&
    (await db.client.count({ where: { AND: [{ id: wantedClient }, clientVisibleWhere(actor)] } })) > 0
      ? wantedClient
      : "";
  const date = isYmd(first(sp.date)) ? first(sp.date) : todayTashkentISO();
  const { assignees, clients } = await loadTaskFormOptions(actor, clientId || null);
  const back = clientId ? `/klienty/${clientId}` : taskBackPath(first(sp.back));

  return (
    <main className={FORM_MAIN}>
      <PageHeader title={t.newTitle} />
      <TaskForm
        initial={{ title: "", comment: "", dueDate: date, dueTime: "", assigneeId: actorId, clientId }}
        assignees={assignees}
        clients={clients}
        back={back}
      />
    </main>
  );
}
