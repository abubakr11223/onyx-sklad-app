// F1 — классы Konsta UI (iOS) для серверных компонентов.
//
// Компоненты Konsta React — клиентские (хуки контекста). Но их ВИД — это
// чистые функции-рецепты классов (`konsta/shared/classes`, `…/colors`). Здесь
// они собираются так же, как это делает Konsta (useThemeClasses, тема iOS,
// тёмная тема включена), — и потому годятся там, где хуки нельзя: серверные
// страницы, `buttonClass()` для <Link>, `inputClass` для <select>.
//
// Только цвета Onyx (как в прототипе p3): мёд — tint, ink — текст на мёде,
// honey-ink — мёд текстом на белом, carnelian — опасное, malachite — готово.

import {
  BlockTitleClasses,
  ButtonClasses,
  ChipClasses,
  ListClasses,
  ListItemClasses,
  SegmentedClasses,
} from "konsta/shared/classes";
import {
  BlockTitleColors,
  ButtonColors,
  ChipColors,
  ListColors,
  ListItemColors,
  SegmentedColors,
} from "konsta/shared/colors";
import { cls } from "konsta/shared/utils";

type ClassTree = string | { [k: string]: ClassTree | undefined | false | null };

/** Тёмная тема включена (класс .dark на <html>): dark:-классы остаются. */
const dark = (c: string) => c;

const join = (...xs: unknown[]) =>
  xs
    .flat(Infinity as 1)
    .filter((x): x is string => typeof x === "string" && x.length > 0)
    .join(" ");

/** Склейка + tailwind-merge (как `cls` Konsta): без дублей и конфликтов. */
export const merge = (...xs: unknown[]): string => cls(join(...xs));

/**
 * Порт `themeClasses` Konsta для темы iOS: { common, ios, material, <state> }
 * → строка (или { default, <state> } для ключей с состояниями).
 */
export function iosTheme(obj: Record<string, ClassTree>): Record<string, string | Record<string, string>> {
  const SUB = ["common", "ios", "material"];
  const prop = (o: ClassTree, state?: string): string => {
    if (typeof o === "string") return o;
    const arr: unknown[] = [o.ios, o.common];
    if (state && o[state]) {
      const s = o[state];
      arr.push(typeof s === "string" ? s : join((s as Record<string, string>).common, (s as Record<string, string>).ios));
    }
    return join(...arr);
  };
  const out: Record<string, string | Record<string, string>> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val == null) continue;
    const states =
      typeof val === "string" ? [] : Object.keys(val).filter((k) => !SUB.includes(k));
    if (states.length === 0) {
      out[key] = prop(val);
      continue;
    }
    const def = prop(val);
    const rec: Record<string, string> = { default: def };
    for (const s of states) rec[s] = join(def, prop(val, s));
    out[key] = rec;
  }
  return out;
}

const s = (v: string | Record<string, string> | undefined, state = "default"): string =>
  typeof v === "string" ? v : (v?.[state] ?? "");

// ── Цвета Onyx на ролях Konsta (p3/src/App.jsx) ───────────────────────────

/** Мёд текстом: honey-ink на светлом, мёд на тёмном. */
export const HONEY_TEXT = "text-honey-ink";
/** Сердолик (опасное, долг, ошибка). */
export const NEG_TEXT = "text-carnelian";
/** Малахит (готово, в наличии). */
export const POS_TEXT = "text-malachite";
/** Вторичная подпись iOS. */
export const SEC_TEXT = "text-ink-2";

/** Цвета кнопок Konsta: заливка — мёд с тёмным текстом. */
export const BUTTON_COLORS = {
  textIos: HONEY_TEXT,
  fillTextIos: "text-on-gold",
  fillBgIos: "bg-honey active:bg-honey-press",
  outlineBorderIos: "border-honey",
  outlineBgIos: "bg-transparent active:bg-honey/15",
  clearBgIos: "bg-transparent active:bg-honey/15",
  tonalTextIos: HONEY_TEXT,
  tonalBgIos: "bg-honey/15 active:bg-honey/25",
  disabledText: "text-ink/30",
  disabledBg: "bg-ink/10",
  disabledBorder: "border-ink/10",
};

