// T-16 — блок «Код из Telegram» (профиль и карточка сотрудника). Server-safe:
// обычная <form action>, переключатель iOS + скрытое "false" (как закупочная
// цена в карточке сотрудника). Без Telegram / при обязательной политике
// переключатель заблокирован, причина — в подсказке «i» (без абзацев текста).

import type { ReactNode } from "react";
import { FormSection, Toggle } from "@/app/_ui-office/ios";
import SubmitButton from "@/components/ui/SubmitButton";
import InfoHint from "@/components/InfoHint";

export default function TwoFactorToggle({
  action,
  title,
  label,
  saveLabel,
  enabled,
  locked,
  hint,
  hidden,
}: {
  action: (formData: FormData) => Promise<void>;
  title?: string;
  label: string;
  saveLabel: string;
  enabled: boolean;
  /** Нельзя менять (нет Telegram и выключено / обязательно и включено). */
  locked: boolean;
  /** Почему заблокировано — короткая фраза за значком «i». */
  hint?: string | null;
  hidden?: ReactNode;
}) {
  return (
    <form action={action}>
      {hidden}
      <FormSection title={title}>
        <li className="group/row">
          <label className={`flex min-h-11 items-center gap-3 ps-4 ${locked ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}>
            <span className="relative flex min-w-0 flex-1 items-center gap-3 py-2 pe-4 hairline-b">
              <span className="min-w-0 flex-1 text-[17px] text-ink desk:text-[15px]">{label}</span>
              {hint && <InfoHint text={hint} />}
              <Toggle name="value" value="true" defaultChecked={enabled} disabled={locked} />
            </span>
          </label>
          <input type="hidden" name="value" value="false" />
        </li>
        {!locked && (
          <li>
            <SubmitButton variant="ghost" className="w-full rounded-none">
              {saveLabel}
            </SubmitButton>
          </li>
        )}
      </FormSection>
    </form>
  );
}
