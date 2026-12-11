// Тендер ТЗ T-02 — расширенная карточка клиента: валидатор формы, вид по
// умолчанию, реквизиты только у юрлиц, фильтр по виду, поиск по e-mail,
// разница для AuditLog CLIENT_EDIT.
import { describe, expect, it } from "vitest";
import {
  clientFormValues,
  clientKindWhere,
  clientProfileDiff,
  clientProfileInputFromForm,
  defaultKindForType,
  effectiveClientKind,
  isValidEmail,
  parseMessengers,
  parseRequisites,
  validateClientProfile,
  type StoredClientProfile,
} from "@/lib/client-profile";
import { clientSearchOrFilters, clientSearchWhere } from "@/lib/client-search";

const base = { name: "Тимур", type: "B2C", phone: "+998 90 123-45-67" };

describe("вид клиента по умолчанию", () => {
  it("B2C → физлицо, B2B → юрлицо; выбранный вид важнее", () => {
    expect(defaultKindForType("B2C")).toBe("INDIVIDUAL");
    expect(defaultKindForType("B2B")).toBe("COMPANY");
    expect(effectiveClientKind({ kind: null, type: "B2B" })).toBe("COMPANY");
    expect(effectiveClientKind({ kind: "DESIGN_STUDIO", type: "B2C" })).toBe("DESIGN_STUDIO");
    expect(effectiveClientKind({ kind: "garbage", type: "B2C" })).toBe("INDIVIDUAL");
  });

  it("фильтр по виду ловит и карточки без вида (по типу)", () => {
    expect(clientKindWhere("INDIVIDUAL")).toEqual({
      OR: [{ kind: "INDIVIDUAL" }, { kind: null, type: "B2C" }],
    });
    expect(clientKindWhere("COMPANY")).toEqual({
      OR: [{ kind: "COMPANY" }, { kind: null, type: "B2B" }],
    });
    expect(clientKindWhere("DEVELOPER")).toEqual({ OR: [{ kind: "DEVELOPER" }] });
  });
});

