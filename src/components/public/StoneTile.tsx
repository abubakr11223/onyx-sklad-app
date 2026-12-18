// ТЗ №20 I — плитка камня в каталоге, «Похожих камнях» и подборке.
//
// Рисует ровно то, что пришло в CatalogItem (buildCatalogItem уже отобрал поля
// по роли): клиенту — без цифр; партнёру — свободно плит и м²; сотруднику —
// ещё бой/остатки и пометка «скрыт из каталога» / «нет фото».
// Клик по фото и названию — карточка /k/<код>.
//
// F2-A (iOS): плитка как в прототипе p3 — квадратное фото со скруглением на
// травертине, под ним название, порода · цвет, остаток и наличие словом
// (зелёным, если есть). Без рамок и белых «веб-карточек». Нет фото или фото не
// загрузилось — нейтральная заглушка с кодом вида (PhotoImg).
import Link from "next/link";
import type { ReactNode } from "react";
import type { CatalogItem } from "@/lib/catalog";
import type { PublicDict, PublicLocale } from "@/lib/public-i18n";
import { leadTimeLabel } from "@/lib/lead-time";
import Badge from "@/components/ui/Badge";
import { PhotoImg } from "@/components/ui/PhotoGrid";

const m2Fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

export type StoneTileTexts = Pick<
  PublicDict,
  | "inStock"
  | "inShowroom"
  | "slabSizes"
  | "sizesMany"
  | "thicknesses"
  | "freeNow"
  | "slabsShort"
  | "m2"
  | "noPhotos"
  | "photoAlt"
  | "staffPieces"
  | "staffHiddenFlagOff"
  | "staffHiddenNoPhoto"
  | "staffHiddenFlagOffHint"
  | "staffHiddenNoPhotoHint"
>;

export default function StoneTile({
  item,
  t,
  href,
  children,
  compact = false,
  locale = "ru",
  hideAvailability = false,
}: {
  item: CatalogItem;
  t: StoneTileTexts;
  /** По умолчанию — карточка /k/<код вида>. */
  href?: string;
  /** Действия под плиткой (заявка, «В подборку», «Нравится»). */
  children?: ReactNode;
  compact?: boolean;
  /** Язык формулировки «Под заказ · около N дней». */
  locale?: PublicLocale;
  /** Карточка по QR в шоу-руме — клиенту о складе ни слова. */
  hideAvailability?: boolean;
}) {
  const to = href ?? `/k/${item.code}`;
  const availability =
    item.availability === "IN_STOCK"
      ? t.inStock
      : item.availability === "IN_SHOWROOM"
        ? t.inShowroom
        : leadTimeLabel(item.leadTimeDays, locale);
  const available = item.availability !== "OUT_OF_STOCK";
  const sub = [item.rockType, item.color].filter(Boolean).join(" · ");
  // Гость (витрина, PublicShell): фото 4:5, название антиквой, порода капителью.
  const pub = item.viewer === "client";
  return (
    <article className="flex h-full min-w-0 flex-col">
      <Link
        href={to}
        className="group block rounded-2xl active:opacity-70 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-honey/40"
      >
        <span
          className={
            "block overflow-hidden rounded-2xl bg-stone-100 " +
            (pub
              ? "aspect-[4/5] [&_img]:transition-transform [&_img]:duration-[900ms] [&_img]:ease-out group-hover:[&_img]:scale-[1.04]"
              : "aspect-square")
          }
        >
          <PhotoImg
            src={item.photoId ? `/api/photo/${item.photoId}` : null}
            alt={`${item.name} — ${t.photoAlt}`}
            code={item.code}
          />
        </span>
        <span
          className={
            pub
              ? "mt-4 block font-display text-[22px] font-medium leading-[1.15] text-ink [overflow-wrap:anywhere] md:text-[26px]"
              : "mt-2 block text-[17px] font-semibold leading-snug text-ink [overflow-wrap:anywhere]"
          }
        >
          {item.name}
        </span>
      </Link>
      {sub && (
        <p
          className={
            pub
              ? "mt-1.5 text-[11px] font-medium uppercase leading-4 tracking-[0.22em] text-ink-3"
              : "text-[15px] leading-snug text-ink-2"
          }
        >
          {sub}
        </p>
      )}
      {item.viewer === "staff" && item.availability === "IN_STOCK" && (
        <p className="tnum text-[15px] leading-snug text-ink">
          <span className="sr-only">{t.freeNow}: </span>
          {item.freeSlabs} {t.slabsShort} · {m2Fmt.format(item.freeAreaM2)} {t.m2}
          {item.viewer === "staff" && item.freePieces > 0 && (
            <span className="text-ink-2"> · {t.staffPieces}: {item.freePieces}</span>
          )}
        </p>
      )}
      {/* Дизайнеру/партнёру наличие не показываем (правка 48). */}
      {/* Наличие — только сотруднику: клиенту и партнёру ни слова о складе
          (камня может не быть у нас, но его можно взять у партнёров). */}
      {item.viewer === "staff" && !hideAvailability && (
        <p
          className={
            "text-[15px] font-medium leading-snug " + (available ? "text-malachite" : "text-ink-2")
          }
        >
          {availability}
        </p>
      )}
      {!compact && item.sizes.length > 0 && (
        <p className={"tnum text-[13px] leading-snug text-ink-2" + (pub ? " mt-2" : "")}>
          <span>{t.slabSizes}: </span>
          {/* Много форматов — диапазон и число (полный список — в карточке). */}
          {item.sizes.length > 3 && item.sizeRange
            ? t.sizesMany.replace("{range}", item.sizeRange).replace("{n}", String(item.sizes.length))
            : item.sizes.join(", ")}
        </p>
      )}
      {!compact && item.thicknesses.length > 0 && (
        <p className="tnum text-[13px] leading-snug text-ink-2">
          <span>{t.thicknesses}: </span>
          {item.thicknesses.join(", ")}
        </p>
      )}
      {item.viewer === "staff" && item.hiddenReason && (
        // Короткая метка в одну строку (Badge — whitespace-nowrap), полное
        // пояснение — в title. aria-label не нужен: у метки есть свой текст.
        <p className="mt-1">
          <Badge
            variant="warning"
            title={
              item.hiddenReason === "flagOff" ? t.staffHiddenFlagOffHint : t.staffHiddenNoPhotoHint
            }
          >
            {item.hiddenReason === "flagOff" ? t.staffHiddenFlagOff : t.staffHiddenNoPhoto}
          </Badge>
        </p>
      )}
      {children && <div className={"mt-auto flex flex-col gap-2 " + (pub ? "pt-4" : "pt-2")}>{children}</div>}
    </article>
  );
}
