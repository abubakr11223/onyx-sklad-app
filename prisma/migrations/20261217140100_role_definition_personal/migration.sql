-- Правка №41 — личная роль сотрудника («Тонкая настройка»). Аддитивно.
ALTER TABLE "RoleDefinition" ADD COLUMN "personalUserId" TEXT;
ALTER TABLE "RoleDefinition" ADD COLUMN "templateId" TEXT;
CREATE UNIQUE INDEX "RoleDefinition_personalUserId_key" ON "RoleDefinition"("personalUserId");
