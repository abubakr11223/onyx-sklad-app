// T-16 — двухфакторный вход: второй шаг /login («Код из Telegram»), профиль
// (/profil), настройка владельца в «Сотрудниках» и текст кода в боте.

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  // /login — второй шаг.
  codeTitle: "Код из Telegram",
  codeHint: "Бот прислал 6-значный код. Он действует 5 минут.",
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
  sectionLogin: "Вход по паролю",
  toggleLabel: "Код из Telegram",
  footerOn: "При входе по паролю бот пришлёт 6-значный код — без него войти нельзя.",
  footerOff: "Включите, чтобы по одному паролю в аккаунт войти было нельзя.",
  noTelegram:
    "Telegram не привязан — включить код нельзя. Откройте бота и отправьте /start или попросите владельца.",
  enforced: "Обязательно по настройке владельца — отключить нельзя.",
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
  policyFooter:
    "Сотрудник без Telegram входит только по паролю, даже если код обязателен — привяжите ему бота.",
  policySave: "Сохранить",
  policySaved: "Настройка входа сохранена.",
  uncovered: (n: number) => `Без Telegram (код не придёт): ${n}`,
  // Карточка сотрудника.
  employeeFooterNoTg: "Telegram не привязан — включить код нельзя.",
  employeeFooterEnforced: "Обязателен по общей настройке входа.",
};

const uz: typeof ru = {
  codeTitle: "Telegramdagi kod",
  codeHint: "Bot 6 xonali kod yubordi. U 5 daqiqa amal qiladi.",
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
  sectionLogin: "Parol bilan kirish",
  toggleLabel: "Telegramdagi kod",
  footerOn: "Parol bilan kirishda bot 6 xonali kod yuboradi — kodsiz kirib bo‘lmaydi.",
  footerOff: "Yoqing — shunda faqat parol bilan akkauntga kirib bo‘lmaydi.",
  noTelegram:
    "Telegram ulanmagan — kodni yoqib bo‘lmaydi. Botni oching va /start yuboring yoki egasidan so‘rang.",
  enforced: "Egasining sozlamasiga ko‘ra majburiy — o‘chirib bo‘lmaydi.",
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
  policyFooter:
    "Telegrami yo‘q xodim kod majburiy bo‘lsa ham faqat parol bilan kiradi — unga botni ulang.",
  policySave: "Saqlash",
  policySaved: "Kirish sozlamasi saqlandi.",
  uncovered: (n: number) => `Telegramsiz (kod bormaydi): ${n}`,
  employeeFooterNoTg: "Telegram ulanmagan — kodni yoqib bo‘lmaydi.",
  employeeFooterEnforced: "Umumiy kirish sozlamasiga ko‘ra majburiy.",
};

const twoFactor: Record<Locale, typeof ru> = { ru, uz };
export default twoFactor;
