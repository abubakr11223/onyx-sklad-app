// «Тестовые камни» — владелец одной кнопкой (/accounts/test) заводит в
// систему камни с партиями, плитами, местами на складе и фото, и тестовых
// клиентов, чтобы сразу пройти сценарии ролей. Партии создаются ОБЫЧНОЙ
// приёмкой (createIntakeWithReceipt): остатки, коды, «История» — как у
// настоящих. Всё тестовое узнаётся по префиксу «TEST · » в названии.

import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { createIntakeWithReceipt } from "@/lib/intake-receipt";
import { loadWarehouseGrid } from "@/lib/warehouse-grid";
import { createPhotoRecord, putPhotoBlob } from "@/lib/photo-blob";
import { TEST_STONES } from "@/lib/test-stones-data";
import { TEST_ROLES } from "@/lib/test-roles";

export const TEST_PREFIX = "TEST · ";

const CLIENT_NAMES: ReadonlyArray<readonly [string, "B2C" | "B2B"]> = [
  ["Каримов Азиз", "B2C"], ["Юсупова Малика", "B2C"], ["Рахимов Шахзод", "B2C"], ["Ким Ольга", "B2C"],
  ["Абдуллаев Жасур", "B2C"], ["Назарова Севара", "B2C"], ["Мирзаев Тимур", "B2C"], ["Пак Александр", "B2C"],
  ["Саидова Камола", "B2C"], ["Ахмедов Бекзод", "B2C"], ["Усманов Рустам", "B2C"], ["Латипова Зарина", "B2C"],
  ["ООО «Мирабад Резиденс»", "B2B"], ["Студия «Interior Lab»", "B2B"], ["ООО «Ташкент Строй Групп»", "B2B"],
  ["Ресторан «Caravan»", "B2B"], ["ООО «Golden House»", "B2B"], ["Отель «Silk Road»", "B2B"],
  ["Студия дизайна «Nur»", "B2B"], ["ООО «Kibray Village»", "B2B"],
];

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "test";
}
function sfx(): string {
  return Math.random().toString(36).slice(2, 7);
}
/** Детерминированный «случай» по номеру камня — повторный запуск даёт те же размеры. */
function det(i: number, k: number, min: number, max: number): number {
  const x = Math.sin(i * 97.13 + k * 13.7) * 10_000;
  return min + Math.floor((x - Math.floor(x)) * (max - min + 1));
}
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export type TestStonesResult = { stones: number; clients: number; photos: number };

/**
 * Создаёт недостающие тестовые камни (с партией, плитами и фото) и клиентов.
 * Повторный вызов ничего не дублирует. `origin` — адрес сайта: фото берутся
 * из /test-stones/*.jpg и кладутся в обычное хранилище фото.
 */
export async function seedTestStones(actorId: string, origin: string): Promise<TestStonesResult> {
  const grid = await loadWarehouseGrid();
  const places = grid.flatMap((b) =>
    (b.landmarks.length ? b.landmarks : [""]).map((landmark) => ({ block: b.letter, landmark })),
  );
  if (places.length === 0) places.push({ block: "A", landmark: "1" });

  const existing = new Set(
    (await db.stoneType.findMany({ where: { name: { startsWith: TEST_PREFIX } }, select: { name: true } })).map(
      (s) => s.name,
    ),
  );

  let stones = 0;
  let photos = 0;
  const pending: Promise<void>[] = [];
  for (let i = 0; i < TEST_STONES.length; i++) {
    const [baseName, rock, color, country, usd, description, file] = TEST_STONES[i];
    const name = TEST_PREFIX + baseName;
    if (existing.has(name)) continue;

    const st = await db.stoneType.create({
      data: {
        name,
        rockType: rock,
        color,
        description,
        originCountry: country,
        basePrice: usd.toFixed(2),
        priceHintUsdM2: usd.toFixed(2),
        priceHintUzsM2: (Math.round((usd * 12_650) / 10_000) * 10_000).toFixed(2),
        qrSlug: `test-${slugify(baseName)}-${sfx()}`,
        leadTimeDays: det(i, 9, 14, 60),
      },
      select: { id: true },
    });

    // Чётные — поштучный учёт (у каждой плиты свой код и QR), нечётные — объёмом.
    const tracked = i % 2 === 0;
    const slabs = tracked ? det(i, 1, 5, 9) : det(i, 1, 12, 24);
    const L = det(i, 2, 24, 32) * 10;
    const W = det(i, 3, 14, 19) * 10;
    const thickness = rock === "гранит" || rock === "базальт" ? 3 : 2;
    const area = r3((slabs * L * W) / 10_000);
    const place = places[i % places.length];
    await db.$transaction(
      (tx) =>
        createIntakeWithReceipt(tx, {
          mutationId: randomUUID(),
          actorId,
          canSeePrices: true,
          slugify,
          randomSuffix: sfx,
          locale: "ru",
          trackSlabs: tracked,
          supplier: { kind: "none" },
          data: {
            stoneType: { kind: "existing", id: st.id },
            slabsTotal: slabs,
            areaTotalM2: area,
            areaManual: false,
            lengthMm: L,
            widthMm: W,
            thicknessMm: thickness,
            supplierNote: "Тестовая партия",
            arrivedAt: new Date(Date.now() - det(i, 4, 3, 120) * 86_400_000),
            patterns: [],
            locations: [{ ...place, slabsHere: slabs, areaHereM2: area, patternIdx: null }],
          },
        }),
      { timeout: 60_000, maxWait: 10_000 },
    );
    stones++;

    pending.push(
      (async () => {
        try {
          const res = await fetch(`${origin}/test-stones/${file}`);
          if (!res.ok) return;
          const bytes = Buffer.from(await res.arrayBuffer());
          const { storageKey } = await putPhotoBlob({
            pathPrefix: `stones/test/${st.id}`,
            bytes,
            mediaType: "image/jpeg",
          });
          await createPhotoRecord(db, {
            storageKey,
            kind: "SAMPLE",
            takenAt: new Date(),
            takenById: actorId,
            stoneTypeId: st.id,
          });
          photos++;
        } catch (e) {
          console.error("[test-stones] photo failed:", file, e);
        }
      })(),
    );
  }
  await Promise.all(pending);

  // Клиенты — за тестовым менеджером (если набор ролей создан), иначе за владельцем.
  const testManager = await db.user.findFirst({
    where: { email: TEST_ROLES.find((r) => r.key === "manager")!.email, isActive: true },
    select: { id: true },
  });
  const managerId = testManager?.id ?? actorId;
  const haveClients = new Set(
    (await db.client.findMany({ where: { name: { startsWith: TEST_PREFIX } }, select: { name: true } })).map(
      (c) => c.name,
    ),
  );
  let clients = 0;
  for (let i = 0; i < CLIENT_NAMES.length; i++) {
    const [base, type] = CLIENT_NAMES[i];
    const name = TEST_PREFIX + base;
    if (haveClients.has(name)) continue;
    await db.client.create({
      data: {
        name,
        type,
        phone: `+998 90 000-00-${String(i + 10).padStart(2, "0")}`,
        managerId,
        comment: "Тестовый клиент",
      },
    });
    clients++;
  }
  return { stones, clients, photos };
}
