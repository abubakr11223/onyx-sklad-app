"use client";

// «Сегодня» ekranidagi qidiruv qatori — iOS search bar ko'rinishida, bosilsa
// yagona qidiruv oynasi ochiladi (SearchSheet, AppShell). O'zi hech narsa
// qidirmaydi: bitta joy, bitta mantiq.

import { SearchIcon } from "@/components/shell/hub-icons";
import { openGlobalSearch } from "@/components/shell/SearchSheet";
import { useLocale } from "@/lib/i18n/client";
import hubsDict from "@/i18n/hubs";

export default function SearchLauncher() {
  const t = hubsDict[useLocale()].search;
  return (
    <button
      type="button"
      onClick={openGlobalSearch}
      className="mb-6 flex min-h-11 w-full items-center gap-2 rounded-field bg-ink/[0.06] px-3 text-left text-base text-ink-3 active:opacity-70 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 desk:min-h-10 desk:text-[15px] xl:max-w-[560px]"
    >
      <SearchIcon className="size-5 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{t.placeholder}</span>
      <kbd className="hidden rounded-badge bg-ink/[0.06] px-1.5 font-ios text-[13px] text-ink-3 desk:inline">⌘K</kbd>
    </button>
  );
}
