-- Правка 36: ответ менеджера на заявку партнёра одним нажатием.
-- Только добавления (nullable-колонки + enum + FK), старый код их не читает.

-- CreateEnum
CREATE TYPE "LeadAnswer" AS ENUM ('AVAILABLE', 'ALTERNATIVE', 'LEAD_TIME');

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "answer" "LeadAnswer",
ADD COLUMN     "answerDays" INTEGER,
ADD COLUMN     "answerStoneTypeId" TEXT,
ADD COLUMN     "answeredAt" TIMESTAMP(3);

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_answerStoneTypeId_fkey" FOREIGN KEY ("answerStoneTypeId") REFERENCES "StoneType"("id") ON DELETE SET NULL ON UPDATE CASCADE;
