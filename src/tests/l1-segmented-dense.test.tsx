// @vitest-environment jsdom
//
// L1 — SegmentedControl `dense`: 5 периодов «Сводки» в ряд на 390px без
// отрицательных полей у подписи. Узкие боковые поля, касание — те же 44px.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import SegmentedControl from "@/components/ui/SegmentedControl";
import RatingControls from "@/app/svodka/RatingControls";
import { LocaleProvider } from "@/lib/i18n/client";

afterEach(cleanup);

const opts = [
  { value: "a", label: "Месяц" },
  { value: "b", label: "Прошлый" },
];

describe("L1 — SegmentedControl dense", () => {
  it("dense: px-1.5 без переноса, высота касания 44px (min-h-11); обычный — px-3", () => {
    render(<SegmentedControl label="d" value="a" onChange={() => {}} options={opts} dense />);
    const dense = screen.getByRole("radio", { name: "Прошлый" });
    expect(dense.className).toContain("px-1.5");
    expect(dense.className).toContain("whitespace-nowrap");
    expect(dense.className).toContain("min-h-11");
    expect(dense.className).toContain("flex-auto");
    expect(dense.className).not.toContain("flex-1");
    expect(dense.className).not.toContain("px-3");
    cleanup();
    render(<SegmentedControl label="n" value="a" onChange={() => {}} options={opts} />);
    const normal = screen.getByRole("radio", { name: "Прошлый" });
    expect(normal.className).toContain("px-3");
    expect(normal.className).toContain("flex-1");
    expect(normal.className).toContain("min-h-11");
  });

  it("«Сводка»: период — dense, без отрицательных полей у подписи (RU и UZ)", () => {
    const hrefs = { month: "/m", "prev-month": "/p", quarter: "/q", year: "/y", all: "/a" };
    const sort = { "amount-UZS": "/1", "amount-USD": "/2", area: "/3", count: "/4" };
    for (const locale of ["ru", "uz"] as const) {
      const { container } = render(
        <LocaleProvider locale={locale}>
          <RatingControls
            period="month"
            sortValue="amount-UZS"
            periodHrefs={hrefs as never}
            sortHrefs={sort}
          />
        </LocaleProvider>,
      );
      const radios = screen.getAllByRole("radio");
      expect(radios).toHaveLength(5);
      for (const r of radios) expect(r.className).toContain("px-1.5");
      expect(container.innerHTML).not.toContain("-mx-1.5");
      cleanup();
    }
  });
});
