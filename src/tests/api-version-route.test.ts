// /api/version — id сборки, без кеширования (src/lib/app-version.ts).
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("GET /api/version", () => {
  it("отдаёт id сборки и запрещает кеш", async () => {
    vi.stubEnv("NEXT_PUBLIC_BUILD_ID", "dpl_123");
    const { GET } = await import("@/app/api/version/route");
    const res = GET();
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    expect(await res.json()).toEqual({ id: "dpl_123" });
  });

  it("локально — dev", async () => {
    vi.stubEnv("NEXT_PUBLIC_BUILD_ID", "");
    const { GET } = await import("@/app/api/version/route");
    expect(await GET().json()).toEqual({ id: "dev" });
  });
});
