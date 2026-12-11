// Тендер ТЗ §4.1 (T-03) — характеристики и теги вида камня:
//   • чистая валидация формы, имена тегов, разбор фильтров;
//   • фильтр каталога и поиска по тегу и применению (where);
//   • права: теги и архив — только владелец;
//   • server actions: роль OWNER на сервере, AuditLog(STONE_EDIT), теги.
import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => {
  const stFindUnique = vi.fn();
  const stUpdate = vi.fn();
  const tagFindMany = vi.fn();
  const tagFindFirst = vi.fn();
  const tagFindUnique = vi.fn();
  const tagCreate = vi.fn();
  const tagUpdate = vi.fn();
  const tagDelete = vi.fn();
  const sttDeleteMany = vi.fn();
  const sttCreateMany = vi.fn();
  const auditCreate = vi.fn();
  const getRealSessionUser = vi.fn();
  const dbMock: Record<string, unknown> = {
    stoneType: { findUnique: stFindUnique, update: stUpdate },
    tag: {
      findMany: tagFindMany,
      findFirst: tagFindFirst,
      findUnique: tagFindUnique,
      create: tagCreate,
      update: tagUpdate,
      delete: tagDelete,
    },
    stoneTypeTag: { deleteMany: sttDeleteMany, createMany: sttCreateMany },
    auditLog: { create: auditCreate },
  };
  dbMock.$transaction = (cb: (tx: unknown) => Promise<unknown>) => cb(dbMock);
  return {
    stFindUnique, stUpdate, tagFindMany, tagFindFirst, tagFindUnique, tagCreate, tagUpdate,
    tagDelete, sttDeleteMany, sttCreateMany, auditCreate, getRealSessionUser, dbMock,
  };
});

