"use client";

// Правка 9 — «Применение» вида камня: менеджер и зав. складом правят галочки
// (владелец — в «Характеристиках и тегах»). useActionState: выбор — в state
// (чипы-кнопки + скрытые поля), ответ сервера ничего не сбрасывает.

import { useActionState, useState } from "react";
import specsDict from "@/i18n/specs";
import { useLocale } from "@/lib/i18n/client";
import Alert from "@/components/ui/Alert";
import Badge, { Chip } from "@/components/ui/Badge";
import SubmitButton from "@/components/ui/SubmitButton";
import { EMPTY_FORM_STATE } from "@/lib/action-form-state";
import { STONE_APPLICATIONS } from "@/lib/stone-specs";
import { saveStoneApplications } from "../applications-actions";
import { Section } from "../_ui/ios-blocks";

export default function StoneApplicationsForm({
  stoneTypeId,
  initial,
}: {
  stoneTypeId: string;
  initial: string[];
}) {
  const t = specsDict[useLocale()];
  const [state, action] = useActionState(saveStoneApplications, EMPTY_FORM_STATE);
  const [apps, setApps] = useState<string[]>(initial);
  const toggle = (a: string) =>
    setApps((cur) =>
      cur.includes(a) ? cur.filter((x) => x !== a) : STONE_APPLICATIONS.filter((x) => x === a || cur.includes(x)),
    );
  return (
    <Section
      id="applications"
      title={t.apps.title}
      titleAfter={apps.length === 0 ? <Badge variant="warning">{t.apps.empty}</Badge> : undefined}
    >
      <form action={action} className="flex flex-col gap-3">
        <input type="hidden" name="stoneTypeId" value={stoneTypeId} />
        {apps.map((a) => (
          <input key={a} type="hidden" name="applications" value={a} />
        ))}
        <div role="group" aria-label={t.apps.title} className="flex flex-wrap gap-2">
          {STONE_APPLICATIONS.map((a) => {
            const on = apps.includes(a);
            return (
              <button
                key={a}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(a)}
                className="min-h-11 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-honey/40 desk:min-h-9"
              >
                <Chip active={on}>{t.app[a] ?? a}</Chip>
              </button>
            );
          })}
        </div>
        {state.error && (
          <Alert variant="danger">{t.apps.err[state.error] ?? t.apps.err.failed}</Alert>
        )}
        {state.ok && !state.error && <Alert variant="success">{t.apps.ok}</Alert>}
        <SubmitButton variant="secondary" className="w-full sm:w-auto sm:self-start">
          {t.apps.save}
        </SubmitButton>
      </form>
    </Section>
  );
}
