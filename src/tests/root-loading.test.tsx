import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import Loading from "@/app/loading";

// Tez o'tish: ildiz loading.tsx bo'lmasa, tugma bosilganda Next server
// javobini kutib eski sahifada turib qoladi. Bu fayl o'chib ketmasin.
describe("tugmadan tugmaga darhol o'tish (ildiz loading.tsx)", () => {
  it("src/app/loading.tsx mavjud", () => {
    expect(existsSync(path.join(process.cwd(), "src/app/loading.tsx"))).toBe(true);
  });

  it("skelet chiqaradi va band deb belgilaydi", () => {
    const html = renderToStaticMarkup(<Loading />);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("onyx-skeleton");
  });
});