describe("validateClientProfile", () => {
  it("минимум — имя, тип, телефон; остальное null", () => {
    const r = validateClientProfile(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({
      name: "Тимур",
      type: "B2C",
      kind: null,
      email: null,
      source: null,
      sourceNote: null,
      messengers: null,
      requisites: null,
    });
  });

  it("обязательные поля и неизвестные значения — ошибки у своих полей", () => {
    const r = validateClientProfile({ name: " ", type: "X", phone: "12", kind: "ALIEN", source: "TV" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors).sort()).toEqual(["kind", "name", "phone", "source", "type"]);
  });

  it("e-mail: нижний регистр, неверный — ошибка", () => {
    const ok = validateClientProfile({ ...base, email: " Akmal@Mail.UZ " });
    expect(ok.ok && ok.data.email).toBe("akmal@mail.uz");
    for (const bad of ["akmal", "akmal@mail", "a b@mail.uz", "@mail.uz", "a@@mail.uz"]) {
      const r = validateClientProfile({ ...base, email: bad });
      expect(r.ok, bad).toBe(false);
      if (!r.ok) expect(r.errors.email).toBeTruthy();
    }
    expect(isValidEmail("design.studio@onyx-stone.uz")).toBe(true);
  });

  it("мессенджеры — только непустые, пусто → null", () => {
    const r = validateClientProfile({ ...base, messenger_telegram: " @timur ", messenger_whatsapp: "" });
    expect(r.ok && r.data.messengers).toEqual({ telegram: "@timur" });
  });

  it("источник и уточнение; без источника уточнение не сохраняется", () => {
    const a = validateClientProfile({ ...base, source: "REFERRAL", sourceNote: "от Алишера" });
    expect(a.ok && [a.data.source, a.data.sourceNote]).toEqual(["REFERRAL", "от Алишера"]);
    const b = validateClientProfile({ ...base, sourceNote: "забыли выбрать" });
    expect(b.ok && b.data.sourceNote).toBe(null);
  });

  it("реквизиты сохраняются только у юридических видов", () => {
    const req = {
      req_inn: "123 456 789",
      req_mfo: "00873",
      req_account: "2020 8000 9000 1234 5001",
      req_bank: "Капиталбанк",
      req_director: "Алиев А.",
    };
    const company = validateClientProfile({ ...base, type: "B2B", ...req });
    expect(company.ok && company.data.requisites).toEqual({
      inn: "123456789",
      mfo: "00873",
      account: "20208000900012345001",
      bank: "Капиталбанк",
      director: "Алиев А.",
    });
    // Частный (B2C без вида) — реквизиты отбрасываются, даже если пришли.
    const person = validateClientProfile({ ...base, ...req });
    expect(person.ok && person.data.requisites).toBe(null);
    // Дизайн-студия при B2C — юридический вид, реквизиты есть.
    const studio = validateClientProfile({ ...base, kind: "DESIGN_STUDIO", req_bank: "Hamkorbank" });
    expect(studio.ok && studio.data.requisites).toEqual({ bank: "Hamkorbank" });
    // Физлицо при B2B — реквизитов нет.
    const ind = validateClientProfile({ ...base, type: "B2B", kind: "INDIVIDUAL", req_bank: "X" });
    expect(ind.ok && ind.data.requisites).toBe(null);
  });

  it("ИНН / МФО / р/с — проверка длины", () => {
    const r = validateClientProfile({
      ...base,
      type: "B2B",
      req_inn: "12345",
      req_mfo: "1",
      req_account: "123",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["req_account", "req_inn", "req_mfo"]);
  });

  it("узбекские тексты ошибок без кириллицы", () => {
    const r = validateClientProfile({ name: "", type: "", phone: "", email: "x" }, "uz");
    expect(r.ok).toBe(false);
    if (!r.ok) for (const v of Object.values(r.errors)) expect(/[А-Яа-яЁё]/.test(v)).toBe(false);
  });

  it("FormData → поля валидатора", () => {
    const fd = new FormData();
    fd.set("name", "ООО Ривьера");
    fd.set("type", "B2B");
    fd.set("phone", "+998 71 200-00-00");
    fd.set("messenger_instagram", "@riviera");
    fd.set("req_inn", "305123456");
    const r = validateClientProfile(clientProfileInputFromForm(fd));
    expect(r.ok && r.data.messengers).toEqual({ instagram: "@riviera" });
    expect(r.ok && r.data.requisites).toEqual({ inn: "305123456" });
  });
});

describe("Json-поля и форма правки", () => {
  it("мусор в Json отбрасывается", () => {
    expect(parseMessengers({ telegram: "@a", evil: "x", whatsapp: 5 })).toEqual({ telegram: "@a" });
    expect(parseRequisites(["x"])).toEqual({});
    expect(parseRequisites(null)).toEqual({});
  });

  it("значения формы из карточки", () => {
    const v = clientFormValues({
      name: "A",
      type: "B2B",
      phone: "1",
      kind: null,
      email: null,
      messengers: { telegram: "@a" },
      requisites: { inn: "305123456" },
      source: "SHOWROOM",
    });
    expect(v).toMatchObject({ type: "B2B", kind: "", messenger_telegram: "@a", req_inn: "305123456", source: "SHOWROOM" });
    expect(clientFormValues(null).type).toBe("B2C");
  });
});

describe("clientProfileDiff — payload CLIENT_EDIT", () => {
  const stored: StoredClientProfile = {
    name: "Тимур",
    type: "B2C",
    phone: "+998 90 123-45-67",
    kind: null,
    email: null,
    extraContacts: null,
    comment: null,
    source: null,
    sourceNote: null,
    messengers: { telegram: "@t" },
    requisites: null,
  };

  it("без изменений — пусто", () => {
    const r = validateClientProfile({ ...base, messenger_telegram: "@t" });
    expect(r.ok && clientProfileDiff(stored, r.data)).toEqual({});
  });

  it("только изменённые поля: from → to", () => {
    const r = validateClientProfile({ ...base, email: "t@mail.uz", kind: "CONTRACTOR" });
    expect(r.ok && clientProfileDiff(stored, r.data)).toEqual({
      email: { from: null, to: "t@mail.uz" },
      kind: { from: null, to: "CONTRACTOR" },
      messengers: { from: { telegram: "@t" }, to: null },
    });
  });
});

describe("поиск клиентов по e-mail и фильтр по виду", () => {
  it("OR поиска содержит e-mail (без регистра)", () => {
    expect(clientSearchOrFilters("akmal@mail")).toContainEqual({
      email: { contains: "akmal@mail", mode: "insensitive" },
    });
    // Имя по-прежнему первым.
    expect(clientSearchOrFilters("Тим")[0]).toEqual({ name: { contains: "Тим", mode: "insensitive" } });
  });

  it("вид кладётся в AND рядом с областью менеджера, OR поиска не теряется", () => {
    const w = clientSearchWhere({ q: "Тим", canSeeAllClients: false, actorId: "m1", kind: "DESIGN_STUDIO" });
    expect(w.AND).toHaveLength(2);
    expect((w.AND as unknown[])[1]).toEqual(clientKindWhere("DESIGN_STUDIO"));
    expect(w.OR).toEqual(clientSearchOrFilters("Тим"));
    // Владелец: только вид.
    const o = clientSearchWhere({ q: "", canSeeAllClients: true, actorId: "o1", kind: "COMPANY" });
    expect(o).toEqual({ AND: [clientKindWhere("COMPANY")] });
  });
});
