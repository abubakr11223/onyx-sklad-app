// T-16 — двухфакторный вход: второй шаг /login («Код из Telegram»), профиль
// (/profil), настройка владельца в «Сотрудниках» и текст кода в боте.

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  // /login — второй шаг.
  codeTitle: "Код из Telegram",
  codePlaceholder: "6 цифр",
  codeLabel: "Код",
  codeSubmit: "Подтвердить",
  codeSubmitting: "Проверяем…",
  resend: "Отправить код ещё раз",
  restart: "Войти с другим логином",
  errors: {
    code: "Неверный код. Проверьте последнее сообщение бота.",
    code_expired: "Код устарел или попытки закончились. Войдите заново — придёт новый код.",
    code_send: "Не удалось отправить код в Telegram. Попробуйте через минуту.",
    no_telegram:
      "Для аккаунта включён вход с кодом, но Telegram не привязан. Обратитесь к владельцу.",
    resend_wait: "Новый код можно запросить через минуту.",
  },
  resent: "Новый код отправлен.",
  // Сообщение бота.
  tgMessage: (code: string) =>
    `Код для входа в Onyx: ${code}\nДействует 5 минут. Никому его не сообщайте.\nЕсли вы не входили — смените пароль.`,

  // /profil.
  profileMeta: "Профиль — Onyx",
  profileTitle: "Профиль",
  profileRow: "Безопасность входа",
  sectionLogin: "Безопасность входа",
  toggleLabel: "Код из Telegram",
  noTelegram: "Telegram не привязан: отправьте боту /start.",
  // Правка 27 — ссылка на бота компании и личные данные в профиле.
  noTelegramBot: (bot: string) => `Telegram не привязан: откройте @${bot}, нажмите /start и поделитесь номером.`,
  linkTelegram: "Привязать Telegram",
  sectionAccount: "Аккаунт",
  rowName: "Имя",
  rowPhone: "Телефон",
  enforced: "Обязателен по настройке владельца.",
  save: "Сохранить",
  saved: "Настройка сохранена.",
  saveErrors: {
    no_telegram: "Сначала привяжите Telegram — иначе код некуда отправить.",
    enforced: "Код обязателен по настройке владельца.",
    flag: "Не удалось сохранить настройку. Обновите страницу.",
    denied: "Недостаточно прав.",
  },

  // «Сотрудники» — настройка владельца.
  policyTitle: "Вход с кодом из Telegram",
  policy: {
    off: "По желанию",
    owner: "Обязателен владельцу",
    all: "Обязателен всем",
  },
  policyLabel: "Код обязателен",
  policySave: "Сохранить",
  policySaved: "Настройка входа сохранена.",
  uncovered: (n: number) => `Без Telegram: ${n}`,
  // Карточка сотрудника.
  employeeFooterNoTg: "Telegram не привязан.",
  employeeFooterEnforced: "Обязателен по общей настройке.",
};

const uz: typeof ru = {
  codeTitle: "Telegramdagi kod",
  codePlaceholder: "6 raqam",
  codeLabel: "Kod",
  codeSubmit: "Tasdiqlash",
  codeSubmitting: "Tekshirilmoqda…",
  resend: "Kodni qayta yuborish",
  restart: "Boshqa login bilan kirish",
  errors: {
    code: "Kod noto‘g‘ri. Botning oxirgi xabarini tekshiring.",
    code_expired: "Kod eskirgan yoki urinishlar tugagan. Qaytadan kiring — yangi kod keladi.",
    code_send: "Kodni Telegramga yuborib bo‘lmadi. Bir daqiqadan keyin urinib ko‘ring.",
    no_telegram:
      "Akkauntda kod bilan kirish yoqilgan, lekin Telegram ulanmagan. Egasiga murojaat qiling.",
    resend_wait: "Yangi kodni bir daqiqadan keyin so‘rash mumkin.",
  },
  resent: "Yangi kod yuborildi.",
  tgMessage: (code: string) =>
    `Onyx’ga kirish kodi: ${code}\n5 daqiqa amal qiladi. Uni hech kimga aytmang.\nAgar siz kirmagan bo‘lsangiz — parolni almashtiring.`,

  profileMeta: "Profil — Onyx",
  profileTitle: "Profil",
  profileRow: "Kirish xavfsizligi",
  sectionLogin: "Kirish xavfsizligi",
  toggleLabel: "Telegramdagi kod",
  noTelegram: "Telegram ulanmagan: botga /start yuboring.",
  noTelegramBot: (bot: string) => `Telegram ulanmagan: @${bot} ni oching, /start bosing va raqamingizni yuboring.`,
  linkTelegram: "Telegramni ulash",
  sectionAccount: "Akkaunt",
  rowName: "Ism",
  rowPhone: "Telefon",
  enforced: "Egasining sozlamasiga ko‘ra majburiy.",
  save: "Saqlash",
  saved: "Sozlama saqlandi.",
  saveErrors: {
    no_telegram: "Avval Telegramni ulang — aks holda kodni yuborib bo‘lmaydi.",
    enforced: "Egasining sozlamasiga ko‘ra kod majburiy.",
    flag: "Sozlamani saqlab bo‘lmadi. Sahifani yangilang.",
    denied: "Huquq yetarli emas.",
  },

  policyTitle: "Telegramdagi kod bilan kirish",
  policy: {
    off: "Ixtiyoriy",
    owner: "Egasiga majburiy",
    all: "Hammaga majburiy",
  },
  policyLabel: "Kod majburiy",
  policySave: "Saqlash",
  policySaved: "Kirish sozlamasi saqlandi.",
  uncovered: (n: number) => `Telegramsiz: ${n}`,
  employeeFooterNoTg: "Telegram ulanmagan.",
  employeeFooterEnforced: "Umumiy sozlamaga ko‘ra majburiy.",
};

const twoFactor: Record<Locale, typeof ru> = { ru, uz };
export default twoFactor;
