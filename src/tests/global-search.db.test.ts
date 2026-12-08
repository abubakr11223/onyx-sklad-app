// Yagona qidiruv — HAQIQIY baza bilan: telefon qismi, ism (lotin→kirill),
// o'lcham (burilgan ham), sig'adigan bo'lak, sotuv, kod, menejer doirasi.
// DATABASE_URL bo'lmasa — o'tkazib yuboriladi (CI).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { capabilitiesFor } from "@/lib/permissions";
import { STONE_CODE_ALPHABET } from "@/lib/stone-code";

const DB_URL = process.env.DATABASE_URL;

function code(): string {
  let s = "ONX-";
  for (let i = 0; i < 5; i++) s += STONE_CODE_ALPHABET[Math.floor(Math.random() * STONE_CODE_ALPHABET.length)];
  return s;
}

describe.skipIf(!DB_URL)("runGlobalSearch (БД)", () => {
  let db: typeof import("@/lib/db").db;
  let run: typeof import("@/lib/global-search").runGlobalSearch;
  // Faqat raqam: harfli teg (hex) kirill⇄lotin variantida buzilib qolardi.
  const tag = String(parseInt(randomUUID().slice(0, 8), 16) % 1_000_000).padStart(6, "0");
  const ids = { stone: "", batch: "", slab: "", piece: "", client: "", sale: "", owner: "", manager: "" };
  const batchCode = code();
  // Noyob telefon oxiri: boshqa test ma'lumotlari bilan to'qnashmasin.
  const tail = String(1000 + Math.floor(Math.random() * 8999));

  beforeAll(async () => {
    db = (await import("@/lib/db")).db;
    run = (await import("@/lib/global-search")).runGlobalSearch;
    const owner = await db.user.findFirstOrThrow({ where: { email: "owner@onyx.local" }, select: { id: true } });
    const manager = await db.user.findFirstOrThrow({ where: { email: "manager@onyx.local" }, select: { id: true } });
    ids.owner = owner.id;
    ids.manager = manager.id;
    const st = await db.stoneType.create({
      data: { name: `Оникс Поиск ${tag}`, qrSlug: `poisk-${tag}`, code: code(), rockType: "ONYX" },
    });
    ids.stone = st.id;
    const b = await db.batch.create({
      data: {
        stoneTypeId: st.id,
        arrivedAt: new Date(),
        slabsTotal: 10,
        lengthMm: 280,
        widthMm: 160,
        thicknessMm: 2,
        code: batchCode,
      },
    });
    ids.batch = b.id;
    const sl = await db.slab.create({
      data: {
        batchId: b.id,
        stoneTypeId: st.id,
        label: "1",
        lengthMm: 158,
        widthMm: 275,
        block: "A",
        landmark: "1",
        code: code(),
        separatedById: owner.id,
      },
    });
    ids.slab = sl.id;
    const pc = await db.piece.create({
      data: {
        stoneTypeId: st.id,
        kind: "OFFCUT",
        sidesMm: [300, 200, 300, 200],
        boundingLengthMm: 300,
        boundingWidthMm: 200,
        block: "A",
        landmark: "1",
        code: code(),
        createdById: owner.id,
      },
    });
    ids.piece = pc.id;
    const c = await db.client.create({
      data: { name: `Тимурбек ${tag}`, type: "B2C", phone: `+998 90 77-${tail.slice(0, 2)}-${tail.slice(2)}`, managerId: owner.id },
    });
    ids.client = c.id;
    const s = await db.saleRecord.create({
      data: {
        managerId: owner.id,
        customerName: c.name,
        targetType: "BATCH_VOLUME",
        batchId: b.id,
        qtySlabs: 1,
        price: "1200",
        currency: "USD",
        soldAt: new Date(),
        clientId: c.id,
      },
    });
    ids.sale = s.id;
  });

  afterAll(async () => {
    if (!db) return;
    await db.saleRecord.deleteMany({ where: { id: ids.sale } });
    await db.client.deleteMany({ where: { id: ids.client } });
    await db.piece.deleteMany({ where: { id: ids.piece } });
    await db.slab.deleteMany({ where: { id: ids.slab } });
    await db.batch.deleteMany({ where: { id: ids.batch } });
    await db.stoneType.deleteMany({ where: { id: ids.stone } });
  });

  const owner = () => capabilitiesFor("OWNER", { canSeePurchasePrice: true });
  const manager = () => capabilitiesFor("MANAGER", { canSeePurchasePrice: false });

  it("telefonning oxirgi 4 raqami — «12 34» ko'rinishida ham", async () => {
    const spaced = `${tail.slice(0, 2)} ${tail.slice(2)}`;
    const r = await run(db, spaced, owner(), ids.owner);
    expect(r.clients.map((c) => c.id)).toContain(ids.client);
    expect(r.clients[0].id).toBe(ids.client); // oxiri mos — birinchi
  });

  it("ism lotincha yozilsa ham (timurbek → Тимурбек) + uning sotuvi", async () => {
    const r = await run(db, `timurbek ${tag}`, owner(), ids.owner);
    expect(r.clients.map((c) => c.id)).toContain(ids.client);
    const sale = r.sales.find((s) => s.id === ids.sale);
    expect(sale?.priceLabel).toBe("$1 200".replace(" ", " ") ?? sale?.priceLabel);
  });

  it("o'lcham: partiya aynan, alohida plita burilgan; sig'adigan bo'lak", async () => {
    const r = await run(db, "280x160", owner(), ids.owner);
    const mine = r.sizes.filter((s) => s.stoneTypeId === ids.stone);
    expect(mine.find((s) => s.kind === "batch")?.exact).toBe(true);
    // 10 plita − 1 sotilgan = 9 erkin.
    expect(mine.find((s) => s.kind === "batch")?.count).toBe(9);
    expect(mine.find((s) => s.kind === "slab")).toBeTruthy();
    const r2 = await run(db, "290x190", owner(), ids.owner);
    expect(r2.pieces.map((p) => p.id)).toContain(ids.piece);
  });

  it("tosh nomi va aniq kod", async () => {
    const r = await run(db, `оникс поиск ${tag}`, owner(), ids.owner);
    expect(r.stones.map((s) => s.id)).toContain(ids.stone);
    const r2 = await run(db, batchCode.toLowerCase(), owner(), ids.owner);
    expect(r2.codeHref).toBe(`/k/${batchCode}`);
  });

  it("menejer begona klientni va narxni ko'rmaydi", async () => {
    const r = await run(db, `Тимурбек ${tag}`, manager(), ids.manager);
    expect(r.clients.map((c) => c.id)).not.toContain(ids.client);
    expect(r.sales.map((s) => s.id)).not.toContain(ids.sale);
  });
});
