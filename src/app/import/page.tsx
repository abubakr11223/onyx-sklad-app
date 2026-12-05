// Импорт из Excel (/import): камни, остатки, клиенты из таблицы. Только
// владелец (canImportData). Сам поток — в ImportForm (клиент), запись — в
// server actions (src/app/import/actions.ts → src/lib/import/run.ts).

import type { Metadata } from "next";
import { getCapabilities } from "@/lib/session";
import { getLocale } from "@/lib/i18n/server";
import importDict from "@/i18n/import";
import NoAccess from "@/components/NoAccess";
import ImportForm from "./ImportForm";

export const dynamic = "force-dynamic";
// Запись большого файла остатков — десятки секунд (server actions страницы).
export const maxDuration = 300;

export async function generateMetadata(): Promise<Metadata> {
  return { title: importDict[await getLocale()].metaTitle };
}

export default async function ImportPage() {
  const caps = await getCapabilities();
  if (!caps.canImportData) {
    return (
      <main className="max-w-5xl p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }
  const m = importDict[await getLocale()];
  return (
    <main className="max-w-5xl p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-4">
        <h1 className="text-display font-semibold text-ink">{m.title}</h1>
        <p className="mt-1 text-sm text-ink-2">{m.intro}</p>
      </header>
      <ImportForm />
    </main>
  );
}
