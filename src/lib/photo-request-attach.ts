// Фото по запросу — из приложения (страница /fotozapros), не только из
// Telegram-бота. Правила те же, что у бота (src/lib/telegram-webhook.ts,
// handlePhoto), чтобы склад получал одинаковый результат любым путём:
//  • фото может прислать только складчик (canManageWarehouse);
//  • запрос должен быть открыт (PENDING) и быть в общей очереди или моим;
//  • запрос на узор → фото-образец узора (SAMPLE), запрос закрывается;
//  • запрос на плиты, плита ещё не выделена → каждое фото = новая «Плита №N»
//    + фото в одной транзакции (separateSlabWithPhoto); запрос НЕ закрывается
//    (§6.1: менеджер закрывает «Готово», когда плит достаточно);
//  • плита уже есть → просто ещё одно фото этой плиты;
//  • менеджеру — уведомление в Telegram (ошибка уведомления фото не отменяет).

import type { SeparateSlabInput, SeparateSlabPhotoInput } from "@/lib/slab-separation";
import { tgMessages } from "@/lib/telegram-i18n";
import { isLocale, type Locale } from "@/lib/i18n/locale";

export type AttachPhotoResult =
  | "saved"
  | "not_found"
  | "closed"
  | "not_mine"
  | "slab_full"
  | "slab_failed";

export interface AttachRequest {
  id: string;
  status: string;
  assigneeId: string | null;
  managerId: string;
  batchId: string;
  slabId: string | null;
  batchPatternId: string | null;
  batch: { stoneTypeId: string; stoneType: { name: string } | null };
  batchLocation: { block: string; landmark: string } | null;
}

export interface AttachPhotoDeps {
  db: {
    photoRequest: {
      findUnique(args: {
        where: { id: string };
        include: {
          batch: { select: { stoneTypeId: true; stoneType: { select: { name: true } } } };
          batchLocation: { select: { block: true; landmark: true } };
        };
      }): Promise<AttachRequest | null>;
      update(args: {
        where: { id: string };
        data: { status: "DONE"; completedAt: Date };
      }): Promise<unknown>;
    };
    photo: {
      create(args: {
        data: {
          storageKey: string;
          kind: "SLAB" | "SAMPLE";
          takenAt: Date;
          takenById: string;
          stoneTypeId: string;
          slabId: string | null;
          batchPatternId?: string | null;
          photoRequestId: string;
        };
      }): Promise<unknown>;
    };
    user: {
      findUnique(args: {
        where: { id: string };
        select: { telegramId: true; locale: true };
      }): Promise<{ telegramId: string | null; locale: string | null } | null>;
    };
  };
  separateSlabWithPhoto(input: SeparateSlabInput, photo: SeparateSlabPhotoInput): Promise<string>;
  sendMessage(chatId: string, text: string): Promise<unknown>;
}

const REQUEST_INCLUDE = {
  batch: { select: { stoneTypeId: true, stoneType: { select: { name: true } } } },
  batchLocation: { select: { block: true, landmark: true } },
} as const;

/** Можно ли этому складчику прислать фото по запросу (без записи в базу). */
export function canAttach(
  request: Pick<AttachRequest, "status" | "assigneeId"> | null,
  userId: string,
): Exclude<AttachPhotoResult, "saved" | "slab_full" | "slab_failed"> | "ok" {
  if (!request) return "not_found";
  if (request.status !== "PENDING") return "closed";
  if (request.assigneeId && request.assigneeId !== userId) return "not_mine";
  return "ok";
}

export async function loadAttachRequest(
  deps: Pick<AttachPhotoDeps, "db">,
  requestId: string,
): Promise<AttachRequest | null> {
  return deps.db.photoRequest.findUnique({ where: { id: requestId }, include: REQUEST_INCLUDE });
}

/**
 * Привязать уже загруженное фото (storageKey) к запросу. Права на роль
 * (canManageWarehouse) проверяет вызывающий — здесь только правила запроса.
 */
export async function attachRequestPhoto(
  deps: AttachPhotoDeps,
  args: { requestId: string; userId: string; storageKey: string },
): Promise<AttachPhotoResult> {
  const request = await loadAttachRequest(deps, args.requestId);
  const check = canAttach(request, args.userId);
  if (check !== "ok" || !request) return check === "ok" ? "not_found" : check;

  const takenAt = new Date();
  if (request.batchPatternId) {
    // Узор: образец узора, без плиты; одно фото закрывает запрос.
    await deps.db.photo.create({
      data: {
        storageKey: args.storageKey,
        kind: "SAMPLE",
        takenAt,
        takenById: args.userId,
        stoneTypeId: request.batch.stoneTypeId,
        slabId: null,
        batchPatternId: request.batchPatternId,
        photoRequestId: request.id,
      },
    });
    await deps.db.photoRequest.update({
      where: { id: request.id },
      data: { status: "DONE", completedAt: takenAt },
    });
  } else if (request.slabId == null) {
    const loc = request.batchLocation;
    try {
      await deps.separateSlabWithPhoto(
        {
          batchId: request.batchId,
          stoneTypeId: request.batch.stoneTypeId,
          photoRequestId: request.id,
          block: loc?.block ?? "?",
          landmark: loc?.landmark ?? "?",
          needsCheck: loc == null,
          separatedById: args.userId,
        },
        { storageKey: args.storageKey, takenById: args.userId },
      );
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === "INSUFFICIENT_REMAINDER") return "slab_full";
      if (code === "BATCH_NOT_FOUND") return "slab_failed";
      throw err;
    }
  } else {
    await deps.db.photo.create({
      data: {
        storageKey: args.storageKey,
        kind: "SLAB",
        takenAt,
        takenById: args.userId,
        stoneTypeId: request.batch.stoneTypeId,
        slabId: request.slabId,
        photoRequestId: request.id,
      },
    });
  }

  try {
    const manager = await deps.db.user.findUnique({
      where: { id: request.managerId },
      select: { telegramId: true, locale: true },
    });
    if (manager?.telegramId) {
      const locale: Locale = isLocale(manager.locale) ? manager.locale : "ru";
      const mm = tgMessages(locale);
      await deps.sendMessage(
        manager.telegramId,
        mm.managerPhotoReady(request.batch.stoneType?.name ?? mm.stoneFallback),
      );
    }
  } catch (err) {
    console.error("[fotozapros] уведомление менеджеру не ушло (фото сохранено):", err);
  }
  return "saved";
}
