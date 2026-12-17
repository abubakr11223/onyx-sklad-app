// Тексты Telegram-бота и уведомлений — на языке ПОЛУЧАТЕЛЯ (User.locale).
// Отправитель берёт язык через userLocale(user); чат ещё не привязан — оба
// языка одним сообщением (src/lib/telegram-i18n.ts → tgText(null, …)).
//
// Правила словаря — docs/i18n.md: `uz: typeof ru`, строки с параметром —
// функции, узбекский — латиница, апострофы ‘ и ’. Русские тексты — ровно
// те, что были в коде (их проверяют тесты). Параметры функций — уже готовые
// строки/числа: никаких методов строк внутри (страж вызывает их с числами).

import type { Locale } from "@/lib/i18n/locale";
import { pluralRu } from "@/lib/list-summary";

const ru = {
  // ── Привязка номера (/start, контакт) ──
  askContact:
    "Onyx bot — привязка аккаунта.\n\n" +
    "1) Нажмите кнопку «📱 Поделиться номером» ниже (свой контакт, не чужой).\n" +
    "2) Если номер есть в списке сотрудников — Telegram привяжется сразу.\n" +
    "3) Если нет — заявка уйдёт владельцу на одобрение.\n\n" +
    "Фото-задания приходят только после привязки к складу.",
  contactButton: "📱 Поделиться номером",
  ownContactOnly:
    "Нужен ваш собственный номер. Нажмите «📱 Поделиться номером» (не пересылайте чужой контакт).",
  notFound:
    "Ваш номер телефона не найден в списке сотрудников. " +
    "Заявка владельцу уже может быть создана при повторной отправке контакта, " +
    "или попросите владельца добавить ваш номер в «Сотрудники».",
  ambiguous:
    "По вашему номеру в системе несколько сотрудников — автоматически привязать нельзя. " +
    "Заявка с пометкой отправлена владельцу: он оставит один аккаунт с этим номером. " +
    "Потом снова нажмите /start и «Поделиться номером».",
  alreadyLinked:
    "Этот Telegram уже привязан к другому сотруднику. " +
    "Владельцу отправлена заявка «конфликт чата» — пусть в «Сотрудники» снимет старую привязку " +
    "или подтвердит перенос. Потом повторите /start.",
  tryLater: "Произошла ошибка. Попробуйте ещё раз чуть позже.",
  accessRequested:
    "Заявка на доступ отправлена. Как только владелец её одобрит, доступ откроется и вы получите сообщение.",
  linked: (name: string) => `Вы зарегистрированы, ${name}. Теперь фотозапросы будут приходить сюда.`,
  relinked: (name: string, previousName: string) =>
    `Вы зарегистрированы, ${name}. ` +
    `Telegram раньше был привязан к «${previousName}» — та привязка снята (чат не может висеть на двух аккаунтах). ` +
    `Владелец видит пометку в заявках.`,

  // ── Доступ из панели «Сотрудники» (одобрить / отклонить заявку) ──
  accessApproved: (role: string) =>
    `Доступ открыт. Ваша роль: ${role}. Задачи и фотозапросы будут приходить сюда.`,
  accessRejected: "Заявка на доступ отклонена. Если это ошибка, обратитесь к менеджеру.",

  // ── Язык бота (/til, /lang, кнопки) ──
  langSaved: "Язык бота: русский.",
  langUnknown: "Неизвестный язык.",
  langNotLinked: "Сначала привяжите номер: /start.",

  // ── Фото по заданию ──
  photoNotRegistered: "Вас нет в списке. Отправьте /start.",
  photoNotWarehouse: "Эта функция доступна только складчикам.",
  photoNoRequest: "Пока нет активного фото-запроса.",
  photoRequestClosed: "Этот запрос уже закрыт. Обратитесь к вашему менеджеру для нового запроса.",
  photoSaved: "✅ Фото сохранено, спасибо!",
  photoSlabFull:
    "❌ Фото не сохранено: в партии не осталось свободных плит. " +
    "Сообщите менеджеру — нужно поправить количество в приёмке.",
  photoSlabFailed:
    "❌ Фото не сохранено — техническая ошибка. Попробуйте ещё раз; " +
    "если повторится — сообщите менеджеру.",
  photoAmbiguousHeader:
    "Открыто несколько фото-запросов. Не могу выбрать автоматически — ответьте (reply) фото на нужное задание:",
  photoAmbiguousLocation: (block: string, landmark: string) => `блок ${block}, ориентир ${landmark}`,
  photoAmbiguousNoLocation: "локация не указана",
  stoneFallback: "камень",
  managerPhotoReady: (stoneTypeName: string) => `📷 Фото готово: ${stoneTypeName}.`,

  // ── Файлы и неподдерживаемые медиа ──
  documentNotImage:
    "Этот файл не является фото. Отправьте снимок как «Фото» (не «Файл») " +
    "или пришлите jpeg/png/webp.",
  documentHeic:
    "Формат HEIC/HEIF в браузере обычно не открывается. " +
    "Отправьте снимок как «Фото» (не «Файл») — Telegram сожмёт в JPEG, " +
    "или конвертируйте в JPEG/PNG.",
  documentTooLarge: (mb: number) =>
    `Файл слишком большой (лимит ${mb} МБ). ` +
    "Сожмите снимок или отправьте как «Фото» — Telegram уменьшит сам.",
  unsupportedVideo: "Видео бот не принимает. Отправьте обычное фото камня (как «Фото»).",
  unsupportedVoice: "Голосовые и аудио бот не принимает. Отправьте фото по заданию.",
  unsupportedSticker: "Стикеры бот не принимает. Отправьте фото камня по заданию.",
  unsupportedAnimation: "GIF/анимацию бот не принимает. Отправьте обычное фото.",
  editedMediaIgnored:
    "Изменение сообщения не обрабатывается — отправьте новое фото отдельным сообщением.",

  // ── Подсказка, каталог, ссылки ──
  unknownHelp:
    "Onyx bot: отправьте фото по заданию (лучше ответом/reply на сообщение бота). " +
    "/start — привязка номера. /login — вход на сайт. " +
    "/til — язык бота (русский / узбекский). " +
    "/katalog — каталог камней. /naiti — ИИ-поиск (текст или фото с подписью /naiti). " +
    "Код с этикетки (ONX-…) — карточка камня.",
  katalog: "Каталог камней — откройте кнопкой ниже. Ссылку на каталог можно переслать клиенту.",
  katalogButton: "📖 Каталог",
  openWarehouseButton: "📦 Открыть склад",

  // ── Код камня (ONX-…) ──
  codeNotStaff: "Поиск по коду доступен сотрудникам. Отправьте /start, чтобы привязать номер.",
  codeNotFound: (code: string) => `Код ${code} не найден. Проверьте символы на этикетке.`,
  codeAvailability: (v: string) => `Наличие: ${v}`,
  codeLocation: (v: string) => `Локация: ${v}`,

  // ── Вход на сайт (/login) ──
  loginNotRegistered: "Вас нет в списке. Отправьте /start, чтобы привязать номер телефона.",
  loginLink: (url: string) =>
    `Ссылка для входа (действует 2 минуты):\n${url}\nНикому не пересылайте эту ссылку.`,
  loginUnavailable:
    "Сейчас войти не удалось. Попробуйте чуть позже или обратитесь к вашему менеджеру.",

  // ── Бой камня — в панели ──
  brokenMovedTo: (url: string) => `Бой камня записывается в панели: ${url}`,
  brokenMoved: "Бой камня записывается в панели, раздел «Разбить».",

  // ── ИИ-поиск (/naiti) ──
  naitiHelp:
    "ИИ-поиск камня: «/naiti светлый оникс 3 на 1,6» или фото с подписью /naiti — пришлю 5 подходящих камней в наличии.",
  naitiNotStaff: "ИИ-поиск в боте доступен сотрудникам. Отправьте /start, чтобы привязать номер.",
  searchPhotoHead: "Похожие по фото:",
  searchPhotoFallbackHead: "Фото разобрать не удалось — камни в наличии:",
  searchTextHead: "Нашёл по запросу:",
  searchTextFallbackHead: "ИИ не ответил — обычный поиск по тексту:",
  searchNothing: (katalogUrl: string) => `Ничего не нашлось. Каталог: ${katalogUrl}`,
  searchInStockQty: (slabs: number, area: string) => `в наличии ${slabs} пл. · ${area} м²`,
  searchInStock: "в наличии",
  searchInShowroom: "в шоу-руме",
  searchOutOfStock: "нет в наличии",
  searchAll: (url: string) => `Все результаты: ${url}`,
  searchUnavailable: (katalogUrl: string) => `Поиск сейчас недоступен. Каталог: ${katalogUrl}`,

  // ── Карточка по коду (узбекская версия значений; русские — в stone-code.ts) ──
  card: {
    kind: {
      STONE_TYPE: "Вид камня",
      BATCH: "Партия",
      PATTERN: "Узор",
      SLAB: "Плита",
      PIECE: "Бой / остаток",
    },
    status: {
      AVAILABLE: "в наличии",
      RESERVED: "забронирована",
      SOLD: "продана",
      BROKEN_OFFCUT: "разбита",
      RETURNED: "возврат",
      SAMPLE: "выдана как образец",
      SHOWROOM: "в шоу-руме",
      SPLIT: "разделена",
      WRITTEN_OFF: "списана",
    },
    stoneFallback: "Камень",
    broken: "бой",
    offcut: "остаток",
    pattern: (description: string) => `узор «${description}»`,
    batch: "партия",
    free: (qty: string) => `свободно ${qty}`,
    slabs: (n: number) => `${n} пл.`,
    area: (m2: string) => `${m2} м²`,
    none: "нет в наличии",
  },

  // ── Место: «Блок A1 · ориентир 2» ──
  location: (block: string) => `Блок ${block}`,
  locationWithLandmark: (block: string, landmark: string) => `Блок ${block} · ориентир ${landmark}`,
  noLocation: "локация не указана",

  // ── Фото-задание складчику ──
  photoTask: (stoneTypeName: string, where: string) =>
    `📷 Задача: сфотографируйте камень ${stoneTypeName}. ${where}`,
  photoTaskNoLocation: "Локация не указана.",
  comment: (text: string) => `Комментарий: ${text}`,
  photoTaskReplyHint: "Отправьте фото ответом (reply) на это сообщение.",

  // ── Задача на отгрузку складчику ──
  shipmentKind: { SAMPLE: "ОБРАЗЕЦ", SHOWROOM: "ШОУ-РУМ", SALE: "Продажа" },
  shipmentOneUnit: "1 ед.",
  shipmentOneSlab: "1 плита",
  shipmentSlabs: (n: number) => `${n} пл.`,
  shipmentArea: (m2: number) => `${m2} м²`,
  shipmentVolume: "объём",
  shipmentTitle: (kind: string) => `📦 Задача: отгрузка (${kind})`,
  shipmentWhat: (stone: string, qty: string) => `Что: ${stone} · ${qty}`,
  shipmentWhere: (loc: string) => `Где: ${loc}`,
  shipmentTo: (client: string) => `Кому: ${client}`,
  shipmentBy: (manager: string) => `Оформил: ${manager}`,
  shipmentFooter: "Откройте «Отгрузки» → «К отгрузке» и подтвердите выдачу.",

  // ── Долги (ежедневные напоминания) ──
  currencyUzs: "сум",
  days: (n: number) => `${n} ${pluralRu(n, "день", "дня", "дней")}`,
  debtTomorrow: (customer: string, money: string, soldOn: string) =>
    `Завтра срок: ${customer}, ${money}, продажа ${soldOn}`,
  debtOverdue: (days: string, customer: string, money: string) =>
    `Просрочено ${days}: ${customer}, ${money}`,
  debtSale: (soldOn: string) => `продажа ${soldOn}`,
  debtManager: (name: string) => `менеджер ${name}`,
  debtSummaryTitle: (day: string) => `Долги на ${day}`,
  debtNoOverdue: "Просроченных долгов нет.",
  debtOverdueCount: (n: number) => `Просрочено: ${n}`,
  debtSum: (totals: string) => `Сумма: ${totals}`,
  debtTop: (n: number, currency: string) => `Топ-${n} (${currency}):`,
  debtNoDue: (n: number, totals: string) => `Без срока: ${n} — ${totals} (напоминаний по ним нет)`,

  // ── Брони: истекают сегодня или завтра (менеджеру, cron expire-reservations) ──
  resExpiringTitle: "Скоро истекают брони:",
  resClient: (name: string) => `клиент ${name}`,
  resUntil: (when: string) => `до ${when}`,
  resFooter: "Продлить или снять:",

  // ── Заявки и интерес партнёра ──
  partnerNoStone: "камень не указан",
  partnerViewing: (who: string, stone: string) => `Интерес партнёра: ${who} смотрит ${stone}`,
  partnerTexture: (who: string, stone: string) =>
    `Интерес партнёра: ${who} скачал текстуру ${stone} — закладывает в 3D-проект`,
  partnerRequest: (stone: string, volume: string) => `Заявка партнёра: ${stone}, ${volume}`,
  partnerReserve: (what: string) => `Партнёр просит бронь: ${what}`,
  partnerReserveFooter: "Поставить бронь — в «Заявках».",
  partnerClient: (client: string) => `Для кого: ${client}`,
  partnerLeadTime: (who: string, stone: string) => `Партнёр ${who} спрашивает срок поставки: ${stone}`,
  leadAsksTime: "Спрашивает срок поставки.",
  partnerWho: (who: string) => `Партнёр: ${who}`,
  phone: (phone: string) => `Телефон: ${phone}`,
  partnerFree: (free: string) => `Свободно сейчас: ${free}`,
  partnerFreeShort: " — меньше запроса",
  managerNoTelegram: (name: string) =>
    `У менеджера ${name} не привязан Telegram — заявка у него в приложении.`,
  leadAnswer: (stone: string, answer: string) => `Ответ по заявке — ${stone}: ${answer}`,
  leadAnswerFooter: "Подробнее — в «Моих заявках».",
  partnerSite: (site: string) => `Объект: ${site}`,
  partnerDue: (due: string) => `Срок: ${due}`,
  partnerContact: (contact: string) => `Контакт: ${contact}`,
  volumeSlabs: (n: number) => `${n} плит`,
  volumeArea: (m2: string) => `${m2} м²`,
  volumeNone: "объём не указан",

  // ── Заявка клиента (QR / каталог) и кнопка «Менеджер связался» ──
  leadNew: (stone: string, code: string, client: string, phone: string) =>
    `Новая заявка: ${stone} ${code}, ${client} ${phone}`,
  leadFromCollection: (title: string) => `Из подборки: «${title}»`,
  leadKnownClient: (name: string) => `Есть в «Клиентах»: ${name}`,
  leadSource: "Источник: QR / каталог",
  leadClaimButton: "Менеджер связался",
  leadClaimed: "Вы ответственный за заявку. Позвоните клиенту.",
  leadTakenBy: (name: string) => `Заявку уже взял(а) ${name}.`,
  leadTaken: "Заявку уже взяли в работу.",
  leadDenied: "Заявки берут менеджеры и владелец.",
  leadNotFound: "Заявка не найдена.",
  leadClaimFailed: "Не удалось — попробуйте ещё раз.",
  leadFooterBy: (name: string) => `Взял(а): ${name}`,
  leadFooterTaken: "Заявку уже взяли в работу",

  // ── Остаток ниже порога (владельцу) ──
  lowStock: (name: string, left: string, threshold: string) =>
    `${name}: осталось ${left} (порог ${threshold})`,

  // ── Резервная копия (владельцу: cron/backup, cron/expire-reservations) ──
  backup: {
    // Понятно для обычных сотрудников: без технических слов (Backup, JSON,
    // шифрование). day — «13.12.2026».
    captionTitle: (day: string) => `Данные Onyx за ${day}`,
    fileName: (day: string) => `Данные Onyx за ${day}`,
    captionTotal: (n: number) => `Всего записей: ${n}`,
    tables: {
      stoneType: "Виды камня",
      batch: "Партии",
      batchLocation: "Локации",
      slab: "Плиты",
      piece: "Куски",
      saleRecord: "Продажи",
      debt: "Долги",
      client: "Клиенты",
      user: "Аккаунты",
    },
    notCreated: (day: string) => `⚠️ Onyx: резервная копия ${day} НЕ создана.`,
    error: (error: string) => `Ошибка: ${error}`,
    checkLogs: "Проверьте логи Vercel (cron/backup).",
    oversize: (day: string, mb: string) =>
      `⚠️ Onyx: резервная копия ${day} слишком большая для Telegram (${mb} МБ, лимит 50 МБ) — файл НЕ отправлен.`,
    downloadManually: (path: string) => `Скачайте копию вручную: ${path}`,
    needAuthHeader: "(нужен заголовок Authorization: Bearer <CRON_SECRET>)",
    notDelivered: (day: string, failed: number, total: number) =>
      `⚠️ Onyx: резервная копия ${day} не доставлена (${failed} из ${total} чатов — ошибка отправки файла).`,
    detailsInLogs: "Подробности — в логах Vercel (cron/backup).",
    storageFailed: (day: string) => `⚠️ Onyx: резервная копия ${day} НЕ сохранена в хранилище.`,
    staleTitle: "⚠️ Onyx: резервные копии не приходят.",
    staleNever: "ни одной резервной копии ещё не было",
    staleLast: (at: string, hours: number | null) => `последняя копия: ${at} UTC (${hours} ч назад)`,
    staleCheck: "Проверьте, работает ли ежедневная задача (cron) и приходит ли файл в Telegram.",
  },
};

