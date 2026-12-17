// ИИ директора: инструмент propose_change есть только в боте директора (ctx.propose);
// без него — прежний режим «только чтение» (бот сотрудников, DIRECTOR_AI=1).
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ requests: [] as Array<{ tools: { name: string }[]; system: { text: string }[] }>, script: [] as unknown[] }));

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = {
      create: async (req: { tools: { name: string }[]; system: { text: string }[] }) => {
        calls.requests.push(req);
        return calls.script.shift();
      },
    };
  },
}));

import { askDirectorAi } from "@/lib/director-ai";

const db = { $queryRawUnsafe: async () => [] } as never;
const text = (t: string) => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] });

describe("askDirectorAi — изменения только запросом", () => {
  beforeEach(() => {
    calls.requests.length = 0;
    calls.script.length = 0;
  });

  it("без ctx.propose: нет инструмента, в подсказке «только смотреть»", async () => {
    calls.script.push(text("Продали 3 плиты."));
    expect(await askDirectorAi(db, "сколько продали?")).toBe("Продали 3 плиты.");
    const req = calls.requests[0];
    expect(req.tools.map((t) => t.name)).not.toContain("propose_change");
    expect(req.tools.map((t) => t.name)).toContain("sql");
    expect(req.system[0].text).toContain("Ты ничего не можешь менять в системе — только смотреть.");
  });

  it("с ctx.propose: модель вызывает propose_change → запрос создаётся, ответ модели — дальше", async () => {
    const propose = vi.fn(async () => ({ ok: true as const, preview: "Цена…", level: "single" }));
    calls.script.push(
      { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "propose_change", input: { kind: "price.set", stoneTypeId: "st1", uzsM2: 500000 } }] },
      text("Отправил запрос — подтвердите кнопкой."),
    );
    const out = await askDirectorAi(db, "поставь Calacatta 500 000 за м²", new Date(), { propose });
    expect(out).toBe("Отправил запрос — подтвердите кнопкой.");
    expect(propose).toHaveBeenCalledWith({ kind: "price.set", stoneTypeId: "st1", uzsM2: 500000 });
    expect(calls.requests[0].tools.map((t) => t.name)).toContain("propose_change");
    expect(calls.requests[0].system[0].text).toContain("НИКОГДА не пиши, что изменение сделано");
    // Результат инструмента ушёл модели.
    const second = calls.requests[1] as unknown as { messages: unknown[] };
    expect(JSON.stringify(second.messages)).toContain("tool_result");
    expect(JSON.stringify(second.messages)).toContain("Цена…");
  });
});
