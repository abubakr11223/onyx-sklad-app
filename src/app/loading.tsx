import Skeleton from "@/components/ui/Skeleton";

// Tez o'tish: bu fayl bo'lmasa, tugma bosilganda Next.js serverdan yangi
// sahifa to'liq kelguncha eski sahifada turib qolardi (telefonda «bosdim,
// biroz kutib o'tdi» bo'lib sezilardi). Endi o'tish DARHOL bo'ladi: pastki
// panel va sarlavha joyida qoladi, kontent o'rnida shu skelet chiqadi,
// ma'lumot kelishi bilan sahifa o'rnini egallaydi. Bu fayl ichma-ich hamma
// sahifalarga ishlaydi; o'z loading.tsx'i bor bo'limlar o'zinikini ko'rsatadi.
// Next shu skeletni ham oldindan yuklab qo'yadi (Link prefetch), shuning
// uchun internet sekin bo'lsa ham o'tish kechikmaydi.
export default function Loading() {
  return (
    <main className="w-full max-w-[1200px] p-4 pb-12 md:p-6 xl:p-8" aria-busy="true">
      <Skeleton className="mb-5 h-8 w-44" />
      <Skeleton className="mb-4 h-10 w-full" />
      <div className="space-y-3">
        <Skeleton className="h-20 w-full rounded-card" />
        <Skeleton className="h-20 w-full rounded-card" />
        <Skeleton className="h-20 w-full rounded-card" />
        <Skeleton className="h-20 w-full rounded-card" />
      </div>
    </main>
  );
}
