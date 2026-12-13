// Офлайн-очередь записей (продажа, отгрузка, бой, разрез): форма ⇄ записи,
// ответ сервера, порядок и остановки отправки, разбор итога server action и
// квитанция «один mutationId — одна запись» (без БД, поддельный клиент).
import { describe, expect, it, vi } from "vitest";
import {
  MAX_IN_FLIGHT_TRIES,
  OFFLINE_LABEL_FIELD,
  REPLAY_KIND_FIELD,
  REPLAY_UID_FIELD,
  flushQueue,
  interpretReplay,
  isNetworkError,
  labelOf,
  newOutboxItem,
  replayFormData,
  resetForRetry,
  serializeFormData,
  type KvStore,
  type OutboxItem,
  type ReplayResult,
} from "@/lib/offline/outbox";
import { outcomeFromRedirect, outcomeFromState, redirectUrlOf } from "@/lib/offline/replay-outcome";
import { claimMutation, completeMutation, releaseMutation, receiptSuccessUrl } from "@/lib/mutation-claim";
import { filterClientsOffline, mergeClients } from "@/lib/offline/client-directory";

const MUT = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const MUT2 = "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee";

function form(entries: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
}

function item(id: string, createdAt: number, uid = "u1"): OutboxItem {
  const it = newOutboxItem({
    kind: "sale",
    uid,
    label: "",
    fields: serializeFormData(form({ mutationId: id, price: "100" })),
    now: createdAt,
  });
  if (!it) throw new Error("no item");
  return it;
}

function memStore(items: OutboxItem[]): KvStore & { map: Map<string, OutboxItem> } {
  const map = new Map(items.map((i) => [i.id, i]));
  return {
    map,
    all: async () => [...map.values()],
    put: async (i) => {
      map.set(i.id, i);
    },
    delete: async (id) => {
      map.delete(id);
    },
  };
}

describe("форма ⇄ запись очереди", () => {
  it("сохраняет поля и файл, пропускает пустой файл и служебную подпись", () => {
    const fd = form({ mutationId: MUT, price: "1 500 000", [OFFLINE_LABEL_FIELD]: "Оникс · Тимур" });
    fd.append("factPhoto", new File([new Uint8Array([1, 2, 3])], "a.jpg", { type: "image/jpeg" }));
    fd.append("empty", new File([], ""));
    const fields = serializeFormData(fd);
    expect(fields.map((f) => f.name)).toEqual(["mutationId", "price", "factPhoto"]);
    expect(labelOf(fd)).toBe("Оникс · Тимур");
  });

  it("без mutationId в очередь не кладётся", () => {
    expect(newOutboxItem({ kind: "sale", uid: "u1", label: "", fields: serializeFormData(form({ a: "1" })) })).toBeNull();
  });

  it("повтор несёт вид и пользователя, поля — как были", () => {
    const fd = replayFormData(item(MUT, 1));
    expect(fd.get(REPLAY_KIND_FIELD)).toBe("sale");
    expect(fd.get(REPLAY_UID_FIELD)).toBe("u1");
    expect(fd.get("mutationId")).toBe(MUT);
    expect(fd.get("price")).toBe("100");
  });
});

describe("ответ сервера", () => {
  it("разбирает итог повтора", () => {
    expect(interpretReplay(200, { result: "ok", url: "/prodazha?ok=1" })).toEqual({ result: "ok", url: "/prodazha?ok=1" });
    expect(interpretReplay(200, { result: "rejected", message: "Продано" })).toEqual({ result: "rejected", message: "Продано" });
    expect(interpretReplay(422, { result: "rejected", message: "" })).toEqual({ result: "rejected", message: "—" });
    expect(interpretReplay(401, {})).toEqual({ result: "auth" });
    expect(interpretReplay(409, {})).toEqual({ result: "other-user" });
    expect(interpretReplay(202, { result: "retry" })).toEqual({ result: "retry" });
    expect(interpretReplay(503, null)).toEqual({ result: "retry" });
  });

  it("сетевую ошибку отличает от ошибки кода", () => {
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkError(new TypeError("Load failed"))).toBe(true);
    expect(isNetworkError(new Error("stone-picker 500"))).toBe(false);
  });
});

