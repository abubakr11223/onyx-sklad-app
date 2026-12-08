// Yagona qidiruv — so'rovni TANIB OLISH (sof, DB'siz, unit-test qilinadi).
//
// Bitta qatorga nima yozilsa ham to'g'ri bo'limga tushishi kerak:
//   «66 69», «6669», «+998 90 …»  → telefon raqami (istalgan qismi, oxirgi 4 ta ham)
//   «280x160», «280×160×2», «280 160», «2800*1600 мм» → o'lcham (sm)
//   «280»                          → bir tomoni ≈ 280 sm (va telefon qismi ham)
//   «ONX-7K3QD», «7k3qd»           → aniq kod
//   «Тимур», «timur», «оникс»      → ism / tosh nomi (kirill ⇄ lotin ikkalasi)
// Bir so'rov bir nechta bo'limga mos kelishi mumkin («66 69» — telefon ham,
// 66×69 o'lcham ham): bo'limlar natijasi bo'lsa ko'rinadi, bo'lmasa yashiriladi.

import { normalizeStoneCode } from "./stone-code";

export interface SizeQuery {
  /** Birinchi tomon, sm. */
  a: number;
  /** Ikkinchi tomon, sm; null — faqat bitta son yozilgan. */
  b: number | null;
  /** Qalinlik, sm (ixtiyoriy). */
  thickness: number | null;
}

export interface ParsedSearchQuery {
  /** Toza matn (bo'shliqlar siqilgan). */
  text: string;
  /** Faqat raqamlar — telefon qidiruvi uchun (kamida 2 ta), aks holda "". */
  phoneDigits: string;
  size: SizeQuery | null;
  /** «ONX-XXXXX» — aniq kod, aks holda null. */
  code: string | null;
  /** Ism/nom qidiruvi uchun variantlar: asl + kirill⇄lotin (takrorsiz). */
  nameVariants: string[];
}

/** Qidiruv boshlanadigan minimal uzunlik (1 harf — juda ko'p shovqin). */
export const MIN_QUERY_LENGTH = 2;

const SEP = String.raw`\s*(?:[xх×*/]|\s)\s*`;
const NUM = String.raw`(\d{2,4}(?:[.,]\d)?)`;
const THICK = String.raw`(\d{1,2}(?:[.,]\d)?)`;
const SIZE_RE = new RegExp(
  `^${NUM}${SEP}${NUM}(?:${SEP}${THICK})?\\s*(см|cm|мм|mm|sm)?\\.?$`,
  "i",
);
const SINGLE_RE = /^(\d{2,3})\s*(см|cm|sm)?$/i;

function num(s: string): number {
  return Number.parseFloat(s.replace(",", "."));
}

/** Yozilgan o'lchamni sm ga keltiradi: «мм» yoki ≥ 1000 → mm deb ÷10. */
export function parseSize(raw: string): SizeQuery | null {
  const s = raw.trim().toLowerCase();
  const m = SIZE_RE.exec(s);
  if (m) {
    const unit = m[4] ?? "";
    let a = num(m[1]);
    let b = num(m[2]);
    const isMm = unit === "мм" || unit === "mm" || a >= 1000 || b >= 1000;
    if (isMm) {
      a /= 10;
      b /= 10;
    }
    a = Math.round(a);
    b = Math.round(b);
    if (a < 5 || b < 5 || a > 600 || b > 600) return null;
    const thickness = m[3] ? num(m[3]) : null;
    return { a, b, thickness: thickness && thickness > 0 && thickness < 30 ? thickness : null };
  }
  const one = SINGLE_RE.exec(s);
  if (one) {
    const a = Number.parseInt(one[1], 10);
    // 50–400 sm — plita/bo'lak uchun real oraliq; «12», «7» kabi sonlar emas.
    if (a >= 50 && a <= 400) return { a, b: null, thickness: null };
  }
  return null;
}

/** Telefonga o'xshaydimi: faqat raqam, bo'shliq, +, -, ( ). */
export function phoneDigitsOf(raw: string): string {
  const s = raw.trim();
  if (!/^[+\d\s()\-.]+$/.test(s)) return "";
  const d = s.replace(/\D+/g, "");
  return d.length >= 2 ? d : "";
}

// ── kirill ⇄ lotin (o'zbek/rus ismlar uchun yetarli, mukammal emas) ──
const CYR_TO_LAT: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "j", з: "z",
  и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "x", ц: "ts", ч: "ch", ш: "sh", щ: "sh",
  ъ: "", ы: "i", ь: "", э: "e", ю: "yu", я: "ya", ў: "o'", қ: "q", ғ: "g'", ҳ: "h",
};

