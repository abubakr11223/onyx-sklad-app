// Тендер ТЗ §4.1 (T-03) — владелец правит характеристики, применение и теги
// вида (клиентская форма StoneSpecsForm), и архивирует / возвращает вид.
// Действия — src/app/kamen/specs-actions.ts (там же — проверка роли OWNER).

import { db } from "@/lib/db";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import SubmitButton from "@/components/ui/SubmitButton";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import type { Locale } from "@/lib/i18n/locale";
import specsDict from "@/i18n/specs";
import { formatSpecNumber } from "@/lib/stone-specs";
import { setStoneArchived } from "../specs-actions";
import { Section } from "../_ui/ios-blocks";
import StoneSpecsForm from "./StoneSpecsForm";

export function StoneArchiveSection({
  stoneTypeId,
  back,
  locale,
  isArchived,
  ok,
  err,
}: {
  stoneTypeId: string;
  back: string;
  locale: Locale;
  isArchived: boolean;
  /** "1" — заархивирован, "0" — возвращён, "" — нет события. */
  ok: string;
  err: string;
}) {
  const t = specsDict[locale] ?? specsDict.ru;
  return (
    <Section
      id="archive"
      title={t.archive.title}
      titleAfter={isArchived ? <Badge variant="neutral">{t.archive.badge}</Badge> : undefined}
    >
      {ok === "1" && <Alert variant="success" className="mb-3">{t.archive.ok}</Alert>}
      {ok === "0" && <Alert variant="success" className="mb-3">{t.archive.restored}</Alert>}
      {err && (
        <Alert variant="danger" className="mb-3">
          {err === "denied" ? t.archive.denied : t.edit.err.notfound}
        </Alert>
      )}
      <form action={setStoneArchived}>
        <input type="hidden" name="stoneTypeId" value={stoneTypeId} />
        <input type="hidden" name="next" value={back} />
        <input type="hidden" name="archived" value={isArchived ? "0" : "1"} />
        {isArchived ? (
          <SubmitButton variant="secondary" className="w-full sm:w-auto">
            {t.archive.unarchive}
          </SubmitButton>
        ) : (
          <ConfirmSubmitButton message={t.archive.confirm} variant="danger" size="md" className="w-full sm:w-auto">
            {t.archive.archive}
          </ConfirmSubmitButton>
        )}
      </form>
    </Section>
  );
}

/**
 * Панель владельца в карточке камня: правка характеристик/тегов + архив.
 * Сама грузит данные (карточка — и так самая тяжёлая страница, а этот запрос
 * нужен только владельцу).
 */
export async function OwnerStoneSpecsPanel({
  stoneTypeId,
  back,
  locale,
  archOk,
  archErr,
}: {
  stoneTypeId: string;
  back: string;
  locale: Locale;
  archOk: string;
  archErr: string;
}) {
  const [st, allTags] = await Promise.all([
    db.stoneType.findUnique({
      where: { id: stoneTypeId },
      select: {
        isArchived: true,
        originCountry: true,
        densityGcm3: true,
        waterAbsorptionPct: true,
        frostResistanceCycles: true,
        leadTimeDays: true,
        applications: true,
        tags: { select: { tagId: true } },
      },
    }),
    db.tag.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!st) return null;
  return (
    <>
      <StoneSpecsForm
        stoneTypeId={stoneTypeId}
        back={back}
        initial={{
          originCountry: st.originCountry ?? "",
          densityGcm3: formatSpecNumber(st.densityGcm3) ?? "",
          waterAbsorptionPct: formatSpecNumber(st.waterAbsorptionPct) ?? "",
          frostResistanceCycles: st.frostResistanceCycles === null ? "" : String(st.frostResistanceCycles),
          leadTimeDays: st.leadTimeDays === null ? "" : String(st.leadTimeDays),
          applications: [...st.applications],
          tagIds: st.tags.map((x) => x.tagId),
        }}
        allTags={allTags}
      />
      <StoneArchiveSection
        stoneTypeId={stoneTypeId}
        back={back}
        locale={locale}
        isArchived={st.isArchived}
        ok={archOk}
        err={archErr}
      />
    </>
  );
}
