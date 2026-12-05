// «Разбить» — контур куска по фото (TZ §5.5). Чистый модуль: без БД, без next,
// без SDK — проверяется юнит-тестами и импортируется и сервером, и формой.
//
// Поток: складчик фотографирует кусок в панели → сервер сохраняет фото и
// просит ИИ обвести контур (lib/ai-shape.ts) → форма показывает чертёж с
// номерами сторон → складчик вводит длину каждой стороны → при сохранении
// чертёж перерисовывается с измеренными подписями и ложится в Piece.drawingUrl.
//
// Контур и ключ фото возвращаются в форму и приходят обратно скрытыми полями,
// то есть их может подменить клиент. Поэтому здесь — строгий разбор: контур
// проходит validatePolygon, ключ фото — только тот вид, который пишет наш
// загрузчик (pieces/<uuid>.<ext> на диске или в Vercel Blob).

import { renderChertyoj, validatePolygon, type Vertex } from "@/lib/chertyoj";

/** Предел вершин контура (ИИ обычно даёт 4–12; 20 — с запасом). */
export const MAX_OUTLINE_VERTICES = 20;

/** Предел длины сырого JSON контура из формы — защита от мусора. */
const MAX_OUTLINE_RAW = 2000;

/** Фото куска: не больше 10 МБ (форма ужимает снимок до ~1600 px заранее). */
export const PIECE_PHOTO_MAX_BYTES = 10 * 1024 * 1024;

/** Форматы, которые принимает ИИ-обводка (lib/ai-shape.ts). */
export const PIECE_PHOTO_MIMES = ["image/jpeg", "image/png"] as const;
export type PiecePhotoMime = (typeof PIECE_PHOTO_MIMES)[number];

export function isPiecePhotoMime(v: string): v is PiecePhotoMime {
  return (PIECE_PHOTO_MIMES as readonly string[]).includes(v);
}

/** Префикс пути фото куска в хранилище (без расширения: его добавит драйвер). */
export function piecePhotoPathPrefix(uuid: string): string {
  return `pieces/${uuid}`;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const LOCAL_KEY_RE = new RegExp(`^local:pieces/${UUID}\\.(jpg|png)$`);
const BLOB_PATH_RE = new RegExp(`^/pieces/${UUID}(-[A-Za-z0-9]+)?\\.(jpg|png)$`);
const BLOB_HOST_SUFFIX = ".public.blob.vercel-storage.com";

/**
 * Ключ фото пришёл из формы — принимаем только то, что мог выдать наш же
 * загрузчик фото куска. Чужой URL, file_id Telegram или путь вне pieces/ — нет.
 */
export function isPiecePhotoKey(key: unknown): key is string {
  if (typeof key !== "string" || key.length === 0 || key.length > 300) return false;
  if (LOCAL_KEY_RE.test(key)) return true;
  let url: URL;
  try {
    url = new URL(key);
  } catch {
    return false;
  }
  return (
    url.protocol === "https:" &&
    url.hostname.endsWith(BLOB_HOST_SUFFIX) &&
    url.search === "" &&
    url.hash === "" &&
    BLOB_PATH_RE.test(url.pathname)
  );
}

/**
 * Контур из скрытого поля формы (JSON массива вершин). Пусто → null (кусок без
 * фото). Мусор / не многоугольник / больше 20 вершин → "invalid".
 */
export function parseOutline(raw: string): Vertex[] | null | "invalid" {
  const s = raw.trim();
  if (s === "") return null;
  if (s.length > MAX_OUTLINE_RAW) return "invalid";
  let parsed: unknown;
  try {
    parsed = JSON.parse(s);
  } catch {
    return "invalid";
  }
  if (!validatePolygon(parsed) || parsed.length > MAX_OUTLINE_VERTICES) {
    return "invalid";
  }
  return parsed.map((v) => ({ x: v.x, y: v.y }));
}

/** Контур → строка для скрытого поля (4 знака хватает для чертежа 320 px). */
export function serializeOutline(vertices: readonly Vertex[]): string {
  return JSON.stringify(
    vertices.map((v) => ({
      x: Math.round(v.x * 10000) / 10000,
      y: Math.round(v.y * 10000) / 10000,
    })),
  );
}

/**
 * Итоговый чертёж куска: контур + измеренные стороны (см) подписями. SVG
 * самодостаточный, кладётся в Piece.drawingUrl как data-URI (подписи
 * экранирует renderChertyoj).
 */
export function outlineDrawingDataUri(
  vertices: readonly Vertex[],
  sidesCm: readonly number[],
): string {
  const svg = renderChertyoj([...vertices], {
    sideLabels: sidesCm.map((s) => String(s)),
  });
  return "data:image/svg+xml;base64," + Buffer.from(svg, "utf8").toString("base64");
}
