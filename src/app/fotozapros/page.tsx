// TG-B1 / W6-B / W9-A — «Запросы на фото» (TZ §5.3, §1.8, §3, §5.9, §7).
// Server component.
//  • Menejer/egasi (canRequestPhoto): barcha so'rovlar + «Готово» + kimga ketgani.
//  • Sklad (canViewPhotoTasks): o'z navbati. Foto — shu sahifada (kamera /
//    galereya, RequestPhotoForm) yoki Telegram-botda; qoidalar bir xil.
// W9-A: dispatch is a deliberate broadcast to every linked WAREHOUSE worker;
// page shows WHO received Telegram delivery and which workers are TG-connected.
import InfoHint from "@/components/InfoHint";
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
import { closePhotoRequest, uploadRequestPhoto } from "./actions";
import RequestPhotoForm from "./RequestPhotoForm";
import { requestPhoto } from "@/app/poisk/actions";
import StonePickerField from "@/components/stone-picker/StonePickerField";
import Field, { inputClass } from "@/components/ui/Field";
import { Section } from "@/app/kamen/_ui/ios-blocks";
import { BULK_CLOSE_DEFAULT_DAYS } from "./bulk-close";
import BulkClosePanel from "./BulkClosePanel";
import { unlinkTelegram } from "@/app/accounts/actions";
import { getCapabilities, getCurrentUser } from "@/lib/session";
import NoAccess from "@/components/NoAccess";
import Card from "@/components/ui/Card";
import PageHeader from "@/components/ui/PageHeader";
import { ListRow, ListSection } from "@/components/ui/List";
import { buttonClass } from "@/components/ui/Button";
import Badge, { type BadgeVariant } from "@/components/ui/Badge";
import Alert from "@/components/ui/Alert";
import SubmitButton from "@/components/ui/SubmitButton";
import EmptyState from "@/components/ui/EmptyState";
import CollapsibleList from "@/components/ui/CollapsibleList";
import { formatTashkentDateTime } from "@/lib/datetime";
import { formatLocation } from "@/lib/locations";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import fotozapros from "@/i18n/fotozapros";
import PendingSubmit from "@/app/_components/PendingSubmit";

export async function generateMetadata(): Promise<Metadata> {
  return { title: fotozapros[await getLocale()].metaTitle };
}

export const dynamic = "force-dynamic";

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

/** Статус отправки одному складчику: «доставлено» / «ошибка: бот не настроен». */
function dispatchStatusRu(
  status: string,
  lastError: string | null,
  locale: Locale = "ru",
): string {
  const m = fotozapros[locale];
  if (status === "SENT") return m.dispatchSent;
  if (status !== "FAILED") return m.dispatchPending;
  const e = lastError ?? "";
  const why = e === "no_token"
    ? m.whyNoToken
    : e.startsWith("network")
      ? m.whyNetwork
      : e.startsWith("http_403")
        ? m.whyBlocked
        : e
          ? m.whyRejected
          : "";
  return why ? m.dispatchErrorWhy(why) : m.dispatchError;
}

