// «Сотрудники» (/accounts), «Бот» (/accounts/bot) и вход из Telegram Mini App
// (/tg). Правила словаря — docs/i18n.md. Общие слова (Сохранить, Изменить,
// Имя, Телефон) — в common.

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  metaTitle: "Сотрудники — Onyx",
  title: "Сотрудники",
  // U2-C — список (имя, роль, статус) → карточка /accounts/[id] с действиями.
  linkPartners: "Партнёры",
  linkBot: "Бот",
  linkBackups: "Резервные копии",
  // /accounts/backups — копии в собственном хранилище (cron/backup).
  backups: {
    metaTitle: "Резервные копии — Onyx",
    title: "Резервные копии",
    download: "Скачать",
    empty: "Копий пока нет",
    notConfigured: "Хранилище не подключено",
    loadFailed: "Хранилище недоступно",
  },
  backToList: "Сотрудники",
  tgPanelSummary: (linked: number, total: number) =>
    `Фотозапросы в Telegram получают ${linked} из ${total} складчиков.`,
  fixWho: "Исправить:",
  sectionAccess: "Вход",
  sectionContacts: "Связь",
  sectionRights: "Права",
  newPasswordLabel: "Новый пароль",
  tgIdLabel: "Telegram ID",

  // Коды ?error= (server actions редиректят сюда).
  errors: {
    denied: "Недостаточно прав.",
    name: "Укажите имя сотрудника.",
    email: "Введите корректный email.",
    email_taken: "Такой логин уже занят.",
    role: "Выберите роль из списка.",
    phone:
      "Укажите телефон (9–15 цифр). Складчику он обязателен: по нему привязывается Telegram.",
    phone_taken: "Этот телефон уже привязан к другому аккаунту.",
    notfound: "Аккаунт не найден.",
    owner_protected: "Аккаунт владельца здесь изменить нельзя.",
    self: "Нельзя деактивировать самого себя.",
    confirm: "Подтвердите деактивацию в карточке сотрудника.",
    tg_taken: "Этот Telegram уже привязан к другому аккаунту.",
    tg_format: "Telegram ID — только цифры, например 123456789.",
    flag: "Не удалось сохранить настройку. Обновите страницу.",
  },
  errorPassword: (min: number) => `Пароль должен быть не короче ${min} символов.`,
  errorFallback: "Не удалось выполнить действие.",
  // Коды ?ok=.
  ok: {
    created: "Аккаунт создан.",
    deleted: "Аккаунт деактивирован.",
    reactivated: "Аккаунт снова активен.",
    role: "Роль обновлена.",
    password: "Пароль сброшен.",
    phone: "Телефон обновлён.",
    email: "Логин (email) обновлён.",
    telegram: "Telegram ID обновлён.",
    purchase_price: "Доступ к закупочной цене обновлён.",
    write_off: "Право списывать со склада обновлено.",
    tg_approved: "Заявка одобрена, доступ открыт.",
    tg_rejected: "Заявка отклонена.",
  },
  okFallback: "Готово.",

  // Фотозапросы в Telegram — кто их получает.
  tgPanelTitle: "Фотозапросы в Telegram",
  tgPanelNobody:
    "Фотозапросы никому не приходят: ни у одного складчика нет Telegram. Складчик привязывается сам — /start в боте и номер телефона.",
  demoTag: "· демо",
  tgNotLinked: "Telegram не привязан",
  unlinkTg: "Отвязать Telegram",
  ownerChatBefore: "У складчика указан ",
  ownerChatStrong: "ваш",
  ownerChatAfter: " Telegram ID — фотозапросы приходят вам. Отвяжите его.",
  demoTgLeft:
    "У демо-складчика остался Telegram ID. Рассылка на демо отключена, но ID лучше отвязать.",

  // Мой аккаунт.
  myAccount: "Мой аккаунт",
  saveLogin: "Сохранить логин",
  changePassword: "Сменить пароль",
  saveTgId: "Сохранить Telegram ID",
  myTgLinked: (id: string) => `Привязан: ${id}. Фотозапросы сюда не приходят.`,
  unlinkMyTg: "Отвязать мой Telegram",

  // Новый аккаунт.
  newAccount: "Новый аккаунт",
  namePlaceholder: "Дилшод",
  loginLabel: "Логин (email)",
  passwordLabel: "Пароль",
  passwordPlaceholder: (min: number) => `Не короче ${min} символов`,
  roleLabel: "Роль",
  createAccount: "Создать аккаунт",

  // Заявки на доступ через Telegram.
  tgRequestsTitle: "Заявки на доступ (Telegram)",
  tgRequestsWarn: "Свою заявку не одобряйте с ролью складчика: фотозапросы пойдут вам.",
  noName: "без имени",
  phoneNotShared: "телефон не передан",
  staffNameAria: "Имя сотрудника",
  approve: "Одобрить",
  reject: "Отклонить",

  // Список аккаунтов.
  thisIsYou: "(это вы)",
  searchPlaceholder: "Имя, логин или телефон",
  nothingFound: "Никого не найдено.",
  noLogin: "нет логина",
  noPhoneWarehouse: "нет телефона — Telegram не привяжется",
  noPhone: "нет телефона",
  yourChat: "· ваш чат",
  tgNotLinkedWarehouse: "Telegram не привязан — фотозапросы не придут",
  tgNotLinkedOther: "Telegram не привязан — уведомления не придут",
  active: "активен",
  deactivated: "деактивирован",
  changeRole: "Сменить роль",
  setPassword: "Задать пароль",
  savePhone: "Сохранить телефон",
  purchaseLabel: "Видит закупочную цену и маржу",
  purchaseNowYes: "(сейчас: да)",
  purchaseNowNo: "(сейчас: нет)",
  writeOffLabel: "Может списывать со склада",
  deactivate: "Деактивировать…",
  deactivateBefore: "Вход для ",
  deactivateAfter: " закроется, история сохранится. Вернуть доступ можно кнопкой «Активировать».",
  deactivateConfirm: (name: string) => `Да, деактивировать ${name}`,
  activate: "Активировать",

  // /accounts/bot — состояние вебхука Telegram.
  bot: {
    metaTitle: "Бот — Onyx",
    back: "← Сотрудники",
    title: "Бот",
    errors: {
      denied: "Доступно только владельцу.",
      info: "Telegram не ответил — попробуйте позже.",
      foreign: "Вебхук ведёт не на этот сайт — менять не стали.",
      nosecret:
        "На сервере не задан секрет вебхука — изменить нельзя. Обратитесь к разработчику.",
      set: "Telegram не принял изменение — попробуйте позже.",
    },
    ok: {
      fixed: "Нажатия кнопок включены.",
      already: "Нажатия кнопок уже включены.",
      moved: "Вебхук перенесён на основной домен.",
      alreadyMoved: "Вебхук уже на основном домене.",
    },
    stateFailed: "Не удалось получить состояние бота",
    webhookUrl: "Адрес вебхука",
    notSet: "не задан",
    thisSite: "этот сайт",
    notThisSite: "не этот сайт",
    updateTypes: "Типы обновлений",
    allDefault: "все обычные (по умолчанию)",
    buttonPresses: "Нажатия кнопок",
    notArriving: "не приходят",
    arriving: "приходят",
    queue: "В очереди",
    lastError: "Последняя ошибка",
    none: "нет",
    recipients: "Получатели заявок",
    disabled: "отключён",
    missingTypes: (list: string) =>
      `Не хватает типов: ${list}. Адрес и секрет вебхука не изменятся.`,
    enableButtons: "Включить нажатия кнопок",
    moveHint: (host: string) =>
      `Бот пока работает через старый адрес. Перенесите его на ${host} — секрет и типы обновлений сохранятся.`,
    moveButton: (host: string) => `Перенести вебхук на ${host}`,
  },

  // /tg — вход из Telegram Mini App.
  tg: {
    loading: "Входим через Telegram…",
    outside:
      "Откройте эту страницу через бота Onyx в Telegram (кнопка меню «Открыть склад»).",
    notRegistered:
      "Вас нет в списке сотрудников. Нажмите /start в боте и дождитесь одобрения.",
    failed: "Не удалось войти. Попробуйте ещё раз позже.",
  },
};

