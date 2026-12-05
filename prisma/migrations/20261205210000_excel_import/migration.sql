-- Импорт из Excel (/import): одна запись AuditLog на импорт (кто, тип,
-- счётчики, sha256 файла). Только добавление значения enum'а — данных не трогает.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'IMPORT';
