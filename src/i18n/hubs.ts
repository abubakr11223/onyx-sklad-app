// F1 — центры ролей (нижняя панель, боковое меню, страница /hub/[hub]) и
// тексты iOS-оболочки: профиль, оформление, QR. Разделы внутри центров берут
// подписи из src/i18n/nav.ts. Правила словаря — docs/i18n.md.

import type { Locale } from "@/lib/i18n/locale";
import type { HubKey } from "@/lib/hubs";

type HubText = { label: string; title: string };

const ru = {
  hubs: {
    today: { label: "Сегодня", title: "Сегодня" },
    priemka: { label: "Приёмка", title: "Приёмка" },
    otgruzka: { label: "Отгрузка", title: "Отгрузка" },
    kamni: { label: "Камни", title: "Камни" },
    prodazhi: { label: "Продажи", title: "Продажи" },
    klienty: { label: "Клиенты", title: "Клиенты" },
    otchety: { label: "Отчёты", title: "Отчёты" },
    upravlenie: { label: "Управление", title: "Управление" },
    katalog: { label: "Каталог", title: "Каталог" },
    moiZayavki: { label: "Мои заявки", title: "Мои заявки" },
  } satisfies Record<HubKey, HubText>,
  /** Разделы без пункта меню, но со строкой в центре. */
  extra: {
    bot: { label: "Telegram-бот", description: "Привязка сотрудников к боту" },
  },
  sectionsTitle: "Разделы",
  hubNav: "Центры",
  profile: "Профиль",
  openProfile: "Открыть профиль",
  appearance: "Оформление",
  theme: { auto: "Авто", light: "Светлая", dark: "Тёмная" },
  qr: "QR",
  qrTitle: "QR-код камня",
  qrOpen: "Сканировать QR",
  qrCodeLabel: "Код с этикетки",
  qrCodeHint: "Например, ONX-7K3QD",
  qrGo: "Открыть",
  qrBadCode: "Такого кода нет. Проверьте этикетку.",
  qrCamera: "Сканировать камерой",
  qrCameraStop: "Остановить камеру",
  qrCameraNo: "Камера недоступна. Введите код с этикетки.",
  qrCameraHint: "Наведите камеру на QR-код",
  account: "Аккаунт",
  toHub: (hub: string) => `К разделу «${hub}»`,
  back: "Назад",
  close: "Закрыть",
  logout: "Выйти",
  /** Общие подписи компонентов (src/components/ui). */
  kit: {
    undo: "Отменить",
    less: (what: string) => `${what}: меньше`,
    more: (what: string) => `${what}: больше`,
  },
};

const uz: typeof ru = {
  hubs: {
    today: { label: "Bugun", title: "Bugun" },
    priemka: { label: "Qabul", title: "Qabul" },
    otgruzka: { label: "Jo‘natma", title: "Jo‘natma" },
    kamni: { label: "Toshlar", title: "Toshlar" },
    prodazhi: { label: "Sotuvlar", title: "Sotuvlar" },
    klienty: { label: "Mijozlar", title: "Mijozlar" },
    otchety: { label: "Hisobotlar", title: "Hisobotlar" },
    upravlenie: { label: "Boshqaruv", title: "Boshqaruv" },
    katalog: { label: "Katalog", title: "Katalog" },
    moiZayavki: { label: "Arizalarim", title: "Mening arizalarim" },
  },
  extra: {
    bot: { label: "Telegram-bot", description: "Xodimlarni botga ulash" },
  },
  sectionsTitle: "Bo‘limlar",
  hubNav: "Markazlar",
  profile: "Profil",
  openProfile: "Profilni ochish",
  appearance: "Ko‘rinish",
  theme: { auto: "Avto", light: "Yorug‘", dark: "Qorong‘i" },
  qr: "QR",
  qrTitle: "Tosh QR-kodi",
  qrOpen: "QR skanerlash",
  qrCodeLabel: "Yorliqdagi kod",
  qrCodeHint: "Masalan, ONX-7K3QD",
  qrGo: "Ochish",
  qrBadCode: "Bunday kod yo‘q. Yorliqni tekshiring.",
  qrCamera: "Kamera bilan skanerlash",
  qrCameraStop: "Kamerani to‘xtatish",
  qrCameraNo: "Kamera mavjud emas. Yorliqdagi kodni kiriting.",
  qrCameraHint: "Kamerani QR-kodga qarating",
  account: "Akkaunt",
  toHub: (hub: string) => `«${hub}» bo‘limiga`,
  back: "Orqaga",
  close: "Yopish",
  logout: "Chiqish",
  kit: {
    undo: "Qaytarish",
    less: (what: string) => `${what}: kamroq`,
    more: (what: string) => `${what}: ko‘proq`,
  },
};

const hubs: Record<Locale, typeof ru> = { ru, uz };
export default hubs;
