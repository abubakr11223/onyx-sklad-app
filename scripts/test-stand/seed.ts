// TEST STEND seed: 100 test mijoz + 100 xil tosh (faqat `onyx_test` bazasiga).
// Ilovaning o'z domen funksiyalari orqali to'ldiradi (priyomka, sotuv, otgruzka,
// bron, qarz, foto so'rov, zayavka, podborka) — ro'yxatlar, qoldiqlar va tarix
// prod'dagidek ko'rinadi. Baza allaqachon to'ldirilgan bo'lsa — faqat rasmlar
// (deploy'ga kiradigan public/test-stand-photos) qayta yaratiladi.
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { applyTestStandEnv, assertTestDbUrl } from "../../src/lib/test-stand";

applyTestStandEnv();
assertTestDbUrl(process.env.DATABASE_URL!);

const DAY = 24 * 60 * 60 * 1000;
const ROOT = resolve(__dirname, "../..");
const PHOTO_DIR = join(ROOT, "public", "test-stand-photos");

// ── deterministik tasodif ──
let seedState = 20261215;
const rnd = () => {
  seedState = (seedState * 1103515245 + 12345) & 0x7fffffff;
  return seedState / 0x7fffffff;
};
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rnd() * arr.length)];

// ── 100 tosh ──
type Tone = "LIGHT" | "MEDIUM" | "DARK";
type Pattern = "UNIFORM" | "CLOUDY" | "VEINS" | "BOLD_VEINS" | "BRECCIA";
interface Variety {
  name: string;
  rock: string;
  color: string;
  tone: Tone;
  pattern: Pattern;
  vein: string;
  origin: string;
  base: [number, number, number];
  veinRgb: [number, number, number];
  usd: number;
}
const VARIETIES: Variety[] = [
  { name: "Оникс Медовый", rock: "оникс", color: "медовый", tone: "MEDIUM", pattern: "VEINS", vein: "светлые", origin: "Иран", base: [214, 160, 84], veinRgb: [250, 228, 180], usd: 120 },
  { name: "Оникс Зелёный", rock: "оникс", color: "зелёный", tone: "MEDIUM", pattern: "VEINS", vein: "белые", origin: "Пакистан", base: [96, 150, 96], veinRgb: [220, 236, 200], usd: 110 },
  { name: "Оникс Белый", rock: "оникс", color: "белый", tone: "LIGHT", pattern: "CLOUDY", vein: "кремовые", origin: "Иран", base: [238, 232, 220], veinRgb: [205, 190, 160], usd: 130 },
  { name: "Оникс Розовый", rock: "оникс", color: "розовый", tone: "LIGHT", pattern: "VEINS", vein: "белые", origin: "Иран", base: [226, 170, 160], veinRgb: [250, 235, 228], usd: 140 },
  { name: "Оникс Голубой", rock: "оникс", color: "голубой", tone: "LIGHT", pattern: "CLOUDY", vein: "белые", origin: "Аргентина", base: [150, 190, 215], veinRgb: [235, 245, 250], usd: 160 },
  { name: "Мрамор Calacatta", rock: "мрамор", color: "белый", tone: "LIGHT", pattern: "BOLD_VEINS", vein: "серо-золотые", origin: "Италия", base: [240, 238, 233], veinRgb: [150, 140, 125], usd: 95 },
  { name: "Мрамор Statuario", rock: "мрамор", color: "белый", tone: "LIGHT", pattern: "VEINS", vein: "серые", origin: "Италия", base: [244, 243, 240], veinRgb: [120, 120, 125], usd: 105 },
  { name: "Мрамор Nero Marquina", rock: "мрамор", color: "чёрный", tone: "DARK", pattern: "VEINS", vein: "белые", origin: "Испания", base: [25, 25, 28], veinRgb: [230, 230, 230], usd: 85 },
  { name: "Мрамор Emperador", rock: "мрамор", color: "коричневый", tone: "DARK", pattern: "BRECCIA", vein: "бежевые", origin: "Испания", base: [100, 70, 50], veinRgb: [200, 170, 130], usd: 70 },
  { name: "Мрамор Crema Marfil", rock: "мрамор", color: "бежевый", tone: "LIGHT", pattern: "CLOUDY", vein: "кремовые", origin: "Испания", base: [228, 212, 185], veinRgb: [200, 180, 150], usd: 60 },
  { name: "Мрамор Verde Guatemala", rock: "мрамор", color: "зелёный", tone: "DARK", pattern: "BRECCIA", vein: "белые", origin: "Индия", base: [40, 80, 60], veinRgb: [200, 220, 200], usd: 75 },
  { name: "Мрамор Rosso Levanto", rock: "мрамор", color: "красный", tone: "DARK", pattern: "BRECCIA", vein: "белые", origin: "Турция", base: [130, 50, 45], veinRgb: [225, 215, 210], usd: 80 },
  { name: "Мрамор Botticino", rock: "мрамор", color: "бежевый", tone: "LIGHT", pattern: "CLOUDY", vein: "светлые", origin: "Италия", base: [222, 210, 190], veinRgb: [240, 232, 220], usd: 55 },
  { name: "Мрамор Grigio Carnico", rock: "мрамор", color: "серый", tone: "MEDIUM", pattern: "VEINS", vein: "белые", origin: "Италия", base: [110, 110, 115], veinRgb: [225, 225, 228], usd: 65 },
  { name: "Травертин Классик", rock: "травертин", color: "бежевый", tone: "LIGHT", pattern: "CLOUDY", vein: "бежевые", origin: "Турция", base: [222, 205, 176], veinRgb: [190, 168, 134], usd: 38 },
  { name: "Травертин Silver", rock: "травертин", color: "серый", tone: "MEDIUM", pattern: "CLOUDY", vein: "серые", origin: "Турция", base: [180, 178, 170], veinRgb: [150, 148, 140], usd: 42 },
  { name: "Травертин Noce", rock: "травертин", color: "ореховый", tone: "MEDIUM", pattern: "CLOUDY", vein: "коричневые", origin: "Турция", base: [170, 130, 95], veinRgb: [130, 95, 65], usd: 40 },
  { name: "Травертин Rosso", rock: "травертин", color: "красный", tone: "MEDIUM", pattern: "CLOUDY", vein: "кремовые", origin: "Иран", base: [175, 95, 70], veinRgb: [215, 170, 140], usd: 48 },
  { name: "Гранит Абсолют Блэк", rock: "гранит", color: "чёрный", tone: "DARK", pattern: "UNIFORM", vein: "нет", origin: "Индия", base: [28, 28, 30], veinRgb: [60, 60, 64], usd: 50 },
  { name: "Гранит Капустинский", rock: "гранит", color: "красный", tone: "MEDIUM", pattern: "UNIFORM", vein: "нет", origin: "Украина", base: [165, 75, 60], veinRgb: [60, 40, 35], usd: 35 },
  { name: "Гранит Покостовский", rock: "гранит", color: "серый", tone: "MEDIUM", pattern: "UNIFORM", vein: "нет", origin: "Украина", base: [150, 150, 150], veinRgb: [70, 70, 72], usd: 30 },
  { name: "Гранит Blue Pearl", rock: "гранит", color: "синий", tone: "DARK", pattern: "UNIFORM", vein: "нет", origin: "Норвегия", base: [60, 70, 90], veinRgb: [140, 160, 190], usd: 90 },
  { name: "Кварцит Taj Mahal", rock: "кварцит", color: "кремовый", tone: "LIGHT", pattern: "VEINS", vein: "золотистые", origin: "Бразилия", base: [232, 220, 200], veinRgb: [190, 160, 110], usd: 150 },
  { name: "Кварцит Patagonia", rock: "кварцит", color: "мультиколор", tone: "MEDIUM", pattern: "BRECCIA", vein: "тёмные", origin: "Бразилия", base: [210, 200, 185], veinRgb: [70, 60, 55], usd: 210 },
  { name: "Известняк Jura", rock: "известняк", color: "бежевый", tone: "LIGHT", pattern: "UNIFORM", vein: "нет", origin: "Германия", base: [215, 200, 170], veinRgb: [190, 175, 145], usd: 45 },
];
const GRADES = ["Классик", "Премиум", "Светлый", "Тёмный"] as const;