/** «Telegram: 3 получателя · доставлено 2 · ошибка 1». */
function dispatchSummary(
  dispatches: { status: string }[],
  locale: Locale = "ru",
): string {
  const m = fotozapros[locale];
  const sent = dispatches.filter((d) => d.status === "SENT").length;
  const failed = dispatches.filter((d) => d.status === "FAILED").length;
  const rest = dispatches.length - sent - failed;
  return [
    m.recipients(dispatches.length),
    sent > 0 ? m.sentN(sent) : null,
    failed > 0 ? m.failedN(failed) : null,
    rest > 0 ? m.waitingN(rest) : null,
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
  const [caps, actor, locale] = await Promise.all([
    getCapabilities(),
    getCurrentUser(),
    getLocale(),
  ]);
  const m = fotozapros[locale];
  if (!caps.canViewPhotoTasks) {
    return (
      <main className="max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const canManageRequests = caps.canRequestPhoto;
  // «Отвязать Telegram» — действие управления аккаунтами (unlinkTelegram).
  const isOwner = caps.canManageAccounts;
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
    shot: first(spRaw.shot),
    shotErr: first(spRaw.shotErr),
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
    <main className="max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
      <PageHeader
        title={canManageRequests ? m.titleManage : m.titleTasks}
      />

      {sp.closed === "ok" && (
        <Alert variant="success" className="mb-4">
          {m.closedOne}
        </Alert>
      )}
      {sp.closed === "bulk" && (
        <Alert variant="success" className="mb-4">
          {m.closedBulk}{" "}
          <strong className="tnum">{sp.n ?? "0"}</strong>
          {sp.scope === "older"
            ? m.closedOlder(BULK_CLOSE_DEFAULT_DAYS)
            : sp.scope === "all"
              ? m.closedAll
              : ""}
          .
        </Alert>
      )}
      {sp.closeErr && (
        <Alert variant="danger" className="mb-4">
          {sp.closeErr}
        </Alert>
      )}
      {sp.shot === "ok" && (
        <Alert variant="success" className="mb-4">
          {m.photoSaved}
        </Alert>
      )}
      {sp.shotErr && (
        <Alert variant="danger" className="mb-4">
          {sp.shotErr}
        </Alert>
      )}

      {canManageRequests && (
        <Section className="max-w-[760px]" title={m.newTitle}>
          <form data-offline-kind="photoRequest" action={requestPhoto} className="flex flex-col gap-3">
            <input type="hidden" name="next" value="/fotozapros" />
            <Field id="photo-stone" label={m.newStone}>
              <StonePickerField context="photo" level="unit" name="batchId" id="photo-stone" required />
            </Field>
            <input
              name="comment"
              maxLength={500}
              placeholder={m.newCommentPh}
              aria-label={m.newCommentPh}
              className={inputClass}
            />
            <SubmitButton className="w-full md:w-auto md:self-start">{m.newSubmit}</SubmitButton>
          </form>
        </Section>
      )}

      {canManageRequests && pendingAll > 0 && (
        <BulkClosePanel
          pendingAll={pendingAll}
          pendingOlder={pendingOlder}
          defaultDays={BULK_CLOSE_DEFAULT_DAYS}
        />
      )}

      {canManageRequests && (
        <div className="mb-6 max-w-[760px]">
          {sp.tgUnlink === "ok" && (
            <Alert variant="success" className="mb-3">
              {m.tgUnlinked}
            </Alert>
          )}
          {sp.tgErr && (
            <Alert variant="danger" className="mb-3">
              {m.tgUnlinkFailed(sp.tgErr)}
            </Alert>
          )}
          {realLinked.length === 0 ? (
            <Alert variant="danger" className="mb-3">
              {m.noWorkersBefore}{" "}
              <Link href="/accounts" className="font-semibold underline">
                {m.noWorkersLink}
              </Link>{" "}
              {m.noWorkersAfter}
            </Alert>
          ) : null}
          <ListSection
            as="div"
            className="mb-0"
            title={m.workersTitle}
            titleAfter={<InfoHint text={m.workersIntro} className="-my-2.5 -me-2.5 desk:-my-1 desk:-me-1" />}
            footer={unlinkedActive.length > 0 ? m.linkHint : undefined}
          >
            {warehouseUsers.map((u) => {
              const demo = isDemoWarehouseAccount(u);
              const linked = Boolean(u.telegramId);
              const isOwnerChat = telegramIdMatchesOwner(
                u.telegramId,
                ownerTelegramIds,
              );
              return (
                <ListRow
                  key={u.id}
                  title={
                    <span className="text-ink">
                      {u.name}
                      {demo && (
                        <span className="ml-1.5 font-semibold text-warning">
                          {m.demo}
                        </span>
                      )}
                      {!u.isActive && (
                        <span className="ml-1.5 text-ink-2">{m.inactive}</span>
                      )}
                    </span>
                  }
                  subtitle={
                    <span className="tnum">
                      {linked ? (
                        <>
                          TG: {u.telegramId}
                          {isOwnerChat && (
                            <span className="ml-1 font-semibold text-danger">
                              {m.ownerChat}
                            </span>
                          )}
                          {demo && linked && (
                            <span className="ml-1 text-warning">
                              {m.demoNoTasks}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-warning">{m.tgNotLinked}</span>
                      )}
                    </span>
                  }
                  after={
                    isOwner && linked && u.isActive ? (
                      <form action={unlinkTelegram}>
                        <input type="hidden" name="userId" value={u.id} />
                        <input type="hidden" name="next" value="/fotozapros" />
                        <SubmitButton variant="danger" size="sm">
                          {m.unlink}
                        </SubmitButton>
                      </form>
                    ) : undefined
                  }
                />
              );
            })}
          </ListSection>
          {(demoLinked.length > 0 || ownerChatOnWarehouse.length > 0) && (
            <Alert variant="danger" className="mt-3">
              {ownerChatOnWarehouse.length > 0 ? (
                <>{m.ownerChatWarn}</>
              ) : (
                <>{m.demoLinkedWarn}</>
              )}
            </Alert>
          )}
        </div>
      )}

      {requests.length === 0 ? (
        <EmptyState
          title={canManageRequests ? m.emptyManage : m.emptyTasks}
        >
          {canManageRequests ? m.emptyManageBody : undefined}
        </EmptyState>
      ) : (
        <ul className="grid gap-4 xl:grid-cols-2 xl:items-start">
          {requests.map((r) => {
            const stoneName = r.batch.stoneType?.name ?? m.stoneFallback;
            const loc = r.batchLocation
              ? formatLocation(r.batchLocation.block, r.batchLocation.landmark, locale)
              : m.noLocation;
            const delivery = deliveryOf(r.dispatches);
            return (
              <li key={r.id}>
                <Card>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <h3 className="text-[17px] font-semibold text-ink">{stoneName}</h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {r.status === "PENDING" && canManageRequests && (
                        <Badge variant={DELIVERY_VARIANT[delivery]}>
                          {m.delivery[delivery]}
                        </Badge>
                      )}
                      <Badge variant={STATUS_VARIANT[r.status] ?? "neutral"}>
                        {m.status[r.status] ?? r.status}
                      </Badge>
                    </div>
                  </div>
                  <p className="mt-1 text-[15px] text-ink-2">{loc}</p>
                  {r.comment && (
                    <p className="mt-1 text-sm text-ink-2">
                      {m.commentLabel} {r.comment}
                    </p>
                  )}
                  <p className="mt-1 text-xs text-ink-2">
                    {formatTashkentDateTime(r.createdAt)}
                    {r.assignee ? ` · ${r.assignee.name}` : m.commonQueue}
                  </p>

                  {/* W9-A: who was targeted in Telegram (by chatId → user).
                      W2-1: по строке на складчика — свёрнуто в сводку. */}
                  {canManageRequests && r.dispatches.length > 0 && (
                    <div className="mt-3 rounded-field bg-ink/[0.04] px-3 py-2 text-sm">
                      <CollapsibleList
                        count={r.dispatches.length}
                        summary={dispatchSummary(r.dispatches, locale)}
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
                                  <span className="text-warning"> {m.demo}</span>
                                )}
                                <span
                                  className="text-ink-2"
                                  title={d.lastError ?? undefined}
                                >
                                  {" "}
                                  · {dispatchStatusRu(d.status, d.lastError, locale)}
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
                        {m.notDispatched}
                      </Alert>
                    )}

                  {r.photos.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {r.photos.map((photo) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={photo.id}
                          src={`/api/photo/${photo.id}`}
                          className="size-20 rounded-field bg-stone-100 object-cover"
                          alt={m.photoAlt}
                          loading="lazy"
                        />
                      ))}
                    </div>
                  )}
                  {caps.canManageWarehouse &&
                    r.status === "PENDING" &&
                    (!r.assigneeId || r.assigneeId === actor?.id) && (
                      <RequestPhotoForm requestId={r.id} action={uploadRequestPhoto} />
                    )}
                  {canManageRequests && r.status === "PENDING" && (
                    <form data-offline-kind="photoClose" action={closePhotoRequest} className="mt-3">
                      <input type="hidden" name="id" value={r.id} />
                      <PendingSubmit className={buttonClass("secondary", "md", "w-full sm:w-auto")}>
                        {m.closeRequest}
                      </PendingSubmit>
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
