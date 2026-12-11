import Skeleton from "@/components/ui/Skeleton";

export default function Loading() {
  return (
    <main className="max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8">
      <Skeleton className="mb-5 h-10 w-64" />
      <Skeleton className="h-64 w-full" />
    </main>
  );
}
