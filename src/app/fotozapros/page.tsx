// TG-B1 / W6-B / W9-A — «Запросы на фото» (TZ §5.3, §1.8, §3, §5.9, §7).
// Server component.
//  • Menejer/egasi (canRequestPhoto): barcha so'rovlar + «Готово» + kimga ketgani.
//  • Sklad (canViewPhotoTasks): o'z navbati. Foto — Telegram.
// W9-A: dispatch is a deliberate broadcast to every linked WAREHOUSE worker;
// page shows WHO received Telegram delivery and which workers are TG-connected.
import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { sendMessage } from "@/lib/telegram";
import {
  isDemoWarehouseAccount,
  photoTasksListWhere,
  redispatchPendingPhotoRequests,
  telegramIdMatchesOwner,
} from "@/lib/photo-requests";
import { closePhotoRequest } from "./actions";
import { BULK_CLOSE_DEFAULT_DAYS } from "./bulk-close";
import BulkClosePanel from "./BulkClosePanel";
import { unlinkTelegram } from "@/app/accounts/actions";
import { getCapabilities, getCurrentUser } from "@/lib/session";
import NoAccess from "@/components/NoAccess";
import Card from "@/components/ui/Card";
import Badge, { type BadgeVariant } from "@/components/ui/Badge";
import Alert from "@/components/ui/Alert";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import CollapsibleList from "@/components/ui/CollapsibleList";
import { countRu } from "@/lib/list-summary";
import { formatTashkentDateTime } from "@/lib/datetime";
import { formatLocation } from "@/lib/locations";

export const metadata: Metadata = {
  title: "Запросы на фото — Onyx",
};

export const dynamic = "force-dynamic";

const STATUS_RU: Record<string, string> = {
  PENDING: "ожидает",
  DONE: "готово",
  CANCELLED: "отменён",
};

const STATUS_VARIANT: Record<string, BadgeVariant> = {
  PENDING: "warning",
  DONE: "success",
  CANCELLED: "neutral",
};

// BUG-04 — доставка в Telegram (по записям PhotoDispatch). SENT есть → доставлено;
// иначе если есть FAILED → ошибка; ничего → ещё не отправлено (ждёт re-dispatch).
type DeliveryState = "delivered" | "failed" | "waiting";

function deliveryOf(
  dispatches: { status: string }[],
): DeliveryState {
  if (dispatches.some((d) => d.status === "SENT")) return "delivered";
  if (dispatches.some((d) => d.status === "FAILED")) return "failed";
  return "waiting";
}

const DELIVERY_RU: Record<DeliveryState, string> = {
  delivered: "доставлено",
  failed: "ошибка доставки",
  waiting: "не доставлено",
};

/** Статус отправки одному складчику: «доставлено» / «ошибка: бот не настроен». */
function dispatchStatusRu(status: string, lastError: string | null): string {
  if (status === "SENT") return "доставлено";
  if (status !== "FAILED") return "ожидает отправки";
  const e = lastError ?? "";
  const why = e === "no_token"
    ? "бот не настроен"
    : e.startsWith("network")
      ? "нет связи с Telegram"
      : e.startsWith("http_403")
        ? "бот заблокирован"
        : e
          ? "Telegram отклонил сообщение"
          : "";
  return why ? `ошибка: ${why}` : "ошибка";
}

