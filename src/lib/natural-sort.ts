// Естественный порядок подписей единиц: «Плита №2» раньше «Плита №10».
// Обычная строковая сортировка (и ORDER BY label в БД) даёт «№1, №10, №11, №2».
// Чистый модуль (client-safe).

const collator = new Intl.Collator("ru", { numeric: true, sensitivity: "base" });

/** Сравнение подписей с числами по значению числа. */
export function compareNatural(a: string, b: string): number {
  return collator.compare(a, b);
}

/** Новая копия массива в естественном порядке подписей (устойчиво). */
export function sortByLabelNatural<T extends { label: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => compareNatural(a.label, b.label));
}
