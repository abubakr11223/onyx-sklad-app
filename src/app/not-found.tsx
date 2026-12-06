// «Страница не найдена» (404) — вместо английского экрана Next: спокойный
// экран iOS на языке интерфейса и выход на главную. Server component.

import Link from "next/link";
import { buttonClass } from "@/components/ui/Button";
import { SearchIcon } from "@/components/ui/Icons";
import { getLocale } from "@/lib/i18n/server";
import common from "@/i18n/common";
import office from "@/i18n/office";

export default async function NotFound() {
  const locale = await getLocale();
  const c = common[locale];
  const f = office[locale];
  return (
    <main className="mx-auto flex min-h-[70vh] w-full max-w-[420px] flex-col items-center justify-center px-4 py-10 text-center">
      <span className="grid size-16 place-items-center rounded-full bg-ink/[0.06] text-ink-2">
        <SearchIcon width={30} height={30} />
      </span>
      <h1 className="mt-5 text-[28px] font-bold leading-tight text-ink">{f.notFoundTitle}</h1>
      <p className="mt-2 text-[17px] text-ink-2">{f.notFoundBody}</p>
      <Link href="/" className={buttonClass("primary", "lg", "mt-8 w-full")}>
        {c.toHome}
      </Link>
    </main>
  );
}
