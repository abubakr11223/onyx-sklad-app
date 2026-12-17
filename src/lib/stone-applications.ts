// Правка 9 — «Применение» вида камня заполняет тот, кто его заводит (приёмка),
// а галочки подставляются по породе: человек только проверяет.
//
// ЧИСТЫЙ модуль (без БД и next): справочник пород для выбора в приёмке и
// подсказка применения по породе. Коды — enum StoneApplication (stone-specs).

import { STONE_APPLICATIONS, type StoneApplicationCode } from "./stone-specs";

/**
 * Справочник пород (правка 37 / аудит 20): выбор из списка вместо свободного
 * текста — «Мрамор / Marmar / мрамр» больше не плодят разные фильтры.
 * Значение пишется в StoneType.rockType как есть (строчными, как в базе).
 */
export const ROCK_TYPES = [
  "мрамор",
  "гранит",
  "оникс",
  "травертин",
  "кварцит",
  "известняк",
  "сланец",
  "песчаник",
  "базальт",
] as const;

export type RockType = (typeof ROCK_TYPES)[number];

const ALL: readonly StoneApplicationCode[] = STONE_APPLICATIONS;

/**
 * Применение по породе (решение владельца, правка 9): гранит — всё; мрамор —
 * пол, стены, столешница, влажные зоны; оникс — стены (подсветка), без улицы
 * и душа. Остальные — по обычной практике камнерезов; человек правит галочки.
 */
const BY_ROCK: Record<RockType, readonly StoneApplicationCode[]> = {
  гранит: ALL,
  мрамор: ["FLOOR", "WALL", "WET_AREA", "COUNTERTOP"],
  оникс: ["WALL"],
  травертин: ["FLOOR", "WALL", "FACADE", "WET_AREA", "STAIRS"],
  кварцит: ALL,
  известняк: ["FLOOR", "WALL", "FACADE", "STAIRS"],
  сланец: ["FLOOR", "WALL", "FACADE", "WET_AREA", "STAIRS", "OUTDOOR"],
  песчаник: ["WALL", "FACADE", "STAIRS", "OUTDOOR"],
  базальт: ALL,
};

/** Как породу пишут на складе латиницей / по-узбекски → порода справочника. */
const ALIASES: Array<[RegExp, RockType]> = [
  [/^(мрамор|мрамр|marmar|marble|marmor)/, "мрамор"],
  [/^(гранит|granit|granite)/, "гранит"],
  [/^(оникс|oniks|onyx|onix)/, "оникс"],
  [/^(травертин|travertin)/, "травертин"],
  [/^(кварцит|kvarsit|kvartsit|quartzite)/, "кварцит"],
  [/^(известняк|ohaktosh|limestone)/, "известняк"],
  [/^(сланец|slanets|slate)/, "сланец"],
  [/^(песчаник|qumtosh|sandstone)/, "песчаник"],
  [/^(базальт|bazalt|basalt)/, "базальт"],
];

/** Порода справочника по введённому тексту («Мрамор », «marmar») или null. */
export function matchRockType(raw: string): RockType | null {
  const s = (raw ?? "").trim().toLocaleLowerCase("ru").replace(/ё/g, "е");
  if (!s) return null;
  for (const [re, rock] of ALIASES) if (re.test(s)) return rock;
  return null;
}

/**
 * Подсказка «Применения» по породе в порядке чипов. Неизвестная порода —
 * пусто: галочки ставит человек.
 */
export function suggestApplications(rockType: string): StoneApplicationCode[] {
  const rock = matchRockType(rockType);
  if (!rock) return [];
  const set = new Set(BY_ROCK[rock]);
  return STONE_APPLICATIONS.filter((a) => set.has(a));
}

/**
 * Список пород для выбора: справочник + породы, уже записанные в базе
 * (без дублей по написанию: «Мрамор» из базы = «мрамор» справочника).
 */
export function rockTypeOptions(fromDb: readonly string[]): string[] {
  const out: string[] = [...ROCK_TYPES];
  const seen = new Set(out.map((r) => r.toLocaleLowerCase("ru")));
  for (const raw of fromDb) {
    const r = (raw ?? "").trim();
    if (!r) continue;
    const key = r.toLocaleLowerCase("ru");
    if (seen.has(key) || matchRockType(r)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}
