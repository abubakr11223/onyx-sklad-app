-- ТЗ №22 — признак «площадь введена вручную». Существующие партии и узоры
-- получают true: их площадь не пересчитывается при редактировании.
ALTER TABLE "Batch" ADD COLUMN "areaManual" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "BatchPattern" ADD COLUMN "areaManual" BOOLEAN NOT NULL DEFAULT true;
