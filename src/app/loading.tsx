// Глобальный скелет загрузки (App Router оборачивает страницу в Suspense).
// Все страницы force-dynamic с тяжёлыми запросами — без скелета переход даёт
// пустой экран (аудит: причина «тормозит» №1). Навбар/вкладки живут в layout
// и остаются на месте; здесь — только область контента в форме экрана iOS:
// большой заголовок и сгруппированные списки (плашки stone-100).

import Skeleton from "@/components/ui/Skeleton";
import { getLocale } from "@/lib/i18n/server";
import common from "@/i18n/common";

export default async function Loading() {
  const m = common[await getLocale()];
  return (
    <main aria-busy="true" aria-label={m.loading} className="w-full p-4 pb-12 md:p-6 xl:p-8">
      <div className="mb-6">
        <Skeleton className="h-9 w-56 max-w-full" />
        <Skeleton className="mt-3 h-4 w-72 max-w-full" />
      </div>

      {[4, 3].map((rows, s) => (
        <section key={s} className="mb-6">
          <Skeleton className="mx-4 mb-2 h-4 w-28" />
          <div className="overflow-hidden rounded-card bg-marble">
            {Array.from({ length: rows }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3">
                <Skeleton className="size-10 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="mt-2 h-3.5 w-1/2" />
                </div>
                <Skeleton className="h-4 w-12 shrink-0" />
              </div>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