interface StoneSpec extends Variety {
  idx: number;
  fullName: string;
  uzsM2: number;
  usdM2: number;
}
const STONES: StoneSpec[] = [];
for (const grade of GRADES) {
  for (const v of VARIETIES) {
    const idx = STONES.length + 1;
    const k = grade === "Премиум" ? 1.35 : grade === "Тёмный" ? 1.1 : grade === "Светлый" ? 1.05 : 1;
    const usdM2 = Math.round(v.usd * k);
    const shade = grade === "Тёмный" ? 0.78 : grade === "Светлый" ? 1.1 : 1;
    STONES.push({
      ...v,
      idx,
      fullName: `${v.name} ${grade} (тест)`,
      usdM2,
      uzsM2: Math.round((usdM2 * 12_600) / 10_000) * 10_000,
      base: v.base.map((c) => Math.max(0, Math.min(255, Math.round(c * shade)))) as [number, number, number],
    });
  }
}

async function makePhotos(): Promise<void> {
  const sharp = (await import("sharp")).default;
  mkdirSync(PHOTO_DIR, { recursive: true });
  for (const s of STONES) {
    const file = join(PHOTO_DIR, `s${String(s.idx).padStart(3, "0")}.jpg`);
    if (existsSync(file)) continue;
    const W = 720;
    const H = 480;
    const buf = Buffer.alloc(W * H * 3);
    let st = s.idx * 7919;
    const r = () => {
      st = (st * 1103515245 + 12345) & 0x7fffffff;
      return st / 0x7fffffff;
    };
    const phase = r() * 10;
    const freq = 0.004 + r() * 0.01;
    const strong = s.pattern === "UNIFORM" ? 0.15 : s.pattern === "CLOUDY" ? 0.45 : 1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const v =
          Math.sin(x * freq + y * 0.011 + Math.sin(y * 0.004 + phase) * 2.2) * 0.5 +
          Math.sin(x * 0.021 - y * 0.007 + phase) * 0.18;
        const t = Math.pow(Math.max(0, v), s.pattern === "BOLD_VEINS" ? 3 : 6) * strong;
        const n = (r() - 0.5) * (s.pattern === "UNIFORM" ? 40 : 14);
        const i = (y * W + x) * 3;
        for (let c = 0; c < 3; c++) {
          const val = s.base[c] * (1 - t) + s.veinRgb[c] * t + n;
          buf[i + c] = Math.max(0, Math.min(255, Math.round(val)));
        }
      }
    }
    await sharp(buf, { raw: { width: W, height: H, channels: 3 } }).blur(1.1).jpeg({ quality: 78 }).toFile(file);
  }
}

