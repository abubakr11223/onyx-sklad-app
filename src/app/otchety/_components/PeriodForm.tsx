// Фильтр периода отчёта: «С» / «По» + (для продаж) разбивка день…год.
// Обычная GET-форма — фильтры остаются в URL, их же берут кнопки экспорта.

import Button from "@/components/ui/Button";
import Tabs from "@/components/ui/Tabs";
import { FormRow, FormSection, rowInputClass } from "@/app/_ui-office/ios";
import type { OtchetyT } from "@/i18n/otchety";
import { GRANULARITIES, type Granularity, type ReportPeriod } from "@/lib/reports/period";
import { ruDate } from "./format";

export default function PeriodForm({
  period,
  t,
  basePath,
  withGranularity = false,
}: {
  period: ReportPeriod;
  t: OtchetyT;
  basePath: string;
  withGranularity?: boolean;
}) {
  const granHref = (g: Granularity) => `${basePath}?g=${g}`;
  return (
    <div className="mb-6 max-w-[760px] print:hidden">
      {withGranularity && (
        <Tabs
          className="mb-3"
          label={t.granularity}
          items={GRANULARITIES.map((g) => ({ href: granHref(g), label: t.gran[g], active: period.gran === g }))}
        />
      )}
      <form>
        <FormSection className="mb-3" footer={t.period(ruDate(period.fromISO), ruDate(period.toISO))}>
          <FormRow label={t.dateFrom} htmlFor="from">
            <input type="date" id="from" name="from" defaultValue={period.fromISO} className={rowInputClass} />
          </FormRow>
          <FormRow label={t.dateTo} htmlFor="to">
            <input type="date" id="to" name="to" defaultValue={period.toISO} className={rowInputClass} />
          </FormRow>
        </FormSection>
        {withGranularity && <input type="hidden" name="g" value={period.gran} />}
        <Button type="submit" variant="secondary" className="w-full desk:w-auto">
          {t.show}
        </Button>
      </form>
    </div>
  );
}
