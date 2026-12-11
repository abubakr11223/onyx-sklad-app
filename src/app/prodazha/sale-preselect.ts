// W7-B — /prodazha deep-link preselect (TZ §6.1 шаг 8).
// SOF: query string ishonchsiz — DB holati + canSell shu yerda tekshiriladi.
// Sotuv tranzaksiyasi (src/lib/sales.ts) O'ZGARMAGAN; faqat forma boshlang'ich holati.

import type { Locale } from "@/lib/i18n/locale";
import prodazhaDict from "@/i18n/prodazha";

export type SalePreselectKind = "SLAB" | "PIECE";

/** Query: `?slab=<id>` yoki `?piece=<id>` (ikkisi birga — slab ustun). */
export type SalePreselectQuery = {
  slabId: string | null;
  pieceId: string | null;
};

export type SalePreselectUnitRow = {
  id: string;
  status: string;
  needsCheck: boolean;
  stoneTypeId: string;
  stoneName: string;
  /** Plita yorlig'i yoki boy turi (UI title). */
  unitLabel: string;
  /** Faol bron menejeri; yo'q bo'lsa null. */
  activeReservationManagerId: string | null;
};

export type SalePreselectOk = {
  ok: true;
  kind: SalePreselectKind;
  unitId: string;
  stoneTypeId: string;
  /** SaleForm Target.title */
  title: string;
  /** SaleForm Target.subtitle (qisqa) */
  subtitle: string;
};

export type SalePreselectFailReason =
  | "none" // parametr yo'q — oddiy ochilish
  | "forbidden" // canSell=false
  | "not_found"
  | "sold"
  | "reserved_other"
  | "needs_check"
  | "sample" // TZ №10: UnitStatus SAMPLE
  | "showroom" // W1-C: SHOWROOM — sahifa /shourum?sell=… ga yo'naltiradi
  | "unavailable"; // BROKEN_OFFCUT / RETURNED / boshqa

export type SalePreselectResult =
  | SalePreselectOk
  | { ok: false; reason: SalePreselectFailReason; message: string | null };

