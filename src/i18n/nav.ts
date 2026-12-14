// Навигация: разделы (подпись, короткая подпись) и подписи самой
// оболочки (Nav, переключатель языка). Ключи разделов — в
// src/components/nav-items.tsx; центры ролей и тексты iOS-оболочки (F1) —
// src/i18n/hubs.ts.

import type { Locale } from "@/lib/i18n/locale";

type Item = { label: string; short: string };

const ru = {
  items: {
    home: { label: "Главная", short: "Главная" },
    poisk: { label: "Поиск", short: "Поиск" },
    priemka: { label: "Приёмка", short: "Приёмка" },
    bron: { label: "Бронь", short: "Бронь" },
    prodazha: { label: "Продажа", short: "Продажа" },
    otgruzki: { label: "Отгрузки", short: "Отгруз." },
    shourum: { label: "Шоу-рум", short: "Шоу-р." },
    razbit: { label: "Разбить", short: "Разбить" },
    fotozapros: { label: "Фотозапросы", short: "Фото" },
    zayavki: { label: "Заявки", short: "Заявки" },
    kartaSklada: { label: "Карта склада", short: "Карта" },
    istoriya: {
      label: "История",
      short: "История",
    },
    accounts: { label: "Сотрудники", short: "Люди" },
    dolzhniki: {
      label: "Должники",
      short: "Долги",
    },
    klienty: {
      label: "Клиенты",
      short: "Клиенты",
    },
    obekty: { label: "Объекты", short: "Объекты" },
    zadachi: { label: "Задачи", short: "Задачи" },
    obraztsy: { label: "Образцы", short: "Образцы" },
    katalog: {
      label: "Каталог",
      short: "Каталог",
    },
    moiZayavki: { label: "Мои заявки", short: "Заявки" },
    partnery: {
      label: "Партнёры",
      short: "Партнёры",
    },
    podborki: {
      label: "Подборки",
      short: "Подборки",
    },
    svodka: {
      label: "Сводка",
      short: "Сводка",
    },
    otchety: {
      label: "Отчёты",
      short: "Отчёты",
    },
    import: {
      label: "Импорт из Excel",
      short: "Импорт",
    },
    // Тендер ТЗ T-21 / T-03.
    postavshchiki: { label: "Поставщики", short: "Поставщ." },
    tegi: { label: "Теги", short: "Теги" },
  } satisfies Record<string, Item>,
  mainNav: "Основная навигация",
  homeTitle: "Onyx — главная",
  logout: "Выйти",
  login: "Войти",
  language: "Язык",
};

const uz: typeof ru = {
  items: {
    home: { label: "Bosh sahifa", short: "Bosh" },
    poisk: {
      label: "Qidiruv",
      short: "Qidiruv",
    },
    priemka: { label: "Qabul", short: "Qabul" },
    bron: { label: "Bron", short: "Bron" },
    prodazha: { label: "Sotuv", short: "Sotuv" },
    otgruzki: {
      label: "Jo‘natmalar",
      short: "Jo‘natma",
    },
    shourum: { label: "Shourum", short: "Shourum" },
    razbit: {
      label: "Bo‘lish",
      short: "Bo‘lish",
    },
    fotozapros: { label: "Foto so‘rovlar", short: "Foto" },
    zayavki: { label: "Arizalar", short: "Arizalar" },
    kartaSklada: { label: "Ombor xaritasi", short: "Xarita" },
    istoriya: { label: "Tarix", short: "Tarix" },
    accounts: { label: "Xodimlar", short: "Xodimlar" },
    dolzhniki: {
      label: "Qarzdorlar",
      short: "Qarzlar",
    },
    klienty: {
      label: "Mijozlar",
      short: "Mijozlar",
    },
    obekty: {
      label: "Obyektlar",
      short: "Obyektlar",
    },
    zadachi: {
      label: "Vazifalar",
      short: "Vazifalar",
    },
    obraztsy: { label: "Namunalar", short: "Namuna" },
    katalog: {
      label: "Katalog",
      short: "Katalog",
    },
    moiZayavki: {
      label: "Mening arizalarim",
      short: "Arizalar",
    },
    partnery: {
      label: "Hamkorlar",
      short: "Hamkorlar",
    },
    podborki: {
      label: "To‘plamlar",
      short: "To‘plam",
    },
    svodka: {
      label: "Hisobot",
      short: "Hisobot",
    },
    otchety: {
      label: "Hisobotlar",
      short: "Hisobotlar",
    },
    import: {
      label: "Excel’dan import",
      short: "Import",
    },
    postavshchiki: {
      label: "Yetkazib beruvchilar",
      short: "Yetk. ber.",
    },
    tegi: { label: "Teglar", short: "Teglar" },
  },
  mainNav: "Asosiy navigatsiya",
  homeTitle: "Onyx — bosh sahifa",
  logout: "Chiqish",
  login: "Kirish",
  language: "Til",
};

const nav: Record<Locale, typeof ru> = { ru, uz };
export default nav;

export type NavItemKey = keyof typeof ru.items;
