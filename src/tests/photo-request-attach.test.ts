// Фото по запросу из приложения (src/lib/photo-request-attach.ts) — те же
// правила, что у Telegram-бота: чей запрос, открыт ли, плита/узор, уведомление.
import { describe, expect, it, vi } from "vitest";
import {
  attachRequestPhoto,
  canAttach,
  type AttachPhotoDeps,
  type AttachRequest,
} from "@/lib/photo-request-attach";

function req(over: Partial<AttachRequest> = {}): AttachRequest {
  return {
    id: "r1",
    status: "PENDING",
    assigneeId: null,
    managerId: "m1",
    batchId: "b1",
    slabId: null,
    batchPatternId: null,
    batch: { stoneTypeId: "st1", stoneType: { name: "Оникс" } },
    batchLocation: { block: "A", landmark: "у ворот" },
    ...over,
  };
}

function deps(request: AttachRequest | null, opts: { slabErr?: string; managerTg?: string | null } = {}) {
  const d = {
    db: {
      photoRequest: {
        findUnique: vi.fn(async () => request),
        update: vi.fn(async () => ({})),
      },
      photo: { create: vi.fn(async () => ({})) },
      user: {
        findUnique: vi.fn(async () => ({ telegramId: opts.managerTg === undefined ? "777" : opts.managerTg, locale: "uz" })),
      },
    },
    separateSlabWithPhoto: vi.fn(async () => {
      if (opts.slabErr) throw Object.assign(new Error("x"), { code: opts.slabErr });
      return "slab1";
    }),
    sendMessage: vi.fn(async () => ({})),
  };
  return d as typeof d & AttachPhotoDeps;
}

const args = { requestId: "r1", userId: "w1", storageKey: "https://blob/x.jpg" };

describe("canAttach", () => {
  it("открытый общий или мой — можно; закрытый, чужой, нет — нельзя", () => {
    expect(canAttach(req(), "w1")).toBe("ok");
    expect(canAttach(req({ assigneeId: "w1" }), "w1")).toBe("ok");
    expect(canAttach(req({ assigneeId: "w2" }), "w1")).toBe("not_mine");
    expect(canAttach(req({ status: "DONE" }), "w1")).toBe("closed");
    expect(canAttach(null, "w1")).toBe("not_found");
  });
});

describe("attachRequestPhoto", () => {
  it("запрос на плиты: новая плита с фото, запрос остаётся открытым, менеджер уведомлён", async () => {
    const d = deps(req());
    expect(await attachRequestPhoto(d, args)).toBe("saved");
    expect(d.separateSlabWithPhoto).toHaveBeenCalledWith(
      expect.objectContaining({ batchId: "b1", photoRequestId: "r1", block: "A", separatedById: "w1", needsCheck: false }),
      { storageKey: "https://blob/x.jpg", takenById: "w1" },
    );
    expect(d.db.photoRequest.update).not.toHaveBeenCalled();
    expect(d.sendMessage).toHaveBeenCalledWith("777", expect.stringContaining("Оникс"));
  });

  it("плита уже есть: только фото этой плиты", async () => {
    const d = deps(req({ slabId: "s9" }));
    expect(await attachRequestPhoto(d, args)).toBe("saved");
    expect(d.separateSlabWithPhoto).not.toHaveBeenCalled();
    expect(d.db.photo.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ kind: "SLAB", slabId: "s9", photoRequestId: "r1", takenById: "w1" }),
    });
  });

  it("запрос на узор: образец узора и запрос закрыт", async () => {
    const d = deps(req({ batchPatternId: "p1" }));
    expect(await attachRequestPhoto(d, args)).toBe("saved");
    expect(d.db.photo.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ kind: "SAMPLE", batchPatternId: "p1", slabId: null }),
    });
    expect(d.db.photoRequest.update).toHaveBeenCalledWith({
      where: { id: "r1" },
      data: expect.objectContaining({ status: "DONE" }),
    });
  });

  it("закрытый или чужой запрос — ничего не пишет", async () => {
    for (const r of [req({ status: "DONE" }), req({ assigneeId: "w2" })]) {
      const d = deps(r);
      expect(await attachRequestPhoto(d, args)).not.toBe("saved");
      expect(d.db.photo.create).not.toHaveBeenCalled();
      expect(d.separateSlabWithPhoto).not.toHaveBeenCalled();
    }
  });

  it("плиты партии кончились / партии нет — понятный ответ, без исключения", async () => {
    expect(await attachRequestPhoto(deps(req(), { slabErr: "INSUFFICIENT_REMAINDER" }), args)).toBe("slab_full");
    expect(await attachRequestPhoto(deps(req(), { slabErr: "BATCH_NOT_FOUND" }), args)).toBe("slab_failed");
    await expect(attachRequestPhoto(deps(req(), { slabErr: "DB_DOWN" }), args)).rejects.toThrow();
  });

  it("уведомление менеджеру не ушло — фото всё равно сохранено", async () => {
    const d = deps(req({ slabId: "s9" }));
    d.sendMessage.mockRejectedValueOnce(new Error("tg down"));
    expect(await attachRequestPhoto(d, args)).toBe("saved");
    const noTg = deps(req({ slabId: "s9" }), { managerTg: null });
    expect(await attachRequestPhoto(noTg, args)).toBe("saved");
    expect(noTg.sendMessage).not.toHaveBeenCalled();
  });
});
