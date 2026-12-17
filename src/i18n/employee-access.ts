// Правка №41 — роль-шаблон и «Тонкая настройка» в форме сотрудника
// (src/app/accounts/EmployeeAccessFields.tsx). Правила словаря — docs/i18n.md.

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  role: "Роль",
  standard: "Стандартные",
  custom: "Свои роли",
  fine: "Тонкая настройка",
  changed: (n: number) => `изменено: ${n}`,
  reset: "Как в шаблоне",
  tuned: "настроено",
  save: "Сохранить роль и права",
};

const uz: typeof ru = {
  role: "Rol",
  standard: "Standart",
  custom: "O‘z rollari",
  fine: "Nozik sozlash",
  changed: (n: number) => `o‘zgartirildi: ${n}`,
  reset: "Shablondagidek",
  tuned: "sozlangan",
  save: "Rol va huquqlarni saqlash",
};

const employeeAccess: Record<Locale, typeof ru> = { ru, uz };
export default employeeAccess;