// ── Кнопка ─────────────────────────────────────────────────────────────────

export type IosButtonStyle = "fill" | "outline" | "clear" | "tonal";
export type IosButtonSize = "small" | "medium" | "large";

/** Классы кнопки Konsta iOS (inline, скруглённая). */
export function iosButtonClass(
  style: IosButtonStyle,
  size: IosButtonSize,
  colors: Partial<typeof BUTTON_COLORS> = {},
): string {
  const c = iosTheme(
    ButtonClasses(
      { inline: true, rounded: true },
      ButtonColors({ ...BUTTON_COLORS, ...colors }, dark),
      dark,
    ) as Record<string, ClassTree>,
  );
  const base = c.base as Record<string, string>;
  const style_ = c.style as unknown as Record<string, string>;
  const size_ = c.size as unknown as Record<string, string>;
  return merge(base.rounded, style_[style], size_[size]);
}

// ── Списки (inset grouped) ────────────────────────────────────────────────

const listC = iosTheme(ListClasses({ inset: true, strong: true }, ListColors({}, dark)) as Record<string, ClassTree>);

/**
 * Белый блок inset-списка iOS (как `<List strong inset>`). Konsta даёт ему
 * поля my-8 и ml/mr-safe-4 — для наших страниц они задаются снаружи, поэтому
 * здесь только вид: фон ячейки, скругление, обрезка.
 */
export const LIST_BLOCK = "k-list relative bg-marble rounded-card overflow-hidden";
/** Полный класс Konsta (с отступами) — для ListSection на всю ширину. */
export const LIST_INSET_KONSTA = merge(s(listC.base), s(listC.inset));

const itemC = () =>
  iosTheme(
    ListItemClasses(
      { dividers: true, titleFontSizeIos: "text-[17px]" },
      ListItemColors({ secondaryTextIos: SEC_TEXT, primaryTextIos: "text-ink" }, dark),
      { isMediaItem: false, theme: "ios", textColor: "", needsTouchRipple: false, isMenuListItemActive: false, autoStrongTitle: false, nested: false },
      "",
    ) as Record<string, ClassTree>,
  );

const itemPlain = itemC();

/** Части строки списка iOS (ListRow). */
export const LIST_ITEM = {
  content: merge(s(itemPlain.itemContent), "min-h-11"),
  contentLink: merge(s(itemPlain.itemContent, "link"), "min-h-11"),
  media: merge(s(itemPlain.media)),
  inner: merge(s(itemPlain.inner)),
  titleWrap: merge(s(itemPlain.titleWrap)),
  after: merge(s(itemPlain.after)),
  text: merge(s(itemPlain.text)),
  header: merge(s(itemPlain.header)),
  chevron: merge(s(itemPlain.chevron)),
};

/** Заголовок блока (BlockTitle iOS) — 17px, полужирный, вторичный цвет. */
export const BLOCK_TITLE = merge(
  s(
    iosTheme(
      BlockTitleClasses({}, BlockTitleColors({ textIos: SEC_TEXT }, dark)) as Record<string, ClassTree>,
    ).base,
  ),
);

// ── Сегменты ──────────────────────────────────────────────────────────────

const segC = iosTheme(
  SegmentedClasses({ strong: true }, SegmentedColors({ strongBgIos: "bg-ink/[0.06]", strongHighlightBgIos: "bg-marble" }, dark), dark, "") as Record<string, ClassTree>,
);

/** Трек сегмент-контрола (Konsta Segmented strong). */
export const SEGMENTED_TRACK = merge(s(segC.strong), "rounded-[0.6rem]");

// ── Чипы ──────────────────────────────────────────────────────────────────

const chipC = iosTheme(ChipClasses({}, ChipColors({}, dark)) as Record<string, ClassTree>);
/** База чипа Konsta (размер и форма; цвет — у вызывающего). */
export const CHIP_BASE = merge(s(chipC.base));
