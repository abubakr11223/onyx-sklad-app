// Tez o'tish: ilova (iOS/Android/sayt) tugmadan tugmaga bosganda serverni
// kutmasin. Pastki tablar oldindan yuklanadi, ochilgan sahifa 30 s keshda
// turadi. Kesh eski ma'lumot ko'rsatmasligi uchun har bir yozuvchi server
// action revalidatePath("/", "layout") chaqiradi — kesh darhol tozalanadi.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import nextConfig from "../../next.config";

const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("tez o'tish keshi", () => {
  it("dinamik sahifalar mijoz keshida turadi", () => {
    const st = nextConfig.experimental?.staleTimes;
    expect(st?.dynamic).toBeGreaterThanOrEqual(30);
    expect(st?.static).toBeGreaterThanOrEqual(st?.dynamic ?? 0);
  });

  it("pastki tablar to'liq oldindan yuklanadi", () => {
    expect(src("src/components/BottomTabBar.tsx")).toMatch(/prefetch:\s*true/);
  });

  const writers = [
    "src/app/priemka/actions.ts",
    "src/app/priemka/edit-actions.ts",
    "src/app/razbit/actions.ts",
    "src/app/razbit/shape-actions.ts",
    "src/app/bron/actions.ts",
    "src/app/fotozapros/actions.ts",
    "src/app/prodazha/actions.ts",
    "src/app/import/actions.ts",
    "src/app/k/partner-actions.ts",
    "src/app/kamen/[id]/lead-actions.ts",
    "src/app/poisk/actions.ts",
    "src/lib/i18n/actions.ts",
  ];
  it.each(writers)("%s keshni tozalaydi", (f) => {
    expect(src(f)).toContain('revalidatePath("/", "layout")');
  });
});
