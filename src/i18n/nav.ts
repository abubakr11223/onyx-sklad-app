// Навигация: разделы (подпись, короткая подпись, описание) и подписи самой
// оболочки (Nav, переключатель языка). Ключи разделов — в
// src/components/nav-items.tsx; центры ролей и тексты iOS-оболочки (F1) —
// src/i18n/hubs.ts.

import type { Locale } from "@/lib/i18n/locale";

type Item = { label: string; short: string; description: string };

const ru = {
  items: {
    home: { label: "Главная", short: "Главная", description: "Обзор и разделы" },
    poisk: { label: "Поиск", short: "Поиск", description: "Найти камень по названию и размеру" },
    priemka: { label: "Приёмка", short: "Приёмка", description: "Принять новую партию на склад" },
    bron: { label: "Бронь", short: "Бронь", description: "Закрепить камень за клиентом" },
    prodazha: { label: "Продажа", short: "Продажа", description: "Оформить продажу и списание" },
    otgruzki: { label: "Отгрузки", short: "Отгруз.", description: "Что отгрузить и что уже выдано" },
    shourum: { label: "Шоу-рум", short: "Шоу-р.", description: "Камень на витрине" },
    razbit: { label: "Разбить", short: "Разбить", description: "Разделить плиту на части или бой" },
    fotozapros: { label: "Фотозапросы", short: "Фото", description: "Запросы на фото камня" },
    zayavki: { label: "Заявки", short: "Заявки", description: "Заявки партнёров и клиентов" },
    kartaSklada: { label: "Карта склада", short: "Карта", description: "Где какой камень лежит" },
    istoriya: {
      label: "История",
      short: "История",
      description: "Кто что делал: приёмка, продажи, брони",
    },
    accounts: { label: "Сотрудники", short: "Люди", description: "Логины, роли и доступ" },
    dolzhniki: {
      label: "Должники",
      short: "Долги",
      description: "Кто должен за камень, просрочки, погашение",
    },
    klienty: {
      label: "Клиенты",
      short: "Клиенты",
      description: "Справочник клиентов: продажи, долги, объекты",
    },
    obekty: { label: "Объекты", short: "Объекты", description: "Стройки: отгрузки, суммы, статус" },
    zadachi: { label: "Задачи", short: "Задачи", description: "Звонки, встречи и сроки: сегодня, просрочено, календарь" },
    obraztsy: { label: "Образцы", short: "Образцы", description: "Камень на руках у клиента" },
    katalog: {
      label: "Каталог",
      short: "Каталог",
      description: "Витрина для клиентов: фото, наличие, похожие",
    },
    moiZayavki: { label: "Мои заявки", short: "Заявки", description: "Заявки на объём и их статус" },
    partnery: {
      label: "Партнёры",
      short: "Партнёры",
      description: "Дизайнеры, прорабы, подрядчики и их менеджеры",
    },
    podborki: {
      label: "Подборки",
      short: "Подборки",
      description: "Подборки камней для клиента по ссылке",
    },
    svodka: {
      label: "Сводка",
      short: "Сводка",
      description: "Рейтинг клиентов, продажи по менеджерам",
    },
    otchety: {
      label: "Отчёты",
      short: "Отчёты",
      description: "Склад и продажи: стоимость, прибыль, Excel и PDF",
    },
    import: {
      label: "Импорт из Excel",
      short: "Импорт",
      description: "Загрузить камни, остатки и клиентов из таблицы",
    },
    // Тендер ТЗ T-21 / T-03.
    postavshchiki: { label: "Поставщики", short: "Поставщ.", description: "Откуда приходит камень" },
    tegi: { label: "Теги", short: "Теги", description: "Метки видов камня и архив видов" },
  } satisfies Record<string, Item>,
  mainNav: "Основная навигация",
  homeTitle: "Onyx — главная",
  logout: "Выйти",
  login: "Войти",
  language: "Язык",
};

