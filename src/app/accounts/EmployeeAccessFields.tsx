"use client";

// Правка №41 — «Роль» сотрудника: выбор роли-шаблона (Менеджер, Кладовщик,
// Зав. складом, свои роли) и галочки «Тонкой настройки» под ним. Смена
// шаблона ставит его галочки; дальше владелец правит их сам. Поля формы:
// template, cap (галочки), tune=1 (галочки присланы). Сервер:
// applyEmployeeAccess (src/lib/role-editor.ts).

import { useState } from "react";
import { FormRow, FormSection, SelectChevrons, Toggle, rowSelectClass } from "@/app/_ui-office/ios";
import { ChevronDownIcon } from "@/components/ui/Icons";
import { useLocale } from "@/lib/i18n/client";
import { roleLabel } from "@/lib/role-labels";
import type { Role } from "@/lib/permissions";
import type { AccessTemplate } from "@/lib/role-editor";
import customRoles from "@/i18n/custom-roles";
import employeeAccess from "@/i18n/employee-access";

type GroupKey = "sales" | "warehouse" | "media" | "other";

export default function EmployeeAccessFields({
  templates,
  groups,
  initialTemplate,
  initialCaps,
  allowPartner = false,
  error,
  selectId = "template",
}: {
  templates: AccessTemplate[];
  groups: { key: GroupKey; caps: string[] }[];
  initialTemplate: string;
  initialCaps: string[];
  /** Новый сотрудник может быть партнёром (без галочек). */
  allowPartner?: boolean;
  error?: string;
  selectId?: string;
}) {
  const locale = useLocale();
  const t = employeeAccess[locale];
  const cr = customRoles[locale];
  const [template, setTemplate] = useState(initialTemplate);
  const [checked, setChecked] = useState<Set<string>>(() => new Set(initialCaps));
  // Открыт сразу, если у сотрудника уже есть отличия от шаблона.
  const [openInit] = useState(() => {
    const base = new Set<string>(templates.find((x) => x.value === initialTemplate)?.caps ?? []);
    return initialCaps.length !== base.size || initialCaps.some((k) => !base.has(k));
  });
  const tpl = templates.find((x) => x.value === template) ?? null;
  const tplCaps = new Set<string>(tpl?.caps ?? []);
  const changed = groups.reduce(
    (n, g) => n + g.caps.filter((k) => checked.has(k) !== tplCaps.has(k)).length,
    0,
  );
  const capLabel = (k: string) => (cr.caps as Record<string, string>)[k] ?? k;
  const name = (x: AccessTemplate) => x.name ?? roleLabel(x.baseRole as Role, locale);

  const pick = (value: string) => {
    setTemplate(value);
    const next = templates.find((x) => x.value === value);
    setChecked(new Set(next?.caps ?? []));
  };
  const toggle = (k: string, on: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (on) next.add(k);
      else next.delete(k);
      return next;
    });

  const std = templates.filter((x) => !x.custom);
  const custom = templates.filter((x) => x.custom);

  return (
    <>
      <FormSection>
        <FormRow label={t.role} htmlFor={selectId} error={error}>
          <select
            id={selectId}
            name="template"
            value={template}
            onChange={(e) => pick(e.target.value)}
            aria-invalid={error ? true : undefined}
            className={rowSelectClass}
          >
            {custom.length > 0 ? (
              <>
                <optgroup label={t.standard}>
                  {std.map((x) => (
                    <option key={x.value} value={x.value}>
                      {name(x)}
                    </option>
                  ))}
                  {allowPartner && <option value="PARTNER">{roleLabel("PARTNER", locale)}</option>}
                </optgroup>
                <optgroup label={t.custom}>
                  {custom.map((x) => (
                    <option key={x.value} value={x.value}>
                      {x.name} · {roleLabel(x.baseRole as Role, locale)}
                    </option>
                  ))}
                </optgroup>
              </>
            ) : (
              <>
                {std.map((x) => (
                  <option key={x.value} value={x.value}>
                    {name(x)}
                  </option>
                ))}
                {allowPartner && <option value="PARTNER">{roleLabel("PARTNER", locale)}</option>}
              </>
            )}
          </select>
          <SelectChevrons />
        </FormRow>
      </FormSection>

      {tpl && (
        <details className="group/fine mb-6" open={openInit || undefined}>
          <input type="hidden" name="tune" value="1" />
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-card bg-marble px-4 py-2 text-[17px] text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40 desk:min-h-9 desk:text-[15px] [&::-webkit-details-marker]:hidden">
            <span className="flex-1">{t.fine}</span>
            {changed > 0 && <span className="tnum text-[15px] text-honey-ink">{t.changed(changed)}</span>}
            <ChevronDownIcon className="shrink-0 text-ink-2 transition-transform duration-150 group-open/fine:rotate-180" />
          </summary>
          <div className="mt-4">
            {groups.map((g) => (
              <FormSection key={g.key} title={cr.groups[g.key]}>
                {g.caps.map((k) => (
                  <li key={k} className="group/row">
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 ps-4">
                      <span className="relative flex min-w-0 flex-1 items-center gap-3 py-2 pe-4 hairline-b">
                        <span className="min-w-0 flex-1 text-[17px] text-ink desk:text-[15px]">{capLabel(k)}</span>
                        <Toggle
                          name="cap"
                          value={k}
                          checked={checked.has(k)}
                          onChange={(e) => toggle(k, e.target.checked)}
                        />
                      </span>
                    </label>
                  </li>
                ))}
              </FormSection>
            ))}
            {changed > 0 && (
              <button
                type="button"
                onClick={() => setChecked(new Set(tpl.caps))}
                className="mb-2 min-h-11 px-4 text-[17px] text-honey-ink desk:min-h-9 desk:text-[15px]"
              >
                {t.reset}
              </button>
            )}
          </div>
        </details>
      )}
    </>
  );
}
