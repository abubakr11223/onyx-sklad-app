// G3 — «Отдельная плита» на приёмке: как партия с отдельными плитами ложится в БД.
//
// Решение (по коду, см. отчёт G3): отдельная плита = узор на ОДНУ плиту со
// своим размером/толщиной/м² + выделенная из него «Плита №N» (тот же
// separateSlabInTx, что у шоу-рума и «Разбить»). Почему не просто Slab в
// однородной партии:
//  • однородная партия считает м² одной плиты как площадь партии / плит
//    (sales.homogeneousUnitAreaM2, batch-remainders.physicalSlabsRemaining) —
//    плита другого размера ломает это число: продажа N плит списала бы не те
//    м², «плит на месте» стало бы на одну меньше;
//  • у партии с узорами итог = Σ узоров (batch-edit.patternDerivedTotals) —
//    плита вне узоров выпала бы из итога при первой правке владельцем.
// Узор на 1 плиту держит обе формулы: Σ узоров = итог партии, у каждого узора
// своя площадь плиты, а выделенная плита (свой QR-код, шоу-рум, продажа
// плитой) работает как любая выделенная плита.
//
// Однородная партия + отдельные плиты → остальная часть становится одним узором
// «Основная часть» (размер, толщина, плиты, м² и места — как ввели). Партия с
// узорами — узоры как ввели, отдельные плиты добавляются в конец.
//
// Без отдельных плит план = то, что пришло из валидатора (поведение прежнее).

import { patternTotals } from "@/lib/validators/intake";
import type {
  ValidIntake,
  ValidIntakeLocation,
  ValidIntakePattern,
} from "@/lib/validators/intake";

/** Описание узора остальной части (пишется в БД, как «Узор N» — по-русски). */
export const MAIN_PART_DESCRIPTION = "Основная часть";
/** Описание узора отдельной плиты (пишется в БД, по-русски). */
export const separateSlabDescription = (n: number): string => `Отдельная плита ${n}`;

export interface PlannedSeparateSlab {
  /** Индекс узора этой плиты в plan.patterns. */
  patternIdx: number;
  areaM2: number;
  priceNote: string | null;
}

export interface IntakeStoragePlan {
  slabsTotal: number | null;
  areaTotalM2: number | null;
  areaManual: boolean;
  lengthMm: number | null;
  widthMm: number | null;
  thicknessMm: number | null;
  /** Узоры в порядке создания: сначала введённые, затем отдельные плиты. */
  patterns: ValidIntakePattern[];
  /** Локации; patternIdx — индекс в plan.patterns. */
  locations: ValidIntakeLocation[];
  separate: PlannedSeparateSlab[];
  /**
   * Первые N узоров плана — узоры, введённые складчиком (выровнены с
   * data.patterns и полями patPhoto формы). «Основная часть» и отдельные
   * плиты сюда не входят: по ним нет фото узора и авто-фотозапроса.
   */
  userPatternCount: number;
}

/** Как сохранить проверенную приёмку (чистая функция, без БД). */
export function planIntakeStorage(data: ValidIntake): IntakeStoragePlan {
  const seps = data.separateSlabs ?? [];
  if (seps.length === 0) {
    return {
      slabsTotal: data.slabsTotal,
      areaTotalM2: data.areaTotalM2,
      areaManual: data.areaManual,
      lengthMm: data.lengthMm,
      widthMm: data.widthMm,
      thicknessMm: data.thicknessMm,
      patterns: data.patterns,
      locations: data.locations,
      separate: [],
      userPatternCount: data.patterns.length,
    };
  }

  const uniform = data.patterns.length === 0;
  let base: ValidIntakePattern[];
  let locations: ValidIntakeLocation[];
  if (uniform) {
    // Валидатор требует число плит, когда есть отдельные плиты; м² однородной
    // партии с размером и плитами считаются всегда.
    if (data.slabsTotal === null || data.areaTotalM2 === null) {
      throw new Error("planIntakeStorage: uniform part needs slabs and area");
    }
    base = [
      {
        description: MAIN_PART_DESCRIPTION,
        thicknessMm: data.thicknessMm,
        lengthMm: data.lengthMm,
        widthMm: data.widthMm,
        slabs: data.slabsTotal,
        areaM2: data.areaTotalM2,
        areaManual: data.areaManual,
      },
    ];
    // Все места однородной партии — места «Основной части».
    locations = data.locations.map((l) => ({ ...l, patternIdx: 0 }));
  } else {
    base = data.patterns;
    locations = data.locations;
  }

  const sepPatterns: ValidIntakePattern[] = seps.map((s, i) => ({
    description: separateSlabDescription(i + 1),
    thicknessMm: s.thicknessMm ?? (uniform ? data.thicknessMm : null),
    lengthMm: s.lengthMm,
    widthMm: s.widthMm,
    slabs: 1,
    areaM2: s.areaM2,
    areaManual: false,
  }));
  const patterns = [...base, ...sepPatterns];
  const totals = patternTotals(patterns);

  return {
    slabsTotal: totals.slabs,
    areaTotalM2: totals.areaM2,
    // Ручная, если ручная была остальная часть (у отдельных плит — из размера).
    areaManual: uniform ? data.areaManual : patterns.some((p) => p.areaManual),
    // Партия с узорами: размеры — у узоров (как у приёмки с узорами).
    lengthMm: null,
    widthMm: null,
    thicknessMm: null,
    patterns,
    locations,
    separate: seps.map((s, i) => ({
      patternIdx: base.length + i,
      areaM2: s.areaM2,
      priceNote: s.priceNote,
    })),
    userPatternCount: uniform ? 0 : data.patterns.length,
  };
}
