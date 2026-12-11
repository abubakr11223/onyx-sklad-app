// T-17 — маленькая in-memory «транзакция» для тестов поштучного учёта
// (только те вызовы Prisma, что делают slab-tracking.ts / slab-units.ts).
import { vi } from "vitest";
import type { Prisma } from "@prisma/client";

export interface FakeBatch {
  id: string;
  stoneTypeId: string;
  slabsTotal: number | null;
  areaTotalM2: number | null;
  slabsAdjusted: number;
  areaAdjustedM2: number;
  slabsSoldDirect: number;
  areaSoldDirectM2: number;
  lengthMm: number | null;
  widthMm: number | null;
  thicknessMm: number | null;
  trackSlabs: boolean;
}
export interface FakeSlab {
  id: string;
  batchId: string;
  label: string;
  status: string;
  areaM2: number | null;
  isAreaEstimated: boolean;
  lengthMm: number | null;
  widthMm: number | null;
  thicknessMm: number | null;
  block: string;
  landmark: string;
  batchPatternId: string | null;
  code: string;
}
export interface FakePiece {
  id: string;
  batchId: string | null;
  originSlabId: string | null;
  status: string;
  areaM2: number | null;
  batchPatternId: string | null;
  code: string;
  kind: string;
}
export interface FakePattern {
  id: string;
  batchId: string;
  slabsCount: number;
  areaM2: number;
  areaManual: boolean;
  slabsSold: number;
  areaSoldM2: number;
  lengthMm: number | null;
  widthMm: number | null;
  thicknessMm: number | null;
  slabSizes: unknown;
}
export interface FakeLocation {
  id: string;
  batchId: string;
  block: string;
  landmark: string;
  slabsHere: number | null;
  areaHereM2: number | null;
  batchPatternId: string | null;
}

export interface FakeState {
  batches: FakeBatch[];
  slabs: FakeSlab[];
  pieces: FakePiece[];
  patterns: FakePattern[];
  locations: FakeLocation[];
  reservations: { batchId: string; targetType: string; status: string }[];
  samples: { batchId: string; targetType: string; status: string }[];
  defects: { id: string; slabId: string | null; pieceId: string | null; kind: string; note: string | null }[];
  audit: { action: string; entityType: string; entityId: string; payload: Record<string, unknown> }[];
  locks: string[];
}

export function emptyState(): FakeState {
  return {
    batches: [],
    slabs: [],
    pieces: [],
    patterns: [],
    locations: [],
    reservations: [],
    samples: [],
    defects: [],
    audit: [],
    locks: [],
  };
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

function matches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  for (const [k, v] of Object.entries(where)) {
    if (v && typeof v === "object" && !Array.isArray(v) && "in" in (v as object)) {
      if (!(v as { in: unknown[] }).in.includes(row[k])) return false;
    } else if (row[k] !== v) return false;
  }
  return true;
}

let seq = 0;

