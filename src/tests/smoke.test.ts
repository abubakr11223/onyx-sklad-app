import { describe, expect, it } from "vitest";
import { generateMetadata } from "@/app/layout";

describe("smoke", () => {
  it("test runner works", () => {
    expect(1 + 1).toBe(2);
  });

  it("app metadata is in Russian per ADR-001 (default locale)", async () => {
    // Вне запроса getLocale() → ru (cookie нет) — заголовок прежний.
    const metadata = await generateMetadata();
    expect(metadata.title).toBe("Onyx — складская система");
  });
});