const uz: typeof ru = {
  askContact:
    "Onyx bot — akkauntni ulash.\n\n" +
    "1) Pastdagi «📱 Raqamni yuborish» tugmasini bosing (o‘z raqamingiz, boshqaniki emas).\n" +
    "2) Raqam xodimlar ro‘yxatida bo‘lsa, Telegram darhol ulanadi.\n" +
    "3) Bo‘lmasa, ariza tasdiqlash uchun egasiga ketadi.\n\n" +
    "Foto topshiriqlar faqat omborga ulangandan keyin keladi.",
  contactButton: "📱 Raqamni yuborish",
  ownContactOnly:
    "O‘z raqamingiz kerak. «📱 Raqamni yuborish» tugmasini bosing (boshqa kontaktni yubormang).",
  notFound:
    "Telefon raqamingiz xodimlar ro‘yxatida topilmadi. " +
    "Kontaktni qayta yuborsangiz, egasiga ariza ketadi " +
    "yoki egasidan raqamingizni «Xodimlar»ga qo‘shishni so‘rang.",
  ambiguous:
    "Raqamingiz bo‘yicha tizimda bir nechta xodim bor — avtomatik ulab bo‘lmaydi. " +
    "Egasiga belgili ariza yuborildi: u shu raqam bilan bitta akkauntni qoldiradi. " +
    "Keyin yana /start bosing va raqamni yuboring.",
  alreadyLinked:
    "Bu Telegram boshqa xodimga ulangan. " +
    "Egasiga «chat ziddiyati» arizasi yuborildi — «Xodimlar»da eski ulanishni olib tashlasin " +
    "yoki ko‘chirishni tasdiqlasin. Keyin /start ni qayta bosing.",
  tryLater: "Xatolik yuz berdi. Birozdan keyin qayta urinib ko‘ring.",
  accessRequested:
    "Kirish uchun ariza yuborildi. Egasi tasdiqlashi bilan kirish ochiladi va sizga xabar keladi.",
  linked: (name: string) => `Siz ro‘yxatdan o‘tdingiz, ${name}. Endi foto so‘rovlar shu yerga keladi.`,
  relinked: (name: string, previousName: string) =>
    `Siz ro‘yxatdan o‘tdingiz, ${name}. ` +
    `Telegram avval «${previousName}»ga ulangan edi — u ulanish olib tashlandi (chat ikki akkauntda bo‘lolmaydi). ` +
    `Egasi arizalarda belgini ko‘radi.`,

  accessApproved: (role: string) =>
    `Kirish ochildi. Rolingiz: ${role}. Topshiriqlar va foto so‘rovlar shu yerga keladi.`,
  accessRejected: "Kirish arizasi rad etildi. Xato bo‘lsa, menejerga murojaat qiling.",

  langSaved: "Bot tili: o‘zbekcha.",
  langUnknown: "Noma’lum til.",
  langNotLinked: "Avval raqamni ulang: /start.",

  photoNotRegistered: "Siz ro‘yxatda yo‘qsiz. /start yuboring.",
  photoNotWarehouse: "Bu funksiya faqat omborchilar uchun.",
  photoNoRequest: "Hozircha faol foto so‘rov yo‘q.",
  photoRequestClosed: "Bu so‘rov allaqachon yopilgan. Yangi so‘rov uchun menejeringizga murojaat qiling.",
  photoSaved: "✅ Foto saqlandi, rahmat.",
  photoSlabFull:
    "❌ Foto saqlanmadi: partiyada bo‘sh plita qolmadi. " +
    "Menejerga ayting — qabulda sonini tuzatish kerak.",
  photoSlabFailed:
    "❌ Foto saqlanmadi — texnik xato. Qayta urinib ko‘ring; " +
    "takrorlansa, menejerga ayting.",
  photoAmbiguousHeader:
    "Bir nechta foto so‘rov ochiq. Avtomatik tanlay olmayman — fotoni kerakli topshiriqqa javob (reply) qilib yuboring:",
  photoAmbiguousLocation: (block: string, landmark: string) => `blok ${block}, mo‘ljal ${landmark}`,
  photoAmbiguousNoLocation: "joyi ko‘rsatilmagan",
  stoneFallback: "tosh",
  managerPhotoReady: (stoneTypeName: string) => `📷 Foto tayyor: ${stoneTypeName}.`,

  documentNotImage:
    "Bu fayl foto emas. Suratni «Foto» qilib yuboring («Fayl» emas) " +
    "yoki jpeg/png/webp yuboring.",
  documentHeic:
    "HEIC/HEIF formati brauzerda odatda ochilmaydi. " +
    "Suratni «Foto» qilib yuboring («Fayl» emas) — Telegram JPEG ga siqadi, " +
    "yoki JPEG/PNG ga aylantiring.",
  documentTooLarge: (mb: number) =>
    `Fayl juda katta (chegara ${mb} MB). ` +
    "Suratni siqing yoki «Foto» qilib yuboring — Telegram o‘zi kichraytiradi.",
  unsupportedVideo: "Bot video qabul qilmaydi. Toshning oddiy fotosini yuboring («Foto» qilib).",
  unsupportedVoice: "Bot ovozli xabar va audio qabul qilmaydi. Topshiriq bo‘yicha foto yuboring.",
  unsupportedSticker: "Bot stiker qabul qilmaydi. Topshiriq bo‘yicha tosh fotosini yuboring.",
  unsupportedAnimation: "Bot GIF/animatsiya qabul qilmaydi. Oddiy foto yuboring.",
  editedMediaIgnored:
    "Tahrirlangan xabar qayta ishlanmaydi — yangi fotoni alohida xabar qilib yuboring.",

  unknownHelp:
    "Onyx bot: topshiriq bo‘yicha foto yuboring (yaxshisi bot xabariga javob/reply qilib). " +
    "/start — raqamni ulash. /login — saytga kirish. " +
    "/til — bot tili (o‘zbekcha / ruscha). " +
    "/katalog — toshlar katalogi. /naiti — AI qidiruv (matn yoki /naiti izohli foto). " +
    "Yorliqdagi kod (ONX-…) — tosh kartochkasi.",
  katalog: "Toshlar katalogi — pastdagi tugma bilan oching. Katalog havolasini mijozga yuborish mumkin.",
  katalogButton: "📖 Katalog",
  openWarehouseButton: "📦 Omborni ochish",

  codeNotStaff: "Kod bo‘yicha qidiruv xodimlar uchun. Raqamni ulash uchun /start yuboring.",
  codeNotFound: (code: string) => `${code} kodi topilmadi. Yorliqdagi belgilarni tekshiring.`,
  codeAvailability: (v: string) => `Holati: ${v}`,
  codeLocation: (v: string) => `Joyi: ${v}`,

  loginNotRegistered: "Siz ro‘yxatda yo‘qsiz. Telefon raqamini ulash uchun /start yuboring.",
  loginLink: (url: string) =>
    `Kirish havolasi (2 daqiqa amal qiladi):\n${url}\nBu havolani hech kimga yubormang.`,
  loginUnavailable:
    "Hozir kirib bo‘lmadi. Birozdan keyin urinib ko‘ring yoki menejeringizga murojaat qiling.",

  brokenMovedTo: (url: string) => `Siniq tosh panelda yoziladi: ${url}`,
  brokenMoved: "Siniq tosh panelda, «Bo‘lish» bo‘limida yoziladi.",

  naitiHelp:
    "AI qidiruv: «/naiti och oniks 3 ga 1,6» yoki /naiti izohli foto — mavjud 5 ta mos toshni yuboraman.",
  naitiNotStaff: "Botdagi AI qidiruv xodimlar uchun. Raqamni ulash uchun /start yuboring.",
  searchPhotoHead: "Foto bo‘yicha o‘xshashlari:",
  searchPhotoFallbackHead: "Fotoni aniqlab bo‘lmadi — mavjud toshlar:",
  searchTextHead: "So‘rov bo‘yicha topildi:",
  searchTextFallbackHead: "AI javob bermadi — matn bo‘yicha oddiy qidiruv:",
  searchNothing: (katalogUrl: string) => `Hech narsa topilmadi. Katalog: ${katalogUrl}`,
  searchInStockQty: (slabs: number, area: string) => `mavjud ${slabs} plita · ${area} m²`,
  searchInStock: "mavjud",
  searchInShowroom: "shourumda",
  searchOutOfStock: "mavjud emas",
  searchAll: (url: string) => `Barcha natijalar: ${url}`,
  searchUnavailable: (katalogUrl: string) => `Qidiruv hozir ishlamayapti. Katalog: ${katalogUrl}`,

  card: {
    kind: {
      STONE_TYPE: "Tosh turi",
      BATCH: "Partiya",
      PATTERN: "Naqsh",
      SLAB: "Plita",
      PIECE: "Siniq / qoldiq",
    },
    status: {
      AVAILABLE: "mavjud",
      RESERVED: "bron qilingan",
      SOLD: "sotilgan",
      BROKEN_OFFCUT: "bo‘lingan",
      RETURNED: "qaytarilgan",
      SAMPLE: "namuna sifatida berilgan",
      SHOWROOM: "shourumda",
      SPLIT: "bo‘lib kesilgan",
      WRITTEN_OFF: "hisobdan chiqarilgan",
    },
    stoneFallback: "Tosh",
    broken: "siniq",
    offcut: "qoldiq",
    pattern: (description: string) => `naqsh «${description}»`,
    batch: "partiya",
    free: (qty: string) => `bo‘sh ${qty}`,
    slabs: (n: number) => `${n} plita`,
    area: (m2: string) => `${m2} m²`,
    none: "mavjud emas",
  },

  location: (block: string) => `Blok ${block}`,
  locationWithLandmark: (block: string, landmark: string) => `Blok ${block} · mo‘ljal ${landmark}`,
  noLocation: "joyi ko‘rsatilmagan",

  photoTask: (stoneTypeName: string, where: string) =>
    `📷 Topshiriq: ${stoneTypeName} toshini suratga oling. ${where}`,
  photoTaskNoLocation: "Joyi ko‘rsatilmagan.",
  comment: (text: string) => `Izoh: ${text}`,
  photoTaskReplyHint: "Fotoni shu xabarga javob (reply) qilib yuboring.",

  shipmentKind: { SAMPLE: "NAMUNA", SHOWROOM: "SHOURUM", SALE: "Sotuv" },
  shipmentOneUnit: "1 ta",
  shipmentOneSlab: "1 plita",
  shipmentSlabs: (n: number) => `${n} plita`,
  shipmentArea: (m2: number) => `${m2} m²`,
  shipmentVolume: "hajm",
  shipmentTitle: (kind: string) => `📦 Topshiriq: jo‘natish (${kind})`,
  shipmentWhat: (stone: string, qty: string) => `Nima: ${stone} · ${qty}`,
  shipmentWhere: (loc: string) => `Qayerda: ${loc}`,
  shipmentTo: (client: string) => `Kimga: ${client}`,
  shipmentBy: (manager: string) => `Rasmiylashtirdi: ${manager}`,
  shipmentFooter: "«Jo‘natmalar» bo‘limini oching va topshirishni tasdiqlang.",

  currencyUzs: "so‘m",
  days: (n: number) => `${n} kun`,
  debtTomorrow: (customer: string, money: string, soldOn: string) =>
    `Ertaga muddat: ${customer}, ${money}, sotuv ${soldOn}`,
  debtOverdue: (days: string, customer: string, money: string) =>
    `Muddati ${days} o‘tdi: ${customer}, ${money}`,
  debtSale: (soldOn: string) => `sotuv ${soldOn}`,
  debtManager: (name: string) => `menejer ${name}`,
  debtSummaryTitle: (day: string) => `Qarzlar, ${day}`,
  debtNoOverdue: "Muddati o‘tgan qarz yo‘q.",
  debtOverdueCount: (n: number) => `Muddati o‘tgan: ${n}`,
  debtSum: (totals: string) => `Summa: ${totals}`,
  debtTop: (n: number, currency: string) => `Top-${n} (${currency}):`,
  debtNoDue: (n: number, totals: string) => `Muddatsiz: ${n} — ${totals} (ular bo‘yicha eslatma yo‘q)`,

  resExpiringTitle: "Bronlar muddati tugayapti:",
  resClient: (name: string) => `mijoz ${name}`,
  resUntil: (when: string) => `${when} gacha`,
  resFooter: "Uzaytirish yoki olib tashlash:",

  partnerNoStone: "tosh ko‘rsatilmagan",
  partnerViewing: (who: string, stone: string) => `Hamkor qiziqishi: ${who} ko‘rmoqda — ${stone}`,
  partnerTexture: (who: string, stone: string) =>
    `Hamkor qiziqishi: ${who} teksturani yukladi — ${stone}, 3D loyihaga qo‘shmoqda`,
  partnerRequest: (stone: string, volume: string) => `Hamkor arizasi: ${stone}, ${volume}`,
  partnerReserve: (what: string) => `Hamkor bron so‘rayapti: ${what}`,
  partnerReserveFooter: "Bron qo‘yish — «Arizalar» bo‘limida.",
  partnerClient: (client: string) => `Kim uchun: ${client}`,
  partnerLeadTime: (who: string, stone: string) => `Hamkor ${who} yetkazish muddatini so‘rayapti: ${stone}`,
  leadAsksTime: "Yetkazish muddatini so‘rayapti.",
  partnerWho: (who: string) => `Hamkor: ${who}`,
  phone: (phone: string) => `Telefon: ${phone}`,
  partnerFree: (free: string) => `Hozir bo‘sh: ${free}`,
  partnerFreeShort: " — so‘ralgandan kam",
  managerNoTelegram: (name: string) =>
    `${name} menejerida Telegram ulanmagan — ariza unga ilovada yuborildi.`,
  leadAnswer: (stone: string, answer: string) => `Ariza bo‘yicha javob — ${stone}: ${answer}`,
  leadAnswerFooter: "Batafsil — «Mening arizalarim»da.",
  partnerSite: (site: string) => `Obyekt: ${site}`,
  partnerDue: (due: string) => `Muddat: ${due}`,
  partnerContact: (contact: string) => `Aloqa: ${contact}`,
  volumeSlabs: (n: number) => `${n} plita`,
  volumeArea: (m2: string) => `${m2} m²`,
  volumeNone: "hajm ko‘rsatilmagan",

  leadNew: (stone: string, code: string, client: string, phone: string) =>
    `Yangi ariza: ${stone} ${code}, ${client} ${phone}`,
  leadFromCollection: (title: string) => `To‘plamdan: «${title}»`,
  leadKnownClient: (name: string) => `«Mijozlar»da bor: ${name}`,
  leadSource: "Manba: QR / katalog",
  leadClaimButton: "Menejer bog‘landi",
  leadClaimed: "Ariza sizga biriktirildi. Mijozga qo‘ng‘iroq qiling.",
  leadTakenBy: (name: string) => `Arizani ${name} oldi.`,
  leadTaken: "Ariza allaqachon ishga olingan.",
  leadDenied: "Arizalarni menejerlar va egasi oladi.",
  leadNotFound: "Ariza topilmadi.",
  leadClaimFailed: "Bo‘lmadi — qayta urinib ko‘ring.",
  leadFooterBy: (name: string) => `Oldi: ${name}`,
  leadFooterTaken: "Ariza allaqachon ishga olingan",

  lowStock: (name: string, left: string, threshold: string) =>
    `${name}: ${left} qoldi (chegara ${threshold})`,

  backup: {
    captionTitle: (day: string) => `Onyx ma’lumotlari ${day}`,
    fileName: (day: string) => `Onyx ma’lumotlari ${day}`,
    captionTotal: (n: number) => `Jami yozuvlar: ${n}`,
    tables: {
      stoneType: "Tosh turlari",
      batch: "Partiyalar",
      batchLocation: "Joylar",
      slab: "Plitalar",
      piece: "Bo‘laklar",
      saleRecord: "Sotuvlar",
      debt: "Qarzlar",
      client: "Mijozlar",
      user: "Akkauntlar",
    },
    notCreated: (day: string) => `⚠️ Onyx: ${day} zaxira nusxasi YARATILMADI.`,
    error: (error: string) => `Xato: ${error}`,
    checkLogs: "Vercel loglarini tekshiring (cron/backup).",
    oversize: (day: string, mb: string) =>
      `⚠️ Onyx: ${day} zaxira nusxasi Telegram uchun juda katta (${mb} MB, chegara 50 MB) — fayl YUBORILMADI.`,
    downloadManually: (path: string) => `Nusxani qo‘lda yuklab oling: ${path}`,
    needAuthHeader: "(Authorization: Bearer <CRON_SECRET> sarlavhasi kerak)",
    notDelivered: (day: string, failed: number, total: number) =>
      `⚠️ Onyx: ${day} zaxira nusxasi yetkazilmadi (${total} ta chatdan ${failed} tasida fayl yuborishda xato).`,
    detailsInLogs: "Tafsilotlar — Vercel loglarida (cron/backup).",
    storageFailed: (day: string) => `⚠️ Onyx: ${day} zaxira nusxasi omborga SAQLANMADI.`,
    staleTitle: "⚠️ Onyx: zaxira nusxalar kelmayapti.",
    staleNever: "hali birorta ham zaxira nusxa bo‘lmagan",
    staleLast: (at: string, hours: number | null) => `oxirgi nusxa: ${at} UTC (${hours} soat oldin)`,
    staleCheck: "Kunlik vazifa (cron) ishlayotganini va fayl Telegram’ga kelayotganini tekshiring.",
  },
};

const telegram: Record<Locale, typeof ru> = { ru, uz };
export default telegram;