describe("отправка очереди", () => {
  it("по порядку создания; принятое удаляется, отказ остаётся с причиной", async () => {
    const store = memStore([item(MUT2, 2), item(MUT, 1)]);
    const order: string[] = [];
    const send = vi.fn(async (i: OutboxItem): Promise<ReplayResult> => {
      order.push(i.id);
      return i.id === MUT ? { result: "ok", url: null } : { result: "rejected", message: "Нет остатка" };
    });
    const r = await flushQueue(store, send, "u1");
    expect(order).toEqual([MUT, MUT2]);
    expect(r.sent.map((i) => i.id)).toEqual([MUT]);
    expect(r.rejected.map((i) => i.message)).toEqual(["Нет остатка"]);
    expect(store.map.has(MUT)).toBe(false);
    expect(store.map.get(MUT2)?.status).toBe("rejected");
  });

  it("сеть пропала — остановка, остальное ждёт", async () => {
    const store = memStore([item(MUT, 1), item(MUT2, 2)]);
    const send = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    const r = await flushQueue(store, send, "u1");
    expect(r.offline).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    expect(store.map.get(MUT)?.status).toBe("pending");
  });

  it("нет сессии — ждёт входа, записи не трогает", async () => {
    const store = memStore([item(MUT, 1)]);
    const r = await flushQueue(store, async () => ({ result: "auth" }), "u1");
    expect(r.needsLogin).toBe(true);
    expect(store.map.get(MUT)?.attempts).toBe(0);
  });

  it("записи другого пользователя не отправляются", async () => {
    const store = memStore([item(MUT, 1, "other")]);
    const send = vi.fn(async (): Promise<ReplayResult> => ({ result: "ok", url: null }));
    await flushQueue(store, send, "u1");
    expect(send).not.toHaveBeenCalled();
  });

  it("«ещё пишется» долго — помечается «неизвестно», «Отправить ещё раз» возвращает", async () => {
    const store = memStore([item(MUT, 1)]);
    for (let n = 0; n < MAX_IN_FLIGHT_TRIES; n++) {
      await flushQueue(store, async () => ({ result: "retry" }), "u1");
    }
    const stuck = store.map.get(MUT)!;
    expect(stuck.status).toBe("unknown");
    const again = resetForRetry(stuck);
    expect(again.status).toBe("pending");
    expect(again.attempts).toBe(0);
  });
});

describe("итог server action при повторе", () => {
  it("адрес из redirect Next (с «;» внутри)", () => {
    expect(redirectUrlOf({ digest: "NEXT_REDIRECT;replace;/prodazha?ok=1;307;" })).toBe("/prodazha?ok=1");
    expect(redirectUrlOf({ digest: "NEXT_REDIRECT;push;/a?x=1;y=2;303;" })).toBe("/a?x=1;y=2");
    expect(redirectUrlOf(new Error("x"))).toBeNull();
  });

  it("err/retErr в адресе — отказ, иначе запись сделана", () => {
    expect(outcomeFromRedirect("/otgruzki?err=%D0%9D%D0%B5%D1%82")).toEqual({ result: "rejected", message: "Нет" });
    expect(outcomeFromRedirect("/otgruzki?ok=shipped")).toEqual({ result: "ok", url: "/otgruzki?ok=shipped" });
  });

  it("состояние формы → текст отказа", () => {
    expect(outcomeFromState({ errors: {}, conflict: "Уже продано" })).toEqual({ result: "rejected", message: "Уже продано" });
    expect(outcomeFromState({ errors: { form: "Ошибка" } })).toEqual({ result: "rejected", message: "Ошибка" });
    expect(outcomeFromState({ errors: { price: "Цена?" } })).toEqual({ result: "rejected", message: "Цена?" });
  });
});

