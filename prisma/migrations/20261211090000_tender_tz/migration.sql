-- Тендер ТЗ (docs/tz-tender-reja.md): T-02, T-03, T-11, T-14, T-16, T-17, T-18, T-21.
-- Только добавления: новые таблицы, nullable-поля и значения enum.

-- CreateEnum
CREATE TYPE "ClientKind" AS ENUM ('INDIVIDUAL', 'COMPANY', 'DESIGN_STUDIO', 'CONTRACTOR', 'DEVELOPER');

-- CreateEnum
CREATE TYPE "ClientSource" AS ENUM ('SHOWROOM', 'REFERRAL', 'INSTAGRAM', 'TELEGRAM', 'WEBSITE', 'PARTNER', 'REPEAT', 'OTHER');

-- CreateEnum
CREATE TYPE "StoneApplication" AS ENUM ('FLOOR', 'WALL', 'FACADE', 'WET_AREA', 'COUNTERTOP', 'STAIRS', 'OUTDOOR');

-- CreateEnum
CREATE TYPE "DefectKind" AS ENUM ('CRACK', 'CHIP', 'STAIN', 'HOLE', 'VEIN', 'OTHER');

-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'CLIENT_EDIT';
ALTER TYPE "AuditAction" ADD VALUE 'STONE_EDIT';
ALTER TYPE "AuditAction" ADD VALUE 'SUPPLIER_EDIT';
ALTER TYPE "AuditAction" ADD VALUE 'BATCH_DOCUMENT';
ALTER TYPE "AuditAction" ADD VALUE 'TASK_CREATE';
ALTER TYPE "AuditAction" ADD VALUE 'TASK_DONE';
ALTER TYPE "AuditAction" ADD VALUE 'SLABS_TRACK';
ALTER TYPE "AuditAction" ADD VALUE 'DEFECT_ADD';
ALTER TYPE "AuditAction" ADD VALUE 'SHAPE_EDIT';
ALTER TYPE "AuditAction" ADD VALUE 'CUT';
ALTER TYPE "AuditAction" ADD VALUE 'WRITE_OFF';
ALTER TYPE "AuditAction" ADD VALUE 'ROLE_EDIT';
ALTER TYPE "AuditAction" ADD VALUE 'LOGIN_2FA';
ALTER TYPE "AuditAction" ADD VALUE 'REPORT_EXPORT';

-- AlterEnum
ALTER TYPE "UnitStatus" ADD VALUE 'SPLIT';
ALTER TYPE "UnitStatus" ADD VALUE 'WRITTEN_OFF';

-- AlterTable
ALTER TABLE "Batch" ADD COLUMN     "supplierId" TEXT,
ADD COLUMN     "trackSlabs" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "email" TEXT,
ADD COLUMN     "kind" "ClientKind",
ADD COLUMN     "messengers" JSONB,
ADD COLUMN     "requisites" JSONB,
ADD COLUMN     "source" "ClientSource",
ADD COLUMN     "sourceNote" TEXT;

-- AlterTable
ALTER TABLE "Piece" ADD COLUMN     "shape" JSONB;

-- AlterTable
ALTER TABLE "Slab" ADD COLUMN     "shape" JSONB;

-- AlterTable
ALTER TABLE "StoneType" ADD COLUMN     "applications" "StoneApplication"[] DEFAULT ARRAY[]::"StoneApplication"[],
ADD COLUMN     "densityGcm3" DECIMAL(6,3),
ADD COLUMN     "frostResistanceCycles" INTEGER,
ADD COLUMN     "originCountry" TEXT,
ADD COLUMN     "waterAbsorptionPct" DECIMAL(6,3);

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "roleDefinitionId" TEXT,
ADD COLUMN     "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Tag" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoneTypeTag" (
    "stoneTypeId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,

    CONSTRAINT "StoneTypeTag_pkey" PRIMARY KEY ("stoneTypeId","tagId")
);

-- CreateTable
CREATE TABLE "Supplier" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "country" TEXT,
    "phone" TEXT,
    "contact" TEXT,
    "comment" TEXT,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BatchDocument" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT,
    "sizeBytes" INTEGER,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BatchDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManagerTask" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "comment" TEXT,
    "assigneeId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "clientId" TEXT,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "doneAt" TIMESTAMP(3),
    "remindedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ManagerTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SlabDefect" (
    "id" TEXT NOT NULL,
    "slabId" TEXT,
    "pieceId" TEXT,
    "kind" "DefectKind" NOT NULL,
    "note" TEXT,
    "photoUrl" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SlabDefect_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoleDefinition" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "baseRole" "Role" NOT NULL,
    "overrides" JSONB NOT NULL DEFAULT '{}',
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoleDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoginCode" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoginCode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Tag_name_key" ON "Tag"("name");

-- CreateIndex
CREATE INDEX "StoneTypeTag_tagId_idx" ON "StoneTypeTag"("tagId");

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_name_key" ON "Supplier"("name");

-- CreateIndex
CREATE INDEX "BatchDocument_batchId_idx" ON "BatchDocument"("batchId");

-- CreateIndex
CREATE INDEX "ManagerTask_assigneeId_doneAt_dueAt_idx" ON "ManagerTask"("assigneeId", "doneAt", "dueAt");

-- CreateIndex
CREATE INDEX "ManagerTask_clientId_idx" ON "ManagerTask"("clientId");

-- CreateIndex
CREATE INDEX "ManagerTask_doneAt_remindedAt_dueAt_idx" ON "ManagerTask"("doneAt", "remindedAt", "dueAt");

-- CreateIndex
CREATE INDEX "SlabDefect_slabId_idx" ON "SlabDefect"("slabId");

-- CreateIndex
CREATE INDEX "SlabDefect_pieceId_idx" ON "SlabDefect"("pieceId");

-- CreateIndex
CREATE UNIQUE INDEX "RoleDefinition_name_key" ON "RoleDefinition"("name");

-- CreateIndex
CREATE INDEX "LoginCode_userId_createdAt_idx" ON "LoginCode"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Batch_supplierId_idx" ON "Batch"("supplierId");

-- CreateIndex
CREATE INDEX "Client_kind_idx" ON "Client"("kind");

-- CreateIndex
CREATE INDEX "Client_email_idx" ON "Client"("email");

-- AddForeignKey
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_roleDefinitionId_fkey" FOREIGN KEY ("roleDefinitionId") REFERENCES "RoleDefinition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoneTypeTag" ADD CONSTRAINT "StoneTypeTag_stoneTypeId_fkey" FOREIGN KEY ("stoneTypeId") REFERENCES "StoneType"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoneTypeTag" ADD CONSTRAINT "StoneTypeTag_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "Tag"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchDocument" ADD CONSTRAINT "BatchDocument_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchDocument" ADD CONSTRAINT "BatchDocument_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagerTask" ADD CONSTRAINT "ManagerTask_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagerTask" ADD CONSTRAINT "ManagerTask_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagerTask" ADD CONSTRAINT "ManagerTask_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SlabDefect" ADD CONSTRAINT "SlabDefect_slabId_fkey" FOREIGN KEY ("slabId") REFERENCES "Slab"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SlabDefect" ADD CONSTRAINT "SlabDefect_pieceId_fkey" FOREIGN KEY ("pieceId") REFERENCES "Piece"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SlabDefect" ADD CONSTRAINT "SlabDefect_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoginCode" ADD CONSTRAINT "LoginCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