/** «Telegram: 3 получателя · доставлено 2 · ошибка 1». */
function dispatchSummary(dispatches: { status: string }[]): string {
  const sent = dispatches.filter((d) => d.status === "SENT").length;
  const failed = dispatches.filter((d) => d.status === "FAILED").length;
  const rest = dispatches.length - sent - failed;
  return [
    `Telegram: ${countRu(dispatches.length, "получатель", "получателя", "получателей")}`,
    sent > 0 ? `доставлено ${sent}` : null,
    failed > 0 ? `ошибка ${failed}` : null,
    rest > 0 ? `ожидает ${rest}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

const DELIVERY_VARIANT: Record<DeliveryState, BadgeVariant> = {
  delivered: "success",
  failed: "danger",
  waiting: "neutral",
};

function first(
  v: string | string[] | undefined,
): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/**
 * Граница «старее N дней» для массового закрытия фотозапросов.
 * Async намеренно: часы читаются в момент выборки, а не в теле рендера
 * (см. комментарий на месте вызова).
 */
async function bulkCloseCutoff(): Promise<Date> {
  return new Date(Date.now() - BULK_CLOSE_DEFAULT_DAYS * 24 * 60 * 60 * 1000);
}

export default async function FotozaprosPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  // READ: canViewPhotoTasks (OWNER/MANAGER/WAREHOUSE). CREATE/close: canRequestPhoto.
  const [caps, actor] = await Promise.all([
    getCapabilities(),
    getCurrentUser(),
  ]);
  if (!caps.canViewPhotoTasks) {
    return (
      <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const canManageRequests = caps.canRequestPhoto;
  const isOwner = actor?.role === "OWNER";
  const listWhere = photoTasksListWhere({
    canRequestPhoto: canManageRequests,
    actorId: actor?.id ?? null,
  });

  const spRaw = searchParams ? await searchParams : {};
  const sp = {
    tgUnlink: first(spRaw.tgUnlink),
    tgErr: first(spRaw.tgErr),
    closed: first(spRaw.closed),
    closeErr: first(spRaw.closeErr),
    n: first(spRaw.n),
    scope: first(spRaw.scope),
  };

  // BUG-04 — lazy sweep: faqat menejer/egasi sahifasida (dispatch nazorati).
  // W11-A: redispatch also skips demo warehouse chats.
  // Must finish before reading requests/dispatches (sweep mutates dispatch rows).
  if (canManageRequests) {
    try {
      await redispatchPendingPhotoRequests({ db, sendMessage });
    } catch (e) {
      console.warn(
        "[fotozapros] re-dispatch sweep xatosi (sahifa ochilaveradi):",
        e,
      );
    }
  }

  // Часы читаем ВНУТРИ запроса, а не в теле рендера: это async Server Component,
  // но правило react-hooks/purity (справедливо для клиентских компонентов) видит
  // здесь нечистый вызов. Вынос в await-функцию убирает и предупреждение, и сам
  // повод для него — «сейчас» фиксируется в момент выборки, а не выше по коду.
  const olderCutoff = await bulkCloseCutoff();

  // After sweep: warehouse panel + request list + bulk counts are independent —
  // parallelize (region RTT multiplies sequential cost).
  const [warehouseUsers, ownerTelegramRows, requests, pendingAll, pendingOlder] =
    await Promise.all([
      canManageRequests
        ? db.user.findMany({
            where: { role: { in: ["WAREHOUSE", "WAREHOUSE_LEAD"] } },
            orderBy: { name: "asc" },
            take: 100,
            select: {
              id: true,
              name: true,
              phone: true,
              telegramId: true,
              isActive: true,
            },
          })
        : Promise.resolve(
            [] as Array<{
              id: string;
              name: string;
              phone: string | null;
              telegramId: string | null;
              isActive: boolean;
            }>,
          ),
      canManageRequests
        ? db.user.findMany({
            where: { role: "OWNER", telegramId: { not: null } },
            select: { telegramId: true },
            take: 10,
          })
        : Promise.resolve([] as Array<{ telegramId: string | null }>),
      db.photoRequest.findMany({
        where: listWhere,
        orderBy: { createdAt: "desc" },
        take: 50,
        include: {
          batch: { include: { stoneType: true } },
          batchLocation: true,
          assignee: true,
          photos: { select: { id: true }, orderBy: { createdAt: "asc" } },
          dispatches: {
            select: {
              status: true,
              chatId: true,
              attempts: true,
              lastError: true,
            },
            orderBy: { createdAt: "asc" },
            take: 50,
          },
        },
      }),
      canManageRequests
        ? db.photoRequest.count({ where: { status: "PENDING" } })
        : Promise.resolve(0),
      canManageRequests
        ? db.photoRequest.count({
            where: { status: "PENDING", createdAt: { lt: olderCutoff } },
          })
        : Promise.resolve(0),
    ]);

  const ownerTelegramIds = ownerTelegramRows.map((u) => u.telegramId);

  const linkedWorkers = warehouseUsers.filter(
    (u) => u.isActive && u.telegramId,
  );
  const realLinked = linkedWorkers.filter((u) => !isDemoWarehouseAccount(u));
  const unlinkedActive = warehouseUsers.filter(
    (u) => u.isActive && !u.telegramId,
  );
  const demoLinked = linkedWorkers.filter((u) => isDemoWarehouseAccount(u));
  const ownerChatOnWarehouse = linkedWorkers.filter((u) =>
    telegramIdMatchesOwner(u.telegramId, ownerTelegramIds),
  );

  // Map telegram chatId → warehouse user for display names.
  const tgToWorker = new Map(
    warehouseUsers
      .filter((u) => u.telegramId)
      .map((u) => [u.telegramId as string, u]),
  );

  return (
    <main className="max-w-[1440px] p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-6">
        <h1 className="text-display font-semibold text-ink">
          {canManageRequests ? "Запросы на фото" : "Задачи на фото"}
        </h1>
        <p className="mt-1 text-sm text-ink-2">
          {canManageRequests
            ? "Запросы уходят складчикам в Telegram, фото приходят в бот."
            : "Фото отправляйте в Telegram-бот."}
        </p>
      </header>

      {sp.closed === "ok" && (
        <Alert variant="success" className="mb-4">
          Запрос закрыт.
        </Alert>
      )}
      {sp.closed === "bulk" && (
        <Alert variant="success" className="mb-4">
          Закрыто запросов:{" "}
          <strong className="tnum">{sp.n ?? "0"}</strong>
          {sp.scope === "older"
            ? ` (старше ${BULK_CLOSE_DEFAULT_DAYS} дн.)`
            : sp.scope === "all"
              ? " (все открытые)"
              : ""}
          .
        </Alert>
      )}
      {sp.closeErr && (
        <Alert variant="danger" className="mb-4">
          {sp.closeErr}
        </Alert>
      )}

      {canManageRequests && pendingAll > 0 && (
        <BulkClosePanel
          pendingAll={pendingAll}
          pendingOlder={pendingOlder}
          defaultDays={BULK_CLOSE_DEFAULT_DAYS}
        />
      )}

      {canManageRequests && (
        <Card className="mb-6">
          <h2 className="text-base font-semibold text-ink">
            Складчики и Telegram
          </h2>
          <p className="mt-1 text-sm text-ink-2">
            Запросы получают активные складчики с Telegram, кроме демо-аккаунтов.
          </p>
          {sp.tgUnlink === "ok" && (
            <Alert variant="success" className="mt-3">
              Telegram отвязан.
            </Alert>
          )}
          {sp.tgErr && (
            <Alert variant="danger" className="mt-3">
              Не удалось отвязать Telegram ({sp.tgErr}).
            </Alert>
          )}
          {realLinked.length === 0 ? (
            <Alert variant="danger" className="mt-3">
              Нет складчиков с Telegram — запросы не доставляются. Добавьте
              складчика в{" "}
              <Link href="/accounts" className="font-semibold underline">
                «Сотрудники»
              </Link>{" "}
              и попросите нажать /start в боте.
            </Alert>
          ) : null}
          <ul className="mt-3 space-y-2">
            {warehouseUsers.map((u) => {
              const demo = isDemoWarehouseAccount(u);
              const linked = Boolean(u.telegramId);
              const isOwnerChat = telegramIdMatchesOwner(
                u.telegramId,
                ownerTelegramIds,
              );
              return (
                <li
                  key={u.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-field border border-line bg-ink/[0.02] px-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-ink">
                      {u.name}
                      {demo && (
                        <span className="ml-1.5 font-semibold text-warning">
                          · демо
                        </span>
                      )}
                      {!u.isActive && (
                        <span className="ml-1.5 text-ink-2">· неактивен</span>
                      )}
                    </span>
                    <p className="tnum text-ink-2">
                      {linked ? (
                        <>
                          TG: {u.telegramId}
                          {isOwnerChat && (
                            <span className="ml-1 font-semibold text-danger">
                              · ваш личный Telegram
                            </span>
                          )}
                          {demo && linked && (
                            <span className="ml-1 text-warning">
                              · не получает задачи
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-warning">Telegram не привязан</span>
                      )}
                    </p>
                  </div>
                  {isOwner && linked && u.isActive && (
                    <form action={unlinkTelegram}>
                      <input type="hidden" name="userId" value={u.id} />
                      <input type="hidden" name="next" value="/fotozapros" />
                      <Button type="submit" variant="danger" size="sm">
                        Отвязать
                      </Button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
          {(demoLinked.length > 0 || ownerChatOnWarehouse.length > 0) && (
            <Alert variant="danger" className="mt-3">
              {ownerChatOnWarehouse.length > 0 ? (
                <>
                  У складчика указан ваш личный Telegram — отвяжите его.
                </>
              ) : (
                <>
                  К демо-складчику привязан Telegram — отвяжите его и привяжите
                  реального складчика.
                </>
              )}
            </Alert>
          )}
          {unlinkedActive.length > 0 && (
            <p className="mt-2 text-xs text-ink-2">
              Чтобы привязать Telegram, укажите телефон в карточке сотрудника и
              нажмите /start в боте.
            </p>
          )}
        </Card>
      )}

      {requests.length === 0 ? (
        <EmptyState
          title={canManageRequests ? "Запросов на фото пока нет" : "Открытых задач нет"}
        >
          {canManageRequests ? "Запросить фото можно в карточке камня." : undefined}
        </EmptyState>
      ) : (
        <ul className="space-y-3">
          {requests.map((r) => {
            const stoneName = r.batch.stoneType?.name ?? "камень";
            const loc = r.batchLocation
              ? formatLocation(r.batchLocation.block, r.batchLocation.landmark)
              : "локация не указана";
            const delivery = deliveryOf(r.dispatches);
            return (
              <li key={r.id}>
                <Card>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <h3 className="text-base font-semibold text-ink">{stoneName}</h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {r.status === "PENDING" && canManageRequests && (
                        <Badge variant={DELIVERY_VARIANT[delivery]}>
                          {DELIVERY_RU[delivery]}
                        </Badge>
                      )}
                      <Badge variant={STATUS_VARIANT[r.status] ?? "neutral"}>
                        {STATUS_RU[r.status] ?? r.status}
                      </Badge>
                    </div>
                  </div>
                  <p className="mt-1 text-sm text-ink-2">{loc}</p>
                  {r.comment && (
                    <p className="mt-1 text-sm text-ink-2">
                      Комментарий: {r.comment}
                    </p>
                  )}
                  <p className="mt-1 text-xs text-ink-2">
                    {formatTashkentDateTime(r.createdAt)}
                    {r.assignee ? ` · ${r.assignee.name}` : " · общая очередь"}
                  </p>

                  {/* W9-A: who was targeted in Telegram (by chatId → user).
                      W2-1: по строке на складчика — свёрнуто в сводку. */}
                  {canManageRequests && r.dispatches.length > 0 && (
                    <div className="mt-2 rounded-field border border-line bg-paper px-3 py-2 text-sm">
                      <CollapsibleList
                        count={r.dispatches.length}
                        summary={dispatchSummary(r.dispatches)}
                      >
                        <ul className="space-y-0.5">
                          {r.dispatches.map((d) => {
                            const worker = tgToWorker.get(d.chatId);
                            const label = worker?.name ?? `TG ${d.chatId}`;
                            const demo = worker
                              ? isDemoWarehouseAccount(worker)
                              : false;
                            return (
                              <li key={`${r.id}-${d.chatId}`} className="text-ink">
                                <span className="font-medium">{label}</span>
                                {demo && (
                                  <span className="text-warning"> · демо</span>
                                )}
                                <span
                                  className="text-ink-2"
                                  title={d.lastError ?? undefined}
                                >
                                  {" "}
                                  · {dispatchStatusRu(d.status, d.lastError)}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </CollapsibleList>
                    </div>
                  )}
                  {canManageRequests &&
                    r.status === "PENDING" &&
                    r.dispatches.length === 0 && (
                      <Alert variant="warning" className="mt-2">
                        Запрос никому не отправлен — проверьте Telegram складчиков.
                      </Alert>
                    )}

                  {r.photos.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {r.photos.map((photo) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={photo.id}
                          src={`/api/photo/${photo.id}`}
                          className="h-20 w-20 rounded-field border border-line object-cover"
                          alt="фото"
                          loading="lazy"
                        />
                      ))}
                    </div>
                  )}
                  {canManageRequests && r.status === "PENDING" && (
                    <form action={closePhotoRequest} className="mt-3">
                      <input type="hidden" name="id" value={r.id} />
                      <button
                        type="submit"
                        className="rounded-field border border-line bg-ink/[0.03] px-3 py-1.5 text-sm font-semibold text-ink transition-colors duration-150 hover:bg-ink/[0.06]"
                      >
                        Закрыть запрос
                      </button>
                    </form>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