vi.mock("@/lib/db", () => ({ db: M.dbMock }));
vi.mock("@/lib/session", () => ({ getRealSessionUser: M.getRealSessionUser }));
class NextRedirectError extends Error {
  constructor(public location: string) {
    super("NEXT_REDIRECT");
    this.name = "NEXT_REDIRECT";
  }
}
vi.mock("next/navigation", () => ({
  redirect: (loc: string) => {
    throw new NextRedirectError(loc);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import {
  formatSpecNumber,
  normalizeTagName,
  parseApplicationParam,
  parseTagParam,
  sameTagName,
  specFilterWhere,
  specRows,
  STONE_APPLICATIONS,
  validateStoneSpecs,
  carriedParams,
  TAG_CHIPS_MAX,
} from "@/lib/stone-specs";
import { catalogQueryString, catalogTypesWhere, parseCatalogFilters } from "@/lib/catalog";
import { poiskTypesWhere } from "@/lib/poisk-query";
import { poiskSearchHref } from "@/lib/poisk-describe";
import { capabilitiesFor, type Role } from "@/lib/permissions";
import { canAccessNav } from "@/lib/nav-access";
import { saveStoneSpecs, setStoneArchived } from "@/app/kamen/specs-actions";
import { createTag, deleteTag, renameTag } from "@/app/tegi/actions";
import specsDict from "@/i18n/specs";
import { EMPTY_FORM_STATE } from "@/lib/action-form-state";
import { LIST_MAX, LIST_PAGE, pageRows, parseListLimit, parseListQuery } from "@/lib/list-paging";

const S0 = EMPTY_FORM_STATE;

const ROLES: Role[] = ["OWNER", "MANAGER", "WAREHOUSE", "WAREHOUSE_LEAD", "PARTNER"];

const base = {
  originCountry: "",
  densityGcm3: "",
  waterAbsorptionPct: "",
  frostResistanceCycles: "",
  applications: [] as string[],
  tagIds: [] as string[],
};

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof NextRedirectError) return e.location;
    throw e;
  }
  throw new Error("expected redirect");
}

function fd(entries: Array<[string, string]>): FormData {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
}

describe("validateStoneSpecs", () => {
  it("всё пусто → все null, применение пусто", () => {
    const r = validateStoneSpecs(base);
    expect(r).toEqual({
      ok: true,
      value: {
        originCountry: null,
        densityGcm3: null,
        waterAbsorptionPct: null,
        frostResistanceCycles: null,
        leadTimeDays: null,
        applications: [],
        tagIds: [],
      },
    });
  });

  it("запятая в числах, страна без лишних пробелов, порядок применения как в enum", () => {
    const r = validateStoneSpecs({
      ...base,
      originCountry: "  Турция   (Денизли) ",
      densityGcm3: "2,7",
      waterAbsorptionPct: "0,15",
      frostResistanceCycles: "50",
      applications: ["OUTDOOR", "FLOOR", "BOGUS", "FLOOR"],
      tagIds: [" t1 ", "t1", "", "t2"],
    });
    expect(r.ok && r.value).toEqual({
      originCountry: "Турция (Денизли)",
      densityGcm3: 2.7,
      waterAbsorptionPct: 0.15,
      frostResistanceCycles: 50,
      leadTimeDays: null,
      applications: ["FLOOR", "OUTDOOR"],
      tagIds: ["t1", "t2"],
    });
  });

  it("водопоглощение 0 допустимо, плотность 0 — нет", () => {
    expect(validateStoneSpecs({ ...base, waterAbsorptionPct: "0" }).ok).toBe(true);
    expect(validateStoneSpecs({ ...base, densityGcm3: "0" })).toEqual({ ok: false, error: "density" });
  });

  it.each([
    [{ densityGcm3: "abc" }, "density"],
    [{ densityGcm3: "11" }, "density"],
    [{ densityGcm3: "-2" }, "density"],
    [{ waterAbsorptionPct: "101" }, "water"],
    [{ frostResistanceCycles: "2,5" }, "frost"],
    [{ frostResistanceCycles: "5000" }, "frost"],
    [{ originCountry: "x".repeat(81) }, "country"],
  ])("ошибка поля %o → %s", (patch, error) => {
    expect(validateStoneSpecs({ ...base, ...patch })).toEqual({ ok: false, error });
  });
});

describe("теги и фильтры — чистые функции", () => {
  it("normalizeTagName / sameTagName", () => {
    expect(normalizeTagName("  Для   фасада ")).toBe("Для фасада");
    expect(normalizeTagName("   ")).toBeNull();
    expect(normalizeTagName("x".repeat(41))).toBeNull();
    expect(sameTagName("Премиум", " премиум")).toBe(true);
    expect(sameTagName("Премиум", "Эконом")).toBe(false);
  });

  it("parseApplicationParam принимает только коды enum (без регистра)", () => {
    expect(parseApplicationParam("floor")).toBe("FLOOR");
    expect(parseApplicationParam(["WET_AREA", "x"])).toBe("WET_AREA");
    expect(parseApplicationParam("roof")).toBe("");
    expect(parseApplicationParam(undefined)).toBe("");
    expect(parseTagParam(" Премиум ")).toBe("Премиум");
  });

  it("specFilterWhere: пусто → null; тег без регистра, применение — has", () => {
    expect(specFilterWhere({})).toBeNull();
    expect(specFilterWhere({ tag: "", app: "" })).toBeNull();
    expect(specFilterWhere({ tag: "Премиум", app: "FACADE" })).toEqual({
      AND: [
        { tags: { some: { tag: { name: { equals: "Премиум", mode: "insensitive" } } } } },
        { applications: { has: "FACADE" } },
      ],
    });
  });

  it("enum применения — семь значений из ТЗ, у каждого подпись ru/uz", () => {
    expect(STONE_APPLICATIONS).toEqual(["FLOOR", "WALL", "FACADE", "WET_AREA", "COUNTERTOP", "STAIRS", "OUTDOOR"]);
    for (const a of STONE_APPLICATIONS) {
      expect(specsDict.ru.app[a]).toBeTruthy();
      expect(specsDict.uz.app[a]).toBeTruthy();
    }
  });

  it("specRows: пустые поля не показываются, Decimal без хвостовых нулей", () => {
    const labels = {
      country: "Страна",
      density: "Плотность",
      water: "Вода",
      frost: "Мороз",
      densityUnit: "г/см³",
      frostUnit: specsDict.ru.specs.frostUnit,
    };
    expect(specRows({ originCountry: null, densityGcm3: null, waterAbsorptionPct: null, frostResistanceCycles: null }, labels)).toEqual([]);
    expect(
      specRows(
        { originCountry: "Иран", densityGcm3: { toString: () => "2.700" }, waterAbsorptionPct: 0.2, frostResistanceCycles: 21 },
        labels,
      ),
    ).toEqual([
      ["Страна", "Иран"],
      ["Плотность", "2,7 г/см³"],
      ["Вода", "0,2 %"],
      ["Мороз", "21 цикл"],
    ]);
    expect(formatSpecNumber(null)).toBeNull();
  });
});

describe("каталог и поиск — фильтр по тегу и применению", () => {
  it("parseCatalogFilters / catalogQueryString несут tag и app", () => {
    const f = parseCatalogFilters({ tag: "Премиум", app: "floor" });
    expect(f.tag).toBe("Премиум");
    expect(f.app).toBe("FLOOR");
    expect(catalogQueryString({ tag: "Премиум", app: "FLOOR" })).toBe(
      `?tag=${encodeURIComponent("Премиум")}&app=FLOOR`,
    );
  });

  it("catalogTypesWhere добавляет условие только при фильтре", () => {
    const plain = catalogTypesWhere({ q: "", rock: "", color: "" }, "client", null);
    expect(JSON.stringify(plain)).not.toContain("applications");
    const w = JSON.stringify(catalogTypesWhere({ q: "", rock: "", color: "", tag: "Премиум", app: "STAIRS" }, "client", null));
    expect(w).toContain('"has":"STAIRS"');
    expect(w).toContain('"equals":"Премиум"');
    // Клиент по-прежнему видит только флаг «Показывать в каталоге» и неархивные.
    expect(w).toContain('"showInCatalog":true');
    expect(w).toContain('"isArchived":false');
  });

  it("poiskTypesWhere: без фильтра — прежний where; с фильтром — AND", () => {
    expect(poiskTypesWhere("", "")).toEqual({ isArchived: false });
    expect(poiskTypesWhere("", "", { tag: "", app: "" })).toEqual({ isArchived: false });
    expect(poiskTypesWhere("", "Б", { app: "WALL" })).toEqual({
      isArchived: false,
      name: { gt: "Б" },
      AND: [{ applications: { has: "WALL" } }],
    });
  });

  it("новый поиск сохраняет выбранный тег / применение", () => {
    const f = fd([
      ["q", "оникс"],
      ["tag", "Премиум"],
      ["app", "FLOOR"],
    ]);
    expect(poiskSearchHref(f)).toBe(`/poisk?q=${encodeURIComponent("оникс")}&tag=${encodeURIComponent("Премиум")}&app=FLOOR`);
  });
});

describe("права T-03", () => {
  it("canManageTags и пункт «Теги» — только владелец", () => {
    for (const role of ROLES) {
      const c = capabilitiesFor(role, { canSeePurchasePrice: true });
      expect(c.canManageTags, role).toBe(role === "OWNER");
      expect(canAccessNav("/tegi", c), role).toBe(role === "OWNER");
    }
  });
});

describe("saveStoneSpecs / setStoneArchived", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    M.getRealSessionUser.mockResolvedValue({ id: "owner-1", role: "OWNER" });
    M.stFindUnique.mockResolvedValue({ id: "st1", name: "Оникс", isArchived: false, tags: [{ tagId: "old" }] });
    M.tagFindMany.mockResolvedValue([{ id: "t1", name: "Премиум" }]);
  });

  it.each(["MANAGER", "WAREHOUSE", "WAREHOUSE_LEAD", "PARTNER"])("%s — отказ, БД не трогается", async (role) => {
    M.getRealSessionUser.mockResolvedValue({ id: "u", role });
    expect((await saveStoneSpecs(S0, fd([["stoneTypeId", "st1"]]))).error).toBe("denied");
    const loc2 = await redirectOf(setStoneArchived(fd([["stoneTypeId", "st1"], ["archived", "1"]])));
    expect(loc2).toContain("archErr=denied");
    expect(M.stUpdate).not.toHaveBeenCalled();
    expect(M.auditCreate).not.toHaveBeenCalled();
  });

  it("без сессии — отказ", async () => {
    M.getRealSessionUser.mockResolvedValue(null);
    expect((await saveStoneSpecs(S0, fd([["stoneTypeId", "st1"]]))).error).toBe("denied");
  });

  it("ошибка поля — код поля в state (форма остаётся с введённым), без записи", async () => {
    const st = await saveStoneSpecs(S0, fd([["stoneTypeId", "st1"], ["densityGcm3", "много"]]));
    expect(st).toMatchObject({ error: "density", ok: null });
    expect(M.stUpdate).not.toHaveBeenCalled();
  });

  it("сохраняет поля, меняет набор тегов и пишет STONE_EDIT", async () => {
    const st = await saveStoneSpecs(
        S0,
        fd([
          ["stoneTypeId", "st1"],
          ["next", "/kamen/st1"],
          ["originCountry", "Турция"],
          ["densityGcm3", "2,65"],
          ["waterAbsorptionPct", ""],
          ["frostResistanceCycles", "25"],
          ["applications", "WALL"],
          ["applications", "FLOOR"],
          ["tagIds", "t1"],
          ["tagIds", "ghost"],
        ]),
    );
    expect(st).toMatchObject({ error: null, ok: "saved" });
    expect(M.stUpdate).toHaveBeenCalledWith({
      where: { id: "st1" },
      data: {
        originCountry: "Турция",
        densityGcm3: "2.650",
        waterAbsorptionPct: null,
        frostResistanceCycles: 25,
        leadTimeDays: null,
        applications: { set: ["FLOOR", "WALL"] },
      },
    });
    // Только существующий тег; старый снят.
    expect(M.sttDeleteMany).toHaveBeenCalledWith({ where: { stoneTypeId: "st1", tagId: { in: ["old"] } } });
    expect(M.sttCreateMany).toHaveBeenCalledWith({ data: [{ stoneTypeId: "st1", tagId: "t1" }], skipDuplicates: true });
    const audit = M.auditCreate.mock.calls[0][0].data;
    expect(audit.action).toBe("STONE_EDIT");
    expect(audit.entityId).toBe("st1");
    expect(audit.payload.tags).toEqual(["Премиум"]);
  });

  it("архив: ставит isArchived и пишет STONE_EDIT; повтор того же состояния — без записи", async () => {
    const loc = await redirectOf(setStoneArchived(fd([["stoneTypeId", "st1"], ["archived", "1"]])));
    expect(loc).toBe("/kamen/st1?archOk=1#archive");
    expect(M.stUpdate).toHaveBeenCalledWith({ where: { id: "st1" }, data: { isArchived: true } });
    expect(M.auditCreate.mock.calls[0][0].data).toMatchObject({
      action: "STONE_EDIT",
      payload: { kind: "stonetype.archive" },
    });

    vi.clearAllMocks();
    M.getRealSessionUser.mockResolvedValue({ id: "owner-1", role: "OWNER" });
    M.stFindUnique.mockResolvedValue({ id: "st1", name: "Оникс", isArchived: false });
    await redirectOf(setStoneArchived(fd([["stoneTypeId", "st1"], ["archived", "0"]])));
    expect(M.stUpdate).not.toHaveBeenCalled();
  });
});

