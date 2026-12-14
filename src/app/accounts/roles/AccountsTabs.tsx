// T-14 — вкладки «Сотрудники | Роли | Тест» в шапке /accounts и /accounts/roles.
import Tabs from "@/components/ui/Tabs";
import customRoles from "@/i18n/custom-roles";
import testRoles from "@/i18n/test-roles";
import type { Locale } from "@/lib/i18n/locale";

export default function AccountsTabs({ active, locale }: { active: "staff" | "roles" | "test"; locale: Locale }) {
  const t = customRoles[locale];
  return (
    <Tabs
      className="mb-5"
      label={t.title}
      items={[
        { href: "/accounts", label: t.tabStaff, active: active === "staff" },
        { href: "/accounts/roles", label: t.tabRoles, active: active === "roles" },
        { href: "/accounts/test", label: testRoles[locale].tab, active: active === "test" },
      ]}
    />
  );
}
