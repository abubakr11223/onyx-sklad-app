// Сброс клиентского кэша роутера после записи (server action).
//
// revalidatePath в server action сбрасывает Router Cache браузера: «Назад»
// после боя / разреза / приёмки заново грузит страницу, а не показывает форму
// с уже разбитой плитой. Запись к этому моменту уже в БД и квитанция закрыта,
// поэтому сбой сброса (или вызов вне запроса — скрипт, тест) не должен
// превращать успешную операцию в ошибку: логируем и идём дальше.
import { revalidatePath } from "next/cache";

export function purgeRouterCache(path: string): void {
  try {
    revalidatePath(path);
  } catch (err) {
    console.warn(`[router-cache] revalidatePath(${path}) не выполнен:`, err instanceof Error ? err.message : err);
  }
}
