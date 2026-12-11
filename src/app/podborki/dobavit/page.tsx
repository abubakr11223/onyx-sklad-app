// ТЗ №20 I (§10.3) — «В подборку»: камень (по коду ONX-…) → своя открытая
// подборка или новая (название, клиент из справочника — необязательно) +
// комментарий к камню. Сюда ведут кнопки «В подборку» на карточке /k
// (вид сотрудника) и в каталоге. Гейт: canManageCollections.
import type { Metadata } from "next";
import Link from "next/link";
import PickStone from "./PickStone";
import { db } from "@/lib/db";
import { getCapabilities, currentActorId } from "@/lib/session";
import { findByCode } from "@/lib/stone-code";
import { clientVisibleWhere } from "@/lib/clients";
import {
  COLLECTION_COMMENT_MAX,
  COLLECTION_TITLE_MAX,
  listCollections,
} from "@/lib/collections";
import { addToCollectionAction } from "../actions";
import { collectionErrorText } from "../messages";
import NoAccess from "@/components/NoAccess";
import BottomActionBar from "@/components/ui/BottomActionBar";
import { sectionTitleClass } from "@/components/ui/List";
import { BLOCK_INPUT, FORM_ROW, ROW_INPUT, ROW_SELECT, ROWS, Section } from "@/app/kamen/_ui/ios-blocks";
import Alert from "@/components/ui/Alert";
import SubmitButton from "@/components/ui/SubmitButton";

import { getLocale } from "@/lib/i18n/server";
import podborki from "@/i18n/podborki";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: podborki[await getLocale()].metaAdd };
}

export default async function AddToCollectionPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string; err?: string }>;
}) {
  const caps = await getCapabilities();
  if (!caps.canManageCollections) {
    return (
      <main className="mx-auto w-full max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }
  const [sp, actorId, locale] = await Promise.all([searchParams, currentActorId(), getLocale()]);
  const t = podborki[locale];
  const hit = await findByCode(db, sp.code ?? "");
  if (!hit) {
    const noCode = !(sp.code ?? "").trim();
    return (
      <main className="mx-auto w-full max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <h1 className="mb-4 text-display font-bold text-ink">{t.addEyebrow}</h1>
        {!noCode && (
          <Alert variant="danger" className="mb-4">
            {t.errors.stone}
          </Alert>
        )}
        <PickStone />
      </main>
    );
  }
  const [stone, open, clients] = await Promise.all([
    db.stoneType.findUnique({
      where: { id: hit.stoneTypeId },
      select: { name: true, rockType: true, color: true },
    }),
    listCollections(db, { caps, actorId, onlyOpen: true, take: 50 }),
    db.client.findMany({
      where: clientVisibleWhere({ canSeeAllClients: caps.canSeeAllClients, actorId }),
      orderBy: [{ name: "asc" }],
      take: 500,
      select: { id: true, name: true, phone: true },
    }),
  ]);
  const kind = hit.kind !== "STONE_TYPE" ? t.kind[hit.kind] : null;

  return (
    <main className="mx-auto w-full max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
      <header className="mb-5">
        <p className="text-[13px] font-medium text-ink-2">{t.addEyebrow}</p>
        <h1 className="mt-1 text-display font-bold text-ink [overflow-wrap:anywhere]">
          {stone?.name ?? t.stoneFallback}
        </h1>
        <p className="mt-1 text-[15px] text-ink-2">
          {[kind, stone?.rockType, stone?.color].filter(Boolean).join(" · ")} ·{" "}
          <span className="tnum whitespace-nowrap font-mono tracking-wide">{hit.code}</span> ·{" "}
          <Link href={`/k/${hit.code}`} className="font-medium text-honey-ink">
            {t.card}
          </Link>
        </p>
      </header>

      {sp.err && (
        <Alert variant="danger" className="mb-4">
          {collectionErrorText(sp.err, locale) ?? t.addFailed}
        </Alert>
      )}

      <form action={addToCollectionAction}>
        <input type="hidden" name="code" value={hit.code} />
        <fieldset className="mb-6 min-w-0">
          <legend className={sectionTitleClass + " w-full"}>{t.eyebrow}</legend>
          <div className={"overflow-hidden rounded-card bg-marble " + ROWS}>
            {open.map((c, i) => (
              <label
                key={c.id}
                className="flex min-h-11 cursor-pointer items-center gap-3 px-4 py-3 active:bg-ink/[0.06]"
              >
                <input
                  type="radio"
                  name="collectionId"
                  value={c.id}
                  defaultChecked={i === 0}
                  className="size-[22px] shrink-0 accent-[var(--color-honey)]"
                />
                <span className="min-w-0">
                  <span className="block text-[17px] font-medium text-ink">{c.title}</span>
                  <span className="block text-[15px] text-ink-2">
                    {[c.clientName, t.stonesCount(c.items)].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </label>
            ))}
            <label className="flex min-h-11 cursor-pointer items-center gap-3 px-4 py-3 active:bg-ink/[0.06]">
              <input
                type="radio"
                name="collectionId"
                value="__new__"
                defaultChecked={open.length === 0}
                className="size-[22px] shrink-0 accent-[var(--color-honey)]"
              />
              <span className="text-[17px] font-medium text-honey-ink">{t.newOption}</span>
            </label>
          </div>
        </fieldset>

        <Section title={t.newOption} footer={t.newOnlyHint} flush>
          <div className={ROWS}>
            <label className={FORM_ROW}>
              <span className="shrink-0">{t.newName}</span>
              <input name="title" maxLength={COLLECTION_TITLE_MAX} placeholder={t.namePh} className={ROW_INPUT} />
            </label>
            <label className={FORM_ROW}>
              <span className="shrink-0">{t.clientOptional}</span>
              <select name="clientId" defaultValue="" className={ROW_SELECT}>
                <option value="">{t.noClient}</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.phone}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </Section>

        <Section title={t.commentLabel} flush>
          <textarea
            name="comment"
            rows={3}
            maxLength={COLLECTION_COMMENT_MAX}
            placeholder={t.commentPh}
            aria-label={t.commentLabel}
            className={BLOCK_INPUT}
          />
        </Section>

        <BottomActionBar className="md:static md:mx-0 md:bg-transparent md:px-0 md:backdrop-blur-none">
          <SubmitButton size="lg" className="flex-1 md:flex-none md:px-10">
            {t.addSubmit}
          </SubmitButton>
        </BottomActionBar>
      </form>
    </main>
  );
}
