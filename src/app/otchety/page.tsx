// Тендер ТЗ T-08…T-10 — «Отчёты»: вход в отчёт по складу и по продажам.
// Строки — только те, что роль может открыть (canSeeReport).

import type { Metadata } from "next";
import NoAccess from "@/components/NoAccess";
import PageHeader from "@/components/ui/PageHeader";
import { ListRow, ListSection, RowIcon } from "@/components/ui/List";
import { PackageIcon, SaleIcon } from "@/components/ui/Icons";
import { LIST_MAIN } from "@/app/_ui-office/ios";
import { getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import { canSeeReport } from "@/lib/report-export/registry";
import otchety from "@/i18n/otchety";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: otchety[await getLocale()].metaTitle };
}

export default async function OtchetyPage() {
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const t = otchety[locale];
  const sklad = canSeeReport("sklad", caps);
  const prodazhi = canSeeReport("prodazhi", caps);
  if (!sklad && !prodazhi) {
    return (
      <main className={LIST_MAIN}>
        <NoAccess />
      </main>
    );
  }
  return (
    <main className={`${LIST_MAIN} max-w-[760px]`}>
      <PageHeader title={t.title} subtitle={t.subtitle} />
      <ListSection>
        {sklad && (
          <ListRow
            href="/otchety/sklad"
            media={
              <RowIcon>
                <PackageIcon />
              </RowIcon>
            }
            title={t.warehouseRow}
            subtitle={t.warehouseRowHint}
          />
        )}
        {prodazhi && (
          <ListRow
            href="/otchety/prodazhi"
            media={
              <RowIcon tone="ink">
                <SaleIcon />
              </RowIcon>
            }
            title={t.salesRow}
            subtitle={t.salesRowHint}
          />
        )}
      </ListSection>
    </main>
  );
}
