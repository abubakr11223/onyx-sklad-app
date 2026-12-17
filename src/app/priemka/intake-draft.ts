// Черновик приёмки (localStorage) — есть ли в нём что-то, кроме значений по
// умолчанию. Пустой черновик не восстанавливаем: баннер «Восстановлен
// черновик» на пустой форме только сбивает с толку.

/** Флаги и служебные поля — не «введённые данные». */
const SKIP = new Set(["areaManual", "perSlab", "pattern"]);

function filled(v: unknown): boolean {
  if (typeof v === "string") return v.trim() !== "";
  if (Array.isArray(v)) return v.some(filled);
  if (v && typeof v === "object") {
    return Object.entries(v).some(([k, x]) => !SKIP.has(k) && filled(x));
  }
  return false;
}

function anyFilled(m: unknown): boolean {
  return !!m && typeof m === "object" && Object.values(m).some(filled);
}

export function intakeDraftHasData(d: unknown, defaultDate: string): boolean {
  if (!d || typeof d !== "object") return false;
  const draft = d as {
    values?: Record<string, unknown>;
    locs?: unknown;
    patternsEnabled?: boolean;
    pats?: unknown;
    seps?: unknown;
    mode?: unknown;
    pcs?: unknown;
  };
  const v = draft.values ?? {};
  for (const [k, x] of Object.entries(v)) {
    if (SKIP.has(k)) continue;
    if (k === "arrivedAt") {
      if (typeof x === "string" && x !== "" && x !== defaultDate) return true;
      continue;
    }
    if (filled(x)) return true;
  }
  if (anyFilled(draft.locs)) return true;
  if (draft.patternsEnabled && anyFilled(draft.pats)) return true;
  if (anyFilled(draft.seps)) return true;
  // Правка 43 — куски боя (размер, место).
  if (draft.mode === "pieces" && anyFilled(draft.pcs)) return true;
  return false;
}
