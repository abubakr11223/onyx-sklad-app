// «Тестовые роли» — набор учёток, под которыми владелец проходит сценарии
// каждой роли (менеджер, склад, зав. складом, дизайнер) по ссылке входа.
// Тестовые учётки узнаются ТОЛЬКО по логину на зарезервированном домене
// `.test` (RFC 2606) — настоящую почту сотрудника так не назвать, поэтому
// ссылка входа никогда не откроет чужой (не тестовый) аккаунт.

import type { Role } from "@/lib/permissions";

export const TEST_EMAIL_DOMAIN = "onyx.test";

/** Ссылки входа живут неделю; отзываются кнопкой «Новые ссылки». */
export const TEST_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type TestRoleKey = "manager" | "warehouse" | "lead" | "designer";

export type TestRoleSpec = {
  key: TestRoleKey;
  role: Role;
  email: string;
  name: { ru: string; uz: string };
};

export const TEST_ROLES: readonly TestRoleSpec[] = [
  { key: "manager", role: "MANAGER", email: `manager@${TEST_EMAIL_DOMAIN}`, name: { ru: "Тест Менеджер", uz: "Test Menejer" } },
  { key: "warehouse", role: "WAREHOUSE", email: `sklad@${TEST_EMAIL_DOMAIN}`, name: { ru: "Тест Склад", uz: "Test Ombor" } },
  { key: "lead", role: "WAREHOUSE_LEAD", email: `zavsklad@${TEST_EMAIL_DOMAIN}`, name: { ru: "Тест Зав. складом", uz: "Test Ombor mudiri" } },
  { key: "designer", role: "PARTNER", email: `designer@${TEST_EMAIL_DOMAIN}`, name: { ru: "Тест Дизайнер", uz: "Test Dizayner" } },
];

export const TEST_EMAILS: readonly string[] = TEST_ROLES.map((r) => r.email);

/** Логин тестовой учётки из набора (сравнение без регистра). */
export function isTestAccountEmail(email: string | null | undefined): boolean {
  return !!email && TEST_EMAILS.includes(email.trim().toLowerCase());
}

export function testLoginPath(token: string): string {
  return `/login/test?token=${encodeURIComponent(token)}`;
}