/** Fake TransactionClient над FakeState. */
export function fakeTx(state: FakeState): Prisma.TransactionClient {
  const tx = {
    $queryRaw: vi.fn(async (_s: TemplateStringsArray, id: string) => {
      state.locks.push(id);
      return [];
    }),
    mutationReceipt: {
      findUnique: vi.fn(async () => null),
      create: vi.fn(async ({ data }: { data: unknown }) => data),
    },
    stoneType: {
      findUnique: vi.fn(async () => ({ id: "st1", name: "Оникс", isArchived: false })),
    },
    batch: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `b-new-${++seq}`;
        state.batches.push({
          id,
          stoneTypeId: data.stoneTypeId as string,
          slabsTotal: (data.slabsTotal as number | null) ?? null,
          areaTotalM2: num(data.areaTotalM2),
          slabsAdjusted: 0,
          areaAdjustedM2: 0,
          slabsSoldDirect: 0,
          areaSoldDirectM2: 0,
          lengthMm: (data.lengthMm as number | null) ?? null,
          widthMm: (data.widthMm as number | null) ?? null,
          thicknessMm: num(data.thicknessMm),
          trackSlabs: false,
        });
        return { id };
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const b = state.batches.find((x) => x.id === where.id);
        return b ? { ...b } : null;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const b = state.batches.find((x) => x.id === where.id)!;
        if ("trackSlabs" in data) b.trackSlabs = data.trackSlabs as boolean;
        if ("areaTotalM2" in data) b.areaTotalM2 = num(data.areaTotalM2);
        return b;
      }),
    },
    reservation: {
      count: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        state.reservations.filter((r) => matches(r, where)).length,
      ),
    },
    sample: {
      count: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        state.samples.filter((r) => matches(r, where)).length,
      ),
    },
    batchPattern: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `p-new-${++seq}`;
        state.patterns.push({
          id,
          batchId: data.batchId as string,
          slabsCount: data.slabsCount as number,
          areaM2: Number(data.areaM2),
          areaManual: data.areaManual as boolean,
          slabsSold: 0,
          areaSoldM2: 0,
          lengthMm: (data.lengthMm as number | null) ?? null,
          widthMm: (data.widthMm as number | null) ?? null,
          thicknessMm: num(data.thicknessMm),
          slabSizes: data.slabSizes ?? null,
        });
        return { id };
      }),
      findMany: vi.fn(async ({ where }: { where: { batchId: string } }) =>
        state.patterns.filter((p) => p.batchId === where.batchId).map((p) => ({ ...p })),
      ),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const p = state.patterns.find((x) => x.id === where.id);
        return p ? { ...p } : null;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const p = state.patterns.find((x) => x.id === where.id)!;
        if ("areaM2" in data) p.areaM2 = Number(data.areaM2);
        return p;
      }),
    },
    slab: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        state.slabs.filter((s) => matches(s as unknown as Record<string, unknown>, where)).map((s) => ({ ...s })),
      ),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const s = state.slabs.find((x) => x.id === where.id);
        return s ? { ...s } : null;
      }),
      createMany: vi.fn(async ({ data }: { data: Record<string, unknown>[] }) => {
        for (const d of data) {
          const id = `slab-${++seq}`;
          state.slabs.push({
            id,
            batchId: d.batchId as string,
            label: d.label as string,
            status: "AVAILABLE",
            areaM2: num(d.areaM2),
            isAreaEstimated: d.isAreaEstimated as boolean,
            lengthMm: (d.lengthMm as number | null) ?? null,
            widthMm: (d.widthMm as number | null) ?? null,
            thicknessMm: num(d.thicknessMm),
            block: d.block as string,
            landmark: d.landmark as string,
            batchPatternId: (d.batchPatternId as string | null) ?? null,
            code: `ONX-S${seq}`,
          });
        }
        return { count: data.length };
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const rows = state.slabs.filter((s) => matches(s as unknown as Record<string, unknown>, where));
        for (const s of rows) {
          for (const [k, v] of Object.entries(data)) {
            (s as unknown as Record<string, unknown>)[k] =
              k === "areaM2" || k === "thicknessMm" ? num(v) : v;
          }
        }
        return { count: rows.length };
      }),
    },
    piece: {
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        state.pieces.filter((p) => matches(p as unknown as Record<string, unknown>, where)).map((p) => ({ ...p })),
      ),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const p = state.pieces.find((x) => x.id === where.id);
        return p ? { ...p } : null;
      }),
      updateMany: vi.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        const rows = state.pieces.filter((p) => matches(p as unknown as Record<string, unknown>, where));
        for (const p of rows) Object.assign(p, data);
        return { count: rows.length };
      }),
    },
    batchLocation: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `loc-new-${++seq}`;
        state.locations.push({
          id,
          batchId: data.batchId as string,
          block: data.block as string,
          landmark: data.landmark as string,
          slabsHere: (data.slabsHere as number | null) ?? null,
          areaHereM2: num(data.areaHereM2),
          batchPatternId: (data.batchPatternId as string | null) ?? null,
        });
        return { id };
      }),
      findMany: vi.fn(async ({ where }: { where: { batchId: string } }) =>
        state.locations.filter((l) => l.batchId === where.batchId).map((l) => ({ ...l })),
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const l = state.locations.find((x) => x.id === where.id)!;
        if ("slabsHere" in data) l.slabsHere = data.slabsHere as number;
        if ("areaHereM2" in data) l.areaHereM2 = num(data.areaHereM2);
        return l;
      }),
    },
    slabDefect: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const id = `def-${++seq}`;
        state.defects.push({
          id,
          slabId: (data.slabId as string) ?? null,
          pieceId: (data.pieceId as string) ?? null,
          kind: data.kind as string,
          note: (data.note as string | null) ?? null,
        });
        return { id };
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const d = state.defects.find((x) => x.id === where.id);
        return d ? { ...d } : null;
      }),
      deleteMany: vi.fn(async ({ where }: { where: { id: string } }) => {
        const before = state.defects.length;
        state.defects = state.defects.filter((d) => d.id !== where.id);
        return { count: before - state.defects.length };
      }),
    },
    auditLog: {
      create: vi.fn(async ({ data }: { data: FakeState["audit"][number] }) => {
        state.audit.push({ ...data });
        return { id: `a-${state.audit.length}` };
      }),
    },
  };
  return tx as unknown as Prisma.TransactionClient;
}
