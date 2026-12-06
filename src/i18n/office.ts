// F2-D — общие подписи iOS-экранов «Клиенты / Отчёты / Управление / Партнёр»
// (фильтры, разделы карточек, страница «не найдено»). Правила — docs/i18n.md.

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  filters: "Фильтры",
  contacts: "Контакты",
  totals: "Итоги",
  details: "Подробно",
  actions: "Действия",
  open: "Открыть",
  call: "Позвонить",

  // Страница «не найдено» (src/app/not-found.tsx).
  notFoundTitle: "Страница не найдена",
  notFoundBody: "Ссылка устарела или набрана с ошибкой.",
};

const uz: typeof ru = {
  filters: "Filtrlar",
  contacts: "Kontaktlar",
  totals: "Jami",
  details: "Batafsil",
  actions: "Amallar",
  open: "Ochish",
  call: "Qo‘ng‘iroq qilish",

  notFoundTitle: "Sahifa topilmadi",
  notFoundBody: "Havola eskirgan yoki xato yozilgan.",
};

const office: Record<Locale, typeof ru> = { ru, uz };
export default office;