const FIRST = ["Aziz", "Bobur", "Dilshod", "Eldor", "Farhod", "G'ayrat", "Hasan", "Ilhom", "Jamshid", "Kamol", "Laziz", "Mansur", "Nodir", "Otabek", "Po'lat", "Rustam", "Sardor", "Temur", "Ulug'bek", "Xurshid", "Yusuf", "Zafar", "Madina", "Nigora", "Shahnoza", "Dilnoza", "Gulnora", "Kamola", "Lola", "Feruza"];
const LAST = ["Aliyev", "Karimov", "Rahimov", "Yusupov", "Tursunov", "Nazarov", "Qodirov", "Ergashev", "Saidov", "Xolmatov", "Mirzayev", "Abdullayev", "Ismoilov", "Usmonov", "Sobirov"];
const COMPANIES = ["Qurilish", "Stroy", "Invest", "Dizayn", "Interyer", "Build", "Development", "Group", "Servis", "Mebel"];
const COMPANY_PREFIX = ["Golden", "Silk", "Tashkent", "Samarqand", "Navro'z", "Orzu", "Baraka", "Zamon", "Yangi", "Oltin", "Shams", "Sharq", "Buxoro", "Registon", "Afrosiyob"];
const DISTRICTS = ["Yunusobod", "Chilonzor", "Mirzo Ulug'bek", "Yakkasaroy", "Shayxontohur", "Olmazor", "Sergeli", "Yashnobod", "Mirobod", "Uchtepa"];

