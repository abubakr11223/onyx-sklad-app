-- «Может списывать со склада»: флаг сотрудника (по умолчанию выключен).
ALTER TABLE "User" ADD COLUMN "canWriteOff" BOOLEAN NOT NULL DEFAULT false;
