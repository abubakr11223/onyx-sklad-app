// Подписи и сообщения доменных модулей продаж (src/lib): sales, sale-returns,
// reservations, samples, payments, payment-rows, validators (sale-payment,
// sale-client, volume-qty), volume-holds, price-hint, sale-target-labels,
// clients. Lib-функции берут язык последним необязательным аргументом
// (по умолчанию русский — старые вызовы и тесты не меняются), docs/i18n.md.
//
// Русские строки — ровно те, что были в коде (на них опираются тесты).

import { countRu, pluralRu } from "@/lib/list-summary";
import type { Locale } from "@/lib/i18n/locale";
import { catalogCapNoticeRu } from "@/lib/catalog-bounds";

/** м² в тексте — с десятичной запятой («10,5»), как везде в интерфейсе. */
const dc = (n: number): string => String(n).replace(".", ",");

const ru = {
  // ── Справочники значений ──
  target: {
    SLAB: "Плита",
    PIECE: "Бой / остаток",
    BATCH_VOLUME: "Объём из партии",
    PATTERN_VOLUME: "Узор",
    WHOLE_BATCH: "Партия целиком",
    SHOWROOM: "Шоу-рум",
  } as Record<string, string>,
  pieceKind: { BROKEN: "бой", OFFCUT: "остаток" } as Record<string, string>,
  payMethod: {
    CASH: "Наличные",
    CARD: "Карта",
    CREDIT: "В долг",
    TRANSFER: "Перечисление",
  },
  currency: { UZS: "сум", USD: "$" },
  clientType: { B2C: "Частный", B2B: "Компания" },
  siteType: { RESIDENTIAL: "Жилой", COMMERCIAL: "Коммерческий", OTHER: "Другое" },
  siteStatus: { ACTIVE: "Активен", COMPLETED: "Завершён" },

  // ── Единицы и короткие форматы ──
  m2: "м²",
  /** «3 пл.» — компактный объём (holds, возвраты). */
  slabsShort: (n: number) => `${n} пл.`,
  /** «12 плит» — строка подтверждения объёма (как ввёл менеджер). */
  slabsTyped: (s: string) =>
    /^\d+$/.test(s) ? countRu(Number(s), "плита", "плиты", "плит") : `${s} плит`,
  /** «280×190 см» — габарит (значения как в БД). */
  dims: (l: number, w: number) => `${l}×${w} см`,
  inStock: "В наличии",
  /** «450 000 сум/м²» */
  priceHintUzs: (s: string) => `${s} сум/м²`,
  /** «$35/м²» */
  priceHintUsd: (s: string) => `$${s}/м²`,
  /** «5 000 000 сум» */
  moneyUzs: (s: string) => `${s} сум`,
  /** Подсказка «список обрезан» (страницы /prodazha, /bron, /obraztsy). */
  capNotice: (shown: number, total: number, what: string) =>
    catalogCapNoticeRu({ what, shown, total }),
  /** Запасной текст ensureFormError. */
  formCheck: "Проверьте поля формы",

  // ── sales.ts ──
  sale: {
    forbiddenRole: "Продажа доступна только менеджеру или владельцу",
    needsCheck:
      "Камень помечен «проверить» (пересорт) — продажа заблокирована до выяснения",
    reservationChanged: "Состояние брони изменилось — обновите страницу и повторите",
    reservedByOther:
      "Камень забронирован другим менеджером — продажа из-под чужой брони запрещена",
    alreadySold: "Камень уже продан",
    brokenOffcut:
      "Плита переведена в бой/остаток — продаются связанные куски, а не плита целиком",
    returnedStatus: "Камень в статусе «возврат» — сначала проверка и возврат в наличие",
    sampleStatus: "Камень выдан как образец — оформите через раздел «Образцы»",
    volumeRequired: "Укажите объём: число плит и/или площадь (м²)",
    slabsPositiveInt: "Число плит — целое положительное число",
    areaPositive: "Площадь — положительное число, например 12,5",
    tooManySlabs: "Слишком большое число плит",
    tooLargeArea: "Слишком большая площадь",
    batchShortSlabs: (free: number, held: number, detail: string) =>
      `В партии столько нет: свободно ${countRu(free, "плита", "плиты", "плит")}` +
      (held > 0 ? `, из них ${held} в брони/образцах${detail}` : ""),
    batchShortArea: (free: string, held: number, detail: string) =>
      `В партии столько нет: свободно ≈${free} м²` +
      (held > 0 ? `, из них ${held} м² в брони/образцах${detail}` : ""),
    patternShortSlabs: (n: number) =>
      `В узоре столько нет: осталось ${countRu(n, "плита", "плиты", "плит")}`,
    patternShortArea: (s: string) => `В узоре столько нет: осталось ≈${s} м²`,
    nothingFree: "Свободного остатка в партии нет — продавать нечего",
    returnForbidden: "Возврат оформляет менеджер или владелец",
    alreadyReturned: "По этой продаже возврат уже оформлен",
    confirmForbidden: "Проверку подтверждает менеджер или владелец",
    notReturned: "Камень не в статусе «возврат» — подтверждать нечего",
    consumeInactive:
      "Бронь, которую вы хотели закрыть, уже не активна — обновите страницу и повторите",
    consumeOther: (manager: string, customer: string) =>
      `Эту бронь держит другой менеджер (${manager}, клиент: ${customer}) — закрыть её своей продажей нельзя`,
    holdReservation: (manager: string, customer: string, qty: string) =>
      `бронь ${manager} → ${customer}: ${qty}`,
    holdSamples: (qty: string) => `в образцах: ${qty}`,
    userNotFound: "Пользователь не найден или заблокирован",
    customerRequired: "Укажите клиента — история «кому ушло» обязательна (TZ §5.4)",
    pricePositive: "Цена — положительное число",
    priceTooLarge: "Цена слишком велика",
    payMethodInvalid: "Способ оплаты: наличные, карта, перечисление или в долг",
    priceRequired: "Укажите цену продажи",
    currencyRequired: "Укажите валюту: сум (UZS) или доллар (USD)",
    creditPhone: "Для продажи в долг укажите телефон клиента",
    priceAndCurrency: "Продажа требует цену и валюту",
    stoneNotFound: "Камень не найден",
    soldFirst: "Уже продан — другой менеджер закрыл продажу первым (TZ §7.1)",
    reservationRace: "Бронь изменилась параллельно — обновите страницу и повторите",
    batchNotFound: "Партия не найдена",
    batchNeedsCheck:
      "Партия помечена «проверить» (пересорт) — продажа заблокирована до выяснения",
    noCustomer: "клиент не указан",
    otherManager: "другой менеджер",
    batchRace: "Партию только что изменили параллельно — обновите страницу и повторите",
    patternRace: "Узор только что изменили параллельно — обновите страницу и повторите",
    pickPattern: "В партии несколько узоров — выберите узор (или «Выкупить целиком»)",
    patternNotFound: "Узор не найден — обновите страницу и повторите",
    patternsMismatch:
      "Остатки узоров не сходятся с остатком партии — проверьте партию в карточке камня",
    saleNotFound: "Продажа не найдена",
    returnRace: "Возврат уже оформлен параллельно — обновите страницу",
    saleStoneNotFound: "Камень продажи не найден",
    cannotReturn:
      "Камень не в статусе «продан» (возможно, разбит или уже возвращён) — возврат невозможен",
    notReturnedRace: "Камень уже не в статусе «возврат» — обновите страницу",
  },

  // ── sale-returns.ts ──
  ret: {
    ownSalesOnly: "Менеджер оформляет возврат только по своим продажам",
    allReturned: "По этой продаже всё уже возвращено",
    slabsHowMany: "Укажите, сколько плит возвращают",
    slabsInt: "Количество плит — целое число больше нуля",
    slabsMax: (rem: number, sold: number, returned: number) =>
      `Вернуть можно не больше ${rem} ${pluralRu(rem, "плиты", "плит", "плит")} (продано ${sold}, уже возвращено ${returned})`,
    areaRange: (rem: number) => `Площадь возврата — от 0 до ${dc(rem)} м²`,
    noQty: "В продаже нет количества — возврат невозможен",
    areaPositive: "Площадь возврата — больше нуля",
    areaMax: (rem: number, sold: number, returned: number) =>
      `Вернуть можно не больше ${dc(rem)} м² (продано ${dc(sold)}, уже возвращено ${dc(returned)})`,
    partialSlabs: (ret: number, qty: number) =>
      `Возврат частичный: ${ret} из ${qty} ${qty % 10 === 1 && qty % 100 !== 11 ? "плиты" : "плит"}`,
    partialArea: (ret: string, qty: string) => `Возврат частичный: ${ret} из ${qty} м²`,
    partialOnlyVolume: "Частичный возврат — только для продаж объёмом (плиты / м²)",
    batchNotFound: "Партия продажи не найдена",
    remainderOnlySlabs:
      "«В бой/остаток» — только для продаж в плитах; выберите «в тот же узор»",
    refundRange: (left: string) => `Сумма возврата — от 0 до ${left}`,
    refundFull: (left: string) =>
      `Возвращается весь остаток — сумма возврата равна оставшейся сумме продажи (${left})`,
    noDims: "У плиты нет габарита — «в бой/остаток» невозможен, выберите «в тот же узор»",
    shipmentRace: "Отгрузку изменили параллельно — обновите страницу",
    userNotFound: "Пользователь не найден или отключён",
    acceptForbidden: "Приём возврата подтверждает склад или владелец",
    returnNotFound: "Возврат не найден",
    alreadyAccepted: "Этот возврат уже принят складом",
    nothingToAccept: "По этому возврату нечего принимать — камень не отгружался",
    acceptRace: "Возврат уже принят параллельно — обновите страницу",
  },

  // ── reservations.ts ──
  res: {
    unitUnavailable: "Камень недоступен: уже забронирован, продан или помечен «проверить»",
    daysRange: (max: number) => `Срок брони — целое число от 1 до ${max} дней`,
    qtyRequired: "Укажите количество: плиты и/или м²",
    slabsFrom1: "Число плит — целое число от 1",
    areaGt0: "Площадь — число больше нуля",
    notEnoughSlabs: (free: number, asked: number) =>
      `Недостаточно свободных плит: доступно ${free}, запрошено ${asked}`,
    notEnoughArea: (free: string, asked: number) =>
      `Недостаточно свободной площади: доступно ${free} м², запрошено ${asked} м²`,
    customerRequired: "Укажите клиента — анонимных броней не бывает",
    batchNeedsCheck: "Партия помечена «проверить» — бронь запрещена до выяснения (TZ §7.4)",
    pickPattern: "В партии несколько узоров — выберите узор",
    patternNotFound: "Узор не найден",
    slabsHowMany: "Укажите, сколько плит бронируете",
    clientNotFound: "Клиент не найден",
    txConflict: "Не удалось сохранить из-за параллельной операции — попробуйте ещё раз",
    notFound: "Бронь не найдена",
    userNotFound: "Пользователь не найден",
    cancelForbidden: "Снять бронь может только её менеджер или владелец",
    notActive: "Бронь уже не активна — обновите страницу",
    extendForbidden: "Продлить бронь может только её менеджер или владелец",
    extendNotActive: "Бронь уже истекла или снята — продлить нельзя",
    extendBadDate: "Укажите дату продления",
    extendNotLater: (current: string) => `Новый срок должен быть позже текущего (${current})`,
    extendTooFar: (last: string, max: number) =>
      `Бронь держится не больше ${max} дней с оформления — самое позднее ${last}`,
  },

  // ── samples.ts ──
  sample: {
    volumeRequired: "Укажите объём образца (плиты или м²)",
    shortSlabs: (free: number, held: number) =>
      `В партии столько нет для образца: свободно ${countRu(free, "плита", "плиты", "плит")}` +
      (held > 0 ? ` (ещё ${held} в брони/других образцах)` : ""),
    shortArea: (free: string, partHeld: boolean) =>
      `В партии столько нет для образца: свободно ≈${free} м²` +
      (partHeld ? ` (часть в брони/других образцах)` : ""),
    managerNotFound: "Менеджер не найден",
    forbiddenRole: "Образцы оформляет менеджер или владелец",
    pickClient: "Выберите клиента",
    dueRequired: "Укажите срок возврата образца",
    duePast: "Срок возврата образца уже прошёл — укажите сегодня или позже",
    depositPositive: "Залог — положительная сумма",
    depositCurrency: "Валюта залога: UZS или USD",
    noStone: "Не выбран камень",
    alreadyIssued: "Камень уже выдан как образец",
    unitUnavailable: "Камень недоступен для образца (продан, в брони или на проверке)",
    noBatch: "Не выбрана партия",
    batchNeedsCheck: "Партия помечена «проверить» — образец заблокирован",
    issuedRace: "Этот камень уже выдан как образец (параллельная выдача)",
    notFound: "Образец не найден",
    closed: "Образец уже закрыт",
    changed: "Образец изменился — обновите страницу",
    badDate: "Неверная дата возврата",
    extendActiveOnly: "Продлить можно только активный образец",
    creditPhone: "Для продажи в долг у клиента должен быть телефон",
    statusChanged: "Статус камня изменился",
    batchUnavailable: "Партия недоступна",
    remainderRace: "Остаток партии изменился параллельно — обновите и повторите",
    slabs: (n: number) => countRu(n, "плита", "плиты", "плит"),
    /** «Травертин — объём (3 плиты · 5 м²)» */
    volumeLabel: (stone: string, qty: string) => `${stone} — объём${qty ? ` (${qty})` : ""}`,
  },

  // ── payments.ts, payment-rows.ts ──
  pay: {
    debtNotFound: "Долг не найден",
    debtClosed: "Долг уже закрыт — обновите страницу",
    amountPositive: "Сумма платежа — положительное число",
    overDebt: (rem: string) => `Платёж больше остатка долга (остаток ${rem})`,
    pickMethod: "Выберите способ оплаты",
    overAllDebts: (total: string) =>
      `Сумма больше всех долгов клиента в этой валюте (${total})`,
    debtNotClient: "Долг не принадлежит клиенту или уже закрыт",
    allocNonNeg: "Суммы раскладки — неотрицательные числа",
    allocOver: "Сумма по долгу больше его остатка",
    allocEmpty: "Укажите сумму хотя бы по одному долгу",
    rowAmount: "Сумма оплаты — положительное число",
    rowMethod: "Выберите способ оплаты: наличные, карта или перечисление",
    overpaid: "Оплачено больше цены продажи — проверьте суммы",
    beforeSale: (soldOn: string) => `Дата платежа раньше даты продажи (${soldOn})`,
  },

  // ── validators: sale-payment, sale-client, volume-qty ──
  v: {
    rowsInvalid: "Проверьте строки оплаты: сумма и способ",
    unknownMethod: "Неизвестный способ оплаты — обновите страницу",
    pickCurrency: "Выберите валюту",
    unknownCurrency: "Неизвестная валюта — обновите страницу",
    sumTooLarge: "Слишком большая сумма",
    priceGt0: "Цена должна быть больше нуля",
    priceFormat: "Цена — положительное число, например 1500 или 12,5",
    badDate: "Неверная дата (нужен формат ГГГГ-ММ-ДД)",
    debtDuePast: "Срок долга уже прошёл — укажите сегодня или позже",
    clientRequired: "Выберите или создайте клиента — обязательное поле",
    siteRequired: "Выберите объект или отметьте «Без объекта»",
    nameRequired: "Укажите имя или название",
    typeRequired: "Выберите тип: частный или компания",
    typeUnknown: "Неизвестный тип клиента",
    phoneRequired: "Укажите телефон — обязателен",
    phoneShort: "Телефон слишком короткий",
    clientFirst: "Сначала выберите клиента",
    siteNameRequired: "Укажите название объекта",
    siteTypeRequired: "Выберите тип объекта",
    siteTypeUnknown: "Неизвестный тип объекта",
    slabsNoSpaces: "Число плит — одно целое число без пробелов, например 12",
    areaNoSpaces: "Площадь — одно число без пробелов (дробь через запятую: 12,5 или 55)",
    areaPositive: "Площадь — положительное число, например 12,5 или 55",
  },

  // ── Выбор клиента (один компонент для продажи, брони и выдачи образца) ──
  /** Подсказка-пример в пустом поле — не выглядит как введённое значение. */
  eg: (v: string) => `напр. ${v}`,

  picker: {
    searchPh: "Имя или телефон клиента",
    searching: "Поиск…",
    none: "Никого не найдено — создайте клиента",
    change: "Сменить",
    newClient: "+ Новый клиент",
    hideForm: "Скрыть",
    newTitle: "Новый клиент",
    nameLabel: "Имя / название",
    namePh: "напр. Иван Петров",
    typeLabel: "Тип клиента",
    phoneDupTitle: "Такой телефон уже есть",
    sameNameTitle: "Есть клиент с таким именем",
    sameNameHint: "Если это другой человек — нажмите «Всё равно создать».",
    pick: "Выбрать",
    saving: "Сохранение…",
    createAnyway: "Всё равно создать",
    save: "Сохранить клиента",
  },
};

