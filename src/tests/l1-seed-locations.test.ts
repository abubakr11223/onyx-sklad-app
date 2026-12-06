// L1 — демо-данные: локации партий — только блоки/ориентиры, которые есть в
// сетке склада (иначе правка партии падает «блока нет в карте склада»), и
// плит по локациям = физический остаток (у демо-партий движений нет → приход).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { seedDemoData } from "@/lib/seed-demo";
import { normalizeBlockLetter } from "@/lib/block-letter";

type Loc = { block: string; landmark: string; slabsHere: number; areaHereM2: string };
type BatchData = { slabsTotal: number; areaTotalM2: string; thicknessMm?: string; locations: { create: Loc[] } };

function fakeDb() {
  const grid = new Map<string, Set<string>>();
  const blockIds = new Map<string, string>();
  const batches: BatchData[] = [];
  let stones = 0;
  const user = (role: string) => ({ id: role, role, name: role, telegramId: null, email: "x", passwordHash: "x" });
  const db = {
    user: {
      findFirst: async ({ where }: { where: { role: string } }) => user(where.role),
      findMany: async () => [],
      update: async ({ where }: { where: { id: string } }) => user(where.id),
      updateMany: async () => ({ count: 0 }),
      create: async ({ data }: { data: { role: string } }) => user(data.role),
    },
    warehouseBlock: {
      upsert: async ({ create }: { create: { letter: string } }) => {
        if (!grid.has(create.letter)) grid.set(create.letter, new Set());
        const id = "blk-" + create.letter;
        blockIds.set(id, create.letter);
        return { id, letter: create.letter };
      },
    },
    warehouseLandmark: {
      upsert: async ({ create }: { create: { blockId: string; number: string } }) => {
        grid.get(blockIds.get(create.blockId)!)!.add(create.number);
        return create;
      },
    },
    stoneType: {
      count: async () => stones,
      create: async ({ data }: { data: { batches: { create: BatchData[] } } }) => {
        stones++;
        batches.push(...data.batches.create);
        return { id: "st" + stones };
      },
    },
    batch: { count: async () => batches.length },
  };
  return { db: db as unknown as PrismaClient, grid, batches };
}

describe("L1 — seed-demo: локации на карте склада", () => {
  it("пустая база: сетка создана, каждая локация в ней, плит по местам = приход", async () => {
    const { db, grid, batches } = fakeDb();
    await seedDemoData(db, {});
    expect(batches).toHaveLength(2);
    for (const b of batches) {
      for (const l of b.locations.create) {
        const code = normalizeBlockLetter(l.block);
        expect(code, `блок ${l.block}`).toBe(l.block); // уже латиница
        expect(grid.get(code)?.has(l.landmark), `${l.block} · ${l.landmark}`).toBe(true);
      }
      const slabs = b.locations.create.reduce((s, l) => s + l.slabsHere, 0);
      const area = b.locations.create.reduce((s, l) => s + Number(l.areaHereM2), 0);
      expect(slabs).toBe(b.slabsTotal);
      expect(area).toBeCloseTo(Number(b.areaTotalM2), 3);
      expect(b.thicknessMm).toBeDefined(); // правка однородной партии требует толщину
    }
  });
});

describe("L1 — prisma/seed.ts: блоки локаций есть в сетке", () => {
  it("нет кириллических блоков «А/Б/В» и «1–2», сетка A(1–4), B(1–3)", () => {
    const src = readFileSync(join(__dirname, "../../prisma/seed.ts"), "utf8");
    const blocks = [...src.matchAll(/block: "([^"]+)",\s*landmark: "([^"]+)"/g)].map((m) => [m[1], m[2]]);
    expect(blocks.length).toBeGreaterThanOrEqual(7);
    const grid: Record<string, string[]> = { A: ["1", "2", "3", "4"], B: ["1", "2", "3"] };
    for (const [b, lm] of blocks) {
      expect(grid[b]?.includes(lm), `${b} · ${lm}`).toBe(true);
    }
    expect(src).toContain('["1", "2", "3", "4"].map((number) => ({ blockId: blockA.id, number }))');
    expect(src).toContain('["1", "2", "3"].map((number) => ({ blockId: blockB.id, number }))');
  });
});
