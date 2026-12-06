// F1 — типы для рецептов классов Konsta UI (`konsta/shared/classes`,
// `konsta/shared/colors`): пакет их экспортирует, но без .d.ts. Используются
// только в src/components/ui/ios.ts (серверные классы iOS без хуков).

declare module "konsta/shared/classes" {
  type Tree = Record<string, unknown>;
  type Dark = (c: string) => string;
  export function ButtonClasses(props: Record<string, unknown>, colors: Record<string, string>, dark: Dark): Tree;
  export function ListClasses(props: Record<string, unknown>, colors: Record<string, string>): Tree;
  export function ListItemClasses(
    props: Record<string, unknown>,
    colors: Record<string, string>,
    ctx: Record<string, unknown>,
    baseClassName?: string,
  ): Tree;
  export function BlockTitleClasses(props: Record<string, unknown>, colors: Record<string, string>): Tree;
  export function SegmentedClasses(
    props: Record<string, unknown>,
    colors: Record<string, string>,
    dark: Dark,
    baseClassName?: string,
  ): Tree;
  export function ChipClasses(props: Record<string, unknown>, colors: Record<string, string>): Tree;
}

declare module "konsta/shared/colors" {
  type Dark = (c: string) => string;
  type Colors = Record<string, string>;
  export function ButtonColors(colors: Colors, dark: Dark): Colors;
  export function ListColors(colors: Colors, dark: Dark): Colors;
  export function ListItemColors(colors: Colors, dark: Dark): Colors;
  export function BlockTitleColors(colors: Colors, dark: Dark): Colors;
  export function SegmentedColors(colors: Colors, dark: Dark): Colors;
  export function ChipColors(colors: Colors, dark: Dark): Colors;
}

declare module "konsta/shared/utils" {
  export function cls(...args: unknown[]): string;
}
