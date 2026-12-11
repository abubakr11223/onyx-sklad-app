// Тендер ТЗ T-11 — «Задачи» (/zadachi): вкладки, календарь, форма задачи,
// блок задач в карточке клиента и напоминание в Telegram.
// Правила словаря — docs/i18n.md.

import type { Locale } from "@/lib/i18n/locale";
import { pluralRu } from "@/lib/list-summary";

const ru = {
  metaTitle: "Задачи — Onyx",
  title: "Задачи",
  newTitle: "Новая задача",
  newMetaTitle: "Новая задача — Onyx",
  editTitle: "Задача",
  editMetaTitle: "Задача — Onyx",
  tabsLabel: "Задачи по сроку",
  tabs: {
    today: "Сегодня",
    overdue: "Просрочено",
    week: "Неделя",
    all: "Все",
    calendar: "Календарь",
  },
  addTask: "Новая задача",
  addTaskShort: "+ задача",
  assignee: "Исполнитель",
  allAssignees: "Все",
  client: "Клиент",
  noClient: "Без клиента",

  // Форма.
  titleLabel: "Что сделать",
  titlePlaceholder: "Позвонить, отправить фото, встреча…",
  comment: "Комментарий",
  dueDate: "Дата",
  dueTime: "Время",
  dueTimeHint: "Без времени — до 18:00.",
  save: "Сохранить",
  create: "Создать задачу",
  saving: "Сохраняем…",
  notSaved: "Не сохранено",
  delete: "Удалить задачу",
  deleteConfirm: "Удалить задачу? Это нельзя отменить.",

  // Список.
  markDone: "Выполнено",
  reopen: "Вернуть в работу",
  done: "выполнена",
  overdue: "просрочена",
  due: (when: string) => `срок ${when}`,
  todayAt: (hm: string) => `сегодня, ${hm}`,
  emptyTitle: {
    today: "На сегодня задач нет",
    overdue: "Просроченных задач нет",
    week: "На неделю задач нет",
    all: "Задач пока нет",
  },
  emptyBody: "Создайте задачу: звонок клиенту, встреча, отправка фото.",
  showMore: "Показать ещё",
  tasksCount: (n: number) => `${n} ${pluralRu(n, "задача", "задачи", "задач")}`,

  // Календарь.
  prevMonth: "Предыдущий месяц",
  nextMonth: "Следующий месяц",
  weekdays: ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"],
  months: [
    "Январь",
    "Февраль",
    "Март",
    "Апрель",
    "Май",
    "Июнь",
    "Июль",
    "Август",
    "Сентябрь",
    "Октябрь",
    "Ноябрь",
    "Декабрь",
  ],
  dayTasks: (date: string) => `Задачи на ${date}`,
  noDayTasks: "На этот день задач нет.",

  // Карточка клиента.
  clientBlock: "Задачи",
  clientNoTasks: "Открытых задач нет.",
  allClientTasks: "Все задачи клиента",

  // Результат действий.
  ok: {
    created: "Задача создана.",
    saved: "Задача сохранена.",
    done: "Задача выполнена.",
    reopened: "Задача снова в работе.",
    deleted: "Задача удалена.",
  },
  errors: {
    denied: "Недостаточно прав.",
    noActor: "Войдите заново.",
    not_found: "Задача не найдена.",
    forbidden: "Эту задачу может менять владелец, исполнитель или автор.",
    bad_assignee: "Выберите исполнителя из списка.",
    bad_client: "Клиент не найден.",
    failed: "Не удалось сохранить. Попробуйте ещё раз.",
    confirm: "Подтвердите удаление.",
  },
  v: {
    titleRequired: "Напишите, что сделать",
    titleLong: "Не длиннее 200 символов",
    dateRequired: "Укажите дату",
    dateInvalid: "Неверная дата",
    timeInvalid: "Время в формате 14:30",
  },

  // Telegram.
  tgReminder: (title: string, when: string) => `Задача: ${title}\nСрок: ${when}`,
  tgClient: (name: string) => `Клиент: ${name}`,
};