describe("экран «Теги» — actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    M.getRealSessionUser.mockResolvedValue({ id: "owner-1", role: "OWNER" });
    M.tagFindFirst.mockResolvedValue(null);
    M.tagCreate.mockResolvedValue({ id: "t9" });
  });

  it("не владелец — отказ", async () => {
    M.getRealSessionUser.mockResolvedValue({ id: "m", role: "MANAGER" });
    expect((await createTag(S0, fd([["name", "Премиум"]]))).error).toBe("denied");
    expect((await renameTag(S0, fd([["id", "t1"], ["name", "X"]]))).error).toBe("denied");
    expect(M.tagCreate).not.toHaveBeenCalled();
  });

  it("создать: пустое имя — ошибка; занятое без регистра — taken; иначе тег + аудит", async () => {
    expect((await createTag(S0, fd([["name", "   "]]))).error).toBe("name");
    M.tagFindFirst.mockResolvedValueOnce({ id: "t1" });
    expect((await createTag(S0, fd([["name", "премиум"]]))).error).toBe("taken");
    expect(await createTag(S0, fd([["name", "  Для  фасада "]]))).toMatchObject({ error: null, ok: "created" });
    expect(M.tagCreate).toHaveBeenCalledWith({ data: { name: "Для фасада" }, select: { id: true } });
    expect(M.auditCreate.mock.calls[0][0].data).toMatchObject({ action: "STONE_EDIT", entityType: "Tag" });
  });

  it("переименовать и удалить", async () => {
    M.tagFindUnique.mockResolvedValue({ id: "t1", name: "Премиум", _count: { stoneTypes: 3 } });
    expect((await renameTag(S0, fd([["id", "t1"], ["name", "Люкс"]]))).ok).toBe("renamed");
    expect(M.tagUpdate).toHaveBeenCalledWith({ where: { id: "t1" }, data: { name: "Люкс" } });
    expect(await redirectOf(deleteTag(fd([["id", "t1"]])))).toBe("/tegi?ok=deleted");
    expect(M.tagDelete).toHaveBeenCalledWith({ where: { id: "t1" } });
    M.tagFindUnique.mockResolvedValue(null);
    expect(await redirectOf(deleteTag(fd([["id", "nope"]])))).toBe("/tegi?error=notfound");
  });
});

