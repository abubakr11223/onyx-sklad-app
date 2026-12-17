// T-16 — блок «Код из Telegram» (профиль и карточка сотрудника). Server-safe:
// обычная <form action>, переключатель iOS + скрытое "false" (как закупочная
// цена в карточке сотрудника). Без Telegram / при обязательной политике
// переключатель заблокирован, причина — в подсказке «i» (без абзацев текста).

import { useId, type ReactNode } from "react";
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
  extraRow,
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
  /** Строка под переключателем (профиль: «Привязать Telegram»). */
  extraRow?: ReactNode;
}) {
  const toggleId = useId();
  return (
    <form action={action}>
      {hidden}
      <FormSection title={title}>
        <li className="group/row">
          {/* «i» — вне <label>: иначе тап по значку уходит в (заблокированный) переключатель и подсказка не раскрывается. */}
          <div className="flex min-h-11 items-center ps-4">
            <span className="relative flex min-w-0 flex-1 items-center gap-3 py-2 pe-4 hairline-b">
              <label
                htmlFor={toggleId}
                className={`min-w-0 flex-1 text-[17px] text-ink desk:text-[15px] ${locked ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
              >
                {label}
              </label>
              {hint && <InfoHint text={hint} />}
              <span className={locked ? "opacity-60" : undefined}>
                <Toggle id={toggleId} name="value" value="true" defaultChecked={enabled} disabled={locked} />
              </span>
            </span>
          </div>
          <input type="hidden" name="value" value="false" />
        </li>
        {extraRow}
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
