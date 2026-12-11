// «Разбить камень» (TZ §5.5, §5.6, §6.4) — server component: загружает плиты
// (AVAILABLE/RESERVED — переходы 3 и 6, data-model.md §2) и партии для
// прямого боя, показывает уведомление о результате.
//
// Одно место для боя: фото куска, контур от ИИ и замеры — прямо здесь
// (BreakForm → PiecePhoto). Бывший «Бой по фото» (/singan, вход из Telegram)
// влит сюда; /singan перенаправляет на эту страницу.
//
// Плиту / партию выбирают единым выбором камня (StonePickerField): списки
// целиком страница не грузит. ?q= (с карточки вида) открывает поиск с названием;
// ?slab= / ?batch= (с карточки плиты / партии) — форму с уже выбранным источником.

import type { Metadata } from "next";
import { db } from "@/lib/db";
import { getCapabilities } from "@/lib/session";
import NoAccess from "@/components/NoAccess";
import Alert from "@/components/ui/Alert";
import PageHeader from "@/components/ui/PageHeader";
import BreakForm from "./BreakForm";
import { resolveBreakPreselect } from "./source-actions";
import { sortBlockOptions, sortLandmarks } from "@/lib/warehouse-grid";
import { BREAK_CAUSES, breakCauseLabel } from "@/lib/breaking";
import { getLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import razbit from "@/i18n/razbit";

export async function generateMetadata(): Promise<Metadata> {
  return { title: razbit[await getLocale()].metaTitle };
}

// Списки плит/партий должны отражать текущее состояние БД.
export const dynamic = "force-dynamic";
// U2 — server action фото куска ждёт ИИ-контур (до 20 с × 2 попытки,
// lib/ai-shape.ts) плюс загрузку снимка: дефолтного лимита функции мало.
export const maxDuration = 60;

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/**
 * Причина в URL успеха — русская подпись (URL не меняется); на экране —
 * подпись на языке интерфейса по коду причины. Неизвестное — как пришло.
 */
function causeText(raw: string, locale: Locale): string {
  const cause = BREAK_CAUSES.find((c) => c.labelRu === raw);
  return cause ? breakCauseLabel(cause.code, locale) : raw;
}

export default async function RazbitPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // R2 — rol gate: разбить/бой делает склад (canManageWarehouse: OWNER/WAREHOUSE).
  // TZ §3: MANAGER складом не управляет — теперь тоже видит <NoAccess/>.
  const [caps, locale] = await Promise.all([getCapabilities(), getLocale()]);
  const m = razbit[locale];
  if (!caps.canManageWarehouse) {
    return (
      <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:p-8">
        <NoAccess />
      </main>
    );
  }

  const sp = await searchParams;
  const q = (first(sp.q) ?? "").trim();
  // С карточки плиты / партии: источник уже выбран (проверяется на сервере).
  const initial =
    first(sp.slab) || first(sp.batch)
      ? await resolveBreakPreselect({
          slab: first(sp.slab),
          batch: first(sp.batch),
          pattern: first(sp.pattern),
        })
      : null;

  // ТЗ №7 §2 (BUG-01) — подсказка буквы блока из сетки склада (datalist).
  const gridBlocks = await db.warehouseBlock.findMany({
    orderBy: { sortOrder: "asc" },
    select: { letter: true, landmarks: { select: { number: true } } },
  });
  // ТЗ №18 §6 — тот же порядок блоков, что на карте и в приёмке.
  const blocks = sortBlockOptions(
    gridBlocks.map((b) => ({
      letter: b.letter,
      landmarks: sortLandmarks(b.landmarks.map((l) => l.number)),
    })),
  );

  const ok = first(sp.ok) === "1";
  const okText = m.ok[first(sp.action) ?? ""];
  const pieceCount = first(sp.pieces);
  const label = first(sp.label);
  const causeRaw = first(sp.cause);
  const causeLabel = causeRaw ? causeText(causeRaw, locale) : causeRaw;
  const reserveCancelled = first(sp.reserveCancelled) === "1";
  const photoWarn = first(sp.photoWarn) === "1";
  const formKey = first(sp.r) ?? "new";

  return (
    <main className="max-w-[760px] p-4 pb-12 md:p-6 xl:max-w-[1104px] xl:p-8">
      <PageHeader title={m.title} />

      <BreakForm
        // Новый бой — новая форма (и новый mutationId): ?r= меняется на каждый успех.
        key={formKey}
        blocks={blocks}
        initialQuery={q}
        initial={initial ?? undefined}
        before={
          <>
      {ok && okText && (
        <Alert
          variant={photoWarn ? "warning" : "success"}
          title={okText}
          className="mb-6"
        >
          <p>
            {label && `${label} — `}
            {pieceCount && m.piecesCount(pieceCount)}
          </p>
          {causeLabel && (
            <p className="mt-1 text-sm text-ink-2">
              {m.causeLabel} <span className="font-medium text-ink">{causeLabel}</span>
            </p>
          )}
          {reserveCancelled && (
            <p className="mt-1 font-medium text-amber">
              {m.reserveCancelled}
            </p>
          )}
          {photoWarn && (
            <p className="mt-1 font-medium">
              {m.photoWarn}
            </p>
          )}
        </Alert>
      )}
          </>
        }
      />
    </main>
  );
}