const uz: typeof ru = {
  metaTitle: "Vazifalar — Onyx",
  title: "Vazifalar",
  newTitle: "Yangi vazifa",
  newMetaTitle: "Yangi vazifa — Onyx",
  editTitle: "Vazifa",
  editMetaTitle: "Vazifa — Onyx",
  tabsLabel: "Muddat bo‘yicha vazifalar",
  tabs: {
    today: "Bugun",
    overdue: "Muddati o‘tgan",
    week: "Hafta",
    all: "Hammasi",
    calendar: "Kalendar",
  },
  addTask: "Yangi vazifa",
  addTaskShort: "+ vazifa",
  assignee: "Ijrochi",
  allAssignees: "Hammasi",
  client: "Mijoz",
  noClient: "Mijozsiz",

  titleLabel: "Nima qilish kerak",
  titlePlaceholder: "Qo‘ng‘iroq, foto yuborish, uchrashuv…",
  comment: "Izoh",
  dueDate: "Sana",
  dueTime: "Vaqt",
  dueTimeHint: "Vaqtsiz — 18:00 gacha.",
  save: "Saqlash",
  create: "Vazifa yaratish",
  saving: "Saqlanmoqda…",
  notSaved: "Saqlanmadi",
  delete: "Vazifani o‘chirish",
  deleteConfirm: "Vazifa o‘chirilsinmi? Buni qaytarib bo‘lmaydi.",

  markDone: "Bajarildi",
  reopen: "Qayta ishga",
  done: "bajarilgan",
  overdue: "muddati o‘tgan",
  due: (when: string) => `muddat ${when}`,
  todayAt: (hm: string) => `bugun, ${hm}`,
  emptyTitle: {
    today: "Bugunga vazifa yo‘q",
    overdue: "Muddati o‘tgan vazifa yo‘q",
    week: "Haftaga vazifa yo‘q",
    all: "Hozircha vazifa yo‘q",
  },
  emptyBody: "Vazifa yarating: mijozga qo‘ng‘iroq, uchrashuv, foto yuborish.",
  showMore: "Yana ko‘rsatish",
  tasksCount: (n: number) => `${n} ta vazifa`,

  prevMonth: "Oldingi oy",
  nextMonth: "Keyingi oy",
  weekdays: ["Du", "Se", "Ch", "Pa", "Ju", "Sh", "Ya"],
  months: [
    "Yanvar",
    "Fevral",
    "Mart",
    "Aprel",
    "May",
    "Iyun",
    "Iyul",
    "Avgust",
    "Sentabr",
    "Oktabr",
    "Noyabr",
    "Dekabr",
  ],
  dayTasks: (date: string) => `${date} vazifalari`,
  noDayTasks: "Bu kunga vazifa yo‘q.",

  clientBlock: "Vazifalar",
  clientNoTasks: "Ochiq vazifa yo‘q.",
  allClientTasks: "Mijozning barcha vazifalari",

  ok: {
    created: "Vazifa yaratildi.",
    saved: "Vazifa saqlandi.",
    done: "Vazifa bajarildi.",
    reopened: "Vazifa yana ishda.",
    deleted: "Vazifa o‘chirildi.",
  },
  errors: {
    denied: "Ruxsat yetarli emas.",
    noActor: "Qaytadan kiring.",
    not_found: "Vazifa topilmadi.",
    forbidden: "Bu vazifani egasi, ijrochi yoki muallif o‘zgartiradi.",
    bad_assignee: "Ijrochini ro‘yxatdan tanlang.",
    bad_client: "Mijoz topilmadi.",
    failed: "Saqlab bo‘lmadi. Yana urinib ko‘ring.",
    confirm: "O‘chirishni tasdiqlang.",
  },
  v: {
    titleRequired: "Nima qilish kerakligini yozing",
    titleLong: "200 belgidan oshmasin",
    dateRequired: "Sanani kiriting",
    dateInvalid: "Noto‘g‘ri sana",
    timeInvalid: "Vaqt 14:30 ko‘rinishida",
  },

  tgReminder: (title: string, when: string) => `Vazifa: ${title}\nMuddat: ${when}`,
  tgClient: (name: string) => `Mijoz: ${name}`,
};

const zadachi: Record<Locale, typeof ru> = { ru, uz };
export default zadachi;
