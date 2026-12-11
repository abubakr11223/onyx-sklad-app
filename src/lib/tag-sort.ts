// /tegi — порядок тегов: по алфавиту без учёта регистра (ru / uz), с числами
// «по-человечески» («Лот 2» раньше «Лот 10»). Порядок БД (байтовый) ставил
// «Яшма» раньше «акция» и «Zamin» раньше «anor».
import type { Locale } from "@/lib/i18n/locale";

export function sortByNameCI<T extends { name: string }>(rows: readonly T[], locale: Locale = "ru"): T[] {
  const collator = new Intl.Collator(locale === "uz" ? "uz-Latn" : "ru", {
    sensitivity: "base",
    numeric: true,
  });
  return [...rows].sort(
    (a, b) => collator.compare(a.name.trim(), b.name.trim()) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
}