async function seed(): Promise<void> {
  const { db } = await import("@/lib/db");
  if ((await db.client.count()) > 0 || (await db.stoneType.count()) > 0) {
    console.log("[test-stand] onyx_test allaqachon to'ldirilgan — seed o'tkazib yuborildi");
    await db.$disconnect();
    return;
  }
  const password = process.env.ONYX_TEST_PASSWORD;
  if (!password || password.length < 10) throw new Error("ONYX_TEST_PASSWORD yo'q yoki qisqa");
  const branchHost = process.env.VERCEL_BRANCH_URL;
  if (!branchHost) throw new Error("VERCEL_BRANCH_URL yo'q");

  const { hashUserPassword } = await import("@/lib/password");
  const { validateIntake } = await import("@/lib/validators/intake");
  const { createIntakeWithReceipt } = await import("@/lib/intake-receipt");
  const { sellBatchVolume } = await import("@/lib/sales");
  const { reserveBatchVolume } = await import("@/lib/reservations");
  const { addDebtPayment } = await import("@/lib/payments");
  const { createAndDispatchPhotoRequest } = await import("@/lib/photo-requests");
  const { createLead } = await import("@/lib/leads");
  const { createCollection, addCollectionItem } = await import("@/lib/collections");
  const { capabilitiesFor } = await import("@/lib/permissions");
  const { confirmShipment } = await import("@/lib/shipments");

  const now = new Date();
  const ago = (days: number, hour = 11, minute = 0): Date => {
    const d = new Date(now.getTime() - days * DAY);
    d.setUTCHours(hour - 5, minute, 0, 0);
    const latest = now.getTime() - 5 * 60 * 1000;
    return d.getTime() > latest ? new Date(latest - 30 * 60 * 1000) : d;
  };
  async function backdate(t0: Date, when: Date): Promise<void> {
    const since = { gte: t0 };
    await db.auditLog.updateMany({ where: { createdAt: since }, data: { createdAt: when } });
    await db.payment.updateMany({ where: { createdAt: since }, data: { createdAt: when, paidAt: when } });
    await db.debt.updateMany({ where: { createdAt: since }, data: { createdAt: when } });
    await db.shipment.updateMany({ where: { createdAt: since }, data: { createdAt: when } });
    await db.reservation.updateMany({ where: { createdAt: since }, data: { createdAt: when } });
    await db.photoRequest.updateMany({ where: { createdAt: since }, data: { createdAt: when } });
    await db.lead.updateMany({ where: { createdAt: since }, data: { createdAt: when } });
    await db.saleRecord.updateMany({ where: { createdAt: since }, data: { createdAt: when, soldAt: when } });
  }
  const mark = () => new Date(Date.now() - 1);

  // ── xodimlar (bitta umumiy test paroli) ──
  const userSpecs = [
    { key: "owner", role: "OWNER", name: "Ega (test)", email: "ega@onyx-test.uz", phone: "+998900100001" },
    { key: "manager1", role: "MANAGER", name: "Menejer 1 (test)", email: "menejer1@onyx-test.uz", phone: "+998900100002" },
    { key: "manager2", role: "MANAGER", name: "Menejer 2 (test)", email: "menejer2@onyx-test.uz", phone: "+998900100003" },
    { key: "zavsklad", role: "WAREHOUSE_LEAD", name: "Zavsklad (test)", email: "zavsklad@onyx-test.uz", phone: "+998900100004" },
    { key: "skladchik", role: "WAREHOUSE", name: "Omborchi 1 (test)", email: "ombor1@onyx-test.uz", phone: "+998900100005" },
    { key: "skladchik2", role: "WAREHOUSE", name: "Omborchi 2 (test)", email: "ombor2@onyx-test.uz", phone: "+998900100006" },
    { key: "partner", role: "PARTNER", name: "Hamkor dizayner (test)", email: "hamkor@onyx-test.uz", phone: "+998900100007" },
  ] as const;
  const passwordHash = await hashUserPassword(password);
  const U: Record<string, string> = {};
  for (const s of userSpecs) {
    const u = await db.user.create({
      data: {
        name: s.name,
        role: s.role,
        email: s.email,
        phone: s.phone,
        passwordHash,
        isActive: true,
        canSeePurchasePrice: s.key === "manager1",
        ...(s.role === "PARTNER" ? { partnerType: "DESIGNER" as const } : {}),
        createdAt: ago(80),
      },
    });
    U[s.key] = u.id;
  }
  await db.user.update({ where: { id: U.partner }, data: { partnerManagerId: U.manager1 } });
  const MANAGERS = [U.manager1, U.manager2];

  // ── ombor xaritasi ──
  const BLOCKS = ["A", "B", "C", "D", "E", "F"];
  for (const [i, letter] of BLOCKS.entries()) {
    await db.warehouseBlock.create({
      data: {
        letter,
        zone: i < 2 ? "навес" : i < 5 ? "двор" : "помещение",
        type: i === 5 ? "помещение" : "ряд",
        note: null,
        areaM2: (100 + i * 20).toFixed(3),
        isFull: false,
        sortOrder: i + 1,
        landmarks: { create: ["1", "2", "3", "4", "5", "6"].map((number) => ({ number })) },
      },
    });
  }

  // ── 100 tosh: haqiqiy priyomka orqali ──
  const SLAB_M2 = 4.48; // 280 × 160 sm
  const slugify = (n: string) => n.toLowerCase().replace(/[^a-zа-я0-9]+/gi, "-").replace(/^-|-$/g, "") || "vid";
  const stoneIds: string[] = [];
  const batchIds: string[] = [];
  const batchStone: Record<string, StoneSpec> = {};
  for (const s of STONES) {
    const slabs = int(6, 36);
    const days = int(5, 75);
    const block = BLOCKS[(s.idx - 1) % BLOCKS.length];
    const split = slabs >= 14;
    const first = split ? Math.floor(slabs / 2) : slabs;
    const locations = [
      { block, landmark: String(int(1, 6)), slabsHere: String(first), areaHereM2: (first * SLAB_M2).toFixed(2), pattern: "" },
      ...(split
        ? [{ block, landmark: String(int(1, 6)), slabsHere: String(slabs - first), areaHereM2: ((slabs - first) * SLAB_M2).toFixed(2), pattern: "" }]
        : []),
    ];
    const v = validateIntake({
      stoneTypeId: "",
      newStoneType: true,
      newName: s.fullName,
      newRockType: s.rock,
      newColor: s.color,
      newDescription: `${s.name}: ${s.rock}, ${s.color}. Test stend uchun.`,
      newBasePrice: "",
      slabsTotal: String(slabs),
      areaTotalM2: (slabs * SLAB_M2).toFixed(2),
      supplierNote: `${s.origin}, kontener №${int(1, 40)}`,
      arrivedAt: ago(days).toISOString().slice(0, 10),
      lengthMm: "280",
      widthMm: "160",
      thicknessMm: pick(["2", "2", "3"]),
      locations,
      patternsEnabled: false,
      patterns: [],
    });
    if (!v.ok) throw new Error(`intake invalid (${s.fullName}): ` + JSON.stringify(v.errors));
    const t0 = mark();
    const res = await db.$transaction(
      (tx) =>
        createIntakeWithReceipt(tx, {
          mutationId: `test-intake-${s.idx}`,
          actorId: U.zavsklad,
          data: v.data,
          canSeePrices: false,
          slugify,
          randomSuffix: () => Math.random().toString(36).slice(2, 7),
        }),
      { timeout: 60_000, maxWait: 30_000 },
    );
    await backdate(t0, ago(days, 9, 30));
    await db.batch.update({ where: { id: res.batchId }, data: { createdAt: ago(days, 9, 30) } });
    const { stoneTypeId } = await db.batch.findUniqueOrThrow({ where: { id: res.batchId }, select: { stoneTypeId: true } });
    stoneIds.push(stoneTypeId);
    batchIds.push(res.batchId);
    batchStone[res.batchId] = s;
    await db.stoneType.update({
      where: { id: stoneTypeId },
      data: {
        basePrice: s.uzsM2.toFixed(2),
        purchasePrice: Math.round(s.uzsM2 * 0.62).toFixed(2),
        priceHintUzsM2: s.uzsM2.toFixed(2),
        priceHintUsdM2: s.usdM2.toFixed(2),
        properties: { "Происхождение": s.origin, "Обработка": pick(["полировка", "полировка", "лощение", "антик"]) },
        ...(s.idx % 9 === 0 ? { minStockQty: "40.000", minStockUnit: "SLABS" as const } : {}),
      },
    });
    await db.stoneTraits.create({
      data: { stoneTypeId, batchId: res.batchId, color: s.color, tone: s.tone, pattern: s.pattern, veinColor: s.vein, source: "MANUAL", editedById: U.owner },
    });
    await db.photo.create({
      data: {
        storageKey: `https://${branchHost}/test-stand-photos/s${String(s.idx).padStart(3, "0")}.jpg`,
        kind: "SLAB",
        takenAt: ago(days - 1),
        takenById: U.zavsklad,
        stoneTypeId,
      },
    });
    if (s.idx % 10 === 0) console.log(`[test-stand] toshlar: ${s.idx}/100`);
  }

  // ── 100 mijoz ──
  const clients: { id: string; name: string; phone: string; managerId: string }[] = [];
  for (let i = 1; i <= 100; i++) {
    const b2b = i % 3 === 0;
    const name = b2b
      ? `"${pick(COMPANY_PREFIX)} ${pick(COMPANIES)}" MChJ (test ${i})`
      : `${pick(FIRST)} ${pick(LAST)} (test ${i})`;
    const phone = `+99890${String(2000000 + i).padStart(7, "0")}`;
    const managerId = MANAGERS[i % 2];
    const row = await db.client.create({
      data: {
        name,
        type: b2b ? "B2B" : "B2C",
        phone,
        comment: b2b ? `Qurilish/dizayn kompaniyasi, ${pick(DISTRICTS)}` : `Xususiy uy, ${pick(DISTRICTS)}`,
        managerId,
        createdAt: ago(int(10, 78)),
      },
    });
    clients.push({ id: row.id, name: row.name, phone: row.phone, managerId });
  }
  console.log("[test-stand] mijozlar: 100/100");

  // ── obyektlar ──
  const sites: Record<string, string> = {};
  for (const [n, c] of clients.filter((_, i) => i % 6 === 2).entries()) {
    const district = pick(DISTRICTS);
    const site = await db.site.create({
      data: {
        name: `${district} — ${pick(["turar-joy", "ofis", "restoran", "mehmonxona", "kottej"])} (test ${n + 1})`,
        type: pick(["RESIDENTIAL", "COMMERCIAL", "OTHER"] as const),
        address: `Toshkent, ${district} (test)`,
        clientId: c.id,
        managerId: c.managerId,
        createdAt: ago(int(20, 70)),
      },
    });
    sites[c.id] = site.id;
  }

  // ── sotuvlar: 80 ta, turli mijoz va toshlar ──
  const saleIds: string[] = [];
  let sold = 0;
  for (let k = 0; k < 80; k++) {
    const client = clients[(k * 37) % clients.length];
    const batchId = batchIds[(k * 13 + 5) % batchIds.length];
    const s = batchStone[batchId];
    const b = await db.batch.findUniqueOrThrow({ where: { id: batchId }, select: { slabsTotal: true, slabsSoldDirect: true } });
    const free = (b.slabsTotal ?? 0) - b.slabsSoldDirect;
    if (free < 3) continue;
    const qty = int(1, Math.min(5, free - 2));
    const usd = rnd() < 0.3;
    const price = usd ? Math.round(qty * SLAB_M2 * s.usdM2) : Math.round((qty * SLAB_M2 * s.uzsM2) / 1000) * 1000;
    const credit = k % 9 === 4;
    const partial = k % 11 === 7;
    const method = credit ? "CREDIT" : pick(["CASH", "CARD", "TRANSFER"] as const);
    const payments = credit ? [] : [{ amount: partial ? Math.round(price / 2) : price, method }];
    const days = int(1, 60);
    const t0 = mark();
    const res = await sellBatchVolume({
      batchId,
      qtySlabs: qty,
      customerName: client.name,
      customerContact: client.phone,
      price,
      managerId: client.managerId,
      currency: usd ? "USD" : "UZS",
      payments,
      debtDueDate: credit || partial ? new Date(now.getTime() + int(-15, 25) * DAY) : null,
      debtComment: credit || partial ? "Qolgan qismi keyinroq" : null,
      clientId: client.id,
      siteId: sites[client.id] ?? null,
    }).catch((e: unknown) => ({ ok: false as const, error: String(e) }));
    if (!res.ok) {
      console.warn(`[test-stand] sotuv o'tkazib yuborildi: ${JSON.stringify(res.error)}`);
      continue;
    }
    const when = ago(days, int(10, 17), int(0, 59));
    await backdate(t0, when);
    saleIds.push(res.saleId);
    sold++;
    if (days >= 3 && k % 4 !== 0) {
      const sh = await db.shipment.findUnique({ where: { saleRecordId: res.saleId }, select: { id: true } });
      if (sh) {
        const t1 = mark();
        await confirmShipment({ shipmentId: sh.id, actorId: U.zavsklad });
        const shipped = new Date(when.getTime() + DAY);
        await backdate(t1, shipped);
        await db.shipment.update({ where: { id: sh.id }, data: { completedAt: shipped } });
      }
    }
  }
  console.log(`[test-stand] sotuvlar: ${sold}`);

  // qarzga qisman to'lovlar
  const debts = await db.debt.findMany({ where: { status: "ACTIVE" }, take: 4 });
  for (const d of debts) {
    const t0 = mark();
    const amount = Math.max(1, Math.round(Number(d.amount) * 0.25));
    const r = await addDebtPayment(db, { debtId: d.id, amount, method: "CASH", paidAt: ago(3), actorId: U.manager1, comment: "Birinchi qism" }).catch((e: unknown) => e);
    if (r instanceof Error) console.warn("[test-stand] to'lov o'tkazib yuborildi:", r.message);
    await backdate(t0, ago(3, 12));
  }

  // ── bronlar: 12 ta ──
  for (let k = 0; k < 12; k++) {
    const client = clients[(k * 7 + 3) % clients.length];
    const batchId = batchIds[(k * 17 + 2) % batchIds.length];
    const t0 = mark();
    const r = await reserveBatchVolume({
      batchId,
      qtySlabs: int(1, 3),
      customerName: client.name,
      customerContact: client.phone,
      clientId: client.id,
      managerId: client.managerId,
      days: int(2, 7),
    }).catch((e: unknown) => ({ error: String(e) }));
    if (!("reservationId" in r)) {
      console.warn("[test-stand] bron o'tkazib yuborildi:", JSON.stringify(r));
      continue;
    }
    await backdate(t0, ago(int(0, 1), int(9, 17)));
  }

  // ── foto so'rovlar (kutilmoqda) ──
  const noSend = async () => ({ ok: false as const, error: "no_token" });
  for (let k = 0; k < 4; k++) {
    const batchId = batchIds[k * 23 + 1];
    const b = await db.batch.findUniqueOrThrow({ where: { id: batchId }, include: { locations: true } });
    const t0 = mark();
    await createAndDispatchPhotoRequest(
      { managerId: MANAGERS[k % 2], batchId, batchLocationId: b.locations[0]?.id ?? null, comment: "Plitalarni yaqindan, yorug'da (test)" },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { db: db as any, sendMessage: noSend as any },
    );
    await backdate(t0, ago(k % 2, 10 + k, 15));
  }

  // ── hamkor zayavkalari ──
  for (let k = 0; k < 5; k++) {
    const t0 = mark();
    await createLead(db, {
      createdById: U.partner,
      stoneTypeId: stoneIds[k * 19 + 4],
      requestedSlabs: int(2, 8),
      requestedAreaM2: null,
      contact: `Test mijoz, +99890300000${k}`,
      note: pick(["Oshxona orolchasi uchun", "Hammom devorlari", "Zinapoya", "Bar peshtaxtasi", "Kamin atrofi"]),
      siteText: null,
      dueDate: new Date(now.getTime() + 14 * DAY),
    });
    await backdate(t0, ago(k, 12, 5));
  }
  await db.lead.updateMany({ where: {}, data: { source: "PARTNER" } });

  // ── podborkalar ──
  {
    const actor = { id: U.manager1, caps: capabilitiesFor("MANAGER", { canSeePurchasePrice: true }) };
    for (let k = 0; k < 3; k++) {
      const c = clients[k * 10 + 1];
      const col = await createCollection(db, { actor, title: `${c.name} — tanlov`, clientId: c.id });
      if (!col.ok) continue;
      for (let j = 0; j < 4; j++) {
        const st = await db.stoneType.findUniqueOrThrow({ where: { id: stoneIds[(k * 31 + j * 7) % 100] }, select: { code: true } });
        await addCollectionItem(db, { actor, collectionId: col.id, stoneCode: st.code, comment: null });
      }
    }
  }

  const counts = {
    users: await db.user.count(),
    clients: await db.client.count(),
    stoneTypes: await db.stoneType.count(),
    batches: await db.batch.count(),
    sales: await db.saleRecord.count(),
    debts: await db.debt.count({ where: { status: "ACTIVE" } }),
    reservations: await db.reservation.count({ where: { status: "ACTIVE" } }),
    photoRequests: await db.photoRequest.count({ where: { status: "PENDING" } }),
    leads: await db.lead.count(),
    photos: await db.photo.count(),
  };
  console.log("[test-stand] tayyor:", JSON.stringify(counts));
  await db.$disconnect();
}

async function main(): Promise<void> {
  await makePhotos();
  await seed();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