function claimClient() {
  const rows = new Map<string, { entityId: string; resultJson: unknown; kind: string }>();
  const client = {
    mutationReceipt: {
      findUnique: vi.fn(async ({ where }: { where: { mutationId: string } }) => rows.get(where.mutationId) ?? null),
      create: vi.fn(async ({ data }: { data: { mutationId: string; kind: string; entityId: string } }) => {
        if (rows.has(data.mutationId)) throw Object.assign(new Error("Unique"), { code: "P2002" });
        rows.set(data.mutationId, { entityId: data.entityId, resultJson: null, kind: data.kind });
        return data;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { mutationId: string }; data: { entityId: string; resultJson: unknown } }) => {
          const r = rows.get(where.mutationId)!;
          rows.set(where.mutationId, { ...r, ...data });
          return r;
        },
      ),
      delete: vi.fn(async ({ where }: { where: { mutationId: string } }) => {
        rows.delete(where.mutationId);
      }),
    },
  };
  return { rows, client: client as never };
}

describe("квитанция записи (продажа, отгрузка)", () => {
  const args = {
    mutationId: MUT,
    userId: "u1",
    kind: "SALE",
    entityType: "Sale",
    ownPrefixes: ["/prodazha?"],
    fallbackUrl: "/prodazha?ok=1",
  };

  it("первый — пишет, дубль в работе — не пишет, после записи — тот же экран", async () => {
    const { client } = claimClient();
    expect(await claimMutation(client, args)).toEqual({ status: "fresh" });
    expect(await claimMutation(client, args)).toEqual({ status: "in_flight" });
    await completeMutation(client, { mutationId: MUT, entityId: "sale1", successUrl: "/prodazha?ok=1&sale=sale1" });
    expect(await claimMutation(client, args)).toEqual({
      status: "done",
      entityId: "sale1",
      successUrl: "/prodazha?ok=1&sale=sale1",
    });
  });

  it("неудача снимает заявку — исправленный повтор проходит", async () => {
    const { client } = claimClient();
    await claimMutation(client, args);
    await releaseMutation(client, MUT);
    expect(await claimMutation(client, args)).toEqual({ status: "fresh" });
  });

  it("тот же id другого вида записи не считается своим", async () => {
    const { client } = claimClient();
    await claimMutation(client, args);
    expect(await claimMutation(client, { ...args, kind: "SHIP" })).toEqual({ status: "in_flight" });
  });

  it("чужой адрес успеха из квитанции не отдаётся", () => {
    expect(receiptSuccessUrl({ successUrl: "https://evil.example/" }, ["/prodazha?"], "/prodazha?ok=1")).toBe("/prodazha?ok=1");
  });
});

describe("поиск клиента без интернета", () => {
  const list = [
    { id: "1", name: "Тимур Алиев", phone: "+998 90 111-66-69", type: "B2C" as const },
    { id: "2", name: "Stroy Invest", phone: "+998 71 200-00-00", type: "B2B" as const },
  ];

  it("по имени (и латиницей), по части номера", () => {
    expect(filterClientsOffline(list, "тимур").map((c) => c.id)).toEqual(["1"]);
    expect(filterClientsOffline(list, "timur").map((c) => c.id)).toEqual(["1"]);
    expect(filterClientsOffline(list, "6669").map((c) => c.id)).toEqual(["1"]);
    expect(filterClientsOffline(list, "stroy").map((c) => c.id)).toEqual(["2"]);
    expect(filterClientsOffline(list, "")).toEqual([]);
  });

  it("найденные онлайн дописываются без дублей", () => {
    const merged = mergeClients(list, [{ ...list[1], name: "Stroy Invest LLC" }]);
    expect(merged.map((c) => c.id)).toEqual(["2", "1"]);
    expect(merged[0].name).toBe("Stroy Invest LLC");
  });
});