describe("списки на сотни строк — поиск и «Показать ещё»", () => {
  it("parseListLimit: страница по умолчанию, кратно странице, потолок", () => {
    expect(parseListLimit(undefined)).toBe(LIST_PAGE);
    expect(parseListLimit("abc")).toBe(LIST_PAGE);
    expect(parseListLimit("-5")).toBe(LIST_PAGE);
    expect(parseListLimit(String(LIST_PAGE + 1))).toBe(LIST_PAGE * 2);
    expect(parseListLimit("999999")).toBe(LIST_MAX);
  });

  it("parseListQuery и pageRows", () => {
    expect(parseListQuery(["  оникс   белый ", "x"])).toBe("оникс белый");
    expect(parseListQuery("x".repeat(200))).toHaveLength(80);
    expect(pageRows([1, 2, 3], 2)).toEqual({ rows: [1, 2], hasMore: true });
    expect(pageRows([1, 2], 2)).toEqual({ rows: [1, 2], hasMore: false });
  });

  it("фильтр тегов списком: переносит параметры адреса, кроме tag и курсоров", () => {
    expect(TAG_CHIPS_MAX).toBeGreaterThan(0);
    expect(carriedParams({ q: "оникс", tag: "Премиум", after: "c1", pn: "2", app: "FLOOR", empty: "" })).toEqual([
      ["q", "оникс"],
      ["app", "FLOOR"],
    ]);
  });
});
