// U2-C — «Выдать образец»: отдельный экран раздела «Образцы» (раньше —
// галочка «Выдать как образец» внутри формы продажи). Тот же пошаговый флоу
// SaleForm (kind="sample"): камень → что выдаём → клиент и срок → проверка.
// Отправка — issueSampleAction (без изменений), успех → /obraztsy?ok=issued.
import type { Metadata } from "next";
import Link from "next/link";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import { getCapabilities, currentActorId } from "@/lib/session";
import SaleForm from "@/app/prodazha/SaleForm";
import { loadSaleCatalog } from "@/app/prodazha/sale-catalog";
import { getLocale } from "@/lib/i18n/server";
import obraztsyDict from "@/i18n/obraztsy";
import prodazhaDict from "@/i18n/prodazha";
import salesLabels from "@/i18n/sales-labels";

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
  const tp = prodazhaDict[locale];
  const sl = salesLabels[locale];
  const rawQ = Array.isArray(sp.catalogQ) ? sp.catalogQ[0] : sp.catalogQ;
  const catalogQ = (rawQ ?? "").trim();
  const actorId = await currentActorId();
  const catalog = await loadSaleCatalog({
    caps,
    actorId,
    locale,
    catalogQ,
    now: new Date(),
  });

  return (
    <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-4">
        <Link
          href="/obraztsy"
          className="inline-flex min-h-11 items-center text-sm text-honey-ink hover:underline desk:min-h-9"
        >
          {t.issueBack}
        </Link>
        <h1 className="text-display font-semibold text-ink">{t.issueCta}</h1>
      </header>

      {catalog.catalogTruncated && (
        <Alert variant="warning" title={tp.catalogLimited} className="mb-4">
          <p>{sl.capNotice(catalog.typesShown, catalog.stoneTypesTotal, tp.capWhatTypes)}</p>
          {catalog.nestedTruncated && <p className="mt-1 text-sm">{tp.nestedTruncated}</p>}
        </Alert>
      )}

      <SaleForm
        kind="sample"
        searchAction="/obraztsy/vydat"
        stoneTypes={catalog.stoneTypes}
        initialPick={null}
        leadPrefill={null}
        catalogTruncated={catalog.catalogTruncated}
      />
    </main>
  );
}