/** Query'dan id lar (trim, bo'sh → null). */
export function parseSalePreselectQuery(sp: {
  slab?: string | string[] | undefined;
  piece?: string | string[] | undefined;
}): SalePreselectQuery {
  const one = (v: string | string[] | undefined): string | null => {
    const s = (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
    return s.length > 0 ? s : null;
  };
  return { slabId: one(sp.slab), pieceId: one(sp.piece) };
}

/**
 * Server-side preselect qarori. unit=null → topilmadi (yoki so'rov yuborilmagan).
 * actorId — joriy foydalanuvchi (bron egasi tekshiruvi).
 */
export function resolveSalePreselect(args: {
  canSell: boolean;
  actorId: string | null;
  kind: SalePreselectKind;
  requestedId: string;
  unit: SalePreselectUnitRow | null;
  locale?: Locale;
  /**
   * Владелец продаёт и камень в чужой брони (то же правило, что в домене —
   * decideUnitSale: OWNER override). Раньше ссылка «Продать» отказывала
   * владельцу, хотя из списка формы та же плита продавалась.
   */
  isOwner?: boolean;
}): SalePreselectResult {
  const t = prodazhaDict[args.locale ?? "ru"].pre;
  if (!args.canSell) {
    return {
      ok: false,
      reason: "forbidden",
      message: t.forbidden,
    };
  }

  const unit = args.unit;
  if (!unit || unit.id !== args.requestedId) {
    return {
      ok: false,
      reason: "not_found",
      message:
        args.kind === "SLAB"
          ? t.slabNotFound
          : t.pieceNotFound,
    };
  }

  if (unit.needsCheck) {
    return {
      ok: false,
      reason: "needs_check",
      message:
        t.needsCheck,
    };
  }

  if (unit.status === "SOLD") {
    return {
      ok: false,
      reason: "sold",
      message:
        args.kind === "SLAB"
          ? t.slabSold
          : t.pieceSold,
    };
  }

  if (unit.status === "RESERVED") {
    const holder = unit.activeReservationManagerId;
    // Faol bron boshqa menejerda — deep-link bilan «o'g'irlash» yo'q.
    if (holder && args.actorId && holder !== args.actorId && !args.isOwner) {
      return {
        ok: false,
        reason: "reserved_other",
        message:
          t.reservedOther,
      };
    }
    if (holder && !args.actorId) {
      return {
        ok: false,
        reason: "reserved_other",
        message: t.reservedLogin,
      };
    }
    // O'z bronim yoki RESERVED lekin hold yo'q (edge) — ruxsat.
  } else if (unit.status === "SAMPLE") {
    return {
      ok: false,
      reason: "sample",
      message:
        t.sample,
    };
  } else if (unit.status === "SHOWROOM") {
    // TZ №15: not ordinarily sellable from /prodazha picker — use /shourum.
    // W1-C: page.tsx shu reason bilan /shourum?sell=… dialogiga yo'naltiradi.
    return {
      ok: false,
      reason: "showroom",
      message:
        t.showroom,
    };
  } else if (unit.status !== "AVAILABLE") {
    return {
      ok: false,
      reason: "unavailable",
      message:
        unit.status === "BROKEN_OFFCUT"
          ? t.brokenOffcut
          : unit.status === "RETURNED"
            ? t.returned
            : t.unavailable,
    };
  }

  const kindRu = args.kind === "SLAB" ? t.kindSlab : t.kindPiece;
  return {
    ok: true,
    kind: args.kind,
    unitId: unit.id,
    stoneTypeId: unit.stoneTypeId,
    title: `${unit.stoneName} — ${unit.unitLabel}`,
    subtitle: t.subtitle(kindRu),
  };
}

/** Foydalanuvchiga ko'rsatiladigan xabar (null = ogohlantirish yo'q). */
export function salePreselectAlert(
  result: SalePreselectResult,
  locale: Locale = "ru",
): { variant: "danger" | "info"; title: string; body: string } | null {
  const t = prodazhaDict[locale].pre;
  if (result.ok) return null;
  if (result.reason === "none") return null;
  if (result.reason === "forbidden") {
    // Sahifa NoAccess ko'rsatadi — alohida banner kerak emas.
    return null;
  }
  return {
    variant: "danger",
    title: t.alertTitle,
    body: result.message ?? t.alertBody,
  };
}

// ── G2 — продажа по QR партии / узора: ?batch=<id> | ?pattern=<id> ──
// Форма открывается с этим камнем; узор (или однородная партия) выбран сразу,
// у партии с узорами — шаг 2 только по этой партии. Остаток и «можно ли
// продать» решает каталог формы (тот же расчёт, что и без ссылки).

/** Query: `?batch=<id>` или `?pattern=<id>` (оба — узор главнее). */
export type SaleVolumePreselectQuery = {
  batchId: string | null;
  patternId: string | null;
};

export function parseSaleVolumePreselectQuery(sp: {
  batch?: string | string[] | undefined;
  pattern?: string | string[] | undefined;
}): SaleVolumePreselectQuery {
  const one = (v: string | string[] | undefined): string | null => {
    const s = (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
    return s.length > 0 && s.length <= 100 ? s : null;
  };
  return { batchId: one(sp.batch), patternId: one(sp.pattern) };
}

/** Найденная партия / узор (БД). null — не найдено. */
export type SaleVolumePreselectRow = {
  kind: "BATCH" | "PATTERN";
  id: string;
  batchId: string;
  stoneTypeId: string;
  stoneName: string;
};

export type SaleVolumePreselectResult =
  | {
      ok: true;
      kind: "BATCH" | "PATTERN";
      /** id партии (BATCH) или узора (PATTERN). */
      id: string;
      batchId: string;
      stoneTypeId: string;
      stoneName: string;
    }
  | { ok: false; reason: "none" | "forbidden" | "not_found"; message: string | null };

export function resolveSaleVolumePreselect(args: {
  canSell: boolean;
  query: SaleVolumePreselectQuery;
  row: SaleVolumePreselectRow | null;
  locale?: Locale;
}): SaleVolumePreselectResult {
  const t = prodazhaDict[args.locale ?? "ru"].pre;
  const kind = args.query.patternId ? "PATTERN" : args.query.batchId ? "BATCH" : null;
  const id = args.query.patternId ?? args.query.batchId;
  if (!kind || !id) return { ok: false, reason: "none", message: null };
  if (!args.canSell) return { ok: false, reason: "forbidden", message: t.forbidden };
  const row = args.row;
  if (!row || row.kind !== kind || row.id !== id) {
    return {
      ok: false,
      reason: "not_found",
      message: kind === "PATTERN" ? t.patternNotFound : t.batchNotFound,
    };
  }
  return {
    ok: true,
    kind,
    id: row.id,
    batchId: row.batchId,
    stoneTypeId: row.stoneTypeId,
    stoneName: row.stoneName,
  };
}
