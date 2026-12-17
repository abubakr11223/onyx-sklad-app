// Правка 38 — какая вкладка карточки камня открыта при загрузке (чистая функция).

export const STONE_TAB_KEYS = ["plity", "prodazhi", "nastroiki"] as const;
export type StoneTabKey = (typeof STONE_TAB_KEYS)[number];

/**
 * Флаги результата, с которыми действия возвращают на карточку
 * (`/kamen/<id>?locOk=1`), → вкладка, где стоит форма. Иначе после «Сохранить»
 * пользователь оказался бы на другой вкладке и не увидел бы результат.
 */
const FLAG_TAB: Record<string, StoneTabKey> = {
  // Плиты: места, «проверить», фото партии, «показать ещё», мин. остаток, запрос фото.
  locOk: "plity",
  locErr: "plity",
  checkOk: "plity",
  checkErr: "plity",
  bph: "plity",
  bphErr: "plity",
  sl: "plity",
  minOk: "plity",
  minErr: "plity",
  photo: "plity",
  photoErr: "plity",
  // Продажи: интерьеры (ИИ и готовые работы), заявка на объём.
  aiOk: "prodazhi",
  aiErr: "prodazhi",
  intDel: "prodazhi",
  intErr: "prodazhi",
  lead: "prodazhi",
  leadErr: "prodazhi",
  // Настройки: ориентир, каталог, признаки, характеристики/архив, карточка.
  hintOk: "nastroiki",
  hintErr: "nastroiki",
  catOk: "nastroiki",
  catErr: "nastroiki",
  trOk: "nastroiki",
  trErr: "nastroiki",
  archOk: "nastroiki",
  archErr: "nastroiki",
  cardOk: "nastroiki",
  cardErr: "nastroiki",
};

/**
 * ?tab= (если такая вкладка видна) → вкладка по флагу результата → первая
 * видимая. `params` — имена непустых параметров адреса.
 */
export function pickStoneTab(
  asked: string,
  params: readonly string[],
  visible: readonly string[],
): string {
  if (visible.includes(asked)) return asked;
  for (const p of params) {
    const t = FLAG_TAB[p];
    if (t && visible.includes(t)) return t;
  }
  return visible[0] ?? STONE_TAB_KEYS[0];
}
