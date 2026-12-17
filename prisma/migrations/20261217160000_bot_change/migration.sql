-- Бот директора: запросы на изменение с подтверждением кнопкой.
-- Только добавления (новая таблица + enum), старый код их не читает.

-- CreateEnum
CREATE TYPE "BotChangeStatus" AS ENUM ('PENDING', 'APPLYING', 'APPLIED', 'REJECTED', 'EXPIRED', 'FAILED');

-- CreateTable
CREATE TABLE "BotChange" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "preview" TEXT NOT NULL,
    "requiredApprovers" JSONB NOT NULL,
    "approvals" JSONB NOT NULL DEFAULT '[]',
    "status" "BotChangeStatus" NOT NULL DEFAULT 'PENDING',
    "requestedByTgId" TEXT NOT NULL,
    "requestedByUserId" TEXT,
    "requestedByName" TEXT NOT NULL,
    "messages" JSONB NOT NULL DEFAULT '[]',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "error" TEXT,

    CONSTRAINT "BotChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BotChange_status_expiresAt_idx" ON "BotChange"("status", "expiresAt");
