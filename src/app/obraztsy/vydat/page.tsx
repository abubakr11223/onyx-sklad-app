// U2-C — «Выдать образец»: отдельный экран раздела «Образцы» (раньше —
// галочка «Выдать как образец» внутри формы продажи). Тот же пошаговый флоу
// SaleForm (kind="sample"): камень → что выдаём → клиент и срок → проверка.
// Отправка — issueSampleAction (без изменений), успех → /obraztsy?ok=issued.
import type { Metadata } from "next";
import PageHeader from "@/components/ui/PageHeader";
import NoAccess from "@/components/NoAccess";
import { getCapabilities } from "@/lib/session";
import SaleForm from "@/app/prodazha/SaleForm";
import { getLocale } from "@/lib/i18n/server";
import obraztsyDict from "@/i18n/obraztsy";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: obraztsyDict[await getLocale()].issueMetaTitle };
}

export default async function IssueSamplePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const caps = await getCapabilities();
  if (!caps.canSell) {
    return (
      <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }
  const sp = await searchParams;
  const locale = await getLocale();
  const t = obraztsyDict[locale];
  const rawQ = Array.isArray(sp.catalogQ) ? sp.catalogQ[0] : sp.catalogQ;
  const catalogQ = (rawQ ?? "").trim();
  return (
    <main className="mx-auto w-full max-w-[760px] p-4 pb-12 md:p-6 xl:max-w-[1200px] xl:p-8 xl:[&>*]:max-w-[760px]">
      {/* F2-B — большой заголовок iOS; «Назад» даёт верхняя панель. */}
      <PageHeader title={t.issueCta} />

      {/* Вид выбирают в едином StonePicker; цели вида подгружает форма. */}
      <SaleForm kind="sample" stoneTypes={[]} initialPick={null} leadPrefill={null} initialQuery={catalogQ} />
    </main>
  );
}
