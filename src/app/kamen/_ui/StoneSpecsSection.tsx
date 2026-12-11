// Тендер ТЗ §4.1 (T-03) — блок «Характеристики» вида камня: страна, плотность,
// водопоглощение, морозостойкость, применение (чипы) и теги.
//
// Один компонент для складской карточки /kamen/[id] и публичных карточек
// /q/[slug], /k/[code]: характеристики не секретны, цены здесь не читаются и не
// показываются никогда. Сам грузит данные по id (server component), пустой —
// ничего не рисует.

import { db } from "@/lib/db";
import type { Locale } from "@/lib/i18n/locale";
import specsDict from "@/i18n/specs";
import { Chip } from "@/components/ui/Badge";
import { isStoneApplication, specRows, STONE_APPLICATIONS } from "@/lib/stone-specs";
import { KeyRow, ROWS, Section } from "./ios-blocks";

function loadSpecs(stoneTypeId: string) {
  return db.stoneType.findUnique({
    where: { id: stoneTypeId },
    select: {
      originCountry: true,
      densityGcm3: true,
      waterAbsorptionPct: true,
      frostResistanceCycles: true,
      applications: true,
      tags: { select: { tag: { select: { id: true, name: true } } } },
    },
  });
}

export default async function StoneSpecsSection({
  stoneTypeId,
  locale,
  showTags = true,
}: {
  stoneTypeId: string;
  locale: Locale;
  /** Теги — внутренняя разметка; на публичной карточке их тоже можно показать. */
  showTags?: boolean;
}) {
  const t = specsDict[locale] ?? specsDict.ru;
  let st: Awaited<ReturnType<typeof loadSpecs>> = null;
  try {
    st = await loadSpecs(stoneTypeId);
  } catch (err) {
    // Блок вспомогательный: сбой чтения не роняет карточку.
    console.error("[specs] load:", err);
  }
  if (!st) return null;

  const rows = specRows(st, {
    country: t.specs.country,
    density: t.specs.density,
    water: t.specs.water,
    frost: t.specs.frost,
    densityUnit: t.specs.densityUnit,
    frostUnit: t.specs.frostUnit,
  });
  const apps = STONE_APPLICATIONS.filter((a) => st.applications.some((x) => isStoneApplication(x) && x === a));
  const tags = showTags
    ? st.tags.map((x) => x.tag).sort((a, b) => a.name.localeCompare(b.name, "ru"))
    : [];
  if (rows.length === 0 && apps.length === 0 && tags.length === 0) return null;

  return (
    <Section title={t.specs.title} flush>
      {rows.length > 0 && (
        <div className={ROWS}>
          {rows.map(([k, v]) => (
            <KeyRow key={k} label={k} value={v} />
          ))}
        </div>
      )}
      {apps.length > 0 && (
        <div className={"px-4 py-3" + (rows.length > 0 ? " border-t border-line" : "")}>
          <div className="mb-2 text-[15px] text-ink-2">{t.specs.applications}</div>
          <ul className="flex flex-wrap gap-2">
            {apps.map((a) => (
              <li key={a}>
                <Chip>{t.app[a] ?? a}</Chip>
              </li>
            ))}
          </ul>
        </div>
      )}
      {tags.length > 0 && (
        <div
          className={"px-4 py-3" + (rows.length > 0 || apps.length > 0 ? " border-t border-line" : "")}
        >
          <div className="mb-2 text-[15px] text-ink-2">{t.specs.tags}</div>
          <ul className="flex flex-wrap gap-2">
            {tags.map((tag) => (
              <li key={tag.id} className="min-w-0 max-w-full">
                <Chip className="max-w-full">
                  <span className="truncate">{tag.name}</span>
                </Chip>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}
