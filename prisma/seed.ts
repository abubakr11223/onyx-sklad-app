// Onyx — dev seed (S1-C). `prisma migrate reset` dan keyin toza bazaga yoziladi,
// shuning uchun oddiy create'lar yetarli. Ma'lumotlar docs/data-model.md §3
// hisob invariantiga mos: partiya slabsTotal ajratilgan plitalar/boylarni qoplaydi.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const DAY_MS = 24 * 60 * 60 * 1000;

async function main() {
  // ── Foydalanuvchilar: har rol uchun bittadan (TZ §3) ──
  const owner = await prisma.user.create({
    data: {
      name: "Рустам Каримов",
      // БД-тесты находят сотрудников по e-mail (как демо-база seed-demo).
      email: "owner@onyx.local",
      role: "OWNER",
      phone: "+998901112233",
      telegramId: "100001",
      canSeePurchasePrice: true, // Owner uchun baribir e'tiborga olinmaydi — doim ko'radi
    },
  });
  const manager = await prisma.user.create({
    data: {
      name: "Дилшод Ахмедов",
      email: "manager@onyx.local",
      role: "MANAGER",
      phone: "+998902223344",
      telegramId: "100002",
      canSeePurchasePrice: false,
    },
  });
  const warehouse = await prisma.user.create({
    data: {
      name: "Бахтиёр Юлдашев",
      email: "warehouse@onyx.local",
      role: "WAREHOUSE",
      phone: "+998903334455",
      telegramId: "100003",
    },
  });
  await prisma.user.create({
    data: {
      name: "Анна Соколова (дизайнер)",
      role: "PARTNER",
      phone: "+998904445566",
      email: "a.sokolova@example.com",
      // ТЗ №20 L — тип и закреплённый менеджер (как у партнёров из «Партнёров»).
      partnerType: "DESIGNER",
      partnerManagerId: manager.id,
    },
  });

  // ── Toshning 5 vidi (L1 katalog) ──
  const travertin = await prisma.stoneType.create({
    data: {
      name: "Травертин Classic",
      rockType: "травертин",
      color: "бежевый",
      description: "Классический травертин, тёплый бежевый тон.",
      properties: { origin: "Турция", finish: "полированный" },
      basePrice: "95.00",
      purchasePrice: "58.00",
      qrSlug: "travertin-classic",
    },
  });
  const calacatta = await prisma.stoneType.create({
    data: {
      name: "Calacatta Gold",
      rockType: "мрамор",
      color: "белый с золотыми прожилками",
      description: "Итальянский мрамор Calacatta с золотистыми прожилками.",
      properties: { origin: "Италия", finish: "полированный" },
      basePrice: "420.00",
      purchasePrice: "260.00",
      qrSlug: "calacatta-gold",
    },
  });
  const onyxMed = await prisma.stoneType.create({
    data: {
      name: "Оникс Медовый",
      rockType: "оникс",
      color: "медовый",
      description: "Полупрозрачный оникс, подходит для подсветки.",
      basePrice: "310.00",
      purchasePrice: "190.00",
      qrSlug: "onyx-medovyj",
    },
  });
  await prisma.stoneType.create({
    data: {
      name: "Гранит Куру Грей",
      rockType: "гранит",
      color: "серый",
      description: "Финский серый гранит, высокая износостойкость.",
      basePrice: "120.00",
      purchasePrice: "72.00",
      qrSlug: "granit-kuru-grey",
    },
  });
  await prisma.stoneType.create({
    data: {
      name: "Мрамор Bianco Carrara",
      rockType: "мрамор",
      color: "белый",
      description: "Классический каррарский мрамор.",
      basePrice: "180.00",
      purchasePrice: "105.00",
      qrSlug: "bianco-carrara",
    },
  });

  // ── Ombor to'ri (TZ №6 / ТЗ №17 §6) — bloklar va oriyentirlar. Partiya
  // lokatsiyalari FAQAT shu to'rdan (lotin harflari, normalizeBlockLetter):
  // aks holda partiyani tahrirlash «блока нет в карте склада» bilan to'xtaydi.
  const blockA = await prisma.warehouseBlock.create({
    data: { letter: "A", note: "Kirish yonidagi blok", sortOrder: 1 },
  });
  const blockB = await prisma.warehouseBlock.create({
    data: { letter: "B", note: "Yo'l yonida", sortOrder: 2 },
  });
  await prisma.warehouseLandmark.createMany({
    data: [
      ...["1", "2", "3", "4"].map((number) => ({ blockId: blockA.id, number })),
      ...["1", "2", "3"].map((number) => ({ blockId: blockB.id, number })),
    ],
  });

  // ── Partiyalar (L2). batch1 — IKKI lokatsiyada (TZ §4.5 — norma) ──
  // Lokatsiyalar = FIZIK qoldiq (batch-remainders §3, batch-edit W10-A):
  // ajratilgan plita va boy joydan olingan, shuning uchun ular hisobda yo'q.
  const batch1 = await prisma.batch.create({
    data: {
      stoneTypeId: travertin.id,
      arrivedAt: new Date("2026-06-10T09:00:00Z"),
      supplierNote: "Контейнер MSKU-402871, инвойс TR-118",
      slabsTotal: 40,
      areaTotalM2: "220.000",
      thicknessMm: "2.0",
      purchasePrice: "12760.00",
    },
  });
  const batch2 = await prisma.batch.create({
    data: {
      stoneTypeId: calacatta.id,
      arrivedAt: new Date("2026-06-18T11:30:00Z"),
      supplierNote: "Инвойс IT-2209, Carrara Trade S.p.A.",
      slabsTotal: 25,
      areaTotalM2: "130.000",
      // Hajmdan sotuv (quyida, 2 plita / 10,4 m²) partiya hisoblagichida.
      // Qaytgan 1 plita ombor qabulini kutadi (pending) — hisoblagich faqat
      // qabuldan keyin kamayadi (sale-returns.ts restorePartsInTx).
      slabsSoldDirect: 2,
      areaSoldDirectM2: "10.400",
      // 2,60 × 2,00 = 5,2 m² × 25 = 130 m² (tahrir: qalinlik majburiy).
      lengthMm: 260,
      widthMm: 200,
      thicknessMm: "2.0",
      areaManual: false,
      purchasePrice: "33800.00",
      // Fizik qoldiq: 25 − 2 sotilgan − 1 ajratilgan plita − 1 qoldiq (offcut)
      // = 21 plita; 130 − 10,4 − 5,2 − 1,16 = 113,24 m².
      locations: {
        create: [{ block: "B", landmark: "3", slabsHere: 21, areaHereM2: "113.240" }],
      },
    },
  });
  await prisma.batch.create({
    data: {
      stoneTypeId: onyxMed.id,
      arrivedAt: new Date("2026-06-25T14:00:00Z"),
      supplierNote: "Иран, инвойс IR-77",
      slabsTotal: 12,
      areaTotalM2: "60.000",
      // 2,50 × 2,00 = 5 m² × 12 = 60 m².
      lengthMm: 250,
      widthMm: 200,
      thicknessMm: "2.0",
      areaManual: false,
      locations: {
        create: [{ block: "A", landmark: "4", slabsHere: 12, areaHereM2: "60.000" }],
      },
    },
  });

  // Uzor-guruhlar (TZ №3 / ТЗ №19) — batch1 ning HAMMA 40 plitasi / 220 m²
  // uzorlarga taqsimlangan: 10 × 2,80×1,90 = 53,2 m² + 30 × 2,78×2,00 = 166,8 m².
  // Aks holda /poisk «не разнесено по узорам» ko'rsatadi (F1).
  const pattern = await prisma.batchPattern.create({
    data: {
      batchId: batch1.id,
      description: "Тёмные прожилки",
      slabsCount: 10,
      lengthMm: 280,
      widthMm: 190,
      thicknessMm: "2.0",
      areaM2: "53.200", // 10 × (2,80 × 1,90) m²
    },
  });
  await prisma.batchPattern.create({
    data: {
      batchId: batch1.id,
      description: "Светлый фон",
      slabsCount: 30,
      lengthMm: 278,
      widthMm: 200,
      thicknessMm: "2.0",
      areaM2: "166.800", // 30 × (2,78 × 2,00) m²
    },
  });
  // «Тёмные прожилки»: 10 − plita №1 − boy = 8 plita, 53,2 − 5,32 − 0,6 = 47,28 m².
  const patternLight = await prisma.batchPattern.findFirstOrThrow({
    where: { batchId: batch1.id, description: "Светлый фон" },
    select: { id: true },
  });
  await prisma.batchLocation.createMany({
    data: [
      {
        batchId: batch1.id,
        batchPatternId: pattern.id,
        block: "A",
        landmark: "2",
        slabsHere: 8,
        areaHereM2: "47.280",
      },
      {
        batchId: batch1.id,
        batchPatternId: patternLight.id,
        block: "B",
        landmark: "1",
        slabsHere: 30,
        areaHereM2: "166.800",
        note: "у дороги, штабель",
      },
    ],
  });

  // ── Ajratilgan plitalar (ADR-004: faqat kerak bo'lganda) ──
  // ТЗ №12: lengthMm/widthMm/thicknessMm columns store **cm** (legacy names).
  // slab1 quyida faol bron oladi → statusi RESERVED (§2 o'tish №1 bilan izchil).
  const slab1 = await prisma.slab.create({
    data: {
      batchId: batch1.id,
      batchPatternId: pattern.id, // 280×190 — «Тёмные прожилки»
      stoneTypeId: travertin.id,
      label: "Плита №1",
      status: "RESERVED",
      lengthMm: 280, // cm
      widthMm: 190, // cm
      thicknessMm: 2, // cm
      areaM2: "5.320",
      isAreaEstimated: false,
      block: "A",
      landmark: "2",
      separatedById: warehouse.id,
    },
  });
  await prisma.slab.create({
    data: {
      batchId: batch2.id,
      stoneTypeId: calacatta.id,
      label: "Плита №1",
      status: "AVAILABLE",
      // o'lchamlar hali kiritilmagan — partiya o'rtachasi (130/25)
      areaM2: "5.200",
      isAreaEstimated: true,
      block: "B",
      landmark: "3",
      separatedById: warehouse.id,
    },
  });

  // ── Boy / qoldiq (poshtuchno, o'z gabaritlari bilan — TZ §4.2) ──
  // ТЗ №12: column names *Mm are LEGACY; values are centimetres (cm).
  // Mixed mm/cm was a seed bug (e.g. width 640 with length 118) — all cm here.
  const pieceBroken = await prisma.piece.create({
    data: {
      stoneTypeId: travertin.id,
      batchId: batch1.id, // partiyadan to'g'ridan-to'g'ri boy (originSlabId = null)
      batchPatternId: pattern.id,
      kind: "BROKEN",
      // Quyida mijozga namuna sifatida berilgan (faol Sample) — samples.ts kabi.
      status: "SAMPLE",
      sidesMm: [118, 64, 95, 61],
      boundingLengthMm: 118,
      boundingWidthMm: 64,
      thicknessMm: 2,
      areaM2: "0.600",
      block: "A",
      landmark: "2",
      createdById: warehouse.id,
    },
  });
  const pieceOffcut = await prisma.piece.create({
    data: {
      stoneTypeId: calacatta.id,
      batchId: batch2.id,
      kind: "OFFCUT",
      // Quyida vitrinadan sotilgan (SaleRecord PIECE) — sales.ts kabi SOLD.
      status: "SOLD",
      sidesMm: [145, 80, 145, 80],
      boundingLengthMm: 145,
      boundingWidthMm: 80,
      thicknessMm: 2,
      areaM2: "1.160",
      block: "B",
      landmark: "3",
      createdById: warehouse.id,
    },
  });

  // ── Faol bron: slab1 → 3 kun (ADR-003) ──
  await prisma.reservation.create({
    data: {
      targetType: "SLAB",
      slabId: slab1.id,
      managerId: manager.id,
      customerName: "Иван Петров",
      customerContact: "+998971234567",
      expiresAt: new Date(Date.now() + 3 * DAY_MS),
      status: "ACTIVE",
    },
  });

  // ── Tiklash mashqi UCHUN: kam ishlatiladigan jadvallar ham to'ldiriladi ──
  //
  // Audit 2026-09-02: mashq testi har jadval uchun sanoqlarni solishtiradi,
  // lekin 7 ta jadval bo'sh edi — ular uchun tekshiruv «0 = 0» ga aylanib,
  // HECH NARSANI isbotlamasdi. Ya'ni ularning tiklash yo'li hech qachon
  // haqiqiy bazada yurgizilmagan va kelajakdagi o'zgarish uni jimgina
  // sindirishi mumkin edi. Endi har birida kamida bitta yozuv bor va
  // mashq testi bo'sh jadvalni ko'rsa QIZARADI.

  const client = await prisma.client.create({
    data: {
      name: "ООО «Ривьера Строй»",
      type: "B2B",
      phone: "+998901112233",
      managerId: manager.id,
    },
  });

  await prisma.site.create({
    data: {
      name: "ЖК Ривьера, лобби",
      type: "COMMERCIAL",
      address: "Ташкент, ул. Амира Темура 15",
      clientId: client.id,
      managerId: manager.id,
      contactPerson: "Прораб Азиз",
    },
  });

  // Namuna mijoz qo'lida — qaytarish muddati bilan.
  await prisma.sample.create({
    data: {
      targetType: "PIECE",
      pieceId: pieceBroken.id,
      clientId: client.id,
      managerId: manager.id,
      returnDueDate: new Date(Date.now() + 14 * DAY_MS),
      comment: "Образец для лобби",
    },
  });

  // Vitrinaga qo'yilgan qoldiq — keyin vitrinadan sotildi: sotuv joylashuvni
  // yopadi (showroom.ts closeOpenShowroomPlacement).
  const offcutSoldAt = new Date();
  await prisma.showroomPlacement.create({
    data: {
      targetType: "PIECE",
      pieceId: pieceOffcut.id,
      standNote: "Витрина у входа",
      sentById: warehouse.id,
      sentAt: new Date(offcutSoldAt.getTime() - 7 * DAY_MS),
      closedAt: offcutSoldAt,
    },
  });

  // Dizayner-hamkor so'rovi.
  await prisma.lead.create({
    data: {
      createdById: manager.id,
      stoneTypeId: onyxMed.id,
      requestedSlabs: 4,
      contact: "Дизайнер Нигора, +998935556677",
      note: "Подсветка для ресепшена",
    },
  });

  // Rasm — faqat metadata: baytlar bazada emas (docs/zaxira.md §3).
  await prisma.photo.create({
    data: {
      storageKey: "local:demo/oniks-medovyj.jpg",
      kind: "SAMPLE",
      takenAt: new Date(),
      stoneTypeId: onyxMed.id,
      takenById: warehouse.id,
    },
  });

  // Telegram orqali kirish so'rovi (hali tasdiqlanmagan).
  await prisma.telegramAccessRequest.create({
    data: {
      telegramId: "900900900",
      name: "Бахтиёр Юлдашев",
      username: "bakhtiyor",
      phone: "+998909009009",
    },
  });

  // Karta katakchasi — /karta sahifasi holati.
  await prisma.kartaCell.create({
    data: { cellId: "demo-1-1", done: true, updatedBy: owner.id },
  });

  // Sotuv zanjiri: sotuv → otgruzka → qator → qarz. Tiklashda bu zanjirning
  // TARTIBI muhim (ota-bola), shuning uchun mashqda tekshirilishi shart.
  const sale = await prisma.saleRecord.create({
    data: {
      managerId: manager.id,
      customerName: client.name,
      clientId: client.id,
      targetType: "PIECE",
      pieceId: pieceOffcut.id,
      price: "1200.00",
      currency: "USD",
      paymentMethod: "CASH",
      soldAt: offcutSoldAt,
    },
  });
  const shipment = await prisma.shipment.create({
    data: {
      kind: "SALE",
      saleRecordId: sale.id,
      managerId: manager.id,
      clientId: client.id,
      note: "Самовывоз",
    },
  });
  await prisma.shipmentLine.create({
    data: {
      shipmentId: shipment.id,
      targetType: "PIECE",
      pieceId: pieceOffcut.id,
      locationSnapshot: "Блок B · ориентир 3",
    },
  });
  await prisma.debt.create({
    data: {
      saleRecordId: sale.id,
      clientId: client.id,
      amount: "400.00",
      currency: "USD",
      dueDate: new Date(Date.now() + 30 * DAY_MS),
      comment: "Остаток после предоплаты",
    },
  });

  // Fotozapros va uning yuborilishi.
  const photoReq = await prisma.photoRequest.create({
    data: {
      managerId: manager.id,
      assigneeId: warehouse.id,
      batchId: batch1.id,
      batchPatternId: pattern.id,
      comment: "Снимите узор при дневном свете",
    },
  });
  await prisma.photoDispatch.create({
    data: {
      photoRequestId: photoReq.id,
      chatId: "900900900",
      status: "SENT",
      attempts: 1,
      messageId: 1001,
    },
  });

  // Jurnal — kim nima qilgani. Tiklashda ham saqlanishi kerak.
  await prisma.auditLog.create({
    data: {
      userId: manager.id,
      action: "SALE",
      entityType: "Piece",
      entityId: pieceOffcut.id,
      payload: { price: "1200.00", currency: "USD" },
    },
  });

  // ── ТЗ №20: to'lovlar, qaytarish, QR-skan, podborka, tekstura, belgilar,
  // ИИ-qidiruv jurnali. Tiklash mashqi bo'sh jadvalda qizaradi — shuning
  // uchun har biriga kamida bitta, ilovaning o'zi yozadigan shakldagi yozuv.

  // To'lov sotuvda: 1200 − 800 = 400 → yuqoridagi qarz bilan izchil.
  await prisma.payment.create({
    data: {
      saleRecordId: sale.id,
      kind: "PAYMENT",
      amount: "800.00",
      currency: "USD",
      method: "CASH",
      paidAt: sale.soldAt,
      receivedById: manager.id,
      comment: "Предоплата при продаже",
    },
  });

  // Hajmdan sotuv (BATCH_VOLUME) va uning qisman qaytarilishi (ТЗ №20 F):
  // 2 plita sotildi, to'liq to'landi, 1 tasi qaytdi — pul kartaga qaytarildi.
  // Otgruzka qatori yo'q → hammasi «отгружено» deb hisoblanadi, qaytgan plita
  // ombor qabulini kutadi (pending). sale-returns.ts aynan shunday yozadi.
  const volumeSoldAt = new Date(Date.now() - 5 * DAY_MS);
  const volumeSale = await prisma.saleRecord.create({
    data: {
      managerId: manager.id,
      customerName: client.name,
      clientId: client.id,
      targetType: "BATCH_VOLUME",
      batchId: batch2.id,
      qtySlabs: 2,
      qtyAreaM2: "10.400",
      price: "4368.00", // 10,4 m² × 420
      currency: "USD",
      paymentMethod: "CARD",
      soldAt: volumeSoldAt,
      returnedSlabs: 1,
      returnedAreaM2: "5.200",
      returnedAmount: "2184.00",
    },
  });
  await prisma.payment.create({
    data: {
      saleRecordId: volumeSale.id,
      kind: "PAYMENT",
      amount: "4368.00",
      currency: "USD",
      method: "CARD",
      paidAt: volumeSoldAt,
      receivedById: manager.id,
    },
  });
  await prisma.saleReturn.create({
    data: {
      saleRecordId: volumeSale.id,
      qtySlabs: 1,
      qtyAreaM2: "5.200",
      refundAmount: "2184.00",
      debtReduction: "0.00",
      cashRefund: "2184.00",
      method: "CARD",
      destination: "SAME_PATTERN",
      reason: "Клиенту не подошёл оттенок",
      isFull: false,
      immediateSlabs: 0,
      immediateAreaM2: "0.000",
      pendingSlabs: 1,
      pendingAreaM2: "5.200",
      parts: [
        {
          lineId: null,
          batchPatternId: null,
          batchLocationId: null,
          slabs: 1,
          areaM2: 5.2,
          shipped: true,
        },
      ],
      createdById: manager.id,
    },
  });
  await prisma.payment.create({
    data: {
      saleRecordId: volumeSale.id,
      kind: "REFUND",
      amount: "2184.00",
      currency: "USD",
      method: "CARD",
      paidAt: new Date(Date.now() - 2 * DAY_MS),
      receivedById: manager.id,
      comment: "Возврат 1 плиты",
    },
  });

  // QR-skan hisoblagichi: /k/<kod> ochilishlari, Toshkent kuni bo'yicha.
  const tashkentDay = new Date(
    new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10) + "T00:00:00Z",
  );
  await prisma.stoneCodeScan.create({
    data: { code: travertin.code, day: tashkentDay, stoneTypeId: travertin.id, count: 3 },
  });

  // Mijoz uchun podborka (kod — STONE_CODE_ALPHABET dan 10 belgi).
  const collection = await prisma.collection.create({
    data: {
      code: "SEED7K2PQA",
      title: "Лобби — варианты мрамора",
      clientId: client.id,
      managerId: manager.id,
    },
  });
  await prisma.collectionItem.create({
    data: {
      collectionId: collection.id,
      stoneTypeId: calacatta.id,
      stoneCode: calacatta.code,
      comment: "Основной вариант",
      likedAt: new Date(),
    },
  });

  // 3D tekstura — faqat metadata, fayllar xotirada (photo kabi).
  await prisma.stoneTexture.create({
    data: {
      stoneTypeId: travertin.id,
      batchPatternId: pattern.id,
      originalKey: "local:demo/texture-travertin-original.jpg",
      previewKey: "local:demo/texture-travertin-preview.jpg",
      widthPx: 5600,
      heightPx: 3800,
      previewWidthPx: 2048,
      previewHeightPx: 1390,
      sizeBytes: 6_400_000,
      uploadedById: warehouse.id,
    },
  });

  // Tosh belgilari (ИИ qidiruvi uchun) — qo'lda tasdiqlangan.
  await prisma.stoneTraits.create({
    data: {
      stoneTypeId: calacatta.id,
      batchId: batch2.id,
      color: "белый",
      tone: "LIGHT",
      pattern: "BOLD_VEINS",
      veinColor: "золотистый",
      source: "MANUAL",
      editedById: owner.id,
    },
  });

  // ИИ-qidiruv jurnali (ai-search.ts yozadigan shaklda).
  await prisma.aiSearchLog.create({
    data: {
      channel: "STAFF",
      kind: "TEXT",
      query: "белый мрамор с золотыми прожилками",
      filters: {
        rock: "мрамор",
        color: null,
        tone: "LIGHT",
        pattern: "BOLD_VEINS",
        veinColor: "золотистый",
        lengthCm: null,
        widthCm: null,
        thicknessCm: null,
      },
      aiOk: true,
      resultCount: 1,
      inStockCount: 1,
    },
  });

  // ── Tender TZ jadvallari: har biriga kamida bitta yozuv (restore-rehearsal
  // bo'sh jadvalni «tekshirilmagan» deb qizartiradi) ──
  const tag = await prisma.tag.create({ data: { name: "Премиум" } });
  await prisma.stoneTypeTag.create({ data: { stoneTypeId: travertin.id, tagId: tag.id } });
  const supplier = await prisma.supplier.create({
    data: { name: "Anatolia Stone Ltd", country: "Турция", phone: "+90 212 555 01 02" },
  });
  await prisma.batch.update({ where: { id: batch1.id }, data: { supplierId: supplier.id } });
  await prisma.batchDocument.create({
    data: {
      batchId: batch1.id,
      url: "local:demo/invoice-tr-118.pdf",
      fileName: "invoice-TR-118.pdf",
      mimeType: "application/pdf",
      sizeBytes: 182_400,
      uploadedById: warehouse.id,
    },
  });
  await prisma.roleDefinition.create({
    data: { name: "Склад без печати QR", baseRole: "WAREHOUSE", overrides: { canPrintQr: false } },
  });
  await prisma.managerTask.create({
    data: {
      title: "Позвонить клиенту по образцу",
      assigneeId: manager.id,
      createdById: owner.id,
      clientId: client.id,
      dueAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
    },
  });
  await prisma.slabDefect.create({
    data: { slabId: slab1.id, kind: "CHIP", note: "Скол угла 5×5 см", createdById: warehouse.id },
  });

  // ── Sozlamalar (ADR-003; data-model.md §1.11) ──
  await prisma.appConfig.createMany({
    data: [
      { key: "reservationDays", value: "3" },
      { key: "photoStaleMonths", value: "6" },
    ],
  });

  console.log("Seed OK:", {
    users: await prisma.user.count(),
    stoneTypes: await prisma.stoneType.count(),
    batches: await prisma.batch.count(),
    batchLocations: await prisma.batchLocation.count(),
    slabs: await prisma.slab.count(),
    pieces: await prisma.piece.count(),
    reservations: await prisma.reservation.count(),
    clients: await prisma.client.count(),
    sites: await prisma.site.count(),
    samples: await prisma.sample.count(),
    showroom: await prisma.showroomPlacement.count(),
    leads: await prisma.lead.count(),
    photos: await prisma.photo.count(),
    tgRequests: await prisma.telegramAccessRequest.count(),
    kartaCells: await prisma.kartaCell.count(),
    blocks: await prisma.warehouseBlock.count(),
    patterns: await prisma.batchPattern.count(),
    sales: await prisma.saleRecord.count(),
    shipments: await prisma.shipment.count(),
    debts: await prisma.debt.count(),
    payments: await prisma.payment.count(),
    saleReturns: await prisma.saleReturn.count(),
    stoneCodeScans: await prisma.stoneCodeScan.count(),
    collections: await prisma.collection.count(),
    collectionItems: await prisma.collectionItem.count(),
    stoneTextures: await prisma.stoneTexture.count(),
    stoneTraits: await prisma.stoneTraits.count(),
    aiSearchLog: await prisma.aiSearchLog.count(),
    photoRequests: await prisma.photoRequest.count(),
    auditLog: await prisma.auditLog.count(),
    appConfig: await prisma.appConfig.count(),
    tags: await prisma.tag.count(),
    suppliers: await prisma.supplier.count(),
    batchDocuments: await prisma.batchDocument.count(),
    roleDefinitions: await prisma.roleDefinition.count(),
    managerTasks: await prisma.managerTask.count(),
    slabDefects: await prisma.slabDefect.count(),
    owner: owner.name,
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
