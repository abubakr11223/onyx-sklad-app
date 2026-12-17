-- Правка №40 — «Собрать»: что склад уже собрал по строке отгрузки. Аддитивно.
ALTER TABLE "ShipmentLine" ADD COLUMN "collectedSlabs" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ShipmentLine" ADD COLUMN "collectedCodes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ShipmentLine" ADD COLUMN "collectedAt" TIMESTAMP(3);
