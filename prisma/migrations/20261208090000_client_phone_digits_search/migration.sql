-- Yagona qidiruv: telefon raqamining ISTALGAN qismi bo'yicha qidirish.
--
-- Muammo: Client.phone qanday yozilgan bo'lsa shunday saqlanadi
-- («+998 90 123-66-69»). «6669» yoki «66 69» deb qidirilganda `contains`
-- bo'shliq va chiziqcha sababli topmasdi. Endi baza faqat raqamlardan iborat
-- nusxani O'ZI hisoblaydi (GENERATED … STORED) — ilova uni hech qachon yozmaydi.
--
-- Prisma tilida GENERATED yo'q — schema.prisma'da @default(dbgenerated(...)),
-- shablon: 20260731102837_piece_bounding_area. Zaxiradan tiklash GENERATED
-- ustunlarni o'zi tashlab ketadi (restore-cli sxemadan o'qiydi).
--
-- Trigram (pg_trgm) GIN indekslari: `ILIKE '%…%'` / `LIKE '%…%'` 1000+ klient va
-- o'n minglab sotuvda ham indeks bilan ishlaydi (to'liq skan emas).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE "Client"
    ADD COLUMN IF NOT EXISTS "phoneDigits" TEXT
    GENERATED ALWAYS AS (regexp_replace("phone", '[^0-9]', '', 'g')) STORED;

CREATE INDEX IF NOT EXISTS "Client_phoneDigits_trgm_idx"
    ON "Client" USING GIN ("phoneDigits" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "Client_name_trgm_idx"
    ON "Client" USING GIN ("name" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "SaleRecord_customerName_trgm_idx"
    ON "SaleRecord" USING GIN ("customerName" gin_trgm_ops);
