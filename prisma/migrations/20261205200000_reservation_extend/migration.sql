-- Бронь: продление срока + напоминание менеджеру в Telegram перед истечением.
-- Новое действие журнала — продление брони.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'RESERVE_EXTEND';

-- Срок брони, о котором менеджеру уже напомнили. Не совпадает с expiresAt
-- (NULL или бронь продлили) → напоминание уйдёт снова, уже о новом сроке.
ALTER TABLE "Reservation" ADD COLUMN "remindedExpiresAt" TIMESTAMP(3);
