// Уведомления в приложении: всё, что бот шлёт в Telegram (фотозапрос,
// отгрузка, продажа, приёмка, заявки, напоминания…), — здесь же, и у тех,
// кто бот не привязал. Нажатие — отметить прочитанным и открыть раздел.
// Только свои строки; текст — на языке читателя (src/lib/notifications.ts).

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { listNotifications, renderNotification } from "@/lib/notifications";
import { formatTashkentDateTime } from "@/lib/datetime";
import notificationsDict from "@/i18n/notifications";
import PageHeader from "@/components/ui/PageHeader";
import EmptyState from "@/components/ui/EmptyState";
import { ListSection, RowChevronIcon } from "@/components/ui/List";
import { LIST_ITEM, merge } from "@/components/ui/ios";
import SubmitButton from "@/components/ui/SubmitButton";
import { FORM_MAIN } from "@/app/_ui-office/ios";
import { markAllReadAction, openNotificationAction } from "./actions";
import RowSubmit from "./RowSubmit";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: notificationsDict[await getLocale()].metaTitle };
}

export default async function NotificationsPage() {
  const [user, locale] = await Promise.all([getCurrentUser(), getLocale()]);
  if (!user) redirect("/login?next=/uvedomleniya");
  const t = notificationsDict[locale];
  const rows = await listNotifications(db, user.id);
  const now = new Date();
  const hasUnread = rows.some((r) => r.readAt == null);

  return (
    <main className={FORM_MAIN}>
      <PageHeader
        title={t.title}
        actions={
          hasUnread ? (
            <form action={markAllReadAction}>
              <SubmitButton variant="secondary" size="md">
                {t.markAllRead}
              </SubmitButton>
            </form>
          ) : null
        }
      />

      {rows.length === 0 ? (
        <EmptyState title={t.empty} />
      ) : (
        <ListSection>
          {rows.map((n) => {
            const unread = n.readAt == null;
            return (
              <li key={n.id} className="group/row" data-unread={unread ? "1" : undefined}>
                <form action={openNotificationAction}>
                  <input type="hidden" name="id" value={n.id} />
                  <RowSubmit
                    className={merge(
                      LIST_ITEM.contentLink,
                      "w-full text-left focus-visible:outline-none focus-visible:bg-ink/[0.06] disabled:opacity-60",
                    )}
                  >
                    <div className={merge(LIST_ITEM.media, "items-center")}>
                      <span
                        aria-hidden="true"
                        className={merge("block size-2.5 rounded-full", unread ? "bg-honey" : "bg-transparent")}
                      />
                    </div>
                    <div className={merge(LIST_ITEM.inner, "min-w-0 group-last/row:hairline-transparent")}>
                      <div className={merge(LIST_ITEM.titleWrap, "gap-2")}>
                        <div className={merge("min-w-0 flex-1 leading-snug", unread && "font-semibold")}>
                          {renderNotification(n, locale, now)}
                        </div>
                        <RowChevronIcon />
                      </div>
                      <div className={merge(LIST_ITEM.text, "tnum text-[15px] leading-snug")}>
                        {formatTashkentDateTime(n.createdAt)}
                      </div>
                    </div>
                  </RowSubmit>
                </form>
              </li>
            );
          })}
        </ListSection>
      )}
    </main>
  );
}
