// «Тестовые роли» (/accounts/test) — тексты RU | UZ.
import type { TestRoleKey } from "@/lib/test-roles";

const ru = {
  metaTitle: "Тестовые роли",
  title: "Тестовые роли",
  tab: "Тест",
  intro:
    "Откройте ссылку в режиме инкогнито или в другом браузере — вы войдёте под этой ролью, ваш вход владельца не собьётся. Ссылки действуют 7 дней.",
  create: "Создать тестовые роли",
  recreate: "Восстановить тестовые роли",
  renew: "Новые ссылки",
  renewHint: "Старые ссылки перестанут работать",
  disable: "Отключить тестовые роли",
  open: "Открыть",
  copy: "Копировать",
  copied: "Скопировано",
  off: "Отключена",
  validUntil: (d: string) => `Действует до ${d}`,
  tasks: "Что проверить",
  stonesTitle: "Тестовые камни и клиенты",
  stonesCount: (s: number, c: number) => `В системе: ${s} камней, ${c} клиентов с пометкой «TEST ·»`,
  stonesAdd: "Добавить тестовые камни",
  stonesMore: "Добавить недостающие",
  stonesAdded: (s: number, c: number) => `Добавлено камней: ${s}, клиентов: ${c}. Ищите по слову «TEST».`,
  noSecret: "Ссылки не выдаются: на сервере не задан AUTH_COOKIE_SECRET.",
  ok: {
    created: "Тестовые роли готовы — ссылки ниже.",
    renewed: "Выданы новые ссылки, старые больше не работают.",
    disabled: "Тестовые роли отключены.",
  } as Record<string, string>,
  okFallback: "Готово.",
  errors: { denied: "Только владелец.", failed: "Не удалось создать роли — попробуйте ещё раз.", stones: "Не удалось добавить камни — нажмите ещё раз, уже созданные не задвоятся." } as Record<string, string>,
  errorFallback: "Ошибка.",
  scenarios: {
    manager: [
      "Клиенты → добавить клиента с телефоном",
      "Каталог → найти камень, открыть плиту, забронировать на клиента",
      "Оформить продажу и принять оплату (сум или $)",
      "Собрать подборку и отправить клиенту ссылку",
      "Партнёры → увидеть заявки «Тест Дизайнера»",
    ],
    warehouse: [
      "Приёмка → принять партию с размерами плит",
      "Отсканировать QR плиты камерой телефона",
      "Отгрузки → собрать и отгрузить продажу менеджера",
      "Фото-задание → сфотографировать плиту",
    ],
    lead: [
      "Карта склада → переставить плиту в другую ячейку",
      "Остатки → проверить, что цифры сходятся после отгрузки",
      "Брак → отметить дефект плиты",
      "История → найти свои действия",
    ],
    designer: [
      "Каталог → фильтр по цвету и наличию",
      "Открыть камень: остаток, срок поставки, если нет в наличии",
      "Забронировать плиту под проект",
      "Скачать текстуры для 3ds Max (бесшовная + PBR-карты)",
    ],
  } satisfies Record<TestRoleKey, string[]>,
};

const uz: typeof ru = {
  metaTitle: "Test rollar",
  title: "Test rollar",
  tab: "Test",
  intro:
    "Havolani inkognito rejimida yoki boshqa brauzerda oching — shu rol bilan kirasiz, egasi sifatidagi kirishingiz buzilmaydi. Havolalar 7 kun amal qiladi.",
  create: "Test rollarni yaratish",
  recreate: "Test rollarni tiklash",
  renew: "Yangi havolalar",
  renewHint: "Eski havolalar ishlamay qoladi",
  disable: "Test rollarni o‘chirish",
  open: "Ochish",
  copy: "Nusxa olish",
  copied: "Nusxa olindi",
  off: "O‘chirilgan",
  validUntil: (d: string) => `${d} gacha amal qiladi`,
  tasks: "Nimani tekshirish",
  stonesTitle: "Test toshlar va mijozlar",
  stonesCount: (s: number, c: number) => `Tizimda: ${s} ta tosh, ${c} ta mijoz «TEST ·» belgisi bilan`,
  stonesAdd: "Test toshlarni qo‘shish",
  stonesMore: "Yetishmaganlarini qo‘shish",
  stonesAdded: (s: number, c: number) => `Qo‘shildi: ${s} ta tosh, ${c} ta mijoz. «TEST» so‘zi bilan qidiring.`,
  noSecret: "Havolalar berilmaydi: serverda AUTH_COOKIE_SECRET o‘rnatilmagan.",
  ok: {
    created: "Test rollar tayyor — havolalar pastda.",
    renewed: "Yangi havolalar berildi, eskilari endi ishlamaydi.",
    disabled: "Test rollar o‘chirildi.",
  },
  okFallback: "Tayyor.",
  errors: { denied: "Faqat egasi.", failed: "Rollarni yaratib bo‘lmadi — qayta urinib ko‘ring.", stones: "Toshlarni qo‘shib bo‘lmadi — yana bosing, yaratilganlari takrorlanmaydi." },
  errorFallback: "Xato.",
  scenarios: {
    manager: [
      "Mijozlar → telefon bilan mijoz qo‘shish",
      "Katalog → toshni topish, plitani ochish, mijozga bron qilish",
      "Sotuvni rasmiylashtirish va to‘lov qabul qilish (so‘m yoki $)",
      "Tanlov yig‘ib, mijozga havola yuborish",
      "Hamkorlar → «Test Dizayner» so‘rovlarini ko‘rish",
    ],
    warehouse: [
      "Qabul → plita o‘lchamlari bilan partiyani qabul qilish",
      "Plita QR kodini telefon kamerasi bilan skanerlash",
      "Jo‘natmalar → menejer sotuvini yig‘ib jo‘natish",
      "Foto-topshiriq → plitani suratga olish",
    ],
    lead: [
      "Ombor xaritasi → plitani boshqa katakka ko‘chirish",
      "Qoldiqlar → jo‘natmadan keyin raqamlar mosligini tekshirish",
      "Brak → plita nuqsonini belgilash",
      "Tarix → o‘z harakatlaringizni topish",
    ],
    designer: [
      "Katalog → rang va mavjudlik bo‘yicha filtr",
      "Toshni ochish: qoldiq, mavjud bo‘lmasa yetkazish muddati",
      "Loyiha uchun plitani bron qilish",
      "3ds Max uchun teksturalarni yuklab olish (choksiz + PBR xaritalar)",
    ],
  },
};

const testRoles = { ru, uz };
export default testRoles;