const LAT_TO_CYR: [string, string][] = [
  ["o'", "ў"], ["o‘", "ў"], ["g'", "ғ"], ["g‘", "ғ"],
  ["sh", "ш"], ["ch", "ч"], ["yo", "ё"], ["yu", "ю"], ["ya", "я"], ["ts", "ц"],
  ["a", "а"], ["b", "б"], ["v", "в"], ["g", "г"], ["d", "д"], ["e", "е"],
  ["j", "ж"], ["z", "з"], ["i", "и"], ["y", "й"], ["k", "к"], ["l", "л"],
  ["m", "м"], ["n", "н"], ["o", "о"], ["p", "п"], ["r", "р"], ["s", "с"],
  ["t", "т"], ["u", "у"], ["f", "ф"], ["x", "х"], ["q", "қ"], ["h", "ҳ"],
  ["c", "к"], ["w", "в"],
];

export function cyrToLat(s: string): string {
  let out = "";
  for (const ch of s.toLowerCase()) out += CYR_TO_LAT[ch] ?? ch;
  return out;
}

export function latToCyr(s: string): string {
  const low = s.toLowerCase();
  let out = "";
  let i = 0;
  outer: while (i < low.length) {
    for (const [lat, cyr] of LAT_TO_CYR) {
      if (low.startsWith(lat, i)) {
        out += cyr;
        i += lat.length;
        continue outer;
      }
    }
    out += low[i];
    i += 1;
  }
  return out;
}

const HAS_CYR = /[а-яёўқғҳ]/i;
const HAS_LAT = /[a-z]/i;

/** Ism/nom variantlari: asl, kirillcha va lotincha; «ё»→«е» ham. */
export function nameVariantsOf(text: string): string[] {
  const out = new Set<string>();
  const t = text.trim();
  if (t.length < MIN_QUERY_LENGTH) return [];
  out.add(t);
  if (HAS_CYR.test(t)) {
    out.add(cyrToLat(t));
    if (t.includes("ё") || t.includes("Ё")) out.add(t.replace(/ё/g, "е").replace(/Ё/g, "Е"));
  }
  if (HAS_LAT.test(t) && !HAS_CYR.test(t)) {
    const cyr = latToCyr(t);
    out.add(cyr);
    // «x» — o'zbekcha «х», ruscha ham «х»; «h» ruscha ismlarda ko'pincha «х».
    if (cyr.includes("ҳ")) out.add(cyr.replace(/ҳ/g, "х"));
    if (cyr.includes("й")) out.add(cyr.replace(/й/g, "и"));
  }
  return [...out].filter((v) => v.length >= MIN_QUERY_LENGTH).slice(0, 5);
}

export function parseSearchQuery(raw: string): ParsedSearchQuery {
  const text = raw.trim().replace(/\s+/g, " ").slice(0, 80);
  if (text.length < MIN_QUERY_LENGTH) {
    return { text, phoneDigits: "", size: null, code: null, nameVariants: [] };
  }
  const phoneDigits = phoneDigitsOf(text);
  const size = parseSize(text);
  const code = normalizeStoneCode(text);
  // Faqat raqamdan iborat so'rov — ism emas.
  const nameVariants = /^[\d\s+()\-.,x×х*/]+$/i.test(text) ? [] : nameVariantsOf(text);
  return { text, phoneDigits, size, code, nameVariants };
}

/** Telefon raqami so'ralgan raqamlar bilan qanchalik «yaxshi» mos: kichik — yaxshi. */
export function phoneMatchRank(phoneDigitsValue: string, digits: string): number {
  if (!digits) return 9;
  if (phoneDigitsValue.endsWith(digits)) return 0; // oxirgi raqamlar — eng ko'p so'raladi
  if (phoneDigitsValue.includes(digits)) return 1;
  return 9;
}

/** O'lcham mosligi: 0 — aynan, kattaroq — uzoqroq (burish hisobga olingan). */
export function sizeDistance(
  q: SizeQuery,
  length: number | null,
  width: number | null,
): number {
  if (length === null || width === null) return Number.POSITIVE_INFINITY;
  if (q.b === null) {
    return Math.min(Math.abs(length - q.a), Math.abs(width - q.a));
  }
  const straight = Math.abs(length - q.a) + Math.abs(width - q.b);
  const rotated = Math.abs(length - q.b) + Math.abs(width - q.a);
  return Math.min(straight, rotated);
}

/** O'lcham bo'yicha qidiruv dopuski, sm: shundan uzoq variantlar ko'rsatilmaydi. */
export const SIZE_TOLERANCE_CM = 10;
