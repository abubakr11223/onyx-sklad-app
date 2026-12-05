// Роли сотрудников и типы партнёров. Коды (OWNER, DESIGNER…) не переводятся —
// это ключи БД и прав; здесь только подписи. Пользуйтесь функциями
// roleLabel(role, locale) из src/lib/role-labels.ts и
// partnerTypeLabel(type, locale) из src/lib/partner-labels.ts.

import type { Locale } from "@/lib/i18n/locale";

const ru = {
  role: {
    OWNER: "Владелец",
    MANAGER: "Менеджер",
    WAREHOUSE: "Складчик",
    WAREHOUSE_LEAD: "Зав. складом",
    PARTNER: "Партнёр",
  },
  partnerType: {
    DESIGNER: "Дизайнер",
    FOREMAN: "Прораб",
    CONTRACTOR: "Подрядчик",
  },
};

const uz: typeof ru = {
  role: {
    OWNER: "Egasi",
    MANAGER: "Menejer",
    WAREHOUSE: "Omborchi",
    WAREHOUSE_LEAD: "Ombor mudiri",
    PARTNER: "Hamkor",
  },
  partnerType: {
    DESIGNER: "Dizayner",
    FOREMAN: "Prorab",
    CONTRACTOR: "Pudratchi",
  },
};

const roles: Record<Locale, typeof ru> = { ru, uz };
export default roles;