const uz: typeof ru = {
  items: {
    home: { label: "Bosh sahifa", short: "Bosh", description: "Umumiy ko‘rinish va bo‘limlar" },
    poisk: {
      label: "Qidiruv",
      short: "Qidiruv",
      description: "Toshni nomi va o‘lchami bo‘yicha topish",
    },
    priemka: { label: "Qabul", short: "Qabul", description: "Omborga yangi partiyani qabul qilish" },
    bron: { label: "Bron", short: "Bron", description: "Toshni mijozga biriktirish" },
    prodazha: { label: "Sotuv", short: "Sotuv", description: "Sotuv va hisobdan chiqarishni rasmiylashtirish" },
    otgruzki: {
      label: "Jo‘natmalar",
      short: "Jo‘natma",
      description: "Nimani jo‘natish kerak va nima berilgan",
    },
    shourum: { label: "Shourum", short: "Shourum", description: "Vitrinadagi tosh" },
    razbit: {
      label: "Bo‘lish",
      short: "Bo‘lish",
      description: "Plitani bo‘laklarga yoki siniqqa ajratish",
    },
    fotozapros: { label: "Foto so‘rovlar", short: "Foto", description: "Tosh suratiga so‘rovlar" },
    zayavki: { label: "Arizalar", short: "Arizalar", description: "Hamkorlar va mijozlar arizalari" },
    kartaSklada: { label: "Ombor xaritasi", short: "Xarita", description: "Qaysi tosh qayerda turibdi" },
    istoriya: { label: "Tarix", short: "Tarix", description: "Kim nima qildi: qabul, sotuv, bronlar" },
    accounts: { label: "Xodimlar", short: "Xodimlar", description: "Loginlar, rollar va ruxsatlar" },
    dolzhniki: {
      label: "Qarzdorlar",
      short: "Qarzlar",
      description: "Tosh uchun qarzlar, muddati o‘tganlar, to‘lov",
    },
    klienty: {
      label: "Mijozlar",
      short: "Mijozlar",
      description: "Mijozlar ro‘yxati: sotuvlar, qarzlar, obyektlar",
    },
    obekty: {
      label: "Obyektlar",
      short: "Obyektlar",
      description: "Qurilishlar: jo‘natmalar, summalar, holat",
    },
    zadachi: {
      label: "Vazifalar",
      short: "Vazifalar",
      description: "Qo‘ng‘iroqlar, uchrashuvlar va muddatlar: bugun, o‘tgan, kalendar",
    },
    obraztsy: { label: "Namunalar", short: "Namuna", description: "Mijoz qo‘lidagi tosh" },
    katalog: {
      label: "Katalog",
      short: "Katalog",
      description: "Mijozlar uchun vitrina: foto, mavjudlik, o‘xshashlar",
    },
    moiZayavki: {
      label: "Mening arizalarim",
      short: "Arizalar",
      description: "Hajmga arizalar va ularning holati",
    },
    partnery: {
      label: "Hamkorlar",
      short: "Hamkorlar",
      description: "Dizaynerlar, prorablar, pudratchilar va ularning menejerlari",
    },
    podborki: {
      label: "To‘plamlar",
      short: "To‘plam",
      description: "Mijoz uchun havola orqali tosh to‘plamlari",
    },
    svodka: {
      label: "Hisobot",
      short: "Hisobot",
      description: "Mijozlar reytingi, menejerlar bo‘yicha sotuvlar",
    },
    otchety: {
      label: "Hisobotlar",
      short: "Hisobotlar",
      description: "Ombor va sotuv: qiymat, foyda, Excel va PDF",
    },
    import: {
      label: "Excel’dan import",
      short: "Import",
      description: "Toshlar, qoldiqlar va mijozlarni jadvaldan yuklash",
    },
    postavshchiki: {
      label: "Yetkazib beruvchilar",
      short: "Yetk. ber.",
      description: "Tosh qayerdan keladi",
    },
    tegi: { label: "Teglar", short: "Teglar", description: "Tosh turlari belgilari va turlar arxivi" },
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