const uz: typeof ru = {
  target: {
    SLAB: "Plita",
    PIECE: "Siniq / qoldiq",
    BATCH_VOLUME: "Partiyadan hajm",
    PATTERN_VOLUME: "Naqsh",
    WHOLE_BATCH: "Butun partiya",
    SHOWROOM: "Shourum",
  },
  pieceKind: { BROKEN: "siniq", OFFCUT: "qoldiq" },
  payMethod: {
    CASH: "Naqd",
    CARD: "Karta",
    CREDIT: "Qarzga",
    TRANSFER: "O‘tkazma",
  },
  currency: { UZS: "so‘m", USD: "$" },
  clientType: { B2C: "Xususiy", B2B: "Kompaniya" },
  siteType: { RESIDENTIAL: "Turar joy", COMMERCIAL: "Tijorat", OTHER: "Boshqa" },
  siteStatus: { ACTIVE: "Faol", COMPLETED: "Tugagan" },

  m2: "m²",
  slabsShort: (n: number) => `${n} plita`,
  slabsTyped: (s: string) => `${s} plita`,
  dims: (l: number, w: number) => `${l}×${w} sm`,
  inStock: "Mavjud",
  priceHintUzs: (s: string) => `${s} so‘m/m²`,
  priceHintUsd: (s: string) => `$${s}/m²`,
  moneyUzs: (s: string) => `${s} so‘m`,
  capNotice: (shown: number, total: number, what: string) =>
    `${total} tadan ${shown} ta ${what} ko‘rsatildi. Qolganini topish uchun qidiruvni aniqlashtiring (yuqoridagi maydon) — to‘liq ro‘yxat birdaniga yuklanmaydi.`,
  formCheck: "Forma maydonlarini tekshiring",

  sale: {
    forbiddenRole: "Sotuv faqat menejer yoki egasi uchun",
    needsCheck:
      "Tosh «tekshirish» deb belgilangan (aralashgan) — aniqlanmaguncha sotuv yopiq",
    reservationChanged: "Bron holati o‘zgardi — sahifani yangilab, qayta urinib ko‘ring",
    reservedByOther:
      "Tosh boshqa menejer bronida — birovning bronidagi toshni sotib bo‘lmaydi",
    alreadySold: "Tosh allaqachon sotilgan",
    brokenOffcut:
      "Plita siniq/qoldiqqa o‘tkazilgan — butun plita emas, undan chiqqan bo‘laklar sotiladi",
    returnedStatus: "Tosh «qaytarilgan» holatida — avval tekshirib, mavjudga qaytaring",
    sampleStatus: "Tosh namuna sifatida berilgan — «Namunalar» bo‘limi orqali rasmiylashtiring",
    volumeRequired: "Hajmni kiriting: plitalar soni va/yoki maydon (m²)",
    slabsPositiveInt: "Plitalar soni — musbat butun son",
    areaPositive: "Maydon — musbat son, masalan 12,5",
    tooManySlabs: "Plitalar soni juda katta",
    tooLargeArea: "Maydon juda katta",
    batchShortSlabs: (free: number, held: number, detail: string) =>
      `Partiyada buncha yo‘q: bo‘sh ${free} plita` +
      (held > 0 ? `, shundan ${held} tasi bron/namunalarda${detail}` : ""),
    batchShortArea: (free: string, held: number, detail: string) =>
      `Partiyada buncha yo‘q: bo‘sh ≈${free} m²` +
      (held > 0 ? `, shundan ${held} m² bron/namunalarda${detail}` : ""),
    patternShortSlabs: (n: number) => `Naqshda buncha yo‘q: ${n} plita qoldi`,
    patternShortArea: (s: string) => `Naqshda buncha yo‘q: ≈${s} m² qoldi`,
    nothingFree: "Partiyada bo‘sh qoldiq yo‘q — sotadigan narsa yo‘q",
    returnForbidden: "Qaytarishni menejer yoki egasi rasmiylashtiradi",
    alreadyReturned: "Bu sotuv bo‘yicha qaytarish allaqachon rasmiylashtirilgan",
    confirmForbidden: "Tekshiruvni menejer yoki egasi tasdiqlaydi",
    notReturned: "Tosh «qaytarilgan» holatida emas — tasdiqlash kerak emas",
    consumeInactive:
      "Yopmoqchi bo‘lgan bron endi faol emas — sahifani yangilab, qayta urinib ko‘ring",
    consumeOther: (manager: string, customer: string) =>
      `Bu bron boshqa menejerda (${manager}, mijoz: ${customer}) — uni o‘z sotuvingiz bilan yopib bo‘lmaydi`,
    holdReservation: (manager: string, customer: string, qty: string) =>
      `bron ${manager} → ${customer}: ${qty}`,
    holdSamples: (qty: string) => `namunalarda: ${qty}`,
    userNotFound: "Foydalanuvchi topilmadi yoki bloklangan",
    customerRequired: "Mijozni ko‘rsating — «kimga ketdi» tarixi majburiy (TZ §5.4)",
    pricePositive: "Narx — musbat son",
    priceTooLarge: "Narx juda katta",
    payMethodInvalid: "To‘lov usuli: naqd, karta, o‘tkazma yoki qarzga",
    priceRequired: "Sotuv narxini kiriting",
    currencyRequired: "Valyutani tanlang: so‘m (UZS) yoki dollar (USD)",
    creditPhone: "Qarzga sotish uchun mijoz telefonini kiriting",
    priceAndCurrency: "Sotuv uchun narx va valyuta kerak",
    stoneNotFound: "Tosh topilmadi",
    soldFirst: "Allaqachon sotilgan — boshqa menejer sotuvni birinchi yopdi (TZ §7.1)",
    reservationRace: "Bron shu vaqtning o‘zida o‘zgardi — sahifani yangilab, qayta urinib ko‘ring",
    batchNotFound: "Partiya topilmadi",
    batchNeedsCheck:
      "Partiya «tekshirish» deb belgilangan (aralashgan) — aniqlanmaguncha sotuv yopiq",
    noCustomer: "mijoz ko‘rsatilmagan",
    otherManager: "boshqa menejer",
    batchRace: "Partiya hozirgina o‘zgardi — sahifani yangilab, qayta urinib ko‘ring",
    patternRace: "Naqsh hozirgina o‘zgardi — sahifani yangilab, qayta urinib ko‘ring",
    pickPattern: "Partiyada bir nechta naqsh bor — naqshni tanlang (yoki «Butun partiyani sotish»)",
    patternNotFound: "Naqsh topilmadi — sahifani yangilab, qayta urinib ko‘ring",
    patternsMismatch:
      "Naqshlar qoldig‘i partiya qoldig‘iga mos emas — partiyani tosh kartochkasida tekshiring",
    saleNotFound: "Sotuv topilmadi",
    returnRace: "Qaytarish shu vaqtning o‘zida rasmiylashtirildi — sahifani yangilang",
    saleStoneNotFound: "Sotuvdagi tosh topilmadi",
    cannotReturn:
      "Tosh «sotilgan» holatida emas (bo‘lingan yoki qaytarilgan bo‘lishi mumkin) — qaytarib bo‘lmaydi",
    notReturnedRace: "Tosh endi «qaytarilgan» holatida emas — sahifani yangilang",
  },

  ret: {
    ownSalesOnly: "Menejer faqat o‘z sotuvlari bo‘yicha qaytarishni rasmiylashtiradi",
    allReturned: "Bu sotuv bo‘yicha hammasi qaytarilgan",
    slabsHowMany: "Nechta plita qaytarilayotganini kiriting",
    slabsInt: "Plitalar soni — noldan katta butun son",
    slabsMax: (rem: number, sold: number, returned: number) =>
      `Ko‘pi bilan ${rem} plita qaytarish mumkin (sotilgan ${sold}, qaytarilgan ${returned})`,
    areaRange: (rem: number) => `Qaytarish maydoni — 0 dan ${dc(rem)} m² gacha`,
    noQty: "Sotuvda miqdor yo‘q — qaytarib bo‘lmaydi",
    areaPositive: "Qaytarish maydoni noldan katta bo‘lishi kerak",
    areaMax: (rem: number, sold: number, returned: number) =>
      `Ko‘pi bilan ${dc(rem)} m² qaytarish mumkin (sotilgan ${dc(sold)}, qaytarilgan ${dc(returned)})`,
    partialSlabs: (ret: number, qty: number) => `Qisman qaytarilgan: ${ret} / ${qty} plita`,
    partialArea: (ret: string, qty: string) => `Qisman qaytarilgan: ${ret} / ${qty} m²`,
    partialOnlyVolume: "Qisman qaytarish — faqat hajm bo‘yicha sotuvlar uchun (plita / m²)",
    batchNotFound: "Sotuv partiyasi topilmadi",
    remainderOnlySlabs:
      "«Siniq/qoldiqqa» — faqat plitalab sotuvlar uchun; «o‘sha naqshga» ni tanlang",
    refundRange: (left: string) => `Qaytariladigan summa — 0 dan ${left} gacha`,
    refundFull: (left: string) =>
      `Butun qoldiq qaytarilmoqda — qaytariladigan summa sotuvning qolgan summasiga teng (${left})`,
    noDims: "Plitaning o‘lchami yo‘q — «siniq/qoldiqqa» bo‘lmaydi, «o‘sha naqshga» ni tanlang",
    shipmentRace: "Jo‘natma shu vaqtning o‘zida o‘zgardi — sahifani yangilang",
    userNotFound: "Foydalanuvchi topilmadi yoki o‘chirilgan",
    acceptForbidden: "Qaytarishni qabul qilishni ombor yoki egasi tasdiqlaydi",
    returnNotFound: "Qaytarish topilmadi",
    alreadyAccepted: "Bu qaytarish ombor tomonidan allaqachon qabul qilingan",
    nothingToAccept: "Bu qaytarish bo‘yicha qabul qiladigan narsa yo‘q — tosh jo‘natilmagan",
    acceptRace: "Qaytarish shu vaqtning o‘zida qabul qilindi — sahifani yangilang",
  },

  res: {
    unitUnavailable: "Tosh mavjud emas: bron qilingan, sotilgan yoki «tekshirish» belgisi bor",
    daysRange: (max: number) => `Bron muddati — 1 dan ${max} kungacha butun son`,
    qtyRequired: "Miqdorni kiriting: plita va/yoki m²",
    slabsFrom1: "Plitalar soni — 1 dan boshlab butun son",
    areaGt0: "Maydon — noldan katta son",
    notEnoughSlabs: (free: number, asked: number) =>
      `Bo‘sh plita yetarli emas: mavjud ${free}, so‘ralgan ${asked}`,
    notEnoughArea: (free: string, asked: number) =>
      `Bo‘sh maydon yetarli emas: mavjud ${free} m², so‘ralgan ${asked} m²`,
    customerRequired: "Mijozni ko‘rsating — anonim bron bo‘lmaydi",
    batchNeedsCheck:
      "Partiya «tekshirish» deb belgilangan — aniqlanmaguncha bron qilib bo‘lmaydi (TZ §7.4)",
    pickPattern: "Partiyada bir nechta naqsh bor — naqshni tanlang",
    patternNotFound: "Naqsh topilmadi",
    slabsHowMany: "Nechta plita bron qilayotganingizni kiriting",
    clientNotFound: "Mijoz topilmadi",
    txConflict: "Boshqa amal bilan to‘qnashuv tufayli saqlab bo‘lmadi — qayta urinib ko‘ring",
    notFound: "Bron topilmadi",
    userNotFound: "Foydalanuvchi topilmadi",
    cancelForbidden: "Bronni faqat uning menejeri yoki egasi bekor qila oladi",
    notActive: "Bron endi faol emas — sahifani yangilang",
    extendForbidden: "Bronni faqat uning menejeri yoki egasi uzaytira oladi",
    extendNotActive: "Bron muddati tugagan yoki olib tashlangan — uzaytirib bo‘lmaydi",
    extendBadDate: "Uzaytirish sanasini kiriting",
    extendNotLater: (current: string) => `Yangi muddat joriy muddatdan (${current}) keyin bo‘lishi kerak`,
    extendTooFar: (last: string, max: number) =>
      `Bron rasmiylashtirilgandan boshlab ${max} kundan ortiq turmaydi — eng kechi ${last}`,
  },

  sample: {
    volumeRequired: "Namuna hajmini kiriting (plita yoki m²)",
    shortSlabs: (free: number, held: number) =>
      `Namuna uchun partiyada buncha yo‘q: bo‘sh ${free} plita` +
      (held > 0 ? ` (yana ${held} tasi bron/boshqa namunalarda)` : ""),
    shortArea: (free: string, partHeld: boolean) =>
      `Namuna uchun partiyada buncha yo‘q: bo‘sh ≈${free} m²` +
      (partHeld ? ` (bir qismi bron/boshqa namunalarda)` : ""),
    managerNotFound: "Menejer topilmadi",
    forbiddenRole: "Namunalarni menejer yoki egasi rasmiylashtiradi",
    pickClient: "Mijozni tanlang",
    dueRequired: "Namunani qaytarish muddatini kiriting",
    duePast: "Namunani qaytarish muddati o‘tib ketgan — bugun yoki keyingi sanani kiriting",
    depositPositive: "Garov — musbat summa",
    depositCurrency: "Garov valyutasi: UZS yoki USD",
    noStone: "Tosh tanlanmagan",
    alreadyIssued: "Tosh allaqachon namuna sifatida berilgan",
    unitUnavailable: "Toshni namunaga berib bo‘lmaydi (sotilgan, bronda yoki tekshiruvda)",
    noBatch: "Partiya tanlanmagan",
    batchNeedsCheck: "Partiya «tekshirish» deb belgilangan — namuna berib bo‘lmaydi",
    issuedRace: "Bu tosh allaqachon namuna sifatida berilgan (bir vaqtda berildi)",
    notFound: "Namuna topilmadi",
    closed: "Namuna allaqachon yopilgan",
    changed: "Namuna o‘zgardi — sahifani yangilang",
    badDate: "Qaytarish sanasi noto‘g‘ri",
    extendActiveOnly: "Faqat faol namuna muddatini uzaytirish mumkin",
    creditPhone: "Qarzga sotish uchun mijozda telefon bo‘lishi kerak",
    statusChanged: "Tosh holati o‘zgardi",
    batchUnavailable: "Partiya mavjud emas",
    remainderRace: "Partiya qoldig‘i shu vaqtning o‘zida o‘zgardi — yangilab, qayta urinib ko‘ring",
    slabs: (n: number) => `${n} plita`,
    volumeLabel: (stone: string, qty: string) => `${stone} — hajm${qty ? ` (${qty})` : ""}`,
  },

  pay: {
    debtNotFound: "Qarz topilmadi",
    debtClosed: "Qarz allaqachon yopilgan — sahifani yangilang",
    amountPositive: "To‘lov summasi — musbat son",
    overDebt: (rem: string) => `To‘lov qarz qoldig‘idan katta (qoldiq ${rem})`,
    pickMethod: "To‘lov usulini tanlang",
    overAllDebts: (total: string) =>
      `Summa mijozning shu valyutadagi barcha qarzlaridan katta (${total})`,
    debtNotClient: "Qarz bu mijozniki emas yoki allaqachon yopilgan",
    allocNonNeg: "Taqsimot summalari manfiy bo‘lmasligi kerak",
    allocOver: "Qarz bo‘yicha summa uning qoldig‘idan katta",
    allocEmpty: "Kamida bitta qarz bo‘yicha summani kiriting",
    rowAmount: "To‘lov summasi — musbat son",
    rowMethod: "To‘lov usulini tanlang: naqd, karta yoki o‘tkazma",
    overpaid: "Sotuv narxidan ko‘p to‘langan — summalarni tekshiring",
    beforeSale: (soldOn: string) => `To‘lov sanasi sotuv sanasidan oldin (${soldOn})`,
  },

  v: {
    rowsInvalid: "To‘lov qatorlarini tekshiring: summa va usul",
    unknownMethod: "Noma’lum to‘lov usuli — sahifani yangilang",
    pickCurrency: "Valyutani tanlang",
    unknownCurrency: "Noma’lum valyuta — sahifani yangilang",
    sumTooLarge: "Summa juda katta",
    priceGt0: "Narx noldan katta bo‘lishi kerak",
    priceFormat: "Narx — musbat son, masalan 1500 yoki 12,5",
    badDate: "Sana noto‘g‘ri (YYYY-MM-DD formatida kiriting)",
    debtDuePast: "Qarz muddati o‘tib ketgan — bugun yoki keyingi sanani kiriting",
    clientRequired: "Mijozni tanlang yoki yarating — majburiy maydon",
    siteRequired: "Obyektni tanlang yoki «Obyektsiz» ni belgilang",
    nameRequired: "Ism yoki nomini kiriting",
    typeRequired: "Turini tanlang: xususiy yoki kompaniya",
    typeUnknown: "Noma’lum mijoz turi",
    phoneRequired: "Telefonni kiriting — majburiy",
    phoneShort: "Telefon juda qisqa",
    clientFirst: "Avval mijozni tanlang",
    siteNameRequired: "Obyekt nomini kiriting",
    siteTypeRequired: "Obyekt turini tanlang",
    siteTypeUnknown: "Noma’lum obyekt turi",
    slabsNoSpaces: "Plitalar soni — bo‘shliqsiz bitta butun son, masalan 12",
    areaNoSpaces: "Maydon — bo‘shliqsiz bitta son (kasr vergul bilan: 12,5 yoki 55)",
    areaPositive: "Maydon — musbat son, masalan 12,5 yoki 55",
  },

  eg: (v: string) => `masalan, ${v}`,

  picker: {
    searchPh: "Mijoz ismi yoki telefoni",
    searching: "Qidirilmoqda…",
    none: "Hech kim topilmadi — mijoz yarating",
    change: "Almashtirish",
    newClient: "+ Yangi mijoz",
    hideForm: "Yashirish",
    newTitle: "Yangi mijoz",
    nameLabel: "Ism / nomi",
    namePh: "masalan: Ivan Petrov",
    typeLabel: "Mijoz turi",
    phoneDupTitle: "Bunday telefon allaqachon bor",
    sameNameTitle: "Shunday ismli mijoz bor",
    sameNameHint: "Agar bu boshqa odam bo‘lsa — «Baribir yaratish» ni bosing.",
    pick: "Tanlash",
    saving: "Saqlanmoqda…",
    createAnyway: "Baribir yaratish",
    save: "Mijozni saqlash",
  },
};

const salesLabels: Record<Locale, typeof ru> = { ru, uz };
export default salesLabels;