const uz: typeof ru = {
  metaTitle: "Xodimlar — Onyx",
  title: "Xodimlar",
  linkPartners: "Hamkorlar",
  linkBot: "Bot",
  linkBackups: "Zaxira nusxalar",
  backups: {
    metaTitle: "Zaxira nusxalar — Onyx",
    title: "Zaxira nusxalar",
    download: "Yuklab olish",
    empty: "Hozircha nusxa yo‘q",
    notConfigured: "Ombor ulanmagan",
    loadFailed: "Ombor javob bermadi",
  },
  backToList: "Xodimlar",
  tgPanelSummary: (linked: number, total: number) =>
    `Telegramda foto so‘rovlarni ${total} omborchidan ${linked} tasi oladi.`,
  fixWho: "Tuzatish:",
  sectionAccess: "Kirish",
  sectionContacts: "Aloqa",
  sectionRights: "Huquqlar",
  newPasswordLabel: "Yangi parol",
  tgIdLabel: "Telegram ID",

  errors: {
    denied: "Ruxsat yetarli emas.",
    name: "Xodim ismini kiriting.",
    email: "To‘g‘ri email kiriting.",
    email_taken: "Bu login band.",
    role: "Ro‘yxatdan rolni tanlang.",
    phone:
      "Telefonni kiriting (9–15 raqam). Omborchi uchun majburiy: Telegram shu raqam orqali bog‘lanadi.",
    phone_taken: "Bu telefon boshqa akkauntga bog‘langan.",
    notfound: "Akkaunt topilmadi.",
    owner_protected: "Egasining akkauntini bu yerda o‘zgartirib bo‘lmaydi.",
    self: "O‘zingizni faolsizlantirib bo‘lmaydi.",
    confirm: "Faolsizlantirishni xodim kartasida tasdiqlang.",
    tg_taken: "Bu Telegram boshqa akkauntga bog‘langan.",
    tg_format: "Telegram ID — faqat raqamlar, masalan 123456789.",
    flag: "Sozlamani saqlab bo‘lmadi. Sahifani yangilang.",
  },
  errorPassword: (min: number) => `Parol kamida ${min} belgidan iborat bo‘lsin.`,
  errorFallback: "Amalni bajarib bo‘lmadi.",
  ok: {
    created: "Akkaunt yaratildi.",
    deleted: "Akkaunt faolsizlantirildi.",
    reactivated: "Akkaunt yana faol.",
    role: "Rol yangilandi.",
    password: "Parol almashtirildi.",
    phone: "Telefon yangilandi.",
    email: "Login (email) yangilandi.",
    telegram: "Telegram ID yangilandi.",
    purchase_price: "Xarid narxiga ruxsat yangilandi.",
    write_off: "Ombordan hisobdan chiqarish huquqi yangilandi.",
    tg_approved: "Ariza ma’qullandi, kirish ochildi.",
    tg_rejected: "Ariza rad etildi.",
  },
  okFallback: "Tayyor.",

  tgPanelTitle: "Telegram’da foto so‘rovlar",
  tgPanelNobody:
    "Foto so‘rovlar hech kimga kelmayapti: birorta omborchida Telegram yo‘q. Omborchi o‘zi bog‘lanadi — botda /start va telefon raqami.",
  demoTag: "· demo",
  tgNotLinked: "Telegram bog‘lanmagan",
  unlinkTg: "Telegramni uzish",
  ownerChatBefore: "Omborchida ",
  ownerChatStrong: "sizning",
  ownerChatAfter: " Telegram ID ko‘rsatilgan — foto so‘rovlar sizga keladi. Uni uzing.",
  demoTgLeft:
    "Demo omborchida Telegram ID qolgan. Demoga yuborish o‘chirilgan, lekin ID ni uzgan ma’qul.",

  myAccount: "Mening akkauntim",
  saveLogin: "Loginni saqlash",
  changePassword: "Parolni almashtirish",
  saveTgId: "Telegram ID ni saqlash",
  myTgLinked: (id: string) => `Bog‘langan: ${id}. Foto so‘rovlar bu yerga kelmaydi.`,
  unlinkMyTg: "Telegramimni uzish",

  newAccount: "Yangi akkaunt",
  namePlaceholder: "Dilshod",
  loginLabel: "Login (email)",
  passwordLabel: "Parol",
  passwordPlaceholder: (min: number) => `Kamida ${min} belgi`,
  roleLabel: "Rol",
  createAccount: "Akkaunt yaratish",

  tgRequestsTitle: "Kirish uchun arizalar (Telegram)",
  tgRequestsWarn: "O‘z arizangizni omborchi roli bilan ma’qullamang: foto so‘rovlar sizga keladi.",
  noName: "ismsiz",
  phoneNotShared: "telefon yuborilmagan",
  staffNameAria: "Xodim ismi",
  approve: "Ma’qullash",
  reject: "Rad etish",

  thisIsYou: "(siz)",
  searchPlaceholder: "Ism, login yoki telefon",
  nothingFound: "Hech kim topilmadi.",
  noLogin: "login yo‘q",
  noPhoneWarehouse: "telefon yo‘q — Telegram bog‘lanmaydi",
  noPhone: "telefon yo‘q",
  yourChat: "· sizning chatingiz",
  tgNotLinkedWarehouse: "Telegram bog‘lanmagan — foto so‘rovlar kelmaydi",
  tgNotLinkedOther: "Telegram bog‘lanmagan — xabarnomalar kelmaydi",
  active: "faol",
  deactivated: "faolsizlantirilgan",
  changeRole: "Rolni almashtirish",
  setPassword: "Parol o‘rnatish",
  savePhone: "Telefonni saqlash",
  purchaseLabel: "Xarid narxi va marjani ko‘radi",
  purchaseNowYes: "(hozir: ha)",
  purchaseNowNo: "(hozir: yo‘q)",
  writeOffLabel: "Ombordan hisobdan chiqara oladi",
  deactivate: "Faolsizlantirish…",
  deactivateBefore: "Xodim ",
  deactivateAfter:
    " uchun kirish yopiladi, tarix saqlanadi. Kirishni «Faollashtirish» tugmasi bilan qaytarish mumkin.",
  deactivateConfirm: (name: string) => `Ha, faolsizlantirish: ${name}`,
  activate: "Faollashtirish",

  bot: {
    metaTitle: "Bot — Onyx",
    back: "← Xodimlar",
    title: "Bot",
    errors: {
      denied: "Faqat egasi uchun.",
      info: "Telegram javob bermadi — keyinroq urinib ko‘ring.",
      foreign: "Vebhuk bu saytga olib bormaydi — o‘zgartirilmadi.",
      nosecret:
        "Serverda vebhuk siri berilmagan — o‘zgartirib bo‘lmaydi. Dasturchiga murojaat qiling.",
      set: "Telegram o‘zgarishni qabul qilmadi — keyinroq urinib ko‘ring.",
    },
    ok: {
      fixed: "Tugma bosishlari yoqildi.",
      already: "Tugma bosishlari allaqachon yoqilgan.",
      moved: "Vebhuk asosiy domenga ko‘chirildi.",
      alreadyMoved: "Vebhuk allaqachon asosiy domenda.",
    },
    stateFailed: "Bot holatini olib bo‘lmadi",
    webhookUrl: "Vebhuk manzili",
    notSet: "berilmagan",
    thisSite: "shu sayt",
    notThisSite: "boshqa sayt",
    updateTypes: "Yangilanish turlari",
    allDefault: "barcha odatiylari (standart)",
    buttonPresses: "Tugma bosishlari",
    notArriving: "kelmayapti",
    arriving: "keladi",
    queue: "Navbatda",
    lastError: "Oxirgi xato",
    none: "yo‘q",
    recipients: "Ariza oluvchilar",
    disabled: "o‘chirilgan",
    missingTypes: (list: string) =>
      `Yetishmayotgan turlar: ${list}. Vebhuk manzili va siri o‘zgarmaydi.`,
    enableButtons: "Tugma bosishlarini yoqish",
    moveHint: (host: string) =>
      `Bot hozircha eski manzil orqali ishlayapti. Uni ${host} ga ko‘chiring — sir va yangilanish turlari saqlanadi.`,
    moveButton: (host: string) => `Vebhukni ${host} ga ko‘chirish`,
  },

  tg: {
    loading: "Telegram orqali kirilmoqda…",
    outside: "Bu sahifani Telegram’dagi Onyx boti orqali oching (menyudagi ombor tugmasi).",
    notRegistered: "Siz xodimlar ro‘yxatida yo‘qsiz. Botda /start bosing va tasdiqlashni kuting.",
    failed: "Kirib bo‘lmadi. Keyinroq qayta urinib ko‘ring.",
  },
};

const accounts: Record<Locale, typeof ru> = { ru, uz };
export default accounts;
