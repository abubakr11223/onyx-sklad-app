import Skeleton from "@/components/ui/Skeleton";

export default function Loading() {
  return (
    <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8" aria-busy="true">
      <Skeleton className="mb-6 h-10 w-40" />
      <Skeleton className="mb-4 h-9 w-full" />
      <Skeleton className="h-64 w-full rounded-card" />
    </main>
  );
}
