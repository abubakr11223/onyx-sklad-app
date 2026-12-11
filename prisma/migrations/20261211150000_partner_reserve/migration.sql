-- Кабинет партнёра: запрос брони, срок поставки. Только добавления.

-- Партнёр просит поставить бронь; «Узнать срок» поставки.
ALTER TYPE "LeadKind" ADD VALUE IF NOT EXISTS 'RESERVE';
ALTER TYPE "LeadKind" ADD VALUE IF NOT EXISTS 'LEAD_TIME';

-- Бронь по запросу партнёра и причина закрытия без брони.
ALTER TABLE "Lead" ADD COLUMN "reservationId" TEXT;
ALTER TABLE "Lead" ADD COLUMN "closeReason" TEXT;
CREATE UNIQUE INDEX "Lead_reservationId_key" ON "Lead"("reservationId");
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_reservationId_fkey"
  FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Срок поставки под заказ, дней (NULL — неизвестен).
ALTER TABLE "StoneType" ADD COLUMN "leadTimeDays" INTEGER;
ALTER TABLE "StoneType" ADD CONSTRAINT "StoneType_leadTimeDays_check"
  CHECK ("leadTimeDays" IS NULL OR ("leadTimeDays" BETWEEN 1 AND 365));
