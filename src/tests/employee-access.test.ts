// Правка №41 — роль-шаблон + «Тонкая настройка»: что выбрано у сотрудника.
import { describe, expect, it } from "vitest";
import { currentAccess, type AccessTemplate } from "@/lib/role-editor";
import { capabilitiesFor, customRoleName, overridableCapabilities } from "@/lib/permissions";

const capsOf = (r: "MANAGER" | "WAREHOUSE" | "WAREHOUSE_LEAD") => {
  const c = capabilitiesFor(r, { canSeePurchasePrice: false });
  return overridableCapabilities().filter((k) => c[k]);
};
const templates: AccessTemplate[] = [
  { value: "MANAGER", name: null, baseRole: "MANAGER", caps: capsOf("MANAGER"), custom: false },
  { value: "WAREHOUSE", name: null, baseRole: "WAREHOUSE", caps: capsOf("WAREHOUSE"), custom: false },
  { value: "def:r1", name: "Старший", baseRole: "MANAGER", caps: capsOf("MANAGER"), custom: true },
];

describe("currentAccess", () => {
  it("standard role → its template and caps", () => {
    const a = currentAccess({ role: "WAREHOUSE", roleDefinitionId: null, roleDefinition: null }, templates);
    expect(a).toEqual({ template: "WAREHOUSE", caps: capsOf("WAREHOUSE") });
  });
  it("custom role → def:<id>", () => {
    const a = currentAccess(
      {
        role: "MANAGER",
        roleDefinitionId: "r1",
        roleDefinition: { baseRole: "MANAGER", overrides: {}, isArchived: false, personalUserId: null, templateId: null },
      },
      templates,
    );
    expect(a.template).toBe("def:r1");
  });
  it("personal role → its template + tuned caps", () => {
    const a = currentAccess(
      {
        role: "MANAGER",
        roleDefinitionId: "p1",
        roleDefinition: { baseRole: "MANAGER", overrides: { canSell: false }, isArchived: false, personalUserId: "u1", templateId: "r1" },
      },
      templates,
    );
    expect(a.template).toBe("def:r1");
    expect(a.caps).not.toContain("canSell");
  });
  it("personal role name is never shown as a role title", () => {
    expect(customRoleName("MANAGER", { baseRole: "MANAGER", overrides: {}, name: "Иван · abc", personalUserId: "u1" })).toBeNull();
    expect(customRoleName("MANAGER", { baseRole: "MANAGER", overrides: {}, name: "Старший" })).toBe("Старший");
  });
});
