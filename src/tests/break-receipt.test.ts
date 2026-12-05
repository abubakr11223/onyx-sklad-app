// «Разбить» — заявка/квитанция боя (без БД, поддельный клиент). Перенесено из
// «Боя по фото» (W3-T2). Доказывает: дубль не получает права на запись; повтор
// после успеха отдаёт тот же экран; снятая заявка снова открывает запись.
import { describe, expect, it, vi } from "vitest";
import {
  claimBreak,
  completeBreak,
  releaseBreak,
  BREAK_MUTATION_KIND,
  type BreakReceiptClient,
} from "@/app/razbit/break-receipt";

const MUT = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

function makeClient() {
  const rows = new Map<string, { entityId: string; resultJson: unknown }>();
  const create = vi.fn(
    async (args: {
      data: {
        mutationId: string;
        kind: string;
        entityId: string;
        resultJson?: unknown;
      };
    }) => {
      if (rows.has(args.data.mutationId)) {
        throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
      }
      rows.set(args.data.mutationId, {
        entityId: args.data.entityId,
        resultJson: args.data.resultJson ?? null,
      });
      return args.data;
    },
  );
  const client = {
    mutationReceipt: {
      findUnique: vi.fn(async ({ where }: { where: { mutationId: string } }) =>
        rows.get(where.mutationId) ?? null,
      ),
      create,
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { mutationId: string };
          data: { entityId: string; resultJson: unknown };
        }) => {
          rows.set(where.mutationId, {
            entityId: data.entityId,
            resultJson: data.resultJson,
          });
          return data;
        },
      ),
      delete: vi.fn(async ({ where }: { where: { mutationId: string } }) => {
        rows.delete(where.mutationId);
        return {};
      }),
    },
  } as unknown as BreakReceiptClient;
  return { client, rows, create };
}

describe("claimBreak", () => {
  it("свежий mutationId → заявка наша (kind = BREAK)", async () => {
    const { client, create } = makeClient();
    const claim = await claimBreak(client, { mutationId: MUT, userId: "u1" });
    expect(claim.status).toBe("fresh");
    expect(create.mock.calls[0][0].data.kind).toBe(BREAK_MUTATION_KIND);
  });

  it("второй заход, пока кусок не записан → in_flight (второй раз не пишем)", async () => {
    const { client } = makeClient();
    await claimBreak(client, { mutationId: MUT, userId: "u1" });
    const second = await claimBreak(client, { mutationId: MUT, userId: "u1" });
    expect(second.status).toBe("in_flight");
  });

  it("после завершения → done с тем же id и адресом экрана успеха", async () => {
    const { client } = makeClient();
    await claimBreak(client, { mutationId: MUT, userId: "u1" });
    await completeBreak(client, {
      mutationId: MUT,
      entityId: "piece-1",
      result: { successUrl: "/razbit?ok=1&action=direct&pieces=1" },
    });
    const replay = await claimBreak(client, { mutationId: MUT, userId: "u1" });
    expect(replay).toEqual({
      status: "done",
      entityId: "piece-1",
      result: { successUrl: "/razbit?ok=1&action=direct&pieces=1" },
    });
  });

  it("гонка: create проиграл (P2002) → in_flight, а не вторая запись", async () => {
    const { client, rows } = makeClient();
    // findUnique говорит «пусто», а create уже натыкается на победителя —
    // ровно то, что видит второй запрос при двойном касании.
    const mr = client.mutationReceipt as unknown as {
      findUnique: ReturnType<typeof vi.fn>;
    };
    mr.findUnique.mockImplementationOnce(async () => null);
    rows.set(MUT, { entityId: "", resultJson: null });
    const claim = await claimBreak(client, { mutationId: MUT, userId: "u1" });
    expect(claim.status).toBe("in_flight");
  });

  it("чужой адрес в квитанции не отдаётся — только экран /razbit", async () => {
    const { client, rows } = makeClient();
    rows.set(MUT, { entityId: "piece-9", resultJson: { successUrl: "https://evil.test/" } });
    const claim = await claimBreak(client, { mutationId: MUT, userId: "u1" });
    expect(claim).toEqual({
      status: "done",
      entityId: "piece-9",
      result: { successUrl: "/razbit?ok=1" },
    });
  });
});

describe("releaseBreak", () => {
  it("снятая заявка снова открывает запись тем же mutationId", async () => {
    const { client } = makeClient();
    await claimBreak(client, { mutationId: MUT, userId: "u1" });
    await releaseBreak(client, MUT);
    const again = await claimBreak(client, { mutationId: MUT, userId: "u1" });
    expect(again.status).toBe("fresh");
  });

  it("сбой удаления не бросает (исходная ошибка важнее)", async () => {
    const { client } = makeClient();
    const mr = client.mutationReceipt as unknown as {
      delete: ReturnType<typeof vi.fn>;
    };
    mr.delete.mockRejectedValueOnce(new Error("db down"));
    await expect(releaseBreak(client, MUT)).resolves.toBeUndefined();
  });
});
