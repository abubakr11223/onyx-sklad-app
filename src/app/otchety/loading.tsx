// Загрузка отчёта: скелет заголовка, карточек и списка (отчёт считается в SQL).
import Skeleton from "@/components/ui/Skeleton";

export default function Loading() {
  return (
    <main className="w-full p-4 pb-12 md:p-6 xl:p-8" aria-busy="true">
      <Skeleton className="mb-6 h-10 w-56 rounded-badge" />
      <div className="mb-6 grid gap-3 md:grid-cols-3">
        <Skeleton className="h-28 rounded-card" />
        <Skeleton className="h-28 rounded-card" />
        <Skeleton className="h-28 rounded-card" />
      </div>
      <Skeleton className="mb-3 h-56 rounded-card" />
      <Skeleton className="h-72 rounded-card" />
    </main>
  );
}
